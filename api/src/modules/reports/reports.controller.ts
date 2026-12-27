import { Response } from 'express';
import { prisma } from '../../server';
import { AuthRequest } from '../../shared/middleware/authenticate';
import { resolveProjectRole } from '../../shared/middleware/projectAccess';

/** Reports are project-scoped — require membership (or org owner/admin). */
async function assertProjectAccess(req: AuthRequest, res: Response, projectId: string): Promise<boolean> {
  const role = await resolveProjectRole(req.user!.id, projectId);
  if (!role) {
    res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient project permissions' } });
    return false;
  }
  return true;
}

export class ReportsController {
  static async summary(req: AuthRequest, res: Response) {
    try {
      const { projectId } = req.query;
      if (!projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
      if (!(await assertProjectAccess(req, res, String(projectId)))) return;

      const issues = await prisma.issue.findMany({
        where: { projectId: String(projectId) },
        include: { status: true, assignee: { select: { id: true, name: true } } }
      });

      const total = issues.length;

      // Group by status
      const statusMap = new Map<string, { statusId: string; name: string; count: number }>();
      for (const issue of issues) {
        const key = issue.statusId;
        if (!statusMap.has(key)) statusMap.set(key, { statusId: key, name: issue.status.name, count: 0 });
        statusMap.get(key)!.count++;
      }

      // Group by type
      const typeMap = new Map<string, number>();
      for (const issue of issues) {
        typeMap.set(issue.type, (typeMap.get(issue.type) ?? 0) + 1);
      }

      // Group by priority
      const priorityMap = new Map<string, number>();
      for (const issue of issues) {
        priorityMap.set(issue.priority, (priorityMap.get(issue.priority) ?? 0) + 1);
      }

      // Group by assignee
      const assigneeMap = new Map<string, { name: string; count: number }>();
      for (const issue of issues) {
        if (issue.assigneeId && issue.assignee) {
          const key = issue.assigneeId;
          if (!assigneeMap.has(key)) assigneeMap.set(key, { name: issue.assignee.name, count: 0 });
          assigneeMap.get(key)!.count++;
        }
      }

      const completedStatuses = await prisma.issueStatus.findMany({
        where: { projectId: String(projectId), category: 'done' },
        select: { id: true }
      });
      const completedIds = new Set(completedStatuses.map(s => s.id));
      const inProgressStatuses = await prisma.issueStatus.findMany({
        where: { projectId: String(projectId), category: 'in_progress' },
        select: { id: true }
      });
      const inProgressIds = new Set(inProgressStatuses.map(s => s.id));

      const completed = issues.filter(i => completedIds.has(i.statusId)).length;
      const inProgress = issues.filter(i => inProgressIds.has(i.statusId)).length;
      const overdue = issues.filter(i => i.dueDate && new Date(i.dueDate) < new Date() && !completedIds.has(i.statusId)).length;

      res.json({
        data: {
          total,
          completed,
          inProgress,
          overdue,
          byStatus: Array.from(statusMap.values()).map(s => ({ status: s.name, count: s.count })),
          byType: Array.from(typeMap.entries()).map(([type, count]) => ({ type, count })),
          byPriority: Array.from(priorityMap.entries()).map(([priority, count]) => ({ priority, count })),
          byAssignee: Array.from(assigneeMap.entries()).map(([userId, v]) => ({ userId, ...v }))
        }
      });

    } catch (err: any) {
      res.status(500).json({ error: { code: 'REPORT_FAILED', message: err.message } });
    }
  }

  static async burndown(req: AuthRequest, res: Response) {
    try {
      const { sprint_id, projectId } = req.query;

      let sprint: any;
      if (sprint_id) {
        sprint = await prisma.sprint.findUnique({ where: { id: String(sprint_id) } });
      } else if (projectId) {
        sprint = await prisma.sprint.findFirst({ where: { projectId: String(projectId), status: 'active' } });
      }

      if (!sprint) {
        return res.json({ data: { burndown: [], message: 'No active sprint found' } });
      }
      if (!(await assertProjectAccess(req, res, sprint.projectId))) return;

      const issues = await prisma.issue.findMany({
        where: { sprintId: sprint.id }
      });


      const totalPoints = issues.reduce((sum, i) => sum + (i.storyPoints ?? 1), 0);

      const startDate = sprint.startDate ?? sprint.startedAt ?? sprint.createdAt;
      const endDate = sprint.endDate ?? new Date(startDate.getTime() + 14 * 24 * 60 * 60 * 1000);

      // Build date range
      const dates: string[] = [];
      const ideal: number[] = [];
      const actual: number[] = [];

      const msPerDay = 24 * 60 * 60 * 1000;
      const totalDays = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / msPerDay));

      // Get history of status completions
      const doneStatuses = await prisma.issueStatus.findMany({
        where: { projectId: { in: issues.map((i) => i.projectId) }, category: 'done' },
        select: { id: true }
      });
      const doneStatusIds = new Set(doneStatuses.map((s) => s.id));

      const completionHistory = await prisma.issueHistory.findMany({
        where: {
          issueId: { in: issues.map((i) => i.id) },
          action: 'status_changed',
          newValue: { in: [...doneStatusIds] }
        },
        orderBy: { createdAt: 'asc' }
      });

      for (let day = 0; day <= totalDays; day++) {
        const date = new Date(startDate.getTime() + day * msPerDay);
        const dateStr = date.toISOString().split('T')[0];
        dates.push(dateStr);

        // Ideal: linear burn
        const idealRemaining = totalPoints * (1 - day / totalDays);
        ideal.push(Math.round(idealRemaining));

        // Actual: count completed story points by this date
        const completedByDay = completionHistory
          .filter((h) => h.createdAt <= date)
          .reduce((sum, h) => {
            const issue = issues.find((i) => i.id === h.issueId);
            return sum + (issue?.storyPoints ?? 1);
          }, 0);
        actual.push(Math.max(0, totalPoints - completedByDay));
      }

      const burndown = dates.map((date, i) => ({ date, remaining: actual[i], ideal: ideal[i] }));

      res.json({ data: { sprint, burndown, totalPoints } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'BURNDOWN_FAILED', message: err.message } });
    }
  }

  static async velocity(req: AuthRequest, res: Response) {
    try {
      const { projectId } = req.query;
      if (!projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
      if (!(await assertProjectAccess(req, res, String(projectId)))) return;

      const sprints = await prisma.sprint.findMany({
        where: { projectId: String(projectId), status: { in: ['active', 'completed'] } },
        orderBy: { startDate: 'asc' },
        include: { issues: true }
      });

      const doneStatuses = await prisma.issueStatus.findMany({
        where: { projectId: String(projectId), category: 'done' },
        select: { id: true }
      });
      const doneStatusIds = new Set(doneStatuses.map((s) => s.id));

      const sprintData = sprints.map((sprint) => {
        const committed = sprint.issues.reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);
        const completed = sprint.issues
          .filter((i) => doneStatusIds.has(i.statusId))
          .reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);
        return { sprintId: sprint.id, name: sprint.name, committed, completed };
      });

      const velocity = sprintData.map((s) => ({ sprint: s.name, committed: s.committed, completed: s.completed }));

      res.json({ data: { velocity, details: sprintData } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'VELOCITY_FAILED', message: err.message } });
    }
  }

  static async time(req: AuthRequest, res: Response) {
    try {
      const { projectId } = req.query;
      if (!projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
      if (!(await assertProjectAccess(req, res, String(projectId)))) return;

      const timeLogs = await prisma.timeLog.findMany({
        where: { issue: { projectId: String(projectId) } },
        include: {
          issue: { select: { id: true, title: true, issueNumber: true } },
          user: { select: { id: true, name: true } }
        }
      });

      const totalHours = timeLogs.reduce((sum, t) => sum + t.hours, 0);

      const byIssueMap = new Map<string, { issue: any; hours: number }>();
      const byUserMap = new Map<string, { user: any; hours: number }>();

      for (const log of timeLogs) {
        const ik = log.issueId;
        if (!byIssueMap.has(ik)) byIssueMap.set(ik, { issue: log.issue, hours: 0 });
        byIssueMap.get(ik)!.hours += log.hours;

        const uk = log.userId;
        if (!byUserMap.has(uk)) byUserMap.set(uk, { user: log.user, hours: 0 });
        byUserMap.get(uk)!.hours += log.hours;
      }

      res.json({
        data: {
          total_hours: totalHours,
          by_issue: Array.from(byIssueMap.values()),
          by_user: Array.from(byUserMap.values())
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'TIME_REPORT_FAILED', message: err.message } });
    }
  }
}
