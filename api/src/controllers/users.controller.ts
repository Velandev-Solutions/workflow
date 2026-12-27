import { Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../server';
import { AuthRequest } from '../middleware/authenticate';
import bcrypt from 'bcrypt';
import { generateToken } from '../utils/tokens';
import { EmailService } from '../services/EmailService';
import { config } from '../config';

export class UsersController {
  static async me(req: AuthRequest, res: Response) {
    try {
      const [user, orgMember] = await Promise.all([
        prisma.user.findUnique({
          where: { id: req.user!.id },
          select: {
            id: true, email: true, name: true, avatarUrl: true,
            bio: true, timezone: true, isEmailVerified: true,
            createdAt: true, lastLoginAt: true, isActive: true
          }
        }),
        prisma.orgMember.findFirst({ where: { userId: req.user!.id }, select: { role: true, orgId: true } })
      ]);
      res.json({ data: { ...user, orgRole: orgMember?.role || 'member', orgId: orgMember?.orgId } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async updateMe(req: AuthRequest, res: Response) {
    try {
      const { name, bio, timezone, avatarUrl } = req.body;
      const data: any = {};
      if (name !== undefined) data.name = name;
      if (bio !== undefined) data.bio = bio;
      if (timezone !== undefined) data.timezone = timezone;
      if (avatarUrl !== undefined) data.avatarUrl = avatarUrl;

      const user = await prisma.user.update({
        where: { id: req.user!.id },
        data,
        select: { id: true, email: true, name: true, avatarUrl: true, bio: true, timezone: true }
      });
      res.json({ data: user });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async changePassword(req: AuthRequest, res: Response) {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
      if (!user) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });

      const valid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!valid) return res.status(400).json({ error: { code: 'INVALID_PASSWORD', message: 'Current password is incorrect' } });

      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'New password must be at least 6 characters' } });
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);
      await prisma.user.update({ where: { id: req.user!.id }, data: { passwordHash } });
      res.json({ data: { success: true } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async search(req: AuthRequest, res: Response) {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) return res.json({ data: [] });
      const orgMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!orgMember) return res.json({ data: [] });
      const users = await prisma.user.findMany({
        where: {
          OR: [{ name: { contains: q } }, { email: { contains: q } }],
          isActive: true,
          // Only surface users from the caller's own org
          orgMembers: { some: { orgId: orgMember.orgId } }
        },
        select: { id: true, name: true, email: true, avatarUrl: true },
        take: 10
      });
      res.json({ data: users });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** List all users in the org — available to all org members */
  static async list(req: AuthRequest, res: Response) {
    try {
      const orgMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!orgMember) return res.json({ data: [] });

      const members = await prisma.orgMember.findMany({
        where: { orgId: orgMember.orgId },
        include: {
          user: {
            select: {
              id: true, name: true, email: true, avatarUrl: true,
              isActive: true, createdAt: true, lastLoginAt: true
            }
          }
        },
        orderBy: { joinedAt: 'asc' }
      });
      res.json({ data: members.map(m => ({ ...m.user, orgRole: m.role, joinedAt: m.joinedAt })) });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** ADMIN: change a user's org role */
  static async updateOrgRole(req: AuthRequest, res: Response) {
    try {
      const { role } = req.body;
      const VALID_ROLES = ['owner', 'admin', 'member'];
      if (!VALID_ROLES.includes(role)) {
        return res.status(400).json({ error: { code: 'INVALID_ROLE', message: `Role must be one of: ${VALID_ROLES.join(', ')}` } });
      }

      // Prevent demoting the last owner
      if (role !== 'owner') {
        const actorMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
        const targetMember = await prisma.orgMember.findFirst({ where: { userId: req.params.userId } });
        if (!actorMember || !targetMember) {
          return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found in org' } });
        }
        if (targetMember.role === 'owner') {
          const ownerCount = await prisma.orgMember.count({ where: { orgId: actorMember.orgId, role: 'owner' } });
          if (ownerCount <= 1) {
            return res.status(400).json({ error: { code: 'CANNOT_DEMOTE', message: 'Cannot remove the last owner' } });
          }
        }
      }

      const actorOrgMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!actorOrgMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in org' } });

      const target = await prisma.orgMember.findUnique({
        where: { orgId_userId: { orgId: actorOrgMember.orgId, userId: req.params.userId } }
      });
      if (!target) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found in org' } });
      // Only an MD can make someone an MD, or change one
      if (actorOrgMember.role !== 'owner' && (role === 'owner' || target.role === 'owner')) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an MD can change who is an MD' } });
      }

      const updated = await prisma.orgMember.update({
        where: { orgId_userId: { orgId: actorOrgMember.orgId, userId: req.params.userId } },
        data: { role }
      });
      res.json({ data: updated });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** ADMIN: deactivate/activate a user */
  static async setActive(req: AuthRequest, res: Response) {
    try {
      const { isActive } = req.body;
      if (req.params.userId === req.user!.id) {
        return res.status(400).json({ error: { code: 'CANNOT_DEACTIVATE_SELF', message: 'Cannot deactivate your own account' } });
      }
      // Target must belong to the actor's org
      const actorMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      const targetMember = actorMember && await prisma.orgMember.findUnique({
        where: { orgId_userId: { orgId: actorMember.orgId, userId: req.params.userId } }
      });
      if (!targetMember) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found in your organization' } });
      }
      const user = await prisma.user.update({
        where: { id: req.params.userId },
        data: { isActive: Boolean(isActive) },
        select: { id: true, name: true, email: true, isActive: true }
      });
      res.json({ data: user });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** ADMIN: create a new user directly (bypasses invite flow) */
  static async createUser(req: AuthRequest, res: Response) {
    try {
      const { name, email, role = 'member', sendInvite = true } = req.body;
      if (!name || !email) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'name and email are required' } });
      }

      const actorMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!actorMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in an org' } });
      if (!['owner', 'admin', 'member'].includes(role)) {
        return res.status(400).json({ error: { code: 'INVALID_ROLE', message: 'Unknown role' } });
      }
      if (role === 'owner' && actorMember.role !== 'owner') {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an MD can add another MD' } });
      }

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        return res.status(409).json({ error: { code: 'CONFLICT', message: 'A user with this email already exists' } });
      }

      let tempPassword: string | undefined;
      let passwordHash: string;

      if (sendInvite) {
        // Create with random password; user will set their own via the reset link
        const rand = crypto.randomBytes(16).toString('hex');
        passwordHash = await bcrypt.hash(rand, 10);
      } else {
        // Generate a temp password to return once
        tempPassword = crypto.randomBytes(8).toString('hex');
        passwordHash = await bcrypt.hash(tempPassword, 10);
      }

      const user = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({ data: { name, email, passwordHash } });
        await tx.orgMember.create({ data: { orgId: actorMember.orgId, userId: u.id, role } });
        return u;
      });

      if (sendInvite) {
        const { raw, hash } = generateToken();
        await prisma.verificationToken.create({
          data: {
            userId: user.id,
            type: 'password_reset',
            tokenHash: hash,
            expiresAt: new Date(Date.now() + config.inviteTtlHours * 60 * 60 * 1000),
          }
        });
        const link = `${config.appUrl}/reset-password/${raw}`;
        await EmailService.sendPasswordReset(email, { name, link });
      }

      await prisma.auditLog.create({
        data: {
          orgId: actorMember.orgId,
          actorId: req.user!.id,
          action: 'user.created',
          targetType: 'User',
          targetId: user.id,
          metadata: JSON.stringify({ email, role, sendInvite }),
          ipAddress: req.ip,
        }
      });

      res.status(201).json({
        data: {
          id: user.id, email: user.email, name: user.name,
          orgRole: role,
          ...(tempPassword ? { tempPassword } : {})
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** ADMIN: get org stats */
  static async orgStats(req: AuthRequest, res: Response) {
    try {
      const orgMember = await prisma.orgMember.findFirst({ where: { userId: req.user!.id } });
      if (!orgMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in org' } });

      const [totalUsers, activeUsers, totalProjects, activeProjects, totalIssues] = await Promise.all([
        prisma.orgMember.count({ where: { orgId: orgMember.orgId } }),
        prisma.orgMember.count({ where: { orgId: orgMember.orgId, user: { isActive: true } } }),
        prisma.project.count({ where: { orgId: orgMember.orgId } }),
        prisma.project.count({ where: { orgId: orgMember.orgId, status: 'active' } }),
        prisma.issue.count({ where: { project: { orgId: orgMember.orgId } } })
      ]);

      res.json({ data: { totalUsers, activeUsers, totalProjects, activeProjects, totalIssues } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
