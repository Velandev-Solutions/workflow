import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { route, HttpError } from '../utils/http';
import { parseGithubUrl } from '../planner/github';
import { PlannerService, screenshotDir, PlanEnvelope } from '../services/PlannerService';
import { parseReferenceUiUrls } from '../planner/schema';

export const MAX_SCREENSHOTS = 8;
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // the API's per-image limit

const referenceUiUrlSchema = z.object({
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), {
    message: 'Reference UI URL must start with http:// or https://',
  }),
  notes: z.string().trim().max(300).optional(),
});

export const briefSchema = z.object({
  repoUrl: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || parseGithubUrl(v) !== null, {
      message: 'Repository URL must be a github.com repository, e.g. https://github.com/owner/repo',
    }),
  prompt: z.string().trim().min(10, 'Describe what needs to be built (at least 10 characters)').max(8000),
  workDescription: z.string().trim().max(8000).nullish().transform((v) => v || null),
  functionality: z.string().trim().max(8000).nullish().transform((v) => v || null),
  referenceUiUrls: z.array(referenceUiUrlSchema).max(12).optional().default([]),
  planningMode: z.enum(['sprint', 'daily', 'both']).optional().default('both'),
  sprintLengthDays: z.number().int().min(1).max(42).default(14),
  maxSprints: z.number().int().min(1).max(12).default(4),
});

export const applySchema = z.object({
  assignments: z.record(z.string().nullable()).optional(),
  excludedRefs: z.array(z.string()).max(200).optional(),
  startDate: z.string().optional(),
  scheduleDaily: z.boolean().optional(),
});

const importPlanSchema = z.object({
  plan: z.unknown(),
  sourceLabel: z.string().trim().max(80).optional(),
});

const captionSchema = z.object({ caption: z.string().trim().max(300).nullish().transform((v) => v || null) });

/** Identify the real image type from its bytes — never trust the client's Content-Type. */
export function detectImageType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 0, 4) === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
  return null;
}

/** Checks every image before writing any, then stores them under random names. */
export async function storeImages(dir: string, files: Express.Multer.File[]) {
  if (files.length === 0) throw new HttpError(400, 'NO_FILES', 'No images were uploaded.');
  const checked = files.map((file) => {
    const type = detectImageType(file.buffer);
    if (!type) throw new HttpError(400, 'BAD_IMAGE', `"${file.originalname}" is not a PNG, JPEG, WebP or GIF image.`);
    return { file, type };
  });
  await fs.mkdir(dir, { recursive: true });
  const stored = [];
  for (const { file, type } of checked) {
    const storedName = `${randomUUID()}.${type.ext}`;
    await fs.writeFile(path.join(dir, storedName), file.buffer);
    // display name only: strip any path and cap the length
    stored.push({ storedName, filename: path.basename(file.originalname).slice(0, 120) || 'screenshot', mimeType: type.mime, size: file.size });
  }
  return stored;
}

export function sendImage(res: Response, file: string, mimeType: string) {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(path.resolve(file), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'File missing' } });
  });
}

const shotView = (s: { id: string; filename: string; caption: string | null; mimeType: string; size: number }) => ({
  id: s.id, filename: s.filename, caption: s.caption, mimeType: s.mimeType, size: s.size,
});

export class PlannerController {
  static getBrief = route(async (req, res) => {
    const brief = await prisma.projectBrief.findUnique({
      where: { projectId: req.params.id },
      include: { screenshots: { orderBy: { createdAt: 'asc' } } },
    });
    res.json({
      data: {
        brief: brief && {
          id: brief.id,
          repoUrl: brief.repoUrl,
          prompt: brief.prompt,
          workDescription: brief.workDescription,
          functionality: brief.functionality,
          referenceUiUrls: parseReferenceUiUrls(brief.referenceUiUrls),
          planningMode: brief.planningMode,
          sprintLengthDays: brief.sprintLengthDays,
          maxSprints: brief.maxSprints,
          updatedAt: brief.updatedAt,
        },
        screenshots: brief ? brief.screenshots.map(shotView) : [],
        aiConfigured: PlannerService.isConfigured(),
        limits: { maxScreenshots: MAX_SCREENSHOTS, maxScreenshotMB: MAX_SCREENSHOT_BYTES / 1024 / 1024 },
      },
    });
  });

  static saveBrief = route(async (req, res) => {
    const input = briefSchema.parse(req.body);
    const data = {
      repoUrl: input.repoUrl,
      prompt: input.prompt,
      workDescription: input.workDescription,
      functionality: input.functionality,
      referenceUiUrls: JSON.stringify(input.referenceUiUrls),
      planningMode: input.planningMode,
      sprintLengthDays: input.sprintLengthDays,
      maxSprints: input.maxSprints,
    };
    const brief = await prisma.projectBrief.upsert({
      where: { projectId: req.params.id },
      create: { projectId: req.params.id, createdBy: req.user!.id, ...data },
      update: data,
    });
    res.json({ data: { ...brief, referenceUiUrls: parseReferenceUiUrls(brief.referenceUiUrls) } });
  });

