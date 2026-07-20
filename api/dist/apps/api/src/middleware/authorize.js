"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authorize = void 0;
const server_1 = require("../server");
const authorize = (roles) => {
    return async (req, res, next) => {
        try {
            if (!req.user)
                return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User not found' } });
            const orgMember = await server_1.prisma.orgMember.findFirst({
                where: { userId: req.user.id }
            });
            if (!orgMember || !roles.includes(orgMember.role)) {
                return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient org permissions' } });
            }
            req.user.role = orgMember.role;
            next();
        }
        catch (err) {
            next(err);
        }
    };
};
exports.authorize = authorize;
