import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { prisma } from '../server';
import { hashToken } from '../utils/tokens';

/** Everyone may give these to their AI: it then works on the board as that person, with that person's permissions. */
export const TASK_SCOPES = ['tasks:read', 'tasks:write'] as const;

export const API_TOKEN_SCOPES = [
  ...TASK_SCOPES,
  'context:read',
  'projects:write',
  'plans:import',
  'daily:assign',
  'daily:publish',
] as const;

export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role?: string;
    authType?: 'jwt' | 'api_token';
    tokenId?: string;
    tokenPrefix?: string;
    tokenScopes?: string[];
    orgId?: string;
  };
  /** Effective role on the project, set by the guards in projectAccess.ts */
  projectRole?: string;
}

/** Strict JWT-only auth (used for browser sessions & managing API tokens). */
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing token' } });
    }

    const token = authHeader.split(' ')[1];
    if (token.startsWith('fd_live_')) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'API tokens are not allowed on this endpoint' } });
    }
    const decoded = jwt.verify(token, config.jwtSecret) as { userId: string };

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User disabled or not found' } });
    }

    req.user = { id: user.id, email: user.email, authType: 'jwt' };
    next();
  } catch {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' } });
  }
};

/**
 * Accepts either a normal session JWT (full access capped by user RBAC) or a
 * scoped personal API token ("fd_live_...") for remote AI connections.
 */
export const authenticateFlexible = (requiredScopes: ApiTokenScope[] = []) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader?.startsWith('Bearer ')) {
        return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing bearer token' } });
      }
      const raw = authHeader.slice('Bearer '.length).trim();

      if (raw.startsWith('fd_live_')) {
        const record = await prisma.apiToken.findUnique({
          where: { tokenHash: hashToken(raw) },
          include: { user: { select: { id: true, email: true, isActive: true } } },
        });
        if (!record || record.revokedAt) {
          return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'API token is invalid or revoked' } });
        }
        if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
          return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'API token has expired' } });
        }
        if (!record.user || !record.user.isActive) {
          return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token owner is disabled' } });
        }
        let scopes: string[] = [];
        try {
          const parsed = JSON.parse(record.scopes || '[]');
          scopes = Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
        } catch {
          scopes = [];
        }
        const missing = requiredScopes.filter((s) => !scopes.includes(s));
        if (missing.length > 0) {
          return res.status(403).json({
            error: { code: 'INSUFFICIENT_SCOPE', message: `Missing required token scope(s): ${missing.join(', ')}` },
          });
        }

        // Best-effort last-used timestamp
        prisma.apiToken
          .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
          .catch(() => {});

        req.user = {
          id: record.user.id,
          email: record.user.email,
          authType: 'api_token',
          tokenId: record.id,
          tokenPrefix: record.prefix,
          tokenScopes: scopes,
          orgId: record.orgId,
        };
        return next();
      }

      // Fallback to regular JWT
      const decoded = jwt.verify(raw, config.jwtSecret) as { userId: string };
      const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
      if (!user || !user.isActive) {
        return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User disabled or not found' } });
      }
      req.user = { id: user.id, email: user.email, authType: 'jwt' };
      return next();
    } catch {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' } });
    }
  };
};
