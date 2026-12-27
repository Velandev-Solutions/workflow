import { Response } from 'express';
import { prisma } from '../server';
import { AuthRequest } from '../middleware/authenticate';
import { visibleProjects } from '../middleware/projectAccess';
import { SKILLS, normalizeSkills, parseSkills } from '../planner/schema';

export class ProjectsController {
  static async list(req: AuthRequest, res: Response) {
    try {
      const projects = await prisma.project.findMany({
        where: { ...visibleProjects(req.user!.id), status: { not: 'archived' } },
        include: {
          _count: { select: { issues: true, members: true } },
          members: { where: { userId: req.user!.id }, select: { role: true } }
        }
      });
      // Seeing a project without being on it means the caller runs the org
      res.json({ data: projects.map(({ members, ...p }) => ({ ...p, myRole: members[0]?.role ?? 'manager' })), meta: { total: projects.length } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async create(req: AuthRequest, res: Response) {
    try {
      const { name, key, description, template } = req.body;
      const orgMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!orgMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not an org member' } });

      const project = await prisma.project.create({
        data: {
          orgId: orgMember.orgId,
          name,
          key: key.toUpperCase(),
          description,
          template: template || 'scrum',
          createdBy: req.user!.id,
          members: { create: { userId: req.user!.id, role: 'owner' } }
        }
      });

      // Default statuses
      await prisma.issueStatus.createMany({
        data: [
          { projectId: project.id, name: 'To Do', category: 'todo', color: '#6B7280', position: 0, isDefault: true },
          { projectId: project.id, name: 'In Progress', category: 'in_progress', color: '#3B82F6', position: 1 },
          { projectId: project.id, name: 'In Review', category: 'in_progress', color: '#F59E0B', position: 2 },
          { projectId: project.id, name: 'Done', category: 'done', color: '#10B981', position: 3 }
        ]
      });

      // Default labels
      await prisma.label.createMany({
        data: [
          { projectId: project.id, name: 'Bug', color: '#EF4444' },
          { projectId: project.id, name: 'Feature', color: '#3B82F6' },
          { projectId: project.id, name: 'Improvement', color: '#10B981' }
        ]
      });

      res.status(201).json({ data: project });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async get(req: AuthRequest, res: Response) {
    try {
      const project = await prisma.project.findUnique({
        where: { id: req.params.id },
        include: {
          members: { include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } } },
          statuses: { orderBy: { position: 'asc' } },
          labels: true,
          _count: { select: { issues: true, sprints: true } }
        }
      });
      if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found' } });
      res.json({ data: project });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async update(req: AuthRequest, res: Response) {
    try {
      const { name, description, color, status, template } = req.body;
      const data: any = {};
      if (name !== undefined) data.name = name;
      if (description !== undefined) data.description = description;
      if (color !== undefined) data.color = color;
      if (status !== undefined) data.status = status;
      if (template !== undefined) data.template = template;

      const project = await prisma.project.update({ where: { id: req.params.id }, data });
      res.json({ data: project });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async delete(req: AuthRequest, res: Response) {
    try {
      const project = await prisma.project.update({
        where: { id: req.params.id },
        data: { status: 'archived' }
      });
      res.json({ data: project });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getMembers(req: AuthRequest, res: Response) {
    try {
      const members = await prisma.projectMember.findMany({
        where: { projectId: req.params.id },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
        orderBy: { joinedAt: 'asc' }
      });
      // skills is stored as a JSON string; expose it as a real array
      res.json({ data: members.map(m => ({ ...m, skills: parseSkills(m.skills) })) });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** Skills and sprint capacity — what the AI planner uses to assign work. */
  static async updateMemberProfile(req: AuthRequest, res: Response) {
    try {
      const { skills, capacityPoints } = req.body ?? {};
      const data: { skills?: string; capacityPoints?: number } = {};

      if (skills !== undefined) {
        if (!Array.isArray(skills)) {
          return res.status(400).json({ error: { code: 'INVALID_SKILLS', message: 'skills must be an array' } });
        }
        const clean = normalizeSkills(skills);
        if (clean.length !== new Set(skills).size) {
          return res.status(400).json({ error: { code: 'INVALID_SKILLS', message: `Skills must be from: ${SKILLS.join(', ')}` } });
        }
        data.skills = JSON.stringify(clean);
      }
      if (capacityPoints !== undefined) {
        if (!Number.isInteger(capacityPoints) || capacityPoints < 0 || capacityPoints > 200) {
          return res.status(400).json({ error: { code: 'INVALID_CAPACITY', message: 'capacityPoints must be a whole number from 0 to 200' } });
        }
        data.capacityPoints = capacityPoints;
      }

      const target = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } }
      });
      if (!target) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Member not found' } });

      const member = await prisma.projectMember.update({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } },
        data
      });
      res.json({ data: { ...member, skills: parseSkills(member.skills) } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async addMember(req: AuthRequest, res: Response) {
    try {
      const { email, role } = req.body;
      const ASSIGNABLE_ROLES = ['manager', 'member', 'viewer'];
      if (role && !ASSIGNABLE_ROLES.includes(role)) {
        return res.status(400).json({ error: { code: 'INVALID_ROLE', message: `Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}` } });
      }
      // Only people from the project's own company; anyone else has to be invited first
      const user = await prisma.user.findFirst({
        where: { email: String(email), orgMembers: { some: { org: { projects: { some: { id: req.params.id } } } } } }
      });
      if (!user) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });

      const existing = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: req.params.id, userId: user.id } }
      });
      if (existing) return res.status(400).json({ error: { code: 'ALREADY_MEMBER', message: 'User is already a member' } });

      const member = await prisma.projectMember.create({
        data: { projectId: req.params.id, userId: user.id, role: role || 'member' },
        include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } }
      });
      res.status(201).json({ data: member });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async updateMemberRole(req: AuthRequest, res: Response) {
    try {
      const ASSIGNABLE_ROLES = ['manager', 'member', 'viewer'];
      if (!ASSIGNABLE_ROLES.includes(req.body.role)) {
        return res.status(400).json({ error: { code: 'INVALID_ROLE', message: `Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}` } });
      }
      const target = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } }
      });
      if (!target) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Member not found' } });
      if (target.role === 'owner') {
        return res.status(400).json({ error: { code: 'CANNOT_MODIFY_OWNER', message: 'The project owner role cannot be changed here' } });
      }
      const member = await prisma.projectMember.update({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } },
        data: { role: req.body.role }
      });
      res.json({ data: member });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async removeMember(req: AuthRequest, res: Response) {
    try {
      const target = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } }
      });
      if (!target) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Member not found' } });
      if (target.role === 'owner') {
        return res.status(400).json({ error: { code: 'CANNOT_REMOVE_OWNER', message: 'The project owner cannot be removed' } });
      }
      await prisma.projectMember.delete({
        where: { projectId_userId: { projectId: req.params.id, userId: req.params.userId } }
      });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getStatuses(req: AuthRequest, res: Response) {
    try {
      const statuses = await prisma.issueStatus.findMany({
        where: { projectId: req.params.id },
        orderBy: { position: 'asc' }
      });
      res.json({ data: statuses });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async createStatus(req: AuthRequest, res: Response) {
    try {
      const count = await prisma.issueStatus.count({ where: { projectId: req.params.id } });
      const status = await prisma.issueStatus.create({
        data: {
          projectId: req.params.id,
          name: req.body.name,
          category: req.body.category || 'todo',
          color: req.body.color || '#6B7280',
          position: count
        }
      });
      res.status(201).json({ data: status });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getLabels(req: AuthRequest, res: Response) {
    try {
      const labels = await prisma.label.findMany({
        where: { projectId: req.params.id },
        orderBy: { name: 'asc' }
      });
      res.json({ data: labels });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async createLabel(req: AuthRequest, res: Response) {
    try {
      const label = await prisma.label.create({
        data: {
          projectId: req.params.id,
          name: req.body.name,
          color: req.body.color || '#3B82F6'
        }
      });
      res.status(201).json({ data: label });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async deleteLabel(req: AuthRequest, res: Response) {
    try {
      const { count } = await prisma.label.deleteMany({ where: { id: req.params.labelId, projectId: req.params.id } });
      if (count === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Label not found' } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getBoard(req: AuthRequest, res: Response) {
    try {
      const projectId = req.params.id;
      const statuses = await prisma.issueStatus.findMany({
        where: { projectId },
        orderBy: { position: 'asc' }
      });

      const issueWhere: any = { projectId };

      if (req.query.sprintId === 'backlog') {
        issueWhere.sprintId = null;
      } else if (req.query.sprintId && req.query.sprintId !== 'active') {
        issueWhere.sprintId = String(req.query.sprintId);
      } else {
        // Default: filter to active sprint if one exists
        const activeSprint = await prisma.sprint.findFirst({ where: { projectId, status: 'active' } });
        if (activeSprint) issueWhere.sprintId = activeSprint.id;
        // else show all (no sprint filter)
      }

      if (req.query.assigneeId) {
        issueWhere.assigneeId = req.query.assigneeId === 'me' ? req.user!.id : String(req.query.assigneeId);
      }
      if (req.query.priority) issueWhere.priority = String(req.query.priority);
      if (req.query.type) issueWhere.type = String(req.query.type);

      const [issues, activeSprint] = await Promise.all([
        prisma.issue.findMany({
          where: issueWhere,
          include: {
            assignee: { select: { id: true, name: true, avatarUrl: true } },
            status: true,
            labels: { include: { label: true } },
            reporter: { select: { id: true, name: true } },
            _count: { select: { comments: true } }
          },
          orderBy: { createdAt: 'asc' }
        }),
        prisma.sprint.findFirst({ where: { projectId, status: 'active' } })
      ]);

      const columns = statuses.map(s => ({
        id: s.id,
        name: s.name,
        category: s.category,
        color: s.color,
        position: s.position,
        issues: issues.filter(i => i.statusId === s.id)
      }));

      res.json({ data: { columns, activeSprint } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getProjectIssues(req: AuthRequest, res: Response) {
    try {
      const where: any = { projectId: req.params.id };
      if (req.query.sprintId === 'none') where.sprintId = null;
      else if (req.query.sprintId) where.sprintId = String(req.query.sprintId);
      if (req.query.statusId) where.statusId = String(req.query.statusId);
      if (req.query.priority) where.priority = String(req.query.priority);
      if (req.query.type) where.type = String(req.query.type);
      if (req.query.assigneeId) where.assigneeId = String(req.query.assigneeId);

      const page = parseInt(String(req.query.page || '1'));
      const limit = parseInt(String(req.query.limit || '100'));

      const [issues, total] = await Promise.all([
        prisma.issue.findMany({
          where,
          include: {
            status: true,
            assignee: { select: { id: true, name: true, avatarUrl: true } },
            labels: { include: { label: true } },
            _count: { select: { comments: true } }
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.issue.count({ where })
      ]);
      res.json({ data: issues, meta: { page, limit, total } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getProjectSprints(req: AuthRequest, res: Response) {
    try {
      const sprints = await prisma.sprint.findMany({
        where: { projectId: req.params.id },
        orderBy: { createdAt: 'desc' },
        include: {
          issues: {
            select: {
              id: true, status: { select: { category: true } }, storyPoints: true
            }
          }
        }
      });
      res.json({ data: sprints });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
