import { prisma } from '../server';
import { io } from '../server';
import { NotificationService } from './NotificationService';
import { EmailService } from './EmailService';
import { config } from '../config';
import { HttpError } from '../utils/http';
import { assertAssignable } from './DailyService';
import { toDetailColumns } from '../schemas/taskDetails';

async function notifyAssignment(issue: any, actorId: string) {
  if (!issue.assigneeId || issue.assigneeId === actorId) return;
  const [actor, assignee, project] = await Promise.all([
    prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: issue.assigneeId }, select: { name: true, email: true } }),
    prisma.project.findUnique({ where: { id: issue.projectId }, select: { key: true } }),
  ]);

  const notification = await NotificationService.create(
    issue.assigneeId,
    'issue_assigned',
    `${actor?.name || 'Someone'} assigned you an issue`,
    issue.title,
    { issueId: issue.id, projectId: issue.projectId }
  );
  io.to(`user_${issue.assigneeId}`).emit('notification', notification);

  // Email is best-effort: never block or fail the assignment on SMTP problems
  if (assignee?.email) {
    EmailService.sendIssueAssigned(assignee.email, {
      name: assignee.name,
      assignerName: actor?.name || 'Someone',
      issueKey: `${project?.key || 'ISSUE'}-${issue.issueNumber}`,
      issueTitle: issue.title,
      priority: issue.priority || 'none',
      link: `${config.appUrl}/projects/${issue.projectId}/issues/${issue.id}`,
    }).catch(console.error);
  }
}

/** Sprint and parent must live in the issue's own project, or data leaks between projects and orgs. */
async function assertSameProject(projectId: string, refs: { sprintId?: string | null; parentId?: string | null }) {
  if (refs.sprintId && !(await prisma.sprint.findFirst({ where: { id: refs.sprintId, projectId }, select: { id: true } }))) {
    throw new HttpError(400, 'BAD_REQUEST', 'Sprint does not belong to this project');
  }
  if (refs.parentId && !(await prisma.issue.findFirst({ where: { id: refs.parentId, projectId }, select: { id: true } }))) {
    throw new HttpError(400, 'BAD_REQUEST', 'Parent issue does not belong to this project');
  }
}

