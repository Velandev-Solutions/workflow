"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IssuesController = void 0;
const server_1 = require("../server");
class IssuesController {
    static async list(req, res) {
        const { projectId } = req.query;
        if (!projectId)
            return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
        const issues = await server_1.prisma.issue.findMany({
            where: { projectId: String(projectId) },
            include: { assignee: true, status: true }
        });
        res.json({ data: issues, meta: { total: issues.length } });
    }
    static async create(req, res) {
        const { projectId, title, description, statusId } = req.body;
        // Auto increment issue number
        const project = await server_1.prisma.project.update({
            where: { id: projectId },
            data: { issueCounter: { increment: 1 } }
        });
        const issue = await server_1.prisma.issue.create({
            data: {
                projectId,
                issueNumber: project.issueCounter,
                title,
                description,
                statusId,
                reporterId: req.user.id
            }
        });
        server_1.io.to(`project_${projectId}`).emit('issue:created', issue);
        res.status(201).json({ data: issue });
    }
    static async get(req, res) {
        const issue = await server_1.prisma.issue.findUnique({
            where: { id: req.params.id },
            include: { comments: true, history: true, assignee: true, status: true }
        });
        if (!issue)
            return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Issue not found' } });
        res.json({ data: issue });
    }
    static async updateStatus(req, res) {
        const { statusId } = req.body;
        const issueId = req.params.id;
        const issue = await server_1.prisma.issue.update({
            where: { id: issueId },
            data: { statusId }
        });
        server_1.io.to(`project_${issue.projectId}`).emit('issue:status_changed', issue);
        res.json({ data: issue });
    }
    static async addComment(req, res) {
        const { content } = req.body;
        const issueId = req.params.id;
        const comment = await server_1.prisma.issueComment.create({
            data: {
                issueId,
                content,
                authorId: req.user.id
            }
        });
        const issue = await server_1.prisma.issue.findUnique({ where: { id: issueId } });
        if (issue) {
            server_1.io.to(`project_${issue.projectId}`).emit('comment:added', comment);
        }
        res.status(201).json({ data: comment });
    }
}
exports.IssuesController = IssuesController;
