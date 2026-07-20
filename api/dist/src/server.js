"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.io = exports.prisma = void 0;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const morgan_1 = __importDefault(require("morgan"));
const http_1 = __importDefault(require("http"));
const socket_io_1 = require("socket.io");
const config_1 = require("./config");
const client_1 = require("@prisma/client");
exports.prisma = new client_1.PrismaClient();
const auth_routes_1 = __importDefault(require("./routes/auth.routes"));
const projects_routes_1 = __importDefault(require("./routes/projects.routes"));
const issues_routes_1 = __importDefault(require("./routes/issues.routes"));
const sprints_routes_1 = __importDefault(require("./routes/sprints.routes"));
const notifications_routes_1 = __importDefault(require("./routes/notifications.routes"));
const reports_routes_1 = __importDefault(require("./routes/reports.routes"));
const search_routes_1 = __importDefault(require("./routes/search.routes"));
const errorHandler_1 = require("./middleware/errorHandler");
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
const io = new socket_io_1.Server(server, {
    cors: {
        origin: config_1.config.frontendUrl,
        methods: ['GET', 'POST']
    }
});
exports.io = io;
app.use((0, cors_1.default)({ origin: config_1.config.frontendUrl, credentials: true }));
app.use(express_1.default.json());
app.use((0, morgan_1.default)('dev'));
app.get('/api/v1/health', (req, res) => {
    res.json({ status: 'ok', db: 'connected' });
});
app.use('/api/v1/auth', auth_routes_1.default);
app.use('/api/v1/projects', projects_routes_1.default);
app.use('/api/v1/issues', issues_routes_1.default);
app.use('/api/v1/sprints', sprints_routes_1.default);
app.use('/api/v1/notifications', notifications_routes_1.default);
app.use('/api/v1/reports', reports_routes_1.default);
app.use('/api/v1/search', search_routes_1.default);
app.use(errorHandler_1.errorHandler);
io.on('connection', (socket) => {
    console.log('Socket connected:', socket.id);
    socket.on('join_project', (projectId) => {
        socket.join(`project_${projectId}`);
    });
    socket.on('disconnect', () => {
        console.log('Socket disconnected:', socket.id);
    });
});
if (require.main === module) {
    server.listen(config_1.config.port, () => {
        console.log(`Server running on port ${config_1.config.port}`);
    });
}
