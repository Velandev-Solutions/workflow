import { prisma, io } from '../server';
import { HttpError } from '../utils/http';
import { resolveProjectRole, hasMinRole } from '../middleware/projectAccess';
import { NotificationService } from './NotificationService';
import { parseSkills } from '../planner/schema';
import {
  assignDailyWork,
  rebalanceAbsentTasks,
  AvailabilityStatus,
  DailyAssignee,
  DailyAssignable,
} from '../planner/dailyAssign';
import { DEFAULT_TZ, isValidDateKey, listDates, matchesRecurrence, nextWorkDay, todayInTz } from '../utils/date';

const ASSIGNABLE_ROLES = new Set(['owner', 'manager', 'member']);
const VALID_AVAIL = new Set<AvailabilityStatus>(['available', 'wfh', 'half_day', 'leave']);

export interface OrgContext {
  orgId: string;
  orgRole: string;
  isOrgAdmin: boolean;
  managedProjectIds: string[]; // empty if org admin (meaning all org projects)
  canDispatch: boolean;
  timezone: string;
}

export function normalizeDate(input: unknown, tz = DEFAULT_TZ): string {
  if (typeof input === 'string' && isValidDateKey(input)) return input;
  return todayInTz(tz);
}

export async function getOrgContext(userId: string): Promise<OrgContext> {
  const [user, orgMember, managed] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    prisma.orgMember.findFirst({ where: { userId }, select: { orgId: true, role: true } }),
    prisma.projectMember.findMany({
      where: { userId, role: { in: ['owner', 'manager'] } },
      select: { projectId: true },
    }),
  ]);
  if (!orgMember) throw new HttpError(403, 'FORBIDDEN', 'User is not a member of an organization');
  const isOrgAdmin = orgMember.role === 'owner' || orgMember.role === 'admin';
  const managedProjectIds = managed.map((m) => m.projectId);
  return {
    orgId: orgMember.orgId,
    orgRole: orgMember.role,
    isOrgAdmin,
    managedProjectIds,
    canDispatch: isOrgAdmin || managedProjectIds.length > 0,
    timezone: user?.timezone || DEFAULT_TZ,
  };
}

/** Only non-viewer members of a project can be given its work. */
export async function isAssignable(projectId: string, userId: string): Promise<boolean> {
  const pm = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { role: true },
  });
  return !!pm && ASSIGNABLE_ROLES.has(pm.role);
}

export async function assertAssignable(projectId: string, userId: string): Promise<void> {
  if (!(await isAssignable(projectId, userId))) {
    throw new HttpError(400, 'INVALID_ASSIGNEE', 'Assignee is not an assignable member of the issue project');
  }
}

function projectScopeWhere(ctx: OrgContext, explicitProjectId?: string) {
  if (explicitProjectId) {
    if (!ctx.isOrgAdmin && !ctx.managedProjectIds.includes(explicitProjectId)) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not manage this project');
    }
    return { orgId: ctx.orgId, id: explicitProjectId, status: { not: 'archived' } };
  }
  if (ctx.isOrgAdmin) return { orgId: ctx.orgId, status: { not: 'archived' } };
  return { orgId: ctx.orgId, id: { in: ctx.managedProjectIds }, status: { not: 'archived' } };
}

function mergedSkills(orgSkillsRaw: string | null | undefined, projectSkillsList: string[]): string[] {
  const org = parseSkills(orgSkillsRaw);
  const all = new Set([...org, ...projectSkillsList]);
  return [...all];
}

function defaultHoursForStatus(status: AvailabilityStatus, capacityHours: number): number {
  if (status === 'leave') return 0;
  if (status === 'half_day') return Math.max(0, Math.round((capacityHours / 2) * 10) / 10);
  return Math.max(0, capacityHours);
}

