import fs from 'fs/promises';
import path from 'path';
import Anthropic from '@anthropic-ai/sdk';
import { prisma, io } from '../server';
import { config } from '../config';
import { HttpError } from '../utils/http';
import { NotificationService } from './NotificationService';
import { generatePlan, PlannerError, PlannerScreenshot } from '../planner/claude';
import { fetchRepoContext, parseGithubUrl, RepoContext, RepoError } from '../planner/github';
import { assignIssues } from '../planner/assign';
import { applyPlan, ApplyError } from '../planner/apply';
import { Plan, parseSkills, planSchema } from '../planner/schema';

/** What we store in PlanRun.plan: the plan plus who Claude's rules suggest for each issue. */
export interface PlanEnvelope {
  plan: Plan;
  assignments: Record<string, string | null>;
}

const STALE_AFTER_MS = 15 * 60_000;
const ASSIGNABLE = new Set(['owner', 'manager', 'member']);

let cachedClient: Anthropic | null = null;
function getClient(): Anthropic {
  cachedClient ??= new Anthropic({ apiKey: config.anthropic.apiKey, maxRetries: 2 });
  return cachedClient;
}

export const screenshotDir = (projectId: string) => path.join(config.uploadDir, 'briefs', projectId);

function friendlyError(err: unknown): string {
  if (err instanceof PlannerError || err instanceof RepoError) return err.message;
  if (err instanceof Anthropic.RateLimitError) return 'Claude is rate limited right now. Please try again in a minute.';
  if (err instanceof Anthropic.AuthenticationError) return 'The server\'s Anthropic API key was rejected. Ask an admin to check ANTHROPIC_API_KEY.';
  if (err instanceof Anthropic.BadRequestError) return 'Claude could not process this brief (for example an unsupported or oversized image). Try removing attachments.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Please try again.';
  return 'Plan generation failed unexpectedly. Please try again.';
}

export class PlannerService {
  static isConfigured() {
    return !!config.anthropic.apiKey;
  }

