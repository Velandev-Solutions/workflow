import { useAuthStore } from '../store/authStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/**
 * OrgRole hierarchy:
 *   owner > admin > member
 *
 * ProjectRole hierarchy (per project):
 *   owner > manager > member > viewer
 *
 * Usage:
 *   const { canCreate, canEdit, isAdmin, isOrgAdmin } = usePermissions();
 *   const { canCreate } = usePermissions({ projectId: 'abc123' });
 */

export type OrgRole = 'owner' | 'admin' | 'member';
export type ProjectRole = 'owner' | 'manager' | 'member' | 'viewer';

interface PermissionsOptions {
  projectId?: string;
}

interface Permissions {
  // Org-level
  orgRole: OrgRole;
  isOrgOwner: boolean;
  isOrgAdmin: boolean;  // owner OR admin
  isMember: boolean;    // at least member

  // Project-level (requires projectId)
  projectRole: ProjectRole | null;
  canManageProject: boolean; // owner or manager
  canCreate: boolean;        // member+ (not viewer)
  canEdit: boolean;          // member+ (not viewer)
  canDelete: boolean;        // manager+ (not plain member)
  canComment: boolean;       // all including viewer
  canViewReports: boolean;   // all

  // Admin panel access
  canAccessAdmin: boolean;   // owner or admin
}

export function usePermissions(options: PermissionsOptions = {}): Permissions {
  const user = useAuthStore(state => state.user) as any;
  const orgRole: OrgRole = (user?.orgRole as OrgRole) || 'member';

  const { data: memberData } = useQuery({
    queryKey: ['project-member-role', options.projectId, user?.id],
    queryFn: () =>
      api.get(`/projects/${options.projectId}/members`).then(r => {
        const members: any[] = r.data.data || [];
        return members.find((m: any) => (m.userId || m.user?.id) === user?.id) || null;
      }),
    enabled: !!options.projectId && !!user?.id,
    staleTime: 60_000
  });

  const projectRole: ProjectRole | null = memberData?.role || null;

  // Org-level flags
  const isOrgOwner = orgRole === 'owner';
  const isOrgAdmin = orgRole === 'owner' || orgRole === 'admin';
  const isMember = true; // authenticated = at least a member

  // Project-level flags
  // If no projectId provided, use org role as fallback
  const effectiveRole: ProjectRole = projectRole || (isOrgAdmin ? 'manager' : 'member');

  const PROJECT_ROLE_RANK: Record<ProjectRole, number> = {
    owner: 4, manager: 3, member: 2, viewer: 1
  };

  const hasProjectRole = (minimum: ProjectRole) =>
    PROJECT_ROLE_RANK[effectiveRole] >= PROJECT_ROLE_RANK[minimum];

  return {
    orgRole,
    isOrgOwner,
    isOrgAdmin,
    isMember,

    projectRole,
    canManageProject: hasProjectRole('manager') || isOrgAdmin,
    canCreate: hasProjectRole('member') || isOrgAdmin,
    canEdit: hasProjectRole('member') || isOrgAdmin,
    canDelete: hasProjectRole('manager') || isOrgAdmin,
    canComment: hasProjectRole('member') || isOrgAdmin, // API requires member+ to comment
    canViewReports: true,

    canAccessAdmin: isOrgAdmin
  };
}
