"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.projectAccess = void 0;
const server_1 = require("../server");
const projectAccess = (roles = ['owner', 'manager', 'member', 'viewer']) => {
    return async (req, res, next) => {
        try {
            const projectId = req.params.id || req.params.projectId || req.params.pid;
            if (!projectId || !req.user)
                return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Missing project ID' } });
            const member = await server_1.prisma.projectMember.findFirst({
                where: { projectId, userId: req.user.id }
            });
            if (!member || !roles.includes(member.role)) {
                return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient project permissions' } });
            }
            next();
        }
        catch (err) {
            next(err);
        }
    };
};
exports.projectAccess = projectAccess;
