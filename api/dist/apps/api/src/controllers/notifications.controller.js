"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsController = void 0;
const server_1 = require("../server");
class NotificationsController {
    static async list(req, res) {
        const notifications = await server_1.prisma.notification.findMany({
            where: { userId: req.user.id },
            orderBy: { createdAt: 'desc' }
        });
        res.json({ data: notifications, meta: { total: notifications.length } });
    }
    static async readAll(req, res) {
        await server_1.prisma.notification.updateMany({
            where: { userId: req.user.id, readAt: null },
            data: { readAt: new Date() }
        });
        res.json({ data: { message: 'All notifications marked as read' } });
    }
    static async read(req, res) {
        const notification = await server_1.prisma.notification.update({
            where: { id: req.params.id },
            data: { readAt: new Date() }
        });
        res.json({ data: notification });
    }
}
exports.NotificationsController = NotificationsController;
