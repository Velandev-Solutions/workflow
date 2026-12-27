import { prisma } from '../../server';
import { io } from '../../server';
import { NotificationService } from '../notifications/notifications.service';
import { EmailService } from '../../shared/services/email.service';
import { config } from '../../config';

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

    // Assignee must be a member of this project
    if (data.assigneeId) {
      const assigneeMember = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId: data.assigneeId } }
      });
      if (!assigneeMember) throw new Error('Assignee is not a member of this project');
    }

    const issue = await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: projectId },
        data: { issueCounter: nextNumber }
      });

      return await tx.issue.create({
        data: {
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
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
        },
        include: { status: true, assignee: { select: { id: true, name: true, avatarUrl: true } } }
      });
    });

    await notifyAssignment(issue, reporterId).catch(console.error);

    // Track issue creation activity
    await prisma.userActivityLog.create({
      data: {
        userId: reporterId,
        action: 'task_created',
        entityType: 'issue',
        entityId: issue.id,
        metadata: JSON.stringify({
          type: issue.type,
          projectId,
        }),
      },
    }).catch(() => {});

    io.to(`project_${projectId}`).emit('issue:created', issue);
    return issue;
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

    // Track user activity for AI skill inference
    await prisma.userActivityLog.create({
      data: {
        userId,
        action: status.category === 'done' ? 'task_completed' : 'status_changed',
        entityType: 'issue',
        entityId: issueId,
        metadata: JSON.stringify({
          statusCategory: status.category,
          statusName: status.name,
          projectId: existing.projectId,
        }),
      },
    }).catch(() => {}); // Best-effort, never block the main flow

    // If task completed, check if it's linked to a workflow task
    if (status.category === 'done') {
      const workflowTask = await prisma.workflowTask.findFirst({
        where: { issueId },
        include: { module: true },
      });
      if (workflowTask) {
        await prisma.workflowTask.update({
          where: { id: workflowTask.id },
          data: { status: 'done' },
        });
        // Recalculate module completion
        const { AIService } = await import('../ai/ai.service');
        await AIService.recalculateModuleCompletion(workflowTask.moduleId).catch(console.error);
      }
    }

    io.to(`project_${issue.projectId}`).emit('issue:status_changed', issue);
    return issue;
  }

  static async updateIssue(issueId: string, data: any, userId?: string) {
    const existing = await prisma.issue.findUnique({
      where: { id: issueId },
      select: { assigneeId: true, projectId: true }
    });
    if (!existing) throw new Error('Issue not found');

    const updateData: any = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.type !== undefined) updateData.type = data.type;
    if (data.priority !== undefined) updateData.priority = data.priority;
    if ('assigneeId' in data) updateData.assigneeId = data.assigneeId || null;
    if ('sprintId' in data) updateData.sprintId = data.sprintId || null;
    if ('storyPoints' in data) updateData.storyPoints = data.storyPoints != null ? parseInt(data.storyPoints) : null;
    if ('dueDate' in data) updateData.dueDate = data.dueDate ? new Date(data.dueDate) : null;

    // New assignee must be a member of the project
    if (updateData.assigneeId) {
      const assigneeMember = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: existing.projectId, userId: updateData.assigneeId } }
      });
      if (!assigneeMember) throw new Error('Assignee is not a member of this project');
    }

    const issue = await prisma.issue.update({
      where: { id: issueId },
      data: updateData,
      include: { status: true, assignee: { select: { id: true, name: true, avatarUrl: true } }, sprint: true }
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
