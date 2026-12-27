/** The three role names people see. The stored values stay as they are; Admin and Viewer only show for people who already have them. */
export const ORG_ROLE_LABEL: Record<string, string> = { owner: 'MD', admin: 'Admin', member: 'Employee' };
export const PROJECT_ROLE_LABEL: Record<string, string> = {
  owner: 'Project Manager', manager: 'Project Manager', member: 'Employee', viewer: 'Viewer',
};

/** Choices for a role menu, keeping the person's current role in the list even when it is no longer offered. */
export const orgRoleOptions = (current?: string) => [...new Set(['owner', 'member', ...(current ? [current] : [])])];
export const projectRoleOptions = (current?: string) => [...new Set([...(current === 'owner' ? ['owner'] : ['manager']), 'member', ...(current ? [current] : [])])];

/** Runs at least one project, or the whole company. `projects` is what GET /projects returns. */
export const runsProjects = (orgRole: string, projects: Array<{ myRole?: string }>) =>
  orgRole === 'owner' || orgRole === 'admin' || projects.some(p => p.myRole === 'owner' || p.myRole === 'manager');

/** An employee's own task: assigned to them, or raised by them and not given to anyone yet. */
export const isOwnTask = (issue: { assigneeId?: string | null; reporterId: string }, userId?: string) =>
  issue.assigneeId ? issue.assigneeId === userId : issue.reporterId === userId;
