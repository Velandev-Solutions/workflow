"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectsController = void 0;
const server_1 = require("../server");
class ProjectsController {
    static async list(req, res) {
        const projects = await server_1.prisma.project.findMany({
            where: { members: { some: { userId: req.user.id } } }
        });
        res.json({ data: projects, meta: { total: projects.length } });
    }
    static async create(req, res) {
        const { name, key, description, template } = req.body;
        const orgMember = await server_1.prisma.orgMember.findFirst({ where: { userId: req.user.id } });
        if (!orgMember)
            return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not an org member' } });
        const project = await server_1.prisma.project.create({
            data: {
                orgId: orgMember.orgId,
                name,
                key,
                description,
                template,
                createdBy: req.user.id,
                members: {
                    create: { userId: req.user.id, role: 'owner' }
                }
            }
        });
        res.status(201).json({ data: project });
    }
    static async get(req, res) {
        const project = await server_1.prisma.project.findUnique({
            where: { id: req.params.id },
            include: { members: true, statuses: true, labels: true }
        });
        if (!project)
            return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found' } });
        res.json({ data: project });
    }
}
exports.ProjectsController = ProjectsController;
