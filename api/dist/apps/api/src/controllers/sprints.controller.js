"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SprintsController = void 0;
const server_1 = require("../server");
class SprintsController {
    static async list(req, res) {
        const { projectId } = req.query;
        if (!projectId)
            return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'projectId required' } });
        const sprints = await server_1.prisma.sprint.findMany({
            where: { projectId: String(projectId) }
        });
        res.json({ data: sprints, meta: { total: sprints.length } });
    }
    static async create(req, res) {
        const { projectId, name, goal, startDate, endDate } = req.body;
        const sprint = await server_1.prisma.sprint.create({
            data: {
                projectId,
                name,
                goal,
                startDate: startDate ? new Date(startDate) : null,
                endDate: endDate ? new Date(endDate) : null,
                createdBy: req.user.id
            }
        });
        res.status(201).json({ data: sprint });
    }
    static async start(req, res) {
        const sprint = await server_1.prisma.sprint.update({
            where: { id: req.params.id },
            data: { status: 'active', startedAt: new Date() }
        });
        res.json({ data: sprint });
    }
    static async complete(req, res) {
        const sprint = await server_1.prisma.sprint.update({
            where: { id: req.params.id },
            data: { status: 'completed', completedAt: new Date() }
        });
        res.json({ data: sprint });
    }
}
exports.SprintsController = SprintsController;
