import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../server';
import { authenticate, API_TOKEN_SCOPES, TASK_SCOPES } from '../middleware/authenticate';
import { route, HttpError } from '../utils/http';
import { hashToken } from '../utils/tokens';

const router = Router();
router.use(authenticate);

const createTokenSchema = z.object({
  name: z.string().trim().min(2, 'Give this connection a clear name').max(80),
  scopes: z.array(z.enum(API_TOKEN_SCOPES)).min(1, 'Pick at least one scope'),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

async function tokenOwner(userId: string) {
  const [orgMember, managedProject] = await Promise.all([
    prisma.orgMember.findFirst({ where: { userId }, select: { orgId: true, role: true } }),
    prisma.projectMember.findFirst({
      where: { userId, role: { in: ['owner', 'manager'] } },
      select: { id: true },
    }),
  ]);
  if (!orgMember) throw new HttpError(403, 'FORBIDDEN', 'Not an organization member');
  const runsProjects = orgMember.role === 'owner' || orgMember.role === 'admin' || !!managedProject;
  return { ...orgMember, scopes: (runsProjects ? API_TOKEN_SCOPES : TASK_SCOPES) as readonly string[] };
}

function parseScopes(raw: string): string[] {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

router.get(
  '/',
  route(async (req, res) => {
    const orgMember = await tokenOwner(req.user!.id);
    const isAdmin = orgMember.role === 'owner' || orgMember.role === 'admin';
    const tokens = await prisma.apiToken.findMany({
      where: {
        orgId: orgMember.orgId,
        ...(isAdmin ? {} : { userId: req.user!.id }),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    res.json({
      data: tokens.map((t) => ({ ...t, scopes: parseScopes(t.scopes) })),
      meta: { availableScopes: orgMember.scopes },
    });
  }),
);

router.post(
  '/',
  route(async (req, res) => {
    const orgMember = await tokenOwner(req.user!.id);
    const input = createTokenSchema.parse(req.body);
    if (input.scopes.some((s) => !orgMember.scopes.includes(s))) {
      throw new HttpError(403, 'FORBIDDEN', 'Only the MD and project managers can let an AI plan or hand out work');
    }
    const rawSecret = crypto.randomBytes(24).toString('hex');
    const rawToken = `fd_live_${rawSecret}`;
    const prefix = rawToken.slice(0, 14);
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 86_400_000)
      : null;

    const record = await prisma.apiToken.create({
      data: {
        orgId: orgMember.orgId,
        userId: req.user!.id,
        name: input.name,
        prefix,
        tokenHash: hashToken(rawToken),
        scopes: JSON.stringify([...new Set(input.scopes)]),
        expiresAt,
      },
      select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true, createdAt: true },
    });

    await prisma.auditLog.create({
      data: {
        orgId: orgMember.orgId,
        actorId: req.user!.id,
        action: 'api_token.created',
        targetType: 'api_token',
        targetId: record.id,
        metadata: JSON.stringify({ name: input.name, prefix, scopes: input.scopes }),
      },
    });

    res.status(201).json({
      data: { ...record, scopes: parseScopes(record.scopes), token: rawToken },
    });
  }),
);

router.delete(
  '/:id',
  route(async (req, res) => {
    const orgMember = await tokenOwner(req.user!.id);
    const isAdmin = orgMember.role === 'owner' || orgMember.role === 'admin';
    const existing = await prisma.apiToken.findFirst({
      where: { id: req.params.id, orgId: orgMember.orgId },
    });
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Token not found');
    if (!isAdmin && existing.userId !== req.user!.id) {
      throw new HttpError(403, 'FORBIDDEN', 'You can only revoke your own tokens');
    }
    await prisma.apiToken.update({ where: { id: existing.id }, data: { revokedAt: new Date() } });
    await prisma.auditLog.create({
      data: {
        orgId: orgMember.orgId,
        actorId: req.user!.id,
        action: 'api_token.revoked',
        targetType: 'api_token',
        targetId: existing.id,
        metadata: JSON.stringify({ prefix: existing.prefix }),
      },
    });
    res.json({ data: { success: true } });
  }),
);

export default router;