export class DailyService {
  static async getMyDay(userId: string, rawDate?: string) {
    const ctx = await getOrgContext(userId);
    const date = normalizeDate(rawDate, ctx.timezone);

    const [orgMember, availability, todayIssues, carryOverIssues, standup, timeLogs, plan] = await Promise.all([
      prisma.orgMember.findUnique({
        where: { orgId_userId: { orgId: ctx.orgId, userId } },
        select: { department: true, jobTitle: true, skills: true, dailyCapacityHours: true },
      }),
      prisma.memberAvailability.findUnique({
        where: { orgId_userId_date: { orgId: ctx.orgId, userId, date } },
      }),
      prisma.issue.findMany({
        where: { assigneeId: userId, scheduledDate: date, project: { orgId: ctx.orgId, status: { not: 'archived' } } },
        include: {
          status: true,
          project: { select: { id: true, name: true, key: true, color: true } },
          sprint: { select: { id: true, name: true } },
        },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.issue.findMany({
        where: {
          assigneeId: userId,
          scheduledDate: { lt: date, not: null },
          status: { category: { not: 'done' } },
          project: { orgId: ctx.orgId, status: { not: 'archived' } },
        },
        include: {
          status: true,
          project: { select: { id: true, name: true, key: true, color: true } },
        },
        orderBy: [{ scheduledDate: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.dailyStandupLog.findUnique({
        where: { orgId_userId_date: { orgId: ctx.orgId, userId, date } },
      }),
      prisma.timeLog.findMany({
        where: {
          userId,
          loggedDate: {
            gte: new Date(`${date}T00:00:00.000Z`),
            lte: new Date(`${date}T23:59:59.999Z`),
          },
        },
        select: { issueId: true, hours: true },
      }),
      prisma.dailyPlan.findUnique({
        where: { orgId_date: { orgId: ctx.orgId, date } },
        select: { status: true, publishedAt: true },
      }),
    ]);

    const capacity = orgMember?.dailyCapacityHours ?? 8;
    const availStatus = (availability?.status ?? 'available') as AvailabilityStatus;
    const availableHours = availability?.availableHours ?? defaultHoursForStatus(availStatus, capacity);
    const assignedHours = Math.round(todayIssues.reduce((s, i) => s + (i.estimatedHours ?? 1), 0) * 10) / 10;
    const loggedHoursToday = Math.round(timeLogs.reduce((s, t) => s + t.hours, 0) * 10) / 10;

    return {
      date,
      planStatus: plan?.status ?? 'draft',
      availability: {
        status: availStatus,
        availableHours,
        note: availability?.note ?? null,
      },
      profile: {
        department: orgMember?.department ?? null,
        jobTitle: orgMember?.jobTitle ?? null,
        skills: parseSkills(orgMember?.skills),
        dailyCapacityHours: capacity,
      },
      metrics: {
        availableHours,
        assignedHours,
        loggedHoursToday,
        totalCount: todayIssues.length,
        doneCount: todayIssues.filter((i) => i.status.category === 'done').length,
        inProgressCount: todayIssues.filter((i) => i.status.category === 'in_progress').length,
        blockedCount: todayIssues.filter((i) => !!i.blockedReason).length,
      },
      tasks: todayIssues,
      carryOverTasks: carryOverIssues,
      standup: standup ?? null,
    };
  }

  static async saveStandup(
    userId: string,
    input: { date?: string; doneNote?: string | null; nextNote?: string | null; blockerNote?: string | null },
  ) {
    const ctx = await getOrgContext(userId);
    const date = normalizeDate(input.date, ctx.timezone);
    const log = await prisma.dailyStandupLog.upsert({
      where: { orgId_userId_date: { orgId: ctx.orgId, userId, date } },
      create: {
        orgId: ctx.orgId,
        userId,
        date,
        doneNote: input.doneNote ?? null,
        nextNote: input.nextNote ?? null,
        blockerNote: input.blockerNote ?? null,
      },
      update: {
        doneNote: input.doneNote ?? null,
        nextNote: input.nextNote ?? null,
        blockerNote: input.blockerNote ?? null,
      },
    });
    io.to(`dispatch_${ctx.orgId}`).emit('daily:standup_updated', { date, userId });
    return log;
  }

  static async setBlocked(userId: string, issueId: string, reason: string | null) {
    const ctx = await getOrgContext(userId);
    const issue = await prisma.issue.findUnique({
      where: { id: issueId },
      include: { project: { select: { id: true, orgId: true, key: true, name: true } } },
    });
    if (!issue || issue.project.orgId !== ctx.orgId) {
      throw new HttpError(404, 'NOT_FOUND', 'Issue not found');
    }
    // Your own task, or a project you run
    if (issue.assigneeId !== userId && !hasMinRole(await resolveProjectRole(userId, issue.projectId), 'manager')) {
      throw new HttpError(403, 'FORBIDDEN', 'You can only change your own tasks');
    }

    const updated = await prisma.issue.update({
      where: { id: issueId },
      data: { blockedReason: reason?.trim() || null },
      include: {
        status: true,
        project: { select: { id: true, name: true, key: true, color: true } },
        assignee: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    await prisma.issueHistory.create({
      data: {
        issueId,
        userId,
        action: reason?.trim() ? 'blocked' : 'unblocked',
        newValue: reason?.trim() || null,
      },
    });

    if (reason?.trim()) {
      const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      // Notify project managers & org admins
      const [projLeads, orgAdmins] = await Promise.all([
        prisma.projectMember.findMany({
          where: { projectId: issue.projectId, role: { in: ['owner', 'manager'] } },
          select: { userId: true },
        }),
        prisma.orgMember.findMany({
          where: { orgId: ctx.orgId, role: { in: ['owner', 'admin'] } },
          select: { userId: true },
        }),
      ]);
      const targets = new Set([...projLeads.map((p) => p.userId), ...orgAdmins.map((a) => a.userId)]);
      targets.delete(userId);
      for (const targetId of targets) {
        const n = await NotificationService.create(
          targetId,
          'issue_blocked',
          `${actor?.name || 'Someone'} flagged a blocker`,
          `${issue.project.key}-${issue.issueNumber} ${issue.title}: ${reason.trim()}`,
          { issueId, projectId: issue.projectId },
        ).catch(() => null);
        if (n) io.to(`user_${targetId}`).emit('notification', n);
      }
      io.to(`dispatch_${ctx.orgId}`).emit('daily:blocked', { issueId, projectId: issue.projectId, reason: reason.trim() });
    } else {
      io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { projectId: issue.projectId, date: issue.scheduledDate });
    }

    return updated;
  }

  static async getAvailabilityGrid(userId: string, fromKey?: string, toKey?: string) {
    const ctx = await getOrgContext(userId);
    const from = normalizeDate(fromKey, ctx.timezone);
    const to = normalizeDate(toKey ?? from, ctx.timezone);
    const dates = listDates(from, to, 31);
    if (dates.length === 0) throw new HttpError(400, 'BAD_RANGE', 'Invalid date range');

    const [members, rows] = await Promise.all([
      prisma.orgMember.findMany({
        where: { orgId: ctx.orgId, user: { isActive: true } },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
        orderBy: { joinedAt: 'asc' },
      }),
      prisma.memberAvailability.findMany({
        where: { orgId: ctx.orgId, date: { in: dates } },
      }),
    ]);

    const byKey = new Map(rows.map((r) => [`${r.userId}|${r.date}`, r]));
    return {
      dates,
      canEditAll: ctx.isOrgAdmin,
      members: members.map((m) => ({
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        avatarUrl: m.user.avatarUrl,
        orgRole: m.role,
        department: m.department,
        jobTitle: m.jobTitle,
        skills: parseSkills(m.skills),
        dailyCapacityHours: m.dailyCapacityHours,
        days: dates.map((d) => {
          const found = byKey.get(`${m.userId}|${d}`);
          return {
            date: d,
            status: (found?.status ?? 'available') as AvailabilityStatus,
            availableHours: found?.availableHours ?? m.dailyCapacityHours,
            note: found?.note ?? null,
          };
        }),
      })),
    };
  }

  static async upsertAvailability(
    actorId: string,
    input: { userId?: string; date: string; status: AvailabilityStatus; availableHours?: number; note?: string | null },
  ) {
    const ctx = await getOrgContext(actorId);
    if (!isValidDateKey(input.date)) throw new HttpError(400, 'BAD_DATE', 'Date must be YYYY-MM-DD');
    if (!VALID_AVAIL.has(input.status)) throw new HttpError(400, 'BAD_STATUS', 'Invalid availability status');

    const targetUserId = input.userId || actorId;
    if (targetUserId !== actorId && !ctx.canDispatch) {
      throw new HttpError(403, 'FORBIDDEN', 'Only admins or managers can update another member’s availability');
    }
    const targetOrg = await prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId: ctx.orgId, userId: targetUserId } },
    });
    if (!targetOrg) throw new HttpError(404, 'NOT_FOUND', 'Team member not found');

    const availableHours =
      input.availableHours !== undefined
        ? Math.max(0, Math.min(24, Number(input.availableHours)))
        : defaultHoursForStatus(input.status, targetOrg.dailyCapacityHours);

    const record = await prisma.memberAvailability.upsert({
      where: { orgId_userId_date: { orgId: ctx.orgId, userId: targetUserId, date: input.date } },
      create: {
        orgId: ctx.orgId,
        userId: targetUserId,
        date: input.date,
        status: input.status,
        availableHours,
        note: input.note ?? null,
        updatedBy: actorId,
      },
      update: {
        status: input.status,
        availableHours,
        note: input.note ?? null,
        updatedBy: actorId,
      },
    });

    io.to(`dispatch_${ctx.orgId}`).emit('daily:availability_updated', {
      userId: targetUserId,
      date: input.date,
      status: record.status,
      availableHours: record.availableHours,
    });
    return record;
  }

  static async updateMemberOrgProfile(
    actorId: string,
    targetUserId: string,
    input: { department?: string | null; jobTitle?: string | null; skills?: string[]; dailyCapacityHours?: number },
  ) {
    const ctx = await getOrgContext(actorId);
    if (!ctx.isOrgAdmin) throw new HttpError(403, 'FORBIDDEN', 'Only org admins can edit org-wide member profiles');
    const existing = await prisma.orgMember.findUnique({
      where: { orgId_userId: { orgId: ctx.orgId, userId: targetUserId } },
    });
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Member not found');

    const updated = await prisma.orgMember.update({
      where: { orgId_userId: { orgId: ctx.orgId, userId: targetUserId } },
      data: {
        ...(input.department !== undefined ? { department: input.department } : {}),
        ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
        ...(input.skills !== undefined ? { skills: JSON.stringify(parseSkills(JSON.stringify(input.skills))) } : {}),
        ...(input.dailyCapacityHours !== undefined
          ? { dailyCapacityHours: Math.max(0, Math.min(24, Number(input.dailyCapacityHours))) }
          : {}),
      },
    });
    return { ...updated, skills: parseSkills(updated.skills) };
  }

  /** Build the assignable member pool for a date across visible projects. */
  static async buildPoolForDate(ctx: OrgContext, date: string, projectId?: string): Promise<{
    projects: Array<{ id: string; name: string; key: string; color: string }>;
    assignees: DailyAssignee[];
    metaByUser: Map<string, { name: string; email: string; avatarUrl: string | null; department: string | null; jobTitle: string | null; note: string | null }>;
  }> {
    const projects = await prisma.project.findMany({
      where: projectScopeWhere(ctx, projectId),
      select: { id: true, name: true, key: true, color: true },
      orderBy: { name: 'asc' },
    });
    const projectIds = projects.map((p) => p.id);

    const [orgMembers, projMembers, avails, assignedToday] = await Promise.all([
      prisma.orgMember.findMany({
        where: { orgId: ctx.orgId, user: { isActive: true } },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
      }),
      prisma.projectMember.findMany({
        where: { projectId: { in: projectIds } },
        select: { userId: true, projectId: true, role: true, skills: true },
      }),
      prisma.memberAvailability.findMany({
        where: { orgId: ctx.orgId, date },
      }),
      prisma.issue.findMany({
        where: {
          projectId: { in: projectIds },
          scheduledDate: date,
          assigneeId: { not: null },
        },
        select: { assigneeId: true, estimatedHours: true },
      }),
    ]);

    const availMap = new Map(avails.map((a) => [a.userId, a]));
    const hoursMap = new Map<string, number>();
    for (const i of assignedToday) {
      if (!i.assigneeId) continue;
      hoursMap.set(i.assigneeId, (hoursMap.get(i.assigneeId) ?? 0) + (i.estimatedHours ?? 1));
    }

    const projByUser = new Map<string, { ids: string[]; skills: string[] }>();
    for (const pm of projMembers) {
      if (!ASSIGNABLE_ROLES.has(pm.role)) continue;
      const cur = projByUser.get(pm.userId) ?? { ids: [], skills: [] };
      cur.ids.push(pm.projectId);
      cur.skills.push(...parseSkills(pm.skills));
      projByUser.set(pm.userId, cur);
    }

    const metaByUser = new Map<string, { name: string; email: string; avatarUrl: string | null; department: string | null; jobTitle: string | null; note: string | null }>();
    const assignees: DailyAssignee[] = [];

    for (const om of orgMembers) {
      const pmInfo = projByUser.get(om.userId);
      if (!pmInfo || pmInfo.ids.length === 0) continue; // only show assignable members of visible projects
      const avail = availMap.get(om.userId);
      const status = (avail?.status ?? 'available') as AvailabilityStatus;
      const availableHours = avail?.availableHours ?? defaultHoursForStatus(status, om.dailyCapacityHours);

      metaByUser.set(om.userId, {
        name: om.user.name,
        email: om.user.email,
        avatarUrl: om.user.avatarUrl,
        department: om.department,
        jobTitle: om.jobTitle,
        note: avail?.note ?? null,
      });

      assignees.push({
        userId: om.userId,
        name: om.user.name,
        projectIds: pmInfo.ids,
        skills: mergedSkills(om.skills, pmInfo.skills),
        status,
        availableHours,
        alreadyAssignedHours: Math.round((hoursMap.get(om.userId) ?? 0) * 10) / 10,
      });
    }

    return { projects, assignees, metaByUser };
  }

  static async getDispatchBoard(userId: string, rawDate?: string, projectId?: string) {
    const ctx = await getOrgContext(userId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can open Daily Dispatch');
    const date = normalizeDate(rawDate, ctx.timezone);

    const { projects, assignees, metaByUser } = await DailyService.buildPoolForDate(ctx, date, projectId);
    const projectIds = projects.map((p) => p.id);

    const [plan, scheduledIssues, backlogIssues, standups] = await Promise.all([
      prisma.dailyPlan.findUnique({ where: { orgId_date: { orgId: ctx.orgId, date } } }),
      prisma.issue.findMany({
        where: { projectId: { in: projectIds }, scheduledDate: date },
        include: {
          status: true,
          project: { select: { id: true, name: true, key: true, color: true } },
          assignee: { select: { id: true, name: true, avatarUrl: true } },
        },
        orderBy: [{ priority: 'asc' }, { issueNumber: 'asc' }],
      }),
      // Open unassigned or carry-over items eligible to pull into today
      prisma.issue.findMany({
        where: {
          projectId: { in: projectIds },
          type: { not: 'epic' },
          NOT: { type: 'story', subtasks: { some: {} } }, // the work is in its UI and backend tasks
          status: { category: { not: 'done' } },
          OR: [
            { scheduledDate: null },
            { scheduledDate: { lt: date } },
          ],
        },
        include: {
          status: true,
          project: { select: { id: true, name: true, key: true, color: true } },
          assignee: { select: { id: true, name: true, avatarUrl: true } },
        },
        orderBy: [{ carryOverCount: 'desc' }, { priority: 'asc' }, { createdAt: 'desc' }],
        take: 120,
      }),
      prisma.dailyStandupLog.findMany({ where: { orgId: ctx.orgId, date } }),
    ]);

    const standupMap = new Map(standups.map((s) => [s.userId, s]));
    const tasksByUser = new Map<string, typeof scheduledIssues>();
    const unassignedToday: typeof scheduledIssues = [];
    for (const issue of scheduledIssues) {
      if (issue.assigneeId) {
        const list = tasksByUser.get(issue.assigneeId) ?? [];
        list.push(issue);
        tasksByUser.set(issue.assigneeId, list);
      } else {
        unassignedToday.push(issue);
      }
    }

    const lanes = assignees.map((a) => {
      const meta = metaByUser.get(a.userId)!;
      const tasks = tasksByUser.get(a.userId) ?? [];
      const assignedHours = Math.round(tasks.reduce((s, t) => s + (t.estimatedHours ?? 1), 0) * 10) / 10;
      return {
        userId: a.userId,
        name: meta.name,
        email: meta.email,
        avatarUrl: meta.avatarUrl,
        department: meta.department,
        jobTitle: meta.jobTitle,
        skills: a.skills,
        projectIds: a.projectIds,
        status: a.status,
        note: meta.note,
        availableHours: a.availableHours,
        assignedHours,
        overloaded: a.status !== 'leave' && assignedHours > a.availableHours,
        tasks,
        standup: standupMap.get(a.userId) ?? null,
      };
    });

    const totalCapacity = Math.round(lanes.reduce((s, l) => s + (l.status === 'leave' ? 0 : l.availableHours), 0) * 10) / 10;
    const totalAssigned = Math.round(lanes.reduce((s, l) => s + l.assignedHours, 0) * 10) / 10;
    const blockers = scheduledIssues.filter((i) => !!i.blockedReason);

    return {
      date,
      plan: plan
        ? {
            id: plan.id,
            status: plan.status,
            warnings: JSON.parse(plan.warnings || '[]'),
            publishedAt: plan.publishedAt,
            closedAt: plan.closedAt,
          }
        : { id: null, status: 'draft', warnings: [], publishedAt: null, closedAt: null },
      summary: {
        totalCapacity,
        totalAssigned,
        presentCount: lanes.filter((l) => l.status !== 'leave').length,
        leaveCount: lanes.filter((l) => l.status === 'leave').length,
        unassignedCount: unassignedToday.length,
        blockerCount: blockers.length,
        doneCount: scheduledIssues.filter((i) => i.status.category === 'done').length,
        scheduledCount: scheduledIssues.length,
      },
      projects,
      unassignedToday,
      backlogPool: backlogIssues,
      lanes,
      blockers,
    };
  }

  static async previewAutoAssign(
    userId: string,
    input: { date?: string; issueIds?: string[]; projectId?: string; allowOverflow?: boolean },
  ) {
    const ctx = await getOrgContext(userId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can auto-assign');
    const date = normalizeDate(input.date, ctx.timezone);
    const { projects, assignees } = await DailyService.buildPoolForDate(ctx, date, input.projectId);
    const projectIds = projects.map((p) => p.id);

    const where =
      input.issueIds && input.issueIds.length > 0
        ? { id: { in: input.issueIds }, projectId: { in: projectIds }, type: { not: 'epic' } }
        : {
            projectId: { in: projectIds },
            scheduledDate: date,
            assigneeId: null,
            type: { not: 'epic' },
            status: { category: { not: 'done' } },
          };

    const issues = await prisma.issue.findMany({ where });
    // Subtract any selected issues that were already assigned to someone on this date
    const subtract = new Map<string, number>();
    for (const i of issues) {
      if (i.scheduledDate === date && i.assigneeId) {
        subtract.set(i.assigneeId, (subtract.get(i.assigneeId) ?? 0) + (i.estimatedHours ?? 1));
      }
    }
    const adjusted = assignees.map((a) => ({
      ...a,
      alreadyAssignedHours: Math.max(0, Math.round((a.alreadyAssignedHours - (subtract.get(a.userId) ?? 0)) * 10) / 10),
    }));

    const assignable: DailyAssignable[] = issues.map((i) => ({
      id: i.id,
      projectId: i.projectId,
      title: i.title,
      requiredSkill: i.requiredSkill,
      estimatedHours: i.estimatedHours ?? 1,
      priority: i.priority,
      carryOverCount: i.carryOverCount,
      dueDate: i.dueDate ? i.dueDate.toISOString().slice(0, 10) : null,
      preferredAssigneeId: i.assigneeId,
    }));

    const result = assignDailyWork(assignable, adjusted, { allowOverflow: input.allowOverflow ?? true });
    return { date, ...result };
  }

  static async previewRebalanceAbsent(userId: string, input: { absentUserId: string; date?: string; projectId?: string }) {
    const ctx = await getOrgContext(userId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can rebalance tasks');
    const date = normalizeDate(input.date, ctx.timezone);
    const { projects, assignees } = await DailyService.buildPoolForDate(ctx, date, input.projectId);
    const projectIds = projects.map((p) => p.id);

    const issues = await prisma.issue.findMany({
      where: {
        projectId: { in: projectIds },
        scheduledDate: date,
        assigneeId: input.absentUserId,
        status: { category: { not: 'done' } },
      },
    });
    const assignable: DailyAssignable[] = issues.map((i) => ({
      id: i.id,
      projectId: i.projectId,
      title: i.title,
      requiredSkill: i.requiredSkill,
      estimatedHours: i.estimatedHours ?? 1,
      priority: i.priority,
      carryOverCount: i.carryOverCount,
      dueDate: i.dueDate ? i.dueDate.toISOString().slice(0, 10) : null,
    }));

    const result = rebalanceAbsentTasks(input.absentUserId, assignable, assignees, { allowOverflow: true });
    return { date, absentUserId: input.absentUserId, taskCount: issues.length, ...result };
  }

  static async applyAssignments(
    actorId: string,
    input: {
      date?: string;
      changes: Array<{ issueId: string; assigneeId: string | null; scheduledDate?: string | null; source?: string }>;
    },
    meta: { source?: string; tokenPrefix?: string } = {},
  ) {
    const ctx = await getOrgContext(actorId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can apply assignments');
    const date = normalizeDate(input.date, ctx.timezone);

    const issueIds = [...new Set(input.changes.map((c) => c.issueId))];
    if (issueIds.length === 0) return { updated: 0 };

    const issues = await prisma.issue.findMany({
      where: { id: { in: issueIds } },
      select: { id: true, projectId: true, project: { select: { orgId: true } } },
    });
    const issueMap = new Map(issues.map((i) => [i.id, i]));

    // Validate RBAC and assignee project membership up front
    for (const c of input.changes) {
      const issue = issueMap.get(c.issueId);
      if (!issue || issue.project.orgId !== ctx.orgId) {
        throw new HttpError(404, 'NOT_FOUND', `Issue not found: ${c.issueId}`);
      }
      if (!ctx.isOrgAdmin && !ctx.managedProjectIds.includes(issue.projectId)) {
        throw new HttpError(403, 'FORBIDDEN', 'You do not manage one of the target projects');
      }
      if (c.assigneeId) await assertAssignable(issue.projectId, c.assigneeId);
    }

    await prisma.$transaction(async (tx) => {
      for (const c of input.changes) {
        const targetDate = 'scheduledDate' in c ? (c.scheduledDate || null) : date;
        await tx.issue.update({
          where: { id: c.issueId },
          data: {
            assigneeId: c.assigneeId,
            scheduledDate: targetDate,
            assignmentSource: c.source || meta.source || 'manual',
          },
        });
      }
      await tx.dailyPlan.upsert({
        where: { orgId_date: { orgId: ctx.orgId, date } },
        create: { orgId: ctx.orgId, date, status: 'draft' },
        update: {},
      });
    });

    await prisma.auditLog.create({
      data: {
        orgId: ctx.orgId,
        actorId,
        action: 'daily.assignments_applied',
        targetType: 'daily_plan',
        targetId: date,
        metadata: JSON.stringify({
          count: input.changes.length,
          source: meta.source || 'manual',
          tokenPrefix: meta.tokenPrefix,
        }),
      },
    });

    io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { date });
    return { updated: input.changes.length, date };
  }

  static async publishDay(actorId: string, rawDate?: string) {
    const ctx = await getOrgContext(actorId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can publish a daily plan');
    const date = normalizeDate(rawDate, ctx.timezone);

    const projectFilter = projectScopeWhere(ctx);
    const assigned = await prisma.issue.findMany({
      where: {
        project: projectFilter,
        scheduledDate: date,
        assigneeId: { not: null },
        status: { category: { not: 'done' } },
      },
      include: { project: { select: { key: true } } },
    });

    const perUser = new Map<string, { count: number; hours: number }>();
    for (const i of assigned) {
      const u = i.assigneeId!;
      const cur = perUser.get(u) ?? { count: 0, hours: 0 };
      cur.count += 1;
      cur.hours += i.estimatedHours ?? 1;
      perUser.set(u, cur);
    }

    const plan = await prisma.dailyPlan.upsert({
      where: { orgId_date: { orgId: ctx.orgId, date } },
      create: {
        orgId: ctx.orgId,
        date,
        status: 'published',
        publishedBy: actorId,
        publishedAt: new Date(),
        summaryJson: JSON.stringify({ totalTasks: assigned.length, assignees: perUser.size }),
      },
      update: {
        status: 'published',
        publishedBy: actorId,
        publishedAt: new Date(),
        summaryJson: JSON.stringify({ totalTasks: assigned.length, assignees: perUser.size }),
      },
    });

    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    for (const [targetId, info] of perUser) {
      if (targetId === actorId) continue;
      const hrs = Math.round(info.hours * 10) / 10;
      const n = await NotificationService.create(
        targetId,
        'daily_published',
        `Today's work (${date}) is ready`,
        `${actor?.name || 'Manager'} assigned ${info.count} task${info.count === 1 ? '' : 's'} (${hrs}h) for ${date}.`,
        { date },
      ).catch(() => null);
      if (n) io.to(`user_${targetId}`).emit('notification', n);
    }

    io.to(`dispatch_${ctx.orgId}`).emit('daily:published', { date });
    return { plan, notified: perUser.size, totalTasks: assigned.length };
  }

  static async carryOverUnfinished(actorId: string, rawDate?: string, rawTargetDate?: string) {
    const ctx = await getOrgContext(actorId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Only admins and project managers can carry over tasks');
    const date = normalizeDate(rawDate, ctx.timezone);
    const targetDate = rawTargetDate && isValidDateKey(rawTargetDate) ? rawTargetDate : nextWorkDay(date);

    const unfinished = await prisma.issue.findMany({
      where: {
        project: projectScopeWhere(ctx),
        scheduledDate: date,
        status: { category: { not: 'done' } },
      },
      select: { id: true, carryOverCount: true },
    });

    await prisma.$transaction(async (tx) => {
      for (const i of unfinished) {
        await tx.issue.update({
          where: { id: i.id },
          data: { scheduledDate: targetDate, carryOverCount: i.carryOverCount + 1 },
        });
      }
      await tx.dailyPlan.upsert({
        where: { orgId_date: { orgId: ctx.orgId, date } },
        create: { orgId: ctx.orgId, date, status: 'closed', closedAt: new Date() },
        update: { status: 'closed', closedAt: new Date() },
      });
    });

    io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { date });
    io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { date: targetDate });
    return { moved: unfinished.length, fromDate: date, toDate: targetDate };
  }

  // ── Recurring IT Ops templates ────────────────────────────────────────────

  static async listTemplates(userId: string) {
    const ctx = await getOrgContext(userId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Managers and admins only');
    return prisma.recurringTaskTemplate.findMany({
      where: {
        orgId: ctx.orgId,
        ...(ctx.isOrgAdmin ? {} : { projectId: { in: ctx.managedProjectIds } }),
      },
      include: { project: { select: { id: true, name: true, key: true, color: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async createTemplate(userId: string, data: any) {
    const ctx = await getOrgContext(userId);
    const project = await prisma.project.findFirst({ where: projectScopeWhere(ctx, data.projectId), select: { id: true } });
    if (!project) throw new HttpError(404, 'NOT_FOUND', 'Project not found');
    if (data.defaultUserId) await assertAssignable(project.id, data.defaultUserId);
    return prisma.recurringTaskTemplate.create({
      data: {
        orgId: ctx.orgId,
        projectId: data.projectId,
        title: data.title,
        description: data.description || null,
        type: data.type || 'task',
        priority: data.priority || 'medium',
        requiredSkill: data.requiredSkill || null,
        estimatedHours: Number(data.estimatedHours) || 1,
        recurrence: data.recurrence,
        defaultUserId: data.defaultUserId || null,
        isActive: data.isActive ?? true,
        createdBy: userId,
      },
      include: { project: { select: { id: true, name: true, key: true, color: true } } },
    });
  }

  static async generateRecurringForDate(userId: string, rawDate?: string) {
    const ctx = await getOrgContext(userId);
    if (!ctx.canDispatch) throw new HttpError(403, 'FORBIDDEN', 'Managers and admins only');
    const date = normalizeDate(rawDate, ctx.timezone);

    const templates = await prisma.recurringTaskTemplate.findMany({
      where: {
        orgId: ctx.orgId,
        isActive: true,
        project: { orgId: ctx.orgId },
        ...(ctx.isOrgAdmin ? {} : { projectId: { in: ctx.managedProjectIds } }),
      },
    });
    const due = templates.filter((t) => matchesRecurrence(t.recurrence, date));
    let created = 0;

    for (const tpl of due) {
      // Idempotency: skip if an issue with the same title/project/date already exists
      const exists = await prisma.issue.findFirst({
        where: { projectId: tpl.projectId, scheduledDate: date, title: tpl.title, assignmentSource: 'recurring' },
      });
      if (exists) continue;

      let todo = await prisma.issueStatus.findFirst({
        where: { projectId: tpl.projectId, category: 'todo' },
        orderBy: { position: 'asc' },
      });
      if (!todo) {
        todo = await prisma.issueStatus.create({
          data: { projectId: tpl.projectId, name: 'To Do', color: '#6B7280', category: 'todo', position: 0, isDefault: true },
        });
      }

      const [project, maxIssue] = await Promise.all([
        prisma.project.findUniqueOrThrow({ where: { id: tpl.projectId }, select: { issueCounter: true } }),
        prisma.issue.findFirst({ where: { projectId: tpl.projectId }, orderBy: { issueNumber: 'desc' }, select: { issueNumber: true } }),
      ]);
      const nextNum = Math.max(project.issueCounter, maxIssue?.issueNumber ?? 0) + 1;
      // The default person may have left the project since the template was made: leave it unassigned
      const assigneeId =
        tpl.defaultUserId && (await isAssignable(tpl.projectId, tpl.defaultUserId)) ? tpl.defaultUserId : null;

      await prisma.$transaction(async (tx) => {
        await tx.project.update({ where: { id: tpl.projectId }, data: { issueCounter: nextNum } });
        await tx.issue.create({
          data: {
            projectId: tpl.projectId,
            issueNumber: nextNum,
            title: tpl.title,
            description: tpl.description,
            type: tpl.type,
            priority: tpl.priority,
            statusId: todo!.id,
            reporterId: userId,
            assigneeId,
            scheduledDate: date,
            requiredSkill: tpl.requiredSkill,
            estimatedHours: tpl.estimatedHours,
            assignmentSource: 'recurring',
          },
        });
      });
      created += 1;
    }

    if (created > 0) io.to(`dispatch_${ctx.orgId}`).emit('daily:updated', { date });
    return { date, created, checked: due.length };
  }

  static async getDailyReport(userId: string, fromKey?: string, toKey?: string) {
    const ctx = await getOrgContext(userId);
    const to = normalizeDate(toKey, ctx.timezone);
    const from = fromKey && isValidDateKey(fromKey) ? fromKey : listDates(to, to)[0];
    const rangeStart = fromKey && isValidDateKey(fromKey) ? fromKey : (() => {
      const d = new Date(`${to}T00:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() - 6);
      return d.toISOString().slice(0, 10);
    })();
    const dates = listDates(rangeStart, to, 31);
    const projectWhere = projectScopeWhere(ctx);

    const [issues, timeLogs, orgMembers] = await Promise.all([
      prisma.issue.findMany({
        where: { project: projectWhere, scheduledDate: { in: dates } },
        include: { status: true, assignee: { select: { id: true, name: true } } },
      }),
      prisma.timeLog.findMany({
        where: {
          issue: { project: projectWhere },
          loggedDate: {
            gte: new Date(`${rangeStart}T00:00:00.000Z`),
            lte: new Date(`${to}T23:59:59.999Z`),
          },
        },
        select: { userId: true, hours: true, loggedDate: true },
      }),
      prisma.orgMember.findMany({
        where: { orgId: ctx.orgId, user: { isActive: true } },
        include: { user: { select: { id: true, name: true } } },
      }),
    ]);

    const byDay = dates.map((d) => {
      const dayIssues = issues.filter((i) => i.scheduledDate === d);
      const plannedHours = Math.round(dayIssues.reduce((s, i) => s + (i.estimatedHours ?? 1), 0) * 10) / 10;
      const loggedHours = Math.round(
        timeLogs
          .filter((t) => t.loggedDate.toISOString().slice(0, 10) === d)
          .reduce((s, t) => s + t.hours, 0) * 10,
      ) / 10;
      return {
        date: d,
        plannedTasks: dayIssues.length,
        completedTasks: dayIssues.filter((i) => i.status.category === 'done').length,
        blockedTasks: dayIssues.filter((i) => !!i.blockedReason).length,
        plannedHours,
        loggedHours,
      };
    });

    const byMember = orgMembers.map((m) => {
      const mIssues = issues.filter((i) => i.assigneeId === m.userId);
      const plannedHours = Math.round(mIssues.reduce((s, i) => s + (i.estimatedHours ?? 1), 0) * 10) / 10;
      const loggedHours = Math.round(
        timeLogs.filter((t) => t.userId === m.userId).reduce((s, t) => s + t.hours, 0) * 10,
      ) / 10;
      const done = mIssues.filter((i) => i.status.category === 'done').length;
      return {
        userId: m.userId,
        name: m.user.name,
        department: m.department,
        dailyCapacityHours: m.dailyCapacityHours,
        plannedTasks: mIssues.length,
        completedTasks: done,
        completionRate: mIssues.length > 0 ? Math.round((done / mIssues.length) * 100) : 0,
        plannedHours,
        loggedHours,
        carryOvers: mIssues.reduce((s, i) => s + i.carryOverCount, 0),
      };
    });

    const totalPlanned = issues.length;
    const totalDone = issues.filter((i) => i.status.category === 'done').length;
    return {
      from: rangeStart,
      to,
      totals: {
        plannedTasks: totalPlanned,
        completedTasks: totalDone,
        completionRate: totalPlanned > 0 ? Math.round((totalDone / totalPlanned) * 100) : 0,
        plannedHours: Math.round(issues.reduce((s, i) => s + (i.estimatedHours ?? 1), 0) * 10) / 10,
        loggedHours: Math.round(timeLogs.reduce((s, t) => s + t.hours, 0) * 10) / 10,
        carryOvers: issues.reduce((s, i) => s + i.carryOverCount, 0),
      },
      byDay,
      byMember: byMember.filter((m) => m.plannedTasks > 0 || m.loggedHours > 0 || m.dailyCapacityHours > 0),
      _unusedFrom: from,
    };
  }
}
