import { Response } from 'express';
import { prisma } from '../../server';
import { AuthRequest } from '../../shared/middleware/authenticate';
import { SprintService } from './sprints.service';
import { resolveProjectRole } from '../../shared/middleware/projectAccess';

export class SprintsController {
  static async list(req: AuthRequest, res: Response) {
    try {
      if (!req.query.projectId) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
      const role = await resolveProjectRole(req.user!.id, String(req.query.projectId));
      if (!role) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient project permissions' } });
      const sprints = await SprintService.listSprints(String(req.query.projectId));
      res.json({ data: sprints, meta: { total: sprints.length } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async create(req: AuthRequest, res: Response) {
    try {
      const sprint = await SprintService.createSprint(req.body.projectId, req.user!.id, req.body);
      res.status(201).json({ data: sprint });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async get(req: AuthRequest, res: Response) {
    try {
      const sprint = await prisma.sprint.findUnique({
        where: { id: req.params.id },
        include: {
          issues: {
            include: {
              status: true,
              assignee: { select: { id: true, name: true, avatarUrl: true } }
            }
          }
        }
      });
      if (!sprint) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sprint not found' } });
      res.json({ data: sprint });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async update(req: AuthRequest, res: Response) {
    try {
      const sprint = await SprintService.updateSprint(req.params.id, req.body);
      res.json({ data: sprint });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async start(req: AuthRequest, res: Response) {
    try {
      const sprint = await prisma.sprint.findUnique({ where: { id: req.params.id } });
      if (!sprint) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sprint not found' } });

      // Check no other active sprint in this project
      const activeSprint = await prisma.sprint.findFirst({
        where: { projectId: sprint.projectId, status: 'active' }
      });
      if (activeSprint && activeSprint.id !== sprint.id) {
        return res.status(400).json({
          error: { code: 'CONFLICT', message: `Sprint "${activeSprint.name}" is already active. Complete it first.` }
        });
      }

      const updated = await prisma.sprint.update({
        where: { id: req.params.id },
        data: {
          status: 'active',
          startedAt: new Date(),
          startDate: sprint.startDate || new Date(),
          endDate: sprint.endDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
        },
        include: { issues: { include: { status: true } } }
      });
      res.json({ data: updated });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async complete(req: AuthRequest, res: Response) {
    try {
      const sprint = await prisma.sprint.findUnique({
        where: { id: req.params.id },
        include: { issues: { include: { status: true } } }
      });
      if (!sprint) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sprint not found' } });

      // Move unfinished issues back to backlog
      const unfinished = sprint.issues.filter(i => i.status.category !== 'done');
      if (unfinished.length > 0) {
        await prisma.issue.updateMany({
          where: { id: { in: unfinished.map(i => i.id) } },
          data: { sprintId: null }
        });
      }

      const updated = await prisma.sprint.update({
        where: { id: req.params.id },
        data: { status: 'completed', completedAt: new Date() }
      });
      res.json({ data: { ...updated, carriedOver: unfinished.length } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async delete(req: AuthRequest, res: Response) {
    try {
      // Remove issues from sprint first
      await prisma.issue.updateMany({
        where: { sprintId: req.params.id },
        data: { sprintId: null }
      });
      await prisma.sprint.delete({ where: { id: req.params.id } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
