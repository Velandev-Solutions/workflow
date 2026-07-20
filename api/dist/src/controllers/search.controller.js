"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SearchController = void 0;
const server_1 = require("../server");
class SearchController {
    static async search(req, res) {
        const { q, type } = req.query;
        if (!q || typeof q !== 'string')
            return res.json({ data: [] });
        // Dummy search across issues for now
        const issues = await server_1.prisma.issue.findMany({
            where: {
                title: { contains: q }
            },
            take: 10
        });
        res.json({ data: issues });
    }
}
exports.SearchController = SearchController;
