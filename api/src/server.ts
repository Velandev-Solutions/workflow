import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import http from 'http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { config } from './config';
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

import authRoutes from './routes/auth.routes';
import projectsRoutes from './routes/projects.routes';
import issuesRoutes from './routes/issues.routes';
import sprintsRoutes from './routes/sprints.routes';
import notificationsRoutes from './routes/notifications.routes';
import reportsRoutes from './routes/reports.routes';
import searchRoutes from './routes/search.routes';
import usersRoutes from './routes/users.routes';
import invitationsRoutes from './routes/invitations.routes';
import plannerRoutes from './routes/planner.routes';
import dailyRoutes from './routes/daily.routes';
import tokensRoutes from './routes/tokens.routes';
import aiBridgeRoutes from './routes/aiBridge.routes';
import { projectTestCaseRoutes, testCaseRoutes } from './routes/testcases.routes';
import { errorHandler } from './middleware/errorHandler';

const app = express();
// Behind nginx on the same machine: use the visitor's own address, so login limits are per person, not shared
app.set('trust proxy', 'loopback');
const server = http.createServer(app);

const isDev = process.env.NODE_ENV !== 'production';

const io = new Server(server, {
  cors: {
    // Mirror the HTTP CORS policy: any localhost port in dev, FRONTEND_URL in prod
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (isDev && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }
      if (origin === config.frontendUrl || origin === 'https://workflow.velandev.in') {
        return callback(null, true);
      }
      callback(new Error(`CORS blocked: ${origin}`));
    },
    methods: ['GET', 'POST'],
    credentials: true
  }
});

const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    // Allow requests with no origin (mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    // In dev: allow any localhost/127.0.0.1 port
    if (isDev && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }
    // Explicitly allow workflow.velandev.in
    if (origin === 'https://workflow.velandev.in') {
      return callback(null, true);
    }
    // In prod: only allow configured FRONTEND_URL
    if (origin === config.frontendUrl) return callback(null, true);
    callback(new Error(`CORS blocked: ${origin}`));
  },
  credentials: true,
};

app.use(cors(corsOptions));
app.use(express.json());
app.use(cookieParser());
app.use(morgan('dev'));

app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'ok', db: 'connected' });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/projects/:id/planner', plannerRoutes);
app.use('/api/v1/projects/:id/test-cases', projectTestCaseRoutes);
app.use('/api/v1/test-cases', testCaseRoutes);
app.use('/api/v1/projects', projectsRoutes);
app.use('/api/v1/issues', issuesRoutes);
app.use('/api/v1/sprints', sprintsRoutes);
app.use('/api/v1/notifications', notificationsRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/search', searchRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/invitations', invitationsRoutes);
app.use('/api/v1/daily', dailyRoutes);
app.use('/api/v1/tokens', tokensRoutes);
app.use('/api/v1/ai-bridge', aiBridgeRoutes);

app.use(errorHandler);

// Sockets must present a valid access token in the handshake
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Unauthorized'));
    const decoded = jwt.verify(token, config.jwtSecret) as { userId: string };
    (socket as any).userId = decoded.userId;
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

io.on('connection', (socket) => {
  const userId = (socket as any).userId as string;
  socket.join(`user_${userId}`);

  socket.on('join_project', async (projectId) => {
    // Only project members (or org owner/admin) may join a project room
    const { resolveProjectRole } = await import('./middleware/projectAccess');
    const role = await resolveProjectRole(userId, String(projectId));
    if (role) socket.join(`project_${projectId}`);
  });

  socket.on('leave_project', (projectId) => {
    socket.leave(`project_${projectId}`);
  });

  socket.on('join_dispatch', async () => {
    const orgMember = await prisma.orgMember.findFirst({ where: { userId }, select: { orgId: true } });
    if (orgMember) socket.join(`dispatch_${orgMember.orgId}`);
  });

  socket.on('leave_dispatch', async () => {
    const orgMember = await prisma.orgMember.findFirst({ where: { userId }, select: { orgId: true } });
    if (orgMember) socket.leave(`dispatch_${orgMember.orgId}`);
  });
});

export { io, app, server };

if (require.main === module) {
  server.listen(config.port, () => {
    console.log(`Server running on port ${config.port}`);
  });
}
