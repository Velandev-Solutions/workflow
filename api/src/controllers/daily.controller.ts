import { z } from 'zod';
import { prisma } from '../server';
import { route, HttpError } from '../utils/http';
import { DailyService, getOrgContext } from '../services/DailyService';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const standupSchema = z.object({
  date: dateKey.optional(),
  doneNote: z.string().max(2000).nullish(),
  nextNote: z.string().max(2000).nullish(),
  blockerNote: z.string().max(2000).nullish(),
});

const blockSchema = z.object({
  reason: z.string().max(500).nullish(),
});

const availabilitySchema = z.object({
  userId: z.string().uuid().optional(),
  date: dateKey,
  status: z.enum(['available', 'wfh', 'half_day', 'leave']),
  availableHours: z.number().min(0).max(24).optional(),
  note: z.string().max(300).nullish(),
});

const orgProfileSchema = z.object({
  department: z.string().max(80).nullish(),
  jobTitle: z.string().max(80).nullish(),
  skills: z.array(z.string()).max(16).optional(),
  dailyCapacityHours: z.number().min(0).max(24).optional(),
});

const autoAssignSchema = z.object({
  date: dateKey.optional(),
  issueIds: z.array(z.string().uuid()).max(200).optional(),
  projectId: z.string().uuid().optional(),
  allowOverflow: z.boolean().optional(),
});

const rebalanceSchema = z.object({
  absentUserId: z.string().uuid(),
  date: dateKey.optional(),
  projectId: z.string().uuid().optional(),
});

const applySchema = z.object({
  date: dateKey.optional(),
  changes: z
    .array(
      z.object({
        issueId: z.string().uuid(),
        assigneeId: z.string().uuid().nullable(),
        scheduledDate: dateKey.nullable().optional(),
        source: z.enum(['manual', 'auto', 'builtin_ai', 'remote_ai', 'recurring']).optional(),
      }),
    )
    .min(1)
    .max(200),
});

const carryOverSchema = z.object({
  date: dateKey.optional(),
  targetDate: dateKey.optional(),
});

const templateSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(4000).nullish(),
  type: z.enum(['task', 'bug', 'story']).optional(),
  priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
  requiredSkill: z.string().max(40).nullish(),
  estimatedHours: z.number().min(0.25).max(24).optional(),
  recurrence: z.string().trim().min(3).max(60),
  defaultUserId: z.string().uuid().nullish(),
  isActive: z.boolean().optional(),
});

export class DailyController {
  static myDay = route(async (req, res) => {
    const data = await DailyService.getMyDay(req.user!.id, req.query.date ? String(req.query.date) : undefined);
    res.json({ data });
  });

  static saveStandup = route(async (req, res) => {
    const body = standupSchema.parse(req.body ?? {});
    const data = await DailyService.saveStandup(req.user!.id, body);
    res.json({ data });
  });

  static blockIssue = route(async (req, res) => {
    const body = blockSchema.parse(req.body ?? {});
    const data = await DailyService.setBlocked(req.user!.id, req.params.id, body.reason ?? null);
    res.json({ data });
  });

  static availability = route(async (req, res) => {
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const data = await DailyService.getAvailabilityGrid(req.user!.id, from, to);
    res.json({ data });
  });

  static setAvailability = route(async (req, res) => {
    const body = availabilitySchema.parse(req.body);
    const data = await DailyService.upsertAvailability(req.user!.id, body);
    res.json({ data });
  });

  static updateMemberProfile = route(async (req, res) => {
    const body = orgProfileSchema.parse(req.body);
    const data = await DailyService.updateMemberOrgProfile(req.user!.id, req.params.userId, body);
    res.json({ data });
  });

  static dispatch = route(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : undefined;
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const data = await DailyService.getDispatchBoard(req.user!.id, date, projectId);
    res.json({ data });
  });

  static autoAssign = route(async (req, res) => {
    const body = autoAssignSchema.parse(req.body ?? {});
    const data = await DailyService.previewAutoAssign(req.user!.id, body);
    res.json({ data });
  });

  static rebalanceAbsent = route(async (req, res) => {
    const body = rebalanceSchema.parse(req.body);
    const data = await DailyService.previewRebalanceAbsent(req.user!.id, body);
    res.json({ data });
  });

  static apply = route(async (req, res) => {
    const body = applySchema.parse(req.body);
    const data = await DailyService.applyAssignments(req.user!.id, body);
    res.json({ data });
  });

  static publish = route(async (req, res) => {
    const date = req.body?.date ? String(req.body.date) : undefined;
    const data = await DailyService.publishDay(req.user!.id, date);
    res.json({ data });
  });

  static carryOver = route(async (req, res) => {
    const body = carryOverSchema.parse(req.body ?? {});
    const data = await DailyService.carryOverUnfinished(req.user!.id, body.date, body.targetDate);
    res.json({ data });
  });

  static listTemplates = route(async (req, res) => {
    const data = await DailyService.listTemplates(req.user!.id);
    res.json({ data });
  });

  static createTemplate = route(async (req, res) => {
    const body = templateSchema.parse(req.body);
    const data = await DailyService.createTemplate(req.user!.id, body);
    res.status(201).json({ data });
  });

  static deleteTemplate = route(async (req, res) => {
    const ctx = await getOrgContext(req.user!.id);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Managers and admins only');
    const existing = await prisma.recurringTaskTemplate.findFirst({
      where: { id: req.params.id, orgId: ctx.orgId },
    });
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Template not found');
    if (!ctx.isOrgAdmin && !ctx.managedProjectIds.includes(existing.projectId)) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not manage this project');
    }
    await prisma.recurringTaskTemplate.delete({ where: { id: existing.id } });
    res.json({ data: { success: true } });
  });

  static generateTemplates = route(async (req, res) => {
    const date = req.body?.date ? String(req.body.date) : undefined;
    const data = await DailyService.generateRecurringForDate(req.user!.id, date);
    res.json({ data });
  });

  static reports = route(async (req, res) => {
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const data = await DailyService.getDailyReport(req.user!.id, from, to);
    res.json({ data });
  });
}
