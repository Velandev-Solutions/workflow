import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../../server';
import { config } from '../../config';
import { generateToken } from '../../shared/utils/tokens';
import { EmailService } from '../../shared/services/email.service';

// Helper to get a user's full profile including org role
async function getUserWithRole(userId: string) {
  const [user, orgMember] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, name: true, avatarUrl: true,
        bio: true, timezone: true, isEmailVerified: true,
        isActive: true, lastLoginAt: true, createdAt: true, updatedAt: true
      }
    }),
    prisma.orgMember.findFirst({ where: { userId }, select: { role: true, orgId: true } })
  ]);
  if (!user) throw new Error('User not found');
  return {
    ...user,
    orgRole: orgMember?.role || 'member', // owner | admin | member
    orgId: orgMember?.orgId || null
  };
}

export class AuthService {
  static async login(email: string, password: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new Error('Invalid credentials');
    if (!user.isActive) throw new Error('Account is deactivated. Contact your administrator.');

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) throw new Error('Invalid credentials');

    const userWithRole = await getUserWithRole(user.id);

    const token = jwt.sign(
      { userId: user.id, orgRole: userWithRole.orgRole },
      config.jwtSecret,
      { expiresIn: '15m' }
    );
    // jti makes each refresh token unique — JWT iat/exp only have second granularity
    const refreshToken = jwt.sign({ userId: user.id, jti: crypto.randomUUID() }, config.jwtRefreshSecret, { expiresIn: '7d' });
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
    });

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    return { token, refreshToken, user: userWithRole };
  }

  static async register(name: string, email: string, password: string, orgName: string) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw new Error('User already exists');

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email, passwordHash }
    });

    const slug = orgName.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Date.now();
    const org = await prisma.organization.create({ data: { name: orgName, slug } });

    await prisma.orgMember.create({
      data: { orgId: org.id, userId: user.id, role: 'owner' }
    });

    const userWithRole = await getUserWithRole(user.id);

    const token = jwt.sign(
      { userId: user.id, orgRole: 'owner' },
      config.jwtSecret,
      { expiresIn: '15m' }
    );
    const refreshToken = jwt.sign({ userId: user.id, jti: crypto.randomUUID() }, config.jwtRefreshSecret, { expiresIn: '7d' });
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
    });

    // Send email verification (non-blocking)
    const { raw, hash: vtHash } = generateToken();
    prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'email_verify',
        tokenHash: vtHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }
    }).then(() => {
      EmailService.sendVerifyEmail(user.email, {
        name: user.name,
        link: `${config.appUrl}/verify-email/${raw}`,
      });
    }).catch(console.error);

    return { token, refreshToken, user: userWithRole };
  }

  static async me(userId: string) {
    return getUserWithRole(userId);
  }

  static async refresh(refreshToken: string) {
    let decoded: any;
    try {
      decoded = jwt.verify(refreshToken, config.jwtRefreshSecret);
    } catch {
      throw new Error('Invalid refresh token');
    }

    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const storedToken = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!storedToken) throw new Error('Refresh token not found');
    if (storedToken.expiresAt < new Date()) throw new Error('Refresh token expired');
    if (storedToken.usedAt) {
      // Reuse of a rotated token. Within a short grace window this is almost
      // certainly a client race (double tab / re-mount) — reject without nuking.
      const graceMs = 30 * 1000;
      if (Date.now() - storedToken.usedAt.getTime() > graceMs) {
        // Older reuse — likely theft. Revoke the whole session family.
        await prisma.refreshToken.deleteMany({ where: { userId: storedToken.userId } });
      }
      throw new Error('Refresh token already used');
    }

    await prisma.refreshToken.update({ where: { tokenHash }, data: { usedAt: new Date() } });

    const userWithRole = await getUserWithRole(decoded.userId);
    if (!userWithRole.isActive) throw new Error('Account is deactivated');

    const newAccessToken = jwt.sign(
      { userId: userWithRole.id, orgRole: userWithRole.orgRole },
      config.jwtSecret,
      { expiresIn: '15m' }
    );
    const newRefreshToken = jwt.sign({ userId: userWithRole.id, jti: crypto.randomUUID() }, config.jwtRefreshSecret, { expiresIn: '7d' });
    const newTokenHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');

    await prisma.refreshToken.create({
      data: {
        userId: userWithRole.id,
        tokenHash: newTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
    });

    return { token: newAccessToken, refreshToken: newRefreshToken, user: userWithRole };
  }

  static async logout(refreshToken: string) {
    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    await prisma.refreshToken.deleteMany({ where: { tokenHash } });
  }
}