export class IssueService {
  static async createIssue(projectId: string, reporterId: string, data: any) {
    const [project, maxIssue] = await Promise.all([
      prisma.project.findUnique({ where: { id: projectId }, select: { issueCounter: true } }),
      prisma.issue.findFirst({
        where: { projectId },
        orderBy: { issueNumber: 'desc' },
        select: { issueNumber: true }
      })
    ]);

    if (!project) throw new Error('Project not found');
    await assertSameProject(projectId, data);

    // Guard against a stale counter (e.g. reseeded DB) — never reuse a number
    const nextNumber = Math.max(project.issueCounter, maxIssue?.issueNumber ?? 0) + 1;

    // Get default status (the first 'todo' status for the project)
    let defaultStatus = await prisma.issueStatus.findFirst({
      where: { projectId, category: 'todo' },
      orderBy: { position: 'asc' }
    });

    if (!defaultStatus) {
      defaultStatus = await prisma.issueStatus.create({
        data: { projectId, name: 'To Do', color: '#6B7280', category: 'todo', position: 0, isDefault: true }
      });
    }

    if (data.assigneeId) await assertAssignable(projectId, data.assigneeId);
    const details = toDetailColumns(data);

    const issue = await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: projectId },
        data: { issueCounter: nextNumber }
      });

      const created = await tx.issue.create({
        data: {
          ...details,
          projectId,
          reporterId,
          issueNumber: nextNumber,
          title: data.title,
          description: data.description,
          type: data.type || 'task',
          priority: data.priority || 'none',
          statusId: defaultStatus!.id,
          sprintId: data.sprintId,
          assigneeId: data.assigneeId,
          parentId: data.parentId,
          storyPoints: data.storyPoints,
          estimatedHours: data.estimatedHours != null ? Number(data.estimatedHours) : null,
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
          scheduledDate: data.scheduledDate || null,
          requiredSkill: data.requiredSkill || null,
          assignmentSource: data.assignmentSource || 'manual',
          referenceScreenshotIds: Array.isArray(data.referenceScreenshotIds)
            ? JSON.stringify(data.referenceScreenshotIds)
            : '[]',
          blockedReason: data.blockedReason || null,
          suggestedAssigneeId: data.suggestedAssigneeId || null,
        },
        include: {
          status: true,
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          project: { select: { id: true, name: true, key: true, color: true } },
        }
      });
      if (data.testCases?.length) {
        await tx.testCase.createMany({
          data: data.testCases.map((t: any) => ({
            projectId, issueId: created.id, title: t.title, type: t.type || 'functional', priority: t.priority || 'medium',
            preconditions: t.preconditions || null, steps: JSON.stringify(t.steps), expectedResult: t.expectedResult,
            source: data.assignmentSource === 'remote_ai' ? 'ai' : 'manual', createdBy: reporterId,
          })),
        });
      }
      return created;
    });

    await notifyAssignment(issue, reporterId).catch(console.error);

    io.to(`project_${projectId}`).emit('issue:created', issue);
    return issue;
  }

  /**
   * One user story with a UI task and a backend task. The backend task blocks the UI task, so the
   * UI person sees the endpoints and hears when they are ready.
   */
  static async createFeature(projectId: string, actorId: string, input: any) {
    const { ui, backend, ...story } = input;
    // Check people first, so a bad name leaves nothing half made
    for (const part of [ui, backend]) if (part.assigneeId) await assertAssignable(projectId, part.assigneeId);

    // ponytail: three creates, not one transaction; a crash in between leaves a story the manager can delete
    const parent = await IssueService.createIssue(projectId, actorId, { ...story, type: 'story', assigneeId: null });
    const shared = { type: 'task', parentId: parent.id, priority: story.priority, sprintId: story.sprintId, dueDate: story.dueDate };
    const backendTask = await IssueService.createIssue(projectId, actorId, {
      ...backend, ...shared, title: `Backend: ${story.title}`, requiredSkill: 'backend',
    });
    const uiTask = await IssueService.createIssue(projectId, actorId, {
      ...ui, ...shared, title: `UI: ${story.title}`, requiredSkill: 'frontend',
    });
    await prisma.issueLink.create({
      data: { sourceIssueId: backendTask.id, targetIssueId: uiTask.id, linkType: 'blocks', createdBy: actorId },
    });
    return { story: parent, ui: uiTask, backend: backendTask };
  }

  /** The backend person confirms the endpoints and test cases; everyone waiting on them is told. */
  static async setBackendReady(issueId: string, userId: string, ready: boolean) {
    const issue = await prisma.issue.findUniqueOrThrow({
      where: { id: issueId },
      include: {
        _count: { select: { testCases: true } },
        links: { where: { linkType: 'blocks' }, select: { targetIssue: { select: { id: true, title: true, assigneeId: true } } } },
      },
    });
    if (ready && (issue.endpoints === '[]' || issue._count.testCases === 0)) {
      throw new HttpError(400, 'NOT_COMPLETE', 'Add at least one endpoint and one test case before marking the backend ready.');
    }

    const updated = await prisma.issue.update({ where: { id: issueId }, data: { backendReadyAt: ready ? new Date() : null } });
    await prisma.issueHistory.create({ data: { issueId, userId, action: ready ? 'backend_ready' : 'backend_not_ready' } });

    if (ready) {
      const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      // Each person once: UI people get a link to their own task, the reporter to this one
      const tell = new Map<string, string>([[issue.reporterId, issueId]]);
      for (const { targetIssue: t } of issue.links) if (t.assigneeId) tell.set(t.assigneeId, t.id);
      tell.delete(userId);
      for (const [to, openIssueId] of tell) {
        const n = await NotificationService.create(
          to, 'backend_ready', 'Backend is ready',
          `${actor?.name || 'Someone'} confirmed the endpoints and test cases for "${issue.title}"`,
          { issueId: openIssueId, projectId: issue.projectId },
        ).catch(() => null);
        if (n) io.to(`user_${to}`).emit('notification', n);
      }
    }
    for (const i of [updated, ...issue.links.map((l) => ({ id: l.targetIssue.id, projectId: issue.projectId }))]) {
      io.to(`project_${issue.projectId}`).emit('issue:updated', { id: i.id, projectId: issue.projectId });
    }
    return updated;
  }

  static async updateStatus(issueId: string, statusId: string, userId: string) {
    const existing = await prisma.issue.findUnique({
      where: { id: issueId },
      select: { projectId: true, statusId: true, reporterId: true, title: true }
    });
    if (!existing) throw new Error('Issue not found');

    // Status must belong to the same project as the issue
    const status = await prisma.issueStatus.findUnique({ where: { id: statusId } });
    if (!status || status.projectId !== existing.projectId) {
      throw new Error('Invalid status for this project');
    }

    const issue = await prisma.issue.update({
      where: { id: issueId },
      data: {
        statusId,
        // Stamp lifecycle timestamps so reports stay meaningful
        ...(status.category === 'in_progress' ? { startedAt: new Date() } : {}),
        ...(status.category === 'done' ? { completedAt: new Date() } : { completedAt: null }),
      },
      include: { status: true }
    });

    await prisma.issueHistory.create({
      data: { issueId, userId, action: 'status_changed', oldValue: existing.statusId, newValue: statusId }
    });

    // Report back to the reporter (e.g. member moves an admin-assigned task)
    if (existing.reporterId && existing.reporterId !== userId) {
      const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      const notification = await NotificationService.create(
        existing.reporterId,
        'issue_status_changed',
        `${actor?.name || 'Someone'} moved "${existing.title}" to ${status.name}`,
        issue.title,
        { issueId, projectId: existing.projectId }
      ).catch(() => null);
      if (notification) io.to(`user_${existing.reporterId}`).emit('notification', notification);
    }

    io.to(`project_${issue.projectId}`).emit('issue:status_changed', issue);
    return issue;
  }

  static async updateIssue(issueId: string, data: any, userId?: string) {
    const existing = await prisma.issue.findUnique({
      where: { id: issueId },
      select: { assigneeId: true, projectId: true, endpoints: true }
    });
    if (!existing) throw new Error('Issue not found');

    const updateData: any = toDetailColumns(data);
    // Changed endpoints have to be confirmed again before the UI person relies on them
    if (updateData.endpoints !== undefined && updateData.endpoints !== existing.endpoints) updateData.backendReadyAt = null;
    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.type !== undefined) updateData.type = data.type;
    if (data.priority !== undefined) updateData.priority = data.priority;
    if ('assigneeId' in data) updateData.assigneeId = data.assigneeId || null;
    if ('sprintId' in data) updateData.sprintId = data.sprintId || null;
    if ('storyPoints' in data) updateData.storyPoints = data.storyPoints != null ? parseInt(data.storyPoints) : null;
    if ('estimatedHours' in data) updateData.estimatedHours = data.estimatedHours != null ? Number(data.estimatedHours) : null;
    if ('dueDate' in data) updateData.dueDate = data.dueDate ? new Date(data.dueDate) : null;
    if ('scheduledDate' in data) updateData.scheduledDate = data.scheduledDate || null;
    if ('requiredSkill' in data) updateData.requiredSkill = data.requiredSkill || null;
    if (data.assignmentSource !== undefined) updateData.assignmentSource = data.assignmentSource;
    if (Array.isArray(data.referenceScreenshotIds)) {
      updateData.referenceScreenshotIds = JSON.stringify(data.referenceScreenshotIds);
    }
    if ('blockedReason' in data) updateData.blockedReason = data.blockedReason || null;

    await assertSameProject(existing.projectId, updateData);

    if (updateData.assigneeId) await assertAssignable(existing.projectId, updateData.assigneeId);

    const issue = await prisma.issue.update({
      where: { id: issueId },
      data: updateData,
      include: {
        status: true,
        assignee: { select: { id: true, name: true, avatarUrl: true } },
        sprint: true,
        project: { select: { id: true, name: true, key: true, color: true } },
      }
    });

    // Record history for key changes
    if (userId && (data.assigneeId !== undefined || data.priority !== undefined)) {
      await prisma.issueHistory.create({
        data: { issueId, userId, action: 'updated', newValue: JSON.stringify(updateData) }
      }).catch(() => {});
    }

    // Notify newly-assigned user
    if (userId && updateData.assigneeId && updateData.assigneeId !== existing.assigneeId) {
      await notifyAssignment(issue, userId).catch(console.error);
    }

    io.to(`project_${issue.projectId}`).emit('issue:updated', issue);
    return issue;
  }

  static async listIssues(projectId: string, filters: any = {}) {
    const where: any = { projectId };
    if (filters.assigneeId) {
      if (filters.assigneeId === 'unassigned') where.assigneeId = null;
      else where.assigneeId = filters.assigneeId;
    }
    if (filters.sprintId) {
      if (filters.sprintId === 'none') where.sprintId = null;
      else where.sprintId = filters.sprintId;
    }
    if (filters.statusCategory) {
      where.status = { category: filters.statusCategory };
    }

    return await prisma.issue.findMany({
      where,
      include: { status: true, assignee: true },
      orderBy: { createdAt: 'desc' }
    });
  }
}