  static promptPack = route(async (req, res) => {
    const pack = await PlannerService.buildPromptPack(req.params.id);
    res.json({ data: pack });
  });

  static importPlan = route(async (req, res) => {
    const body = importPlanSchema.parse(req.body ?? {});
    const result = await PlannerService.importExternalPlan(req.params.id, req.user!.id, body.plan, {
      source: 'json_import',
      sourceLabel: body.sourceLabel || 'External AI JSON',
    });
    res.status(201).json({ data: result });
  });

  static uploadScreenshots = route(async (req, res) => {
    const projectId = req.params.id;
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'NO_FILES', 'No images were uploaded.');

    const brief = await prisma.projectBrief.findUnique({ where: { projectId }, include: { screenshots: true } });
    if (!brief) throw new HttpError(409, 'BRIEF_REQUIRED', 'Save the brief before adding screenshots.');
    if (brief.screenshots.length + files.length > MAX_SCREENSHOTS) {
      throw new HttpError(400, 'TOO_MANY_FILES', `A brief can have at most ${MAX_SCREENSHOTS} screenshots.`);
    }

    const created = [];
    for (const image of await storeImages(screenshotDir(projectId), files)) {
      created.push(await prisma.briefScreenshot.create({ data: { briefId: brief.id, ...image } }));
    }
    res.status(201).json({ data: created.map(shotView) });
  });

  private static async findScreenshot(projectId: string, id: string) {
    const shot = await prisma.briefScreenshot.findFirst({ where: { id, brief: { projectId } } });
    if (!shot) throw new HttpError(404, 'NOT_FOUND', 'Screenshot not found');
    return shot;
  }

  static updateScreenshot = route(async (req, res) => {
    const { caption } = captionSchema.parse(req.body);
    await PlannerController.findScreenshot(req.params.id, req.params.sid);
    const shot = await prisma.briefScreenshot.update({ where: { id: req.params.sid }, data: { caption } });
    res.json({ data: shotView(shot) });
  });

  static getScreenshotFile = route(async (req, res) => {
    const shot = await PlannerController.findScreenshot(req.params.id, req.params.sid);
    sendImage(res, path.join(screenshotDir(req.params.id), shot.storedName), shot.mimeType);
  });

  static deleteScreenshot = route(async (req, res) => {
    const shot = await PlannerController.findScreenshot(req.params.id, req.params.sid);
    await prisma.briefScreenshot.delete({ where: { id: shot.id } });
    await fs.unlink(path.join(screenshotDir(req.params.id), shot.storedName)).catch(() => {});
    res.json({ data: { success: true } });
  });

  static generate = route(async (req, res) => {
    const run = await PlannerService.startGeneration(req.params.id, req.user!.id);
    res.status(202).json({ data: { id: run.id, status: run.status } });
  });

  static listRuns = route(async (req, res) => {
    await PlannerService.failStaleRuns(req.params.id);
    const runs = await prisma.planRun.findMany({
      where: { projectId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true, status: true, model: true, source: true, sourceLabel: true, error: true, createdAt: true, appliedAt: true,
        inputTokens: true, outputTokens: true, creator: { select: { id: true, name: true } },
      },
    });
    res.json({ data: runs });
  });

  static getRun = route(async (req, res) => {
    await PlannerService.failStaleRuns(req.params.id);
    const run = await prisma.planRun.findFirst({
      where: { id: req.params.runId, projectId: req.params.id },
      include: { creator: { select: { id: true, name: true } } },
    });
    if (!run) throw new HttpError(404, 'NOT_FOUND', 'Plan not found');
    const envelope: PlanEnvelope | null = run.plan ? JSON.parse(run.plan) : null;
    res.json({
      data: {
        id: run.id, status: run.status, model: run.model, source: run.source, sourceLabel: run.sourceLabel,
        error: run.error, createdAt: run.createdAt,
        appliedAt: run.appliedAt, creator: run.creator,
        usage: { inputTokens: run.inputTokens, outputTokens: run.outputTokens },
        warnings: JSON.parse(run.warnings || '[]'),
        repo: run.repoSummary ? JSON.parse(run.repoSummary) : null,
        plan: envelope?.plan ?? null,
        assignments: envelope?.assignments ?? {},
      },
    });
  });

  static apply = route(async (req, res) => {
    const body = applySchema.parse(req.body ?? {});
    const result = await PlannerService.applyRun(req.params.id, req.params.runId, req.user!.id, body);
    res.json({ data: { ...result, perAssignee: undefined } });
  });

  static discard = route(async (req, res) => {
    const r = await prisma.planRun.updateMany({
      where: { id: req.params.runId, projectId: req.params.id, status: { in: ['ready', 'failed'] } },
      data: { status: 'discarded' },
    });
    if (r.count !== 1) throw new HttpError(409, 'NOT_DISCARDABLE', 'Only ready or failed plans can be discarded.');
    res.json({ data: { success: true } });
  });
}
