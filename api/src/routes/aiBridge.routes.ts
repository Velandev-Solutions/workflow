import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { Router, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma, io } from '../server';
import { authenticateFlexible, AuthRequest } from '../middleware/authenticate';
import { issueAccess, resolveProjectRole, testCaseAccess, visibleProjects } from '../middleware/projectAccess';
import { route, HttpError } from '../utils/http';
import { parseGithubUrl } from '../planner/github';
import { parseSkills, parseReferenceUiUrls, testCaseSchema, PLAN_JSON_SCHEMA } from '../planner/schema';
import { taskDetailFields } from '../schemas/taskDetails';
import { IssuesController } from '../controllers/issues.controller';
import { TestCasesController } from '../controllers/testcases.controller';
import { DailyController } from '../controllers/daily.controller';
import { config } from '../config';
import { IssueService } from '../services/IssueService';
import { DailyService, assertAssignable, getOrgContext, normalizeDate } from '../services/DailyService';
import { PlannerService, screenshotDir } from '../services/PlannerService';
import { detectImageType, MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from '../controllers/planner.controller';

/**
 * Remote AI Bridge (/api/v1/ai-bridge/*)
 *
 * Lets admins & managers connect external AI tools (Claude Desktop, ChatGPT,
 * Antigravity, Cursor, n8n, custom scripts) remotely using a scoped personal
 * API token ("Bearer fd_live_...") or a regular session JWT.
 *
 * Every mutation is RBAC-checked, schema-validated, deterministic-assigned,
 * rate-limited, and audit-logged.
 */
const router = Router();

const bridgeLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const r = req as AuthRequest;
    return r.user?.tokenId ?? r.user?.id ?? 'anonymous';
  },
  validate: { keyGeneratorIpFallback: false },
  message: { error: { code: 'RATE_LIMITED', message: 'AI Bridge rate limit reached (60 req/min).' } },
});

const referenceUiUrlSchema = z.object({
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u)),
  notes: z.string().trim().max(300).optional(),
});

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  key: z.string().trim().min(2).max(10).regex(/^[A-Za-z0-9]+$/, 'Key must be alphanumeric'),
  description: z.string().max(1000).optional(),
  template: z.enum(['scrum', 'kanban', 'simple']).optional().default('scrum'),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  brief: z
    .object({
      repoUrl: z
        .string()
        .trim()
        .max(300)
        .nullish()
        .refine((v) => !v || parseGithubUrl(v) !== null, { message: 'Invalid GitHub repo URL' }),
      prompt: z.string().trim().min(10).max(8000),
      workDescription: z.string().trim().max(8000).optional(),
      functionality: z.string().trim().max(8000).optional(),
      referenceUiUrls: z.array(referenceUiUrlSchema).max(12).optional().default([]),
      planningMode: z.enum(['sprint', 'daily', 'both']).optional().default('both'),
      sprintLengthDays: z.number().int().min(1).max(42).optional().default(14),
      maxSprints: z.number().int().min(1).max(12).optional().default(4),
    })
    .optional(),
});

const screenshotJsonSchema = z.object({
  filename: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(300).optional(),
  dataBase64: z.string().min(16),
});

const addMembersSchema = z.object({
  members: z.array(z.object({ userId: z.string().uuid(), role: z.enum(['manager', 'member']).default('member') })).min(1).max(50),
});

const importPlanSchema = z.object({
  plan: z.unknown(),
  assignments: z.record(z.string().uuid().nullable()).optional(),
  sourceLabel: z.string().trim().max(80).optional(),
});

const dailyAssignSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  autoAssign: z.boolean().optional().default(true),
  publish: z.boolean().optional().default(false),
  tasks: z
    .array(
      z.object({
        ...taskDetailFields,
        testCases: z.array(testCaseSchema.partial({ type: true, priority: true, preconditions: true })).max(30).optional(),
        projectId: z.string().uuid(),
        title: z.string().trim().min(2).max(200),
        description: z.string().max(4000).optional(),
        type: z.enum(['task', 'bug', 'story']).optional().default('task'),
        priority: z.enum(['critical', 'high', 'medium', 'low']).optional().default('medium'),
        requiredSkill: z.string().max(40).optional(),
        estimatedHours: z.number().min(0.25).max(40).optional().default(2),
        assigneeId: z.string().uuid().optional().nullable(),
      }),
    )
    .min(1)
    .max(50),
});

