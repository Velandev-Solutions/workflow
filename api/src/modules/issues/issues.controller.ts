import { Response } from 'express';
import { prisma } from '../../server';
import { AuthRequest } from '../../shared/middleware/authenticate';
import { IssueService } from './issues.service';
import { NotificationService } from '../notifications/notifications.service';
import { resolveProjectRole } from '../../shared/middleware/projectAccess';
import { io } from '../../server';

export class IssuesController {
  static async list(req: AuthRequest, res: Response) {
    try {
      const where: any = {};
      if (req.query.projectId) {
        // Explicit project filter — must be a member (or org owner/admin)
        const role = await resolveProjectRole(req.user!.id, String(req.query.projectId));
        if (!role) {
          return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient project permissions' } });
        }
        where.projectId = String(req.query.projectId);
      } else {
        // No filter — only issues from projects the user belongs to
        where.project = { members: { some: { userId: req.user!.id } } };
      }
      if (req.query.assigneeId) {
        where.assigneeId = req.query.assigneeId === 'me' ? req.user!.id : String(req.query.assigneeId);
      }
      if (req.query.statusId) where.statusId = String(req.query.statusId);
      if (req.query.priority) where.priority = String(req.query.priority);
      if (req.query.type) where.type = String(req.query.type);
      if (req.query.sprintId) {
        where.sprintId = req.query.sprintId === 'none' ? null : String(req.query.sprintId);
      }
      const page = Math.max(1, parseInt(String(req.query.page || '1')) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50')) || 50));
      const [issues, total] = await Promise.all([
        prisma.issue.findMany({
          where,
          include: {
            status: true,
            assignee: { select: { id: true, name: true, avatarUrl: true, email: true } },
            reporter: { select: { id: true, name: true, avatarUrl: true } },
            labels: { include: { label: true } },
            sprint: true,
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

  static async create(req: AuthRequest, res: Response) {
    try {
      // IssueService emits the socket event and assignment notification
      const issue = await IssueService.createIssue(req.body.projectId, req.user!.id, req.body);
      res.status(201).json({ data: issue });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async get(req: AuthRequest, res: Response) {
    try {
      const issue = await prisma.issue.findUnique({
        where: { id: req.params.id },
        include: {
          status: true,
          assignee: { select: { id: true, name: true, avatarUrl: true, email: true } },
          reporter: { select: { id: true, name: true, avatarUrl: true } },
          sprint: true,
          project: { select: { id: true, name: true, key: true } },
          labels: { include: { label: true } },
          comments: {
            include: { author: { select: { id: true, name: true, avatarUrl: true } } },
            orderBy: { createdAt: 'asc' }
          },
          history: {
            include: { user: { select: { id: true, name: true, avatarUrl: true } } },
            orderBy: { createdAt: 'desc' }
          },
          subtasks: { include: { status: true, assignee: { select: { id: true, name: true, avatarUrl: true } } } },
          _count: { select: { comments: true, attachments: true } }
        }
      });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });
      res.json({ data: issue });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async update(req: AuthRequest, res: Response) {
    try {
      // IssueService emits the socket event and assignment notification
      const issue = await IssueService.updateIssue(req.params.id, req.body, req.user!.id);
      res.json({ data: issue });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async delete(req: AuthRequest, res: Response) {
    try {
      const issue = await prisma.issue.findUnique({ where: { id: req.params.id } });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });
      // Delete related records first
      await prisma.issueLabel.deleteMany({ where: { issueId: req.params.id } });
      await prisma.issueHistory.deleteMany({ where: { issueId: req.params.id } });
      await prisma.timeLog.deleteMany({ where: { issueId: req.params.id } });
      await prisma.issueComment.deleteMany({ where: { issueId: req.params.id } });
      await prisma.issueAttachment.deleteMany({ where: { issueId: req.params.id } });
      await prisma.issueLink.deleteMany({
        where: { OR: [{ sourceIssueId: req.params.id }, { targetIssueId: req.params.id }] }
      });
      await prisma.issue.delete({ where: { id: req.params.id } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async updateStatus(req: AuthRequest, res: Response) {
    try {
      // IssueService validates the status, stamps timestamps, notifies the reporter
      const issue = await IssueService.updateStatus(req.params.id, req.body.statusId, req.user!.id);
      res.json({ data: issue });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async assignToSprint(req: AuthRequest, res: Response) {
    try {
      const { sprintId } = req.body;
      if (sprintId) {
        const [sprint, issue] = await Promise.all([
          prisma.sprint.findUnique({ where: { id: sprintId }, select: { projectId: true } }),
          prisma.issue.findUnique({ where: { id: req.params.id }, select: { projectId: true } })
        ]);
        if (!sprint || !issue || sprint.projectId !== issue.projectId) {
          return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Sprint does not belong to this project' } });
        }
      }
      const issue = await prisma.issue.update({
        where: { id: req.params.id },
        data: { sprintId: sprintId || null },
        include: { status: true, assignee: { select: { id: true, name: true, avatarUrl: true } } }
      });
      res.json({ data: issue });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async logTime(req: AuthRequest, res: Response) {
    try {
      const { hours, description, loggedDate } = req.body;
      const parsedHours = parseFloat(hours);
      if (!Number.isFinite(parsedHours) || parsedHours <= 0 || parsedHours > 24) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'hours must be between 0 and 24' } });
      }
      const log = await prisma.timeLog.create({
        data: {
          issueId: req.params.id,
          userId: req.user!.id,
          hours: parsedHours,
          description: description || null,
          loggedDate: loggedDate ? new Date(loggedDate) : new Date()
        },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } }
      });
      // Update total logged hours
      const allLogs = await prisma.timeLog.findMany({ where: { issueId: req.params.id } });
      const totalHours = allLogs.reduce((sum, l) => sum + l.hours, 0);
      await prisma.issue.update({ where: { id: req.params.id }, data: { loggedHours: totalHours } });
      res.status(201).json({ data: log });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getTimeLogs(req: AuthRequest, res: Response) {
    try {
      const logs = await prisma.timeLog.findMany({
        where: { issueId: req.params.id },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        orderBy: { loggedDate: 'desc' }
      });
      res.json({ data: logs });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async addLabel(req: AuthRequest, res: Response) {
    try {
      await prisma.issueLabel.create({
        data: { issueId: req.params.id, labelId: req.body.labelId }
      });
      res.status(201).json({ data: { success: true } });
    } catch (err: any) {
      if (err.code === 'P2002') return res.json({ data: { success: true } }); // already exists
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async removeLabel(req: AuthRequest, res: Response) {
    try {
      await prisma.issueLabel.delete({
        where: { issueId_labelId: { issueId: req.params.id, labelId: req.params.labelId } }
      });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async getComments(req: AuthRequest, res: Response) {
    try {
      const comments = await prisma.issueComment.findMany({
        where: { issueId: req.params.id },
        include: {
          author: { select: { id: true, name: true, avatarUrl: true } },
          replies: { include: { author: { select: { id: true, name: true, avatarUrl: true } } } }
        },
        orderBy: { createdAt: 'asc' }
      });
      res.json({ data: comments });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async addComment(req: AuthRequest, res: Response) {
    try {
      const issue = await prisma.issue.findUnique({
        where: { id: req.params.id },
        select: { projectId: true, title: true, reporterId: true, assigneeId: true }
      });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });

      const comment = await prisma.issueComment.create({
        data: {
          issueId: req.params.id,
          authorId: req.user!.id,
          content: req.body.content,
          parentId: req.body.parentId || null
        },
        include: {
          author: { select: { id: true, name: true, avatarUrl: true } }
        }
      });

      // Notify reporter and assignee (except the author)
      const recipients = [...new Set([issue.reporterId, issue.assigneeId])]
        .filter((uid): uid is string => !!uid && uid !== req.user!.id);
      for (const uid of recipients) {
        const notification = await NotificationService.create(
          uid,
          'issue_commented',
          `${comment.author.name} commented on "${issue.title}"`,
          req.body.content.slice(0, 200),
          { issueId: req.params.id, projectId: issue.projectId }
        ).catch(() => null);
        if (notification) io.to(`user_${uid}`).emit('notification', notification);
      }

      io.to(`project_${issue.projectId}`).emit('comment:added', comment);
      res.status(201).json({ data: comment });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async updateComment(req: AuthRequest, res: Response) {
    try {
      const existing = await prisma.issueComment.findUnique({ where: { id: req.params.commentId } });
      if (!existing || existing.issueId !== req.params.id) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Comment not found' } });
      }
      if (existing.authorId !== req.user!.id) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You can only edit your own comments' } });
      }
      const comment = await prisma.issueComment.update({
        where: { id: req.params.commentId },
        data: { content: req.body.content, isEdited: true },
        include: { author: { select: { id: true, name: true, avatarUrl: true } } }
      });
      res.json({ data: comment });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async deleteComment(req: AuthRequest, res: Response) {
    try {
      const existing = await prisma.issueComment.findUnique({
        where: { id: req.params.commentId },
        include: { issue: { select: { projectId: true } } }
      });
      if (!existing || existing.issueId !== req.params.id) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Comment not found' } });
      }
      // Author may delete their own comment; managers+ may moderate
      if (existing.authorId !== req.user!.id) {
        const role = await resolveProjectRole(req.user!.id, existing.issue.projectId);
        if (role !== 'manager' && role !== 'owner') {
          return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You can only delete your own comments' } });
        }
      }
      await prisma.issueComment.deleteMany({ where: { parentId: req.params.commentId } });
      await prisma.issueComment.delete({ where: { id: req.params.commentId } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
