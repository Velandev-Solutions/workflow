import fs from 'fs/promises';
import path from 'path';
import { Response } from 'express';
import { config } from '../config';
import { prisma } from '../server';
import { AuthRequest } from '../middleware/authenticate';
import { IssueService } from '../services/IssueService';
import { NotificationService } from '../services/NotificationService';
import { resolveProjectRole, hasMinRole, visibleProjects } from '../middleware/projectAccess';
import { route, HttpError } from '../utils/http';
import { Criterion, Endpoint, parseList } from '../schemas/taskDetails';
import { MAX_SCREENSHOTS, sendImage, storeImages } from './planner.controller';
import { io } from '../server';

const screenDir = (issueId: string) => path.join(config.uploadDir, 'issues', issueId);

/** What an employee may change on a task somebody else gave them. */
const WORKER_FIELDS = new Set(['endpoints', 'acceptanceCriteria', 'blockedReason']);

/** Employees keep to their own work: they can't hand out tasks or rewrite what they were asked to do. */
async function assertEmployeeEdit(req: AuthRequest) {
  const { assigneeId, sprintId, ...rest } = req.body;
  if ((assigneeId && assigneeId !== req.user!.id) || sprintId) {
    throw new HttpError(403, 'MANAGER_ONLY', 'Only the MD or a project manager can assign work or plan sprints');
  }
  if (!req.params.id) return; // creating their own task

  const issue = await prisma.issue.findUniqueOrThrow({
    where: { id: req.params.id }, select: { reporterId: true, assigneeId: true, acceptanceCriteria: true },
  });
  if (assigneeId !== undefined && assigneeId !== issue.assigneeId && issue.reporterId !== req.user!.id) {
    throw new HttpError(403, 'MANAGER_ONLY', 'Only the MD or a project manager can assign work');
  }
  if (issue.reporterId === req.user!.id) return;
  if (Object.keys(rest).some((k) => !WORKER_FIELDS.has(k))) {
    throw new HttpError(403, 'MANAGER_ONLY', 'Only the MD or a project manager can change this part of the task');
  }
  if (rest.acceptanceCriteria) {
    const texts = (list: any[]) => JSON.stringify(list.map((c) => c.text ?? c));
    if (texts(rest.acceptanceCriteria) !== texts(parseList<Criterion>(issue.acceptanceCriteria))) {
      throw new HttpError(403, 'MANAGER_ONLY', 'You can tick the checklist, but only a manager can change it');
    }
  }
}

