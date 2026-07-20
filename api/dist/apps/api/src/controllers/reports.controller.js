"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportsController = void 0;
const server_1 = require("../server");
class ReportsController {
    static async summary(req, res) {
        const { projectId } = req.query;
        const issues = await server_1.prisma.issue.findMany({ where: { projectId: String(projectId) } });
        // Basic aggregation
        const total = issues.length;
        res.json({ data: { total, by_status: [], by_type: [], by_priority: [], by_assignee: [] } });
    }
    static async burndown(req, res) {
        const { sprint_id } = req.query;
        res.json({ data: { dates: [], ideal: [], actual: [] } });
    }
    static async velocity(req, res) {
        res.json({ data: { sprints: [], committed: [], completed: [] } });
    }
    static async time(req, res) {
        res.json({ data: { total_hours: 0, by_issue: [], by_user: [] } });
    }
}
exports.ReportsController = ReportsController;