/** Live context for any remote AI before proposing projects or daily assignments. */
router.get(
  '/context',
  authenticateFlexible(['context:read']),
  bridgeLimiter,
  route(async (req, res) => {
    const ctx = await getOrgContext(req.user!.id);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only the MD and project managers can connect Claude');
    const date = normalizeDate(req.query.date ? String(req.query.date) : undefined, ctx.timezone);

    const projectWhere = ctx.isOrgAdmin
      ? { orgId: ctx.orgId, status: { not: 'archived' } }
      : { orgId: ctx.orgId, id: { in: ctx.managedProjectIds }, status: { not: 'archived' } };

    const [projects, members, avails, assignedToday, openBlockers] = await Promise.all([
      prisma.project.findMany({
        where: projectWhere,
        include: {
          brief: { include: { screenshots: { select: { id: true, filename: true, caption: true } } } },
          members: { select: { userId: true, role: true } },
          _count: { select: { issues: true, members: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.orgMember.findMany({
        where: { orgId: ctx.orgId, user: { isActive: true } },
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      prisma.memberAvailability.findMany({ where: { orgId: ctx.orgId, date } }),
      prisma.issue.findMany({
        where: { project: { orgId: ctx.orgId }, scheduledDate: date, assigneeId: { not: null } },
        select: { assigneeId: true, estimatedHours: true },
      }),
      prisma.issue.findMany({
        where: { project: projectWhere, blockedReason: { not: null }, status: { category: { not: 'done' } } },
        select: { id: true, title: true, blockedReason: true, projectId: true, assigneeId: true },
      }),
    ]);

    const availMap = new Map(avails.map((a) => [a.userId, a]));
    const loadMap = new Map<string, number>();
    for (const i of assignedToday) {
      if (!i.assigneeId) continue;
      loadMap.set(i.assigneeId, (loadMap.get(i.assigneeId) ?? 0) + (i.estimatedHours ?? 1));
    }

    res.json({
      data: {
        date,
        orgId: ctx.orgId,
        timezone: ctx.timezone,
        projects: projects.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          template: p.template,
          description: p.description,
          issueCount: p._count.issues,
          memberCount: p._count.members,
          members: p.members,
          brief: p.brief
            ? {
                repoUrl: p.brief.repoUrl,
                prompt: p.brief.prompt,
                workDescription: p.brief.workDescription,
                functionality: p.brief.functionality,
                referenceUiUrls: parseReferenceUiUrls(p.brief.referenceUiUrls),
                planningMode: p.brief.planningMode,
                screenshots: p.brief.screenshots,
              }
            : null,
        })),
        team: members.map((m) => {
          const av = availMap.get(m.userId);
          return {
            userId: m.userId,
            name: m.user.name,
            email: m.user.email,
            department: m.department,
            jobTitle: m.jobTitle,
            skills: parseSkills(m.skills),
            dailyCapacityHours: m.dailyCapacityHours,
            status: av?.status ?? 'available',
            availableHours: av?.availableHours ?? m.dailyCapacityHours,
            assignedHoursToday: Math.round((loadMap.get(m.userId) ?? 0) * 10) / 10,
          };
        }),
        openBlockers,
        planJsonSchema: PLAN_JSON_SCHEMA,
      },
    });
  }),
);

/** Create an IT project + brief (prompt, work, functionality, reference UI URLs) in one call. */
router.post(
  '/projects',
  authenticateFlexible(['projects:write']),
  bridgeLimiter,
  route(async (req, res) => {
    const ctx = await getOrgContext(req.user!.id);
    if (!ctx.isOrgAdmin && ctx.orgRole === 'member' && !ctx.canDispatch) {
      throw new HttpError(403, 'FORBIDDEN', 'Only admins or managers can create projects via AI Bridge');
    }
    const input = createProjectSchema.parse(req.body);
    const key = input.key.toUpperCase();

    const dup = await prisma.project.findUnique({ where: { orgId_key: { orgId: ctx.orgId, key } } });
    if (dup) throw new HttpError(409, 'DUPLICATE_KEY', `Project key "${key}" already exists.`);

    const project = await prisma.project.create({
      data: {
        orgId: ctx.orgId,
        name: input.name,
        key,
        description: input.description ?? null,
        template: input.template,
        color: input.color ?? '#3B82F6',
        createdBy: req.user!.id,
        members: { create: { userId: req.user!.id, role: 'owner' } },
      },
    });

    await prisma.issueStatus.createMany({
      data: [
        { projectId: project.id, name: 'To Do', category: 'todo', color: '#6B7280', position: 0, isDefault: true },
        { projectId: project.id, name: 'In Progress', category: 'in_progress', color: '#3B82F6', position: 1 },
        { projectId: project.id, name: 'In Review', category: 'in_progress', color: '#F59E0B', position: 2 },
        { projectId: project.id, name: 'Done', category: 'done', color: '#10B981', position: 3 },
      ],
    });
    await prisma.label.createMany({
      data: [
        { projectId: project.id, name: 'Bug', color: '#EF4444' },
        { projectId: project.id, name: 'Feature', color: '#3B82F6' },
        { projectId: project.id, name: 'Improvement', color: '#10B981' },
      ],
    });

    let brief = null;
    if (input.brief) {
      brief = await prisma.projectBrief.create({
        data: {
          projectId: project.id,
          createdBy: req.user!.id,
          repoUrl: input.brief.repoUrl || null,
          prompt: input.brief.prompt,
          workDescription: input.brief.workDescription || null,
          functionality: input.brief.functionality || null,
          referenceUiUrls: JSON.stringify(input.brief.referenceUiUrls ?? []),
          planningMode: input.brief.planningMode,
          sprintLengthDays: input.brief.sprintLengthDays,
          maxSprints: input.brief.maxSprints,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        orgId: ctx.orgId,
        actorId: req.user!.id,
        action: 'ai_bridge.project_created',
        targetType: 'project',
        targetId: project.id,
        metadata: JSON.stringify({ key, source: 'remote_ai', tokenPrefix: req.user!.tokenPrefix }),
      },
    }).catch(() => {});

    res.status(201).json({ data: { project, brief } });
  }),
);

/** Put people from the company on a project, so work can be suggested for them. */
router.post(
  '/projects/:id/members',
  authenticateFlexible(['projects:write']),
  bridgeLimiter,
  route(async (req, res) => {
    const role = await resolveProjectRole(req.user!.id, req.params.id);
    if (role !== 'owner' && role !== 'manager') {
      throw new HttpError(403, 'FORBIDDEN', 'Manager access required on this project');
    }
    const { members } = addMembersSchema.parse(req.body);
    const project = await prisma.project.findUniqueOrThrow({ where: { id: req.params.id }, include: { members: true } });
    const staff = await prisma.orgMember.findMany({
      where: { orgId: project.orgId, userId: { in: members.map((m) => m.userId) }, user: { isActive: true } },
      include: { user: { select: { name: true } } },
    });
    if (members.some((m) => !staff.some((s) => s.userId === m.userId))) {
      throw new HttpError(400, 'NOT_STAFF', 'One or more people are not active staff of this company. Nobody was added.');
    }

    // People already on the project keep the role they have
    const roleOf = new Map(members.map((m) => [m.userId, m.role]));
    const added = staff.filter((s) => !project.members.some((p) => p.userId === s.userId));
    await prisma.projectMember.createMany({
      data: added.map((s) => ({ projectId: project.id, userId: s.userId, role: roleOf.get(s.userId)!, skills: s.skills })),
    });
    await prisma.auditLog.create({
      data: {
        orgId: project.orgId, actorId: req.user!.id, action: 'ai_bridge.members_added', targetType: 'project', targetId: project.id,
        metadata: JSON.stringify({ userIds: added.map((s) => s.userId), tokenPrefix: req.user!.tokenPrefix }),
      },
    }).catch(() => {});
    res.status(201).json({
      data: {
        added: added.map((s) => ({ userId: s.userId, name: s.user.name, role: roleOf.get(s.userId) })),
        alreadyOnProject: staff.filter((s) => !added.includes(s)).map((s) => ({ userId: s.userId, name: s.user.name })),
      },
    });
  }),
);

/** Upload a reference UI screenshot via base64 JSON payload (remote AI friendly). */
router.post(
  '/projects/:id/screenshots',
  authenticateFlexible(['projects:write']),
  bridgeLimiter,
  route(async (req, res) => {
    const role = await resolveProjectRole(req.user!.id, req.params.id);
    if (role !== 'owner' && role !== 'manager') {
      throw new HttpError(403, 'FORBIDDEN', 'Manager access required on this project');
    }
    const input = screenshotJsonSchema.parse(req.body);
    const cleaned = input.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length > MAX_SCREENSHOT_BYTES) {
      throw new HttpError(400, 'TOO_LARGE', `Image exceeds ${MAX_SCREENSHOT_BYTES / 1024 / 1024} MB limit.`);
    }
    const type = detectImageType(buffer);
    if (!type) throw new HttpError(400, 'BAD_IMAGE', 'Only PNG, JPEG, WebP, or GIF images are supported.');

    const brief = await prisma.projectBrief.findUnique({
      where: { projectId: req.params.id },
      include: { screenshots: true },
    });
    if (!brief) throw new HttpError(409, 'BRIEF_REQUIRED', 'Create a project brief first.');
    if (brief.screenshots.length >= MAX_SCREENSHOTS) {
      throw new HttpError(400, 'TOO_MANY_FILES', `Maximum ${MAX_SCREENSHOTS} screenshots per brief.`);
    }

    const dir = screenshotDir(req.params.id);
    await fs.mkdir(dir, { recursive: true });
    const storedName = `${randomUUID()}.${type.ext}`;
    await fs.writeFile(path.join(dir, storedName), buffer);

    const shot = await prisma.briefScreenshot.create({
      data: {
        briefId: brief.id,
        filename: path.basename(input.filename).slice(0, 120) || 'reference',
        storedName,
        mimeType: type.mime,
        size: buffer.length,
        caption: input.caption ?? null,
      },
    });
    res.status(201).json({ data: { id: shot.id, filename: shot.filename, caption: shot.caption } });
  }),
);

/** Import an externally generated plan JSON into PlanReview (draft by default). */
router.post(
  '/projects/:id/plans/import',
  authenticateFlexible(['plans:import']),
  bridgeLimiter,
  route(async (req, res) => {
    const role = await resolveProjectRole(req.user!.id, req.params.id);
    if (role !== 'owner' && role !== 'manager') {
      throw new HttpError(403, 'FORBIDDEN', 'Manager access required on this project');
    }
    const body = importPlanSchema.parse(req.body);
    const result = await PlannerService.importExternalPlan(req.params.id, req.user!.id, body.plan, {
      source: 'remote_ai',
      sourceLabel: body.sourceLabel || (req.user!.tokenPrefix ? `Remote AI (${req.user!.tokenPrefix})` : 'Remote AI'),
      assignments: body.assignments,
      apiTokenId: req.user!.tokenId,
      tokenPrefix: req.user!.tokenPrefix,
    });
    res.status(201).json({ data: result });
  }),
);

/**
 * Create daily tasks across IT projects. Nobody is assigned here: each task keeps a suggested
 * person until the MD or project manager approves it in Daily Dispatch.
 */
router.post(
  '/daily/assign',
  authenticateFlexible(['daily:assign']),
  bridgeLimiter,
  route(async (req, res) => {
    const ctx = await getOrgContext(req.user!.id);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins or project managers can assign daily work');
    const body = dailyAssignSchema.parse(req.body);
    const date = normalizeDate(body.date, ctx.timezone);

    // Extra scope gate if caller asks to immediately publish via API token
    if (body.publish && req.user!.authType === 'api_token' && !req.user!.tokenScopes?.includes('daily:publish')) {
      throw new HttpError(403, 'INSUFFICIENT_SCOPE', 'Publishing requires the "daily:publish" token scope.');
    }

    // Verify all target projects exist and are manageable by caller
    const uniqueProjectIds = [...new Set(body.tasks.map((t) => t.projectId))];
    for (const pid of uniqueProjectIds) {
      const role = await resolveProjectRole(req.user!.id, pid);
      if (role !== 'owner' && role !== 'manager') {
        throw new HttpError(403, 'FORBIDDEN', `Manager permission required on project ${pid}`);
      }
    }

    // Check every named assignee before creating anything, so a bad one leaves no half-made batch
    for (const t of body.tasks) {
      if (t.assigneeId) await assertAssignable(t.projectId, t.assigneeId);
    }

    const created: Array<{ id: string; projectId: string; title: string; suggestedAssigneeId: string | null }> = [];
    for (const { assigneeId, ...task } of body.tasks) {
      const { id, projectId, title, suggestedAssigneeId } = await IssueService.createIssue(task.projectId, req.user!.id, {
        ...task, scheduledDate: date, assignmentSource: 'remote_ai', suggestedAssigneeId: assigneeId,
      });
      created.push({ id, projectId, title, suggestedAssigneeId });
    }

    let warnings: string[] = [];
    const open = created.filter((i) => !i.suggestedAssigneeId);
    if (body.autoAssign && open.length > 0) {
      const preview = await DailyService.previewAutoAssign(req.user!.id, { date, issueIds: open.map((i) => i.id) });
      warnings = preview.warnings;
      for (const issue of open) {
        issue.suggestedAssigneeId = preview.assignments.find((a) => a.issueId === issue.id)?.userId ?? null;
        if (issue.suggestedAssigneeId) {
          await prisma.issue.update({ where: { id: issue.id }, data: { suggestedAssigneeId: issue.suggestedAssigneeId } });
        }
      }
    }

    let published = false;
    if (body.publish) {
      await DailyService.publishDay(req.user!.id, date);
      published = true;
    } else {
      io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { date });
    }

    res.status(201).json({
      data: {
        date,
        createdCount: created.length,
        published,
        issues: created,
        assigned: false,
        approveUrl: `${config.appUrl}/daily-dispatch`,
        warnings,
      },
    });
  }),
);

/** Daily status summary for remote AI check-ins. */
router.get(
  '/daily/status',
  authenticateFlexible(['context:read']),
  bridgeLimiter,
  route(async (req, res) => {
    const data = await DailyService.getDispatchBoard(
      req.user!.id,
      req.query.date ? String(req.query.date) : undefined,
      req.query.projectId ? String(req.query.projectId) : undefined,
    );
    res.json({
      data: {
        date: data.date,
        planStatus: data.plan.status,
        summary: data.summary,
        blockers: data.blockers.map((b) => ({
          id: b.id,
          projectKey: b.project.key,
          title: b.title,
          assignee: b.assignee?.name ?? 'Unassigned',
          reason: b.blockedReason,
        })),
        team: data.lanes.map((l) => ({
          name: l.name,
          status: l.status,
          assignedHours: l.assignedHours,
          availableHours: l.availableHours,
          overloaded: l.overloaded,
          taskCount: l.tasks.length,
          doneCount: l.tasks.filter((t) => t.status.category === 'done').length,
        })),
      },
    });
  }),
);

/* ── Everyone's own work: the board through their AI, with exactly their own permissions ── */

const taskRead = [authenticateFlexible(['tasks:read']), bridgeLimiter];
const taskWrite = [authenticateFlexible(['tasks:write']), bridgeLimiter];

/** Lets :id be a task number people use, such as FDA-12, as well as an id. */
async function taskByNumber(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const [, key, number] = /^([A-Za-z0-9]+)-(\d{1,9})$/.exec(req.params.id) ?? [];
    if (key) {
      const issue = await prisma.issue.findFirst({
        where: { issueNumber: Number(number), project: { key: { in: [key, key.toUpperCase()] }, ...visibleProjects(req.user!.id) } },
        select: { id: true },
      });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: `There is no task ${req.params.id} in your projects` } });
      req.params.id = issue.id;
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** Checks the body and passes on only the fields named here, so an AI can't assign or re-plan work this way. */
const onlyBody = (schema: z.AnyZodObject) => (req: AuthRequest, _res: Response, next: NextFunction) => {
  const parsed = schema.strict().safeParse(req.body ?? {});
  if (!parsed.success) return next(parsed.error);
  req.body = parsed.data;
  next();
};

router.get('/tasks', ...taskRead, route(async (req, res) => {
  const q = z.object({
    project: z.string().max(60).optional(), mine: z.enum(['true', 'false']).optional(), done: z.enum(['true', 'false']).optional(),
  }).parse(req.query);
  const visible = visibleProjects(req.user!.id);
  const projects = await prisma.project.findMany({
    where: { AND: [visible, { status: { not: 'archived' } }, q.project ? { OR: [{ id: q.project }, { key: { in: [q.project, q.project.toUpperCase()] } }] } : {}] },
    select: { id: true, key: true, name: true, statuses: { select: { name: true, category: true }, orderBy: { position: 'asc' } } },
    orderBy: { name: 'asc' },
  });
  if (q.project && !projects.length) throw new HttpError(404, 'NOT_FOUND', `You have no project ${q.project}`);
  const where = {
    projectId: { in: projects.map((p) => p.id) },
    ...(q.mine === 'true' ? { assigneeId: req.user!.id } : {}),
    ...(q.done === 'true' ? {} : { status: { category: { not: 'done' } } }),
  };
  const LIMIT = 200;
  const [tasks, total] = await Promise.all([
    prisma.issue.findMany({
      where, take: LIMIT, orderBy: [{ projectId: 'asc' }, { issueNumber: 'asc' }],
      select: {
        issueNumber: true, title: true, type: true, priority: true, dueDate: true, scheduledDate: true, blockedReason: true, backendReadyAt: true,
        status: { select: { name: true } }, assignee: { select: { id: true, name: true } }, project: { select: { key: true } },
      },
    }),
    prisma.issue.count({ where }),
  ]);
  res.json({
    data: {
      projects,
      tasks: tasks.map(({ issueNumber, project, status, assignee, ...t }) => ({
        task: `${project.key}-${issueNumber}`, ...t, status: status.name, assignee: assignee?.name ?? null, mine: assignee?.id === req.user!.id,
      })),
      total,
      ...(total > LIMIT ? { note: `Only the first ${LIMIT} are listed. Ask for one project, or only your own tasks.` } : {}),
    },
  });
}));

router.get('/tasks/:id', ...taskRead, taskByNumber, issueAccess('viewer'), IssuesController.get);
router.get('/tasks/:id/test-cases', ...taskRead, taskByNumber, issueAccess('viewer'), route(async (req, res) => {
  const rows = await prisma.testCase.findMany({
    where: { issueId: req.params.id }, orderBy: { createdAt: 'asc' },
    select: { id: true, title: true, preconditions: true, steps: true, expectedResult: true, status: true },
  });
  res.json({ data: rows.map((t) => ({ ...t, steps: JSON.parse(t.steps || '[]') })) });
}));

router.put('/tasks/:id', ...taskWrite, taskByNumber, issueAccess('member', true),
  onlyBody(z.object({ acceptanceCriteria: taskDetailFields.acceptanceCriteria, endpoints: taskDetailFields.endpoints })), IssuesController.update);
router.post('/tasks/:id/status', ...taskWrite, taskByNumber, issueAccess('member', true), onlyBody(z.object({ status: z.string().trim().min(1).max(60) })),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const statuses = await prisma.issueStatus.findMany({
        where: { project: { issues: { some: { id: req.params.id } } } }, orderBy: { position: 'asc' },
      });
      const wanted = String(req.body.status).toLowerCase();
      const status = statuses.find((s) => s.name.toLowerCase() === wanted)
        ?? (['done', 'close', 'closed', 'complete', 'completed'].includes(wanted) ? statuses.find((s) => s.category === 'done') : undefined);
      if (!status) {
        return res.status(400).json({ error: { code: 'BAD_REQUEST', message: `Unknown status. This project has: ${statuses.map((s) => s.name).join(', ')}` } });
      }
      req.body = { statusId: status.id };
      await IssuesController.updateStatus(req, res);
    } catch (err) {
      next(err);
    }
  });
router.post('/tasks/:id/comments', ...taskWrite, taskByNumber, issueAccess('member'), onlyBody(z.object({ content: z.string().trim().min(1).max(5000) })), IssuesController.addComment);
router.post('/tasks/:id/timelogs', ...taskWrite, taskByNumber, issueAccess('member'),
  onlyBody(z.object({ hours: z.number().positive().max(24), description: z.string().max(500).optional() })), IssuesController.logTime);
router.post('/tasks/:id/block', ...taskWrite, taskByNumber, issueAccess('member', true), DailyController.blockIssue);
router.post('/tasks/:id/backend-ready', ...taskWrite, taskByNumber, issueAccess('member', true), onlyBody(z.object({ ready: z.boolean().optional() })), IssuesController.setBackendReady);
router.post('/test-cases/:id/executions', ...taskWrite, testCaseAccess('member'), TestCasesController.execute);

export default router;