function sendError(res: Response, err: any) {
  const known = err instanceof HttpError;
  res.status(known ? err.status : 500).json({ error: { code: known ? err.code : 'SERVER_ERROR', message: err.message } });
}

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const SCREENS = { select: { id: true, issueId: true, filename: true, uploaderId: true }, orderBy: { createdAt: 'asc' } } as const;
/** Enough of a linked task to work against it: who has it, its endpoints and its test results. */
const LINKED = {
  select: {
    id: true, issueNumber: true, title: true, requiredSkill: true, endpoints: true, backendReadyAt: true,
    status: true, assignee: PERSON,
    testCases: { select: { id: true, title: true, status: true, expectedResult: true }, orderBy: { createdAt: 'asc' } },
  },
} as const;
const linkedView = <T extends { endpoints: string }>(i: T) => ({ ...i, endpoints: parseList<Endpoint>(i.endpoints) });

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
        // No filter — only issues from projects the user can see
        where.project = visibleProjects(req.user!.id);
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
      if (req.query.scheduledDate) {
        where.scheduledDate = req.query.scheduledDate === 'none' ? null : String(req.query.scheduledDate);
      }
      const page = Math.max(1, parseInt(String(req.query.page || '1')) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50')) || 50));
      const [issues, total] = await Promise.all([
        prisma.issue.findMany({
          where,
          include: {
            status: true,
            project: { select: { id: true, name: true, key: true, color: true } },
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
      if (!hasMinRole(req.projectRole, 'manager')) await assertEmployeeEdit(req);
      // IssueService emits the socket event and assignment notification
      const issue = await IssueService.createIssue(req.body.projectId, req.user!.id, req.body);
      res.status(201).json({ data: issue });
    } catch (err: any) {
      sendError(res, err);
    }
  }

  static createFeature = route(async (req, res) => {
    res.status(201).json({ data: await IssueService.createFeature(req.body.projectId, req.user!.id, req.body) });
  });

  static setBackendReady = route(async (req, res) => {
    const issue = await IssueService.setBackendReady(req.params.id, req.user!.id, req.body?.ready !== false);
    res.json({ data: { backendReadyAt: issue.backendReadyAt } });
  });

  static addScreens = route(async (req, res) => {
    const issueId = req.params.id;
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if ((await prisma.issueAttachment.count({ where: { issueId } })) + files.length > MAX_SCREENSHOTS) {
      throw new HttpError(400, 'TOO_MANY_FILES', `A task can have at most ${MAX_SCREENSHOTS} images.`);
    }
    const created = [];
    for (const image of await storeImages(screenDir(issueId), files)) {
      created.push(await prisma.issueAttachment.create({
        data: {
          issueId, uploaderId: req.user!.id, filename: image.filename, fileUrl: image.storedName,
          fileSize: image.size, mimeType: image.mimeType,
        },
        select: SCREENS.select,
      }));
    }
    res.status(201).json({ data: created });
  });

  private static async findScreen(req: AuthRequest) {
    const screen = await prisma.issueAttachment.findFirst({ where: { id: req.params.screenId, issueId: req.params.id } });
    if (!screen) throw new HttpError(404, 'NOT_FOUND', 'Image not found');
    return screen;
  }

  static getScreen = route(async (req, res) => {
    const screen = await IssuesController.findScreen(req);
    sendImage(res, path.join(screenDir(screen.issueId), screen.fileUrl), screen.mimeType);
  });

  static deleteScreen = route(async (req, res) => {
    const screen = await IssuesController.findScreen(req);
    if (screen.uploaderId !== req.user!.id && !hasMinRole(req.projectRole, 'manager')) {
      throw new HttpError(403, 'FORBIDDEN', 'You can only remove images you added');
    }
    await prisma.issueAttachment.delete({ where: { id: screen.id } });
    await fs.unlink(path.join(screenDir(screen.issueId), screen.fileUrl)).catch(() => {});
    res.json({ data: { success: true } });
  });

  static async get(req: AuthRequest, res: Response) {
    try {
      const issue = await prisma.issue.findUnique({
        where: { id: req.params.id },
        include: {
          status: true,
          assignee: { select: { id: true, name: true, avatarUrl: true, email: true } },
          reporter: { select: { id: true, name: true, avatarUrl: true } },
          sprint: true,
          project: { select: { id: true, name: true, key: true, brief: {
            select: { repoUrl: true, screenshots: { select: { id: true, filename: true, caption: true } } }
          } } },
          parent: {
            select: {
              id: true, issueNumber: true, title: true, type: true, userStory: true, acceptanceCriteria: true,
              uiScreenUrl: true, attachments: SCREENS
            }
          },
          attachments: SCREENS,
          links: { where: { linkType: 'blocks' }, select: { targetIssue: LINKED } },
          linkedFrom: { where: { linkType: 'blocks' }, select: { sourceIssue: LINKED } },
          labels: { include: { label: true } },
          comments: {
            include: { author: { select: { id: true, name: true, avatarUrl: true } } },
            orderBy: { createdAt: 'asc' }
          },
          history: {
            include: { user: { select: { id: true, name: true, avatarUrl: true } } },
            orderBy: { createdAt: 'desc' }
          },
          subtasks: { ...LINKED, orderBy: { issueNumber: 'asc' } },
          _count: { select: { comments: true, attachments: true } }
        }
      });
      if (!issue) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });
      const { links, linkedFrom, parent, project: { brief, ...project }, ...rest } = issue;
      const shotIds = new Set(parseList<string>(issue.referenceScreenshotIds));
      res.json({
        data: {
          ...rest,
          project,
          acceptanceCriteria: parseList<Criterion>(issue.acceptanceCriteria),
          endpoints: parseList<Endpoint>(issue.endpoints),
          projectRepoUrl: brief?.repoUrl ?? null,
          briefScreens: (brief?.screenshots ?? []).filter((s) => shotIds.has(s.id)),
          parent: parent && { ...parent, acceptanceCriteria: parseList<Criterion>(parent.acceptanceCriteria) },
          subtasks: issue.subtasks.map(linkedView),
          waitingFor: linkedFrom.map((l) => linkedView(l.sourceIssue)),
          neededBy: links.map((l) => linkedView(l.targetIssue)),
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async update(req: AuthRequest, res: Response) {
    try {
      if (!hasMinRole(req.projectRole, 'manager')) await assertEmployeeEdit(req);
      // IssueService emits the socket event and assignment notification
      const issue = await IssueService.updateIssue(req.params.id, req.body, req.user!.id);
      res.json({ data: issue });
    } catch (err: any) {
      sendError(res, err);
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
      await fs.rm(screenDir(issue.id), { recursive: true, force: true }).catch(() => {});
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async updateStatus(req: AuthRequest, res: Response) {
    try {
      if (!hasMinRole(req.projectRole, 'manager')) {
        // The manager checks the results of a story's tasks and closes it
        const closingStory = await prisma.issue.count({
          where: { id: req.params.id, subtasks: { some: {} }, project: { statuses: { some: { id: req.body.statusId, category: 'done' } } } }
        });
        if (closingStory) throw new HttpError(403, 'MANAGER_ONLY', 'Only the MD or a project manager can mark a story done');
      }
      // IssueService validates the status, stamps timestamps, notifies the reporter
      const issue = await IssueService.updateStatus(req.params.id, req.body.statusId, req.user!.id);
      res.json({ data: issue });
    } catch (err: any) {
      sendError(res, err);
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
      const label = await prisma.label.findFirst({
        where: { id: String(req.body.labelId), project: { issues: { some: { id: req.params.id } } } },
        select: { id: true }
      });
      if (!label) return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Label does not belong to this project' } });
      await prisma.issueLabel.create({
        data: { issueId: req.params.id, labelId: label.id }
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
