import { Response } from 'express';
import { prisma } from '../server';
import { AuthRequest } from '../middleware/authenticate';
import { visibleProjects } from '../middleware/projectAccess';

export class SearchController {
  static async search(req: AuthRequest, res: Response) {
    try {
      const { q, type } = req.query;
      if (!q || typeof q !== 'string' || q.trim().length === 0) {
        return res.json({ data: { issues: [], projects: [] } });
      }

      const query = q.trim();

      const [issues, projects] = await Promise.all([
        prisma.issue.findMany({
          where: {
            title: { contains: query },
            project: visibleProjects(req.user!.id)
          },
          take: 10,
          include: {
            status: true,
            assignee: { select: { id: true, name: true, avatarUrl: true } },
            project: { select: { id: true, name: true, key: true } }
          },
          orderBy: { updatedAt: 'desc' }
        }),
        prisma.project.findMany({
          where: {
            name: { contains: query },
            ...visibleProjects(req.user!.id)
          },
          take: 5,
          select: { id: true, name: true, key: true, color: true, status: true }
        })
      ]);

      res.json({ data: { issues, projects } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SEARCH_FAILED', message: err.message } });
    }
  }
}
