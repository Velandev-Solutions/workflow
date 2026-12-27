import { Response, NextFunction } from 'express';
import { AuthRequest } from './authenticate';
import { prisma } from '../server';

const ROLE_RANK: Record<string, number> = { viewer: 1, member: 2, manager: 3, owner: 4 };

export function hasMinRole(role: string | null | undefined, minRole: string): boolean {
  return (ROLE_RANK[role ?? ''] || 0) >= (ROLE_RANK[minRole] || 0);
}

/** Resolve a user's effective role on a project.
 *  Owner/admin of the org that OWNS the project → at least manager, even if added to it as an employee.
 *  Returns null if the user has no access. */
export async function resolveProjectRole(userId: string, projectId: string): Promise<string | null> {
  const [projectMember, orgMember] = await Promise.all([
    prisma.projectMember.findFirst({ where: { userId, projectId }, select: { role: true } }),
    prisma.orgMember.findFirst({
      where: { userId, org: { projects: { some: { id: projectId } } } },
      select: { role: true },
    }),
  ]);
  const isOrgAdmin = orgMember?.role === 'owner' || orgMember?.role === 'admin';
  if (isOrgAdmin && !hasMinRole(projectMember?.role, 'manager')) return 'manager';
  return projectMember?.role ?? null;
}

/** Projects a user can see: their own, plus every project of an org they own or administer. */
export const visibleProjects = (userId: string) => ({
  OR: [
    { members: { some: { userId } } },
    { org: { members: { some: { userId, role: { in: ['owner', 'admin'] } } } } },
  ],
});

/** An employee's own task: assigned to them, or raised by them and not given to anyone yet. */
export function isOwnTask(issue: { assigneeId: string | null; reporterId: string }, userId: string): boolean {
  return issue.assigneeId ? issue.assigneeId === userId : issue.reporterId === userId;
}

function forbidden(res: Response) {
  return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient project permissions' } });
}

/** Guard for routes where :id or :projectId IS the project ID */
export const projectAccess = (minRole: string = 'viewer') => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const projectId = req.params.id || req.params.projectId || req.params.pid;
      if (!projectId || !req.user) {
        return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Missing project ID' } });
      }
      const role = await resolveProjectRole(req.user.id, projectId);
      if (!role || !hasMinRole(role, minRole)) return forbidden(res);
      next();
    } catch (err) {
      next(err);
    }
  };
};

/** Guard for routes where :id is an ISSUE ID (loads issue → projectId).
 *  With ownOnly, anyone below manager must also own the task. */
export const issueAccess = (minRole: string = 'viewer', ownOnly = false) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
      const issueId = req.params.id;
      const issue = await prisma.issue.findUnique({ where: { id: issueId }, select: { projectId: true, assigneeId: true, reporterId: true } });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });
      const role = await resolveProjectRole(req.user.id, issue.projectId);
      if (!role || !hasMinRole(role, minRole)) return forbidden(res);
      if (ownOnly && !hasMinRole(role, 'manager') && !isOwnTask(issue, req.user.id)) {
        return res.status(403).json({ error: { code: 'NOT_YOUR_TASK', message: 'You can only change your own tasks' } });
      }
      req.projectRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
};

/** Guard for routes where :id is a SPRINT ID (loads sprint → projectId).
 *  For create (no :id), reads projectId from the request body. */
export const sprintAccess = (minRole: string = 'viewer') => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
      const sprintId = req.params.id;
      let projectId: string | undefined;

      if (sprintId) {
        const sprint = await prisma.sprint.findUnique({ where: { id: sprintId }, select: { projectId: true } });
        if (!sprint) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sprint not found' } });
        projectId = sprint.projectId;
      } else {
        projectId = req.body.projectId;
      }

      if (!projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Missing project ID' } });
      const role = await resolveProjectRole(req.user.id, projectId);
      if (!role || !hasMinRole(role, minRole)) return forbidden(res);
      next();
    } catch (err) {
      next(err);
    }
  };
};

/** Guard for routes where :id is a TEST CASE ID (loads test case → projectId) */
export const testCaseAccess = (minRole: string = 'viewer', ownOnly = false) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
      const testCase = await prisma.testCase.findUnique({
        where: { id: req.params.id },
        select: { projectId: true, createdBy: true, issue: { select: { assigneeId: true, reporterId: true } } },
      });
      if (!testCase) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Test case not found' } });
      const role = await resolveProjectRole(req.user.id, testCase.projectId);
      if (!role || !hasMinRole(role, minRole)) return forbidden(res);
      const own = testCase.createdBy === req.user.id || (!!testCase.issue && isOwnTask(testCase.issue, req.user.id));
      if (ownOnly && !own && !hasMinRole(role, 'manager')) {
        return res.status(403).json({ error: { code: 'NOT_YOUR_TASK', message: 'You can only change test cases on your own tasks' } });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
};

/** Guard for routes where projectId is in the REQUEST BODY (e.g. issue create) */
export const projectBodyAccess = (minRole: string = 'member') => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
      const projectId = req.body.projectId;
      if (!projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId is required' } });
      const role = await resolveProjectRole(req.user.id, projectId);
      if (!role || !hasMinRole(role, minRole)) return forbidden(res);
      req.projectRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
};