  /** A run that never finished (server restart, crash) must not block the project forever. */
  static async failStaleRuns(projectId: string) {
    await prisma.planRun.updateMany({
      where: { projectId, status: 'generating', createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } },
      data: { status: 'failed', error: 'Generation timed out. Please try again.' },
    });
  }

  static async startGeneration(projectId: string, userId: string) {
    if (!PlannerService.isConfigured()) {
      throw new HttpError(503, 'AI_NOT_CONFIGURED', 'AI planning is not configured on this server (ANTHROPIC_API_KEY is missing).');
    }
    await PlannerService.failStaleRuns(projectId);

    // Check-and-create inside one transaction so two clicks cannot start two runs
    const run = await prisma.$transaction(async (tx) => {
      const brief = await tx.projectBrief.findUnique({ where: { projectId } });
      if (!brief) throw new HttpError(409, 'BRIEF_REQUIRED', 'Save a project brief before generating a plan.');
      const running = await tx.planRun.findFirst({ where: { projectId, status: 'generating' } });
      if (running) throw new HttpError(409, 'ALREADY_RUNNING', 'A plan is already being generated for this project.');
      return tx.planRun.create({
        data: { projectId, briefId: brief.id, model: config.anthropic.model, createdBy: userId },
      });
    });

    // Fire and forget: the client polls the run. runGeneration never throws.
    void PlannerService.runGeneration(run.id);
    return run;
  }

  static async runGeneration(runId: string): Promise<void> {
    let lastProjectId: string | null = null;
    const notify = (status: string) => {
      if (lastProjectId) io.to(`project_${lastProjectId}`).emit('plan:updated', { runId, status });
    };

    try {
      const run = await prisma.planRun.findUniqueOrThrow({
        where: { id: runId },
        include: { brief: { include: { screenshots: true } }, project: true },
      });
      lastProjectId = run.projectId;
      const { brief, project } = run;

      const memberRows = await prisma.projectMember.findMany({
        where: { projectId: project.id },
        include: { user: { select: { id: true, name: true } } },
      });
      const assignable = memberRows.filter((m) => ASSIGNABLE.has(m.role));

      // Read the repository (fail loudly rather than silently planning blind)
      let repo: RepoContext | null = null;
      if (brief.repoUrl) {
        const ref = parseGithubUrl(brief.repoUrl);
        if (!ref) throw new RepoError('BAD_URL', 'The repository URL is not a valid GitHub URL.');
        repo = await fetchRepoContext(ref, { token: config.githubToken || undefined });
      }

      // Load design screenshots from disk
      const warnings: string[] = [];
      const screenshots: PlannerScreenshot[] = [];
      for (const s of brief.screenshots) {
        try {
          const data = await fs.readFile(path.join(screenshotDir(project.id), s.storedName));
          screenshots.push({
            filename: s.filename,
            caption: s.caption,
            mediaType: s.mimeType as PlannerScreenshot['mediaType'],
            base64: data.toString('base64'),
          });
        } catch {
          warnings.push(`Screenshot "${s.filename}" could not be read and was skipped.`);
        }
      }

      const result = await generatePlan(
        {
          projectName: project.name,
          projectKey: project.key,
          prompt: brief.prompt,
          workDescription: brief.workDescription,
          repoUrl: brief.repoUrl,
          repo,
          sprintLengthDays: brief.sprintLengthDays,
          maxSprints: brief.maxSprints,
          members: assignable.map((m) => ({
            name: m.user.name,
            role: m.role,
            skills: parseSkills(m.skills),
            capacityPoints: m.capacityPoints,
          })),
          screenshots,
        },
        {
          client: getClient() as any,
          model: config.anthropic.model,
          maxTokens: config.anthropic.maxTokens,
          effort: config.anthropic.effort,
          useFallbacks: config.anthropic.useFallbacks,
        },
      );

      const assigned = assignIssues(
        result.plan.issues.map((i) => ({
          ref: i.ref, requiredRole: i.requiredRole, storyPoints: i.storyPoints, sprintRef: i.sprintRef, priority: i.priority,
        })),
        assignable.map((m) => ({
          userId: m.userId, name: m.user.name, skills: parseSkills(m.skills), capacityPoints: m.capacityPoints,
        })),
        result.plan.sprints.map((s) => s.ref),
      );

      const envelope: PlanEnvelope = { plan: result.plan, assignments: assigned.assignments };
      await prisma.planRun.update({
        where: { id: runId },
        data: {
          status: 'ready',
          plan: JSON.stringify(envelope),
          warnings: JSON.stringify([...warnings, ...result.warnings, ...assigned.warnings, ...(repo?.notes ?? [])]),
          repoSummary: repo
            ? JSON.stringify({ fullName: repo.fullName, branch: repo.branch, files: repo.files.map((f) => f.path) })
            : null,
          model: result.model,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        },
      });
      notify('ready');
    } catch (err) {
      if (!(err instanceof PlannerError || err instanceof RepoError)) console.error('[planner] run failed', runId, err);
      await prisma.planRun
        .update({ where: { id: runId }, data: { status: 'failed', error: friendlyError(err) } })
        .catch(console.error);
      notify('failed');
    }
  }

  static async applyRun(
    projectId: string,
    runId: string,
    actorId: string,
    body: { assignments?: Record<string, string | null>; excludedRefs?: string[]; startDate?: string },
  ) {
    const run = await prisma.planRun.findFirst({ where: { id: runId, projectId }, include: { brief: true, project: true } });
    if (!run) throw new HttpError(404, 'NOT_FOUND', 'Plan not found');
    if (run.status !== 'ready' || !run.plan) {
      throw new HttpError(409, 'NOT_READY', 'This plan has already been applied or is not ready.');
    }

    const stored = JSON.parse(run.plan) as PlanEnvelope;
    const plan = planSchema.parse(stored.plan);
    const refs = new Set(plan.issues.map((i) => i.ref));

    // Manager overrides win over Claude's suggestions; unknown refs are ignored
    const assignments = { ...stored.assignments };
    for (const [ref, userId] of Object.entries(body.assignments ?? {})) {
      if (refs.has(ref)) assignments[ref] = userId || null;
    }

    const startDate = body.startDate ? new Date(body.startDate) : new Date();
    if (Number.isNaN(startDate.getTime())) throw new HttpError(400, 'BAD_DATE', 'Invalid start date');

    let result;
    try {
      result = await applyPlan(prisma, plan, {
        runId, projectId, actorId, startDate, sprintLengthDays: run.brief.sprintLengthDays,
        assignments, excludedRefs: (body.excludedRefs ?? []).filter((r) => refs.has(r)),
      });
    } catch (err) {
      if (err instanceof ApplyError) {
        const status = err.code === 'NOT_READY' ? 409 : 400;
        throw new HttpError(status, err.code, err.message);
      }
      throw err;
    }

    // Everything below is best-effort: the plan is already committed
    try {
      const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
      for (const [userId, got] of Object.entries(result.perAssignee)) {
        if (userId === actorId) continue;
        const n = await NotificationService.create(
          userId,
          'plan_assigned',
          `${actor?.name || 'Someone'} assigned you ${got.issues} issue${got.issues === 1 ? '' : 's'}`,
          `${run.project.name}: ${got.issues} issue${got.issues === 1 ? '' : 's'} (${got.points} points) from the AI plan`,
          { projectId },
        );
        io.to(`user_${userId}`).emit('notification', n);
      }
      await prisma.auditLog.create({
        data: {
          orgId: run.project.orgId, actorId, action: 'plan.applied', targetType: 'project', targetId: projectId,
          metadata: JSON.stringify({ runId, ...result, perAssignee: undefined }),
        },
      });
      io.to(`project_${projectId}`).emit('plan:applied', { runId, ...result, perAssignee: undefined });
    } catch (err) {
      console.error('[planner] post-apply side effects failed', err);
    }

    return result;
  }
}
