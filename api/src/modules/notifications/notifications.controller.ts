import { Response } from 'express';
import { prisma } from '../../server';
import { AuthRequest } from '../../shared/middleware/authenticate';

export class NotificationsController {
  static async list(req: AuthRequest, res: Response) {
    try {
      const page = parseInt(String(req.query.page || '1'));
      const limit = parseInt(String(req.query.limit || '20'));
      const [notifications, total, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where: { userId: req.user!.id },
          orderBy: [{ readAt: 'asc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.notification.count({ where: { userId: req.user!.id } }),
        prisma.notification.count({ where: { userId: req.user!.id, readAt: null } })
      ]);
      res.json({ data: notifications, meta: { page, limit, total, unreadCount } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getUnreadCount(req: AuthRequest, res: Response) {
    try {
      const count = await prisma.notification.count({
        where: { userId: req.user!.id, readAt: null }
      });
      res.json({ data: { count } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async markRead(req: AuthRequest, res: Response) {
    try {
      const { count } = await prisma.notification.updateMany({
        where: { id: req.params.id, userId: req.user!.id },
        data: { readAt: new Date() }
      });
      if (count === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Notification not found' } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async markAllRead(req: AuthRequest, res: Response) {
    try {
      await prisma.notification.updateMany({
        where: { userId: req.user!.id, readAt: null },
        data: { readAt: new Date() }
      });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async delete(req: AuthRequest, res: Response) {
    try {
      const { count } = await prisma.notification.deleteMany({
        where: { id: req.params.id, userId: req.user!.id }
      });
      if (count === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Notification not found' } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
