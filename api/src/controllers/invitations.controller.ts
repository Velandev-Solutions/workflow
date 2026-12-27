import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../server';
import { AuthRequest } from '../middleware/authenticate';
import { EmailService } from '../services/EmailService';
import { generateToken, hashToken } from '../utils/tokens';
import { config } from '../config';

async function getActorOrg(userId: string) {
  return prisma.orgMember.findFirst({ where: { userId }, select: { orgId: true, role: true } });
}

export class InvitationsController {
  /** POST /invitations */
  static async create(req: AuthRequest, res: Response) {
    try {
      const { email, role = 'member', projectId, projectRole } = req.body;
      if (!email) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'email is required' } });

      const actorMember = await getActorOrg(req.user!.id);
      if (!actorMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in an org' } });

      if (!['owner', 'admin', 'member'].includes(role)) {
        return res.status(400).json({ error: { code: 'INVALID_ROLE', message: 'Unknown role' } });
      }
      if (role === 'owner' && actorMember.role !== 'owner') {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an MD can invite another MD' } });
      }

      const org = await prisma.organization.findUnique({ where: { id: actorMember.orgId }, select: { id: true, name: true } });
      if (!org) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Org not found' } });

      if (projectId) {
        const project = await prisma.project.findFirst({ where: { id: String(projectId), orgId: org.id }, select: { id: true } });
        if (!project) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Project not found' } });
      }

      const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (existingUser) {
        const isMember = await prisma.orgMember.findUnique({
          where: { orgId_userId: { orgId: actorMember.orgId, userId: existingUser.id } }
        });
        if (isMember) {
          return res.status(409).json({ error: { code: 'ALREADY_MEMBER', message: 'User is already a member of this org' } });
        }
      }

      const pending = await prisma.invitation.findFirst({
        where: { orgId: actorMember.orgId, email, status: 'pending' }
      });
      if (pending) {
        return res.status(409).json({ error: { code: 'INVITE_PENDING', message: 'A pending invitation already exists for this email' } });
      }

      const { raw, hash } = generateToken();
      const expiresAt = new Date(Date.now() + config.inviteTtlHours * 60 * 60 * 1000);

      const invitation = await prisma.invitation.create({
        data: {
          orgId: actorMember.orgId,
          email,
          role,
          projectId: projectId || null,
          projectRole: projectRole || null,
          tokenHash: hash,
          invitedById: req.user!.id,
          expiresAt,
        }
      });

      const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
      await EmailService.sendInvite(email, {
        orgName: org.name,
        inviterName: actor?.name || 'Someone',
        role,
        link: `${config.appUrl}/invite/${raw}`,
      });

      await prisma.auditLog.create({
        data: {
          orgId: actorMember.orgId,
          actorId: req.user!.id,
          action: 'invitation.created',
          targetType: 'Invitation',
          targetId: invitation.id,
          metadata: JSON.stringify({ email, role }),
          ipAddress: req.ip,
        }
      });

      res.status(201).json({ data: invitation });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** GET /invitations */
  static async list(req: AuthRequest, res: Response) {
    try {
      const actorMember = await getActorOrg(req.user!.id);
      if (!actorMember) return res.json({ data: [] });

      const { status } = req.query;
      const invitations = await prisma.invitation.findMany({
        where: {
          orgId: actorMember.orgId,
          ...(status ? { status: String(status) } : {}),
        },
        include: { invitedBy: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' }
      });
      res.json({ data: invitations });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** POST /invitations/:id/resend */
  static async resend(req: AuthRequest, res: Response) {
    try {
      const actorMember = await getActorOrg(req.user!.id);
      if (!actorMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in an org' } });

      const invite = await prisma.invitation.findFirst({
        where: { id: req.params.id, orgId: actorMember.orgId }
      });
      if (!invite) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invitation not found' } });
      if (invite.status !== 'pending') {
        return res.status(400).json({ error: { code: 'INVALID_STATUS', message: 'Only pending invitations can be resent' } });
      }

      const { raw, hash } = generateToken();
      const updated = await prisma.invitation.update({
        where: { id: invite.id },
        data: { tokenHash: hash, expiresAt: new Date(Date.now() + config.inviteTtlHours * 60 * 60 * 1000) }
      });

      const [org, actor] = await Promise.all([
        prisma.organization.findUnique({ where: { id: actorMember.orgId }, select: { name: true } }),
        prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } }),
      ]);

      await EmailService.sendInvite(invite.email, {
        orgName: org?.name || 'FlowDesk',
        inviterName: actor?.name || 'Someone',
        role: invite.role,
        link: `${config.appUrl}/invite/${raw}`,
      });

      res.json({ data: updated });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** DELETE /invitations/:id */
  static async revoke(req: AuthRequest, res: Response) {
    try {
      const actorMember = await getActorOrg(req.user!.id);
      if (!actorMember) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not in an org' } });

      const invite = await prisma.invitation.findFirst({
        where: { id: req.params.id, orgId: actorMember.orgId }
      });
      if (!invite) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invitation not found' } });

      const updated = await prisma.invitation.update({
        where: { id: invite.id },
        data: { status: 'revoked' }
      });

      await prisma.auditLog.create({
        data: {
          orgId: actorMember.orgId,
          actorId: req.user!.id,
          action: 'invitation.revoked',
          targetType: 'Invitation',
          targetId: invite.id,
          metadata: JSON.stringify({ email: invite.email }),
          ipAddress: req.ip,
        }
      });

      res.json({ data: updated });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** GET /invitations/accept/:token — public */
  static async getAccept(req: Request, res: Response) {
    try {
      const hash = hashToken(req.params.token);
      const invite = await prisma.invitation.findUnique({
        where: { tokenHash: hash },
        include: { org: { select: { name: true } } }
      });

      if (!invite) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Invitation not found' } });

      if (invite.status === 'revoked') {
        return res.json({ data: { valid: false, reason: 'revoked', email: invite.email, orgName: invite.org.name } });
      }
      if (invite.status !== 'pending' || invite.expiresAt < new Date()) {
        return res.json({ data: { valid: false, reason: 'expired', email: invite.email, orgName: invite.org.name } });
      }

      res.json({ data: { valid: true, email: invite.email, orgName: invite.org.name, role: invite.role } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  /** POST /invitations/accept/:token — public: accept & auto-login */
  static async postAccept(req: Request, res: Response) {
    try {
      const hash = hashToken(req.params.token);
      const invite = await prisma.invitation.findUnique({
        where: { tokenHash: hash },
        include: { org: { select: { id: true, name: true } } }
      });

      if (!invite || invite.status !== 'pending' || invite.expiresAt < new Date()) {
        return res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Invitation is invalid or expired' } });
      }

      const { name, password } = req.body;
      if (!name || !password || password.length < 6) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'name and password (min 6 chars) are required' } });
      }

      const user = await prisma.$transaction(async (tx) => {
        let u = await tx.user.findUnique({ where: { email: invite.email } });
        if (!u) {
          const passwordHash = await bcrypt.hash(password, 10);
          u = await tx.user.create({
            data: { email: invite.email, name, passwordHash, isEmailVerified: true }
          });
        }

        await tx.orgMember.upsert({
          where: { orgId_userId: { orgId: invite.orgId, userId: u.id } },
          update: { role: invite.role },
          create: { orgId: invite.orgId, userId: u.id, role: invite.role }
        });

        // Re-checked here so invitations created before the org check existed cannot cross orgs
        const project = invite.projectId
          ? await tx.project.findFirst({ where: { id: invite.projectId, orgId: invite.orgId }, select: { id: true } })
          : null;
        if (project && invite.projectId && invite.projectRole) {
          await tx.projectMember.upsert({
            where: { projectId_userId: { projectId: invite.projectId, userId: u.id } },
            update: { role: invite.projectRole },
            create: { projectId: invite.projectId, userId: u.id, role: invite.projectRole }
          });
        }

        await tx.invitation.update({
          where: { id: invite.id },
          data: { status: 'accepted', acceptedAt: new Date() }
        });

        return u;
      });

      // Issue tokens (same shape as AuthService.login)
      const orgMember = await prisma.orgMember.findFirst({
        where: { userId: user.id, orgId: invite.orgId },
        select: { role: true }
      });
      const accessToken = jwt.sign(
        { userId: user.id, orgRole: orgMember?.role || invite.role },
        config.jwtSecret,
        { expiresIn: '15m' }
      );
      const refreshJwt = jwt.sign({ userId: user.id, jti: crypto.randomUUID() }, config.jwtRefreshSecret, { expiresIn: '7d' });
      const refreshHash = crypto.createHash('sha256').update(refreshJwt).digest('hex');

      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: refreshHash,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        }
      });

      // Cookie name must match the one auth/refresh reads ('refresh_token')
      res.cookie('refresh_token', refreshJwt, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });

      res.json({
        data: {
          token: accessToken,
          user: {
            id: user.id, email: user.email, name: user.name,
            avatarUrl: user.avatarUrl, isEmailVerified: user.isEmailVerified,
            orgRole: orgMember?.role || invite.role, orgId: invite.orgId
          }
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
