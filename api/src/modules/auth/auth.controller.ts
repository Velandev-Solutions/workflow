import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { AuthRequest } from '../../shared/middleware/authenticate';
import { prisma } from '../../server';
import { EmailService } from '../../shared/services/email.service';
import { generateToken, hashToken } from '../../shared/utils/tokens';
import { config } from '../../config';

export class AuthController {
  static async login(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      const data = await AuthService.login(email, password);
      res.cookie('refresh_token', data.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
      res.json({ data: { token: data.token, user: data.user } });
    } catch (err: any) {
      res.status(400).json({ error: { code: 'AUTH_FAILED', message: err.message } });
    }
  }

  static async register(req: Request, res: Response) {
    try {
      const { name, email, password, orgName } = req.body;
      const data = await AuthService.register(name, email, password, orgName);
      res.cookie('refresh_token', data.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
      res.status(201).json({ data: { token: data.token, user: data.user } });
    } catch (err: any) {
      res.status(400).json({ error: { code: 'REGISTRATION_FAILED', message: err.message } });
    }
  }

  static async me(req: AuthRequest, res: Response) {
    try {
      const user = await AuthService.me(req.user!.id);
      // Return { data: { user } } to match the same shape as login/register
      res.json({ data: { user } });
    } catch (err: any) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: err.message } });
    }
  }

  static async refresh(req: Request, res: Response) {
    try {
      const refreshToken = (req as any).cookies?.refresh_token;
      if (!refreshToken) {
        return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'No refresh token' } });
      }
      const data = await AuthService.refresh(refreshToken);
      // Set new refresh token cookie (rotation)
      res.cookie('refresh_token', data.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
      res.json({ data: { token: data.token, user: data.user } });
    } catch (err: any) {
      res.status(401).json({ error: { code: 'REFRESH_FAILED', message: err.message } });
    }
  }

  static async logout(req: Request, res: Response) {
    try {
      const refreshToken = (req as any).cookies?.refresh_token;
      if (refreshToken) {
        await AuthService.logout(refreshToken);
      }
      res.clearCookie('refresh_token', { httpOnly: true, sameSite: 'lax' });
      res.json({ data: { message: 'Logged out successfully' } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'LOGOUT_FAILED', message: err.message } });
    }
  }

  static async forgotPassword(req: Request, res: Response) {
    try {
      const { email } = req.body;
      // Always 200 — no user enumeration
      const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
      if (user) {
        const { raw, hash } = generateToken();
        await prisma.verificationToken.create({
          data: {
            userId: user.id,
            type: 'password_reset',
            tokenHash: hash,
            expiresAt: new Date(Date.now() + config.resetTtlMinutes * 60 * 1000),
          }
        });
        await EmailService.sendPasswordReset(email, {
          name: user.name,
          link: `${config.appUrl}/reset-password/${raw}`,
        });
      }
      res.json({ data: { message: 'If that email exists, a reset link has been sent.' } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async resetPassword(req: Request, res: Response) {
    try {
      const { token, newPassword } = req.body;
      if (!token || !newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'token and newPassword (min 6 chars) are required' } });
      }

      const hash = hashToken(token);
      const vt = await prisma.verificationToken.findUnique({ where: { tokenHash: hash } });
      if (!vt || vt.type !== 'password_reset' || vt.usedAt || vt.expiresAt < new Date()) {
        return res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Token is invalid or expired' } });
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);
      await prisma.$transaction([
        prisma.user.update({ where: { id: vt.userId }, data: { passwordHash } }),
        prisma.verificationToken.update({ where: { id: vt.id }, data: { usedAt: new Date() } }),
        prisma.refreshToken.deleteMany({ where: { userId: vt.userId } }),
      ]);

      res.json({ data: { message: 'Password reset successfully. Please log in.' } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async verifyEmail(req: Request, res: Response) {
    try {
      const { token } = req.body;
      if (!token) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'token is required' } });

      const hash = hashToken(token);
      const vt = await prisma.verificationToken.findUnique({ where: { tokenHash: hash } });
      if (!vt || vt.type !== 'email_verify' || vt.usedAt || vt.expiresAt < new Date()) {
        return res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Token is invalid or expired' } });
      }

      await prisma.$transaction([
        prisma.user.update({ where: { id: vt.userId }, data: { isEmailVerified: true } }),
        prisma.verificationToken.update({ where: { id: vt.id }, data: { usedAt: new Date() } }),
      ]);

      res.json({ data: { message: 'Email verified successfully.' } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }

  static async resendVerification(req: AuthRequest, res: Response) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { id: true, email: true, name: true, isEmailVerified: true }
      });
      if (!user) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });
      if (user.isEmailVerified) {
        return res.json({ data: { message: 'Email is already verified.' } });
      }

      const { raw, hash } = generateToken();
      await prisma.verificationToken.create({
        data: {
          userId: user.id,
          type: 'email_verify',
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        }
      });

      await EmailService.sendVerifyEmail(user.email, {
        name: user.name,
        link: `${config.appUrl}/verify-email/${raw}`,
      });

      res.json({ data: { message: 'Verification email sent.' } });
    } catch (err: any) {
      res.status(500).json({ error: { code: 'SERVER_ERROR', message: err.message } });
    }
  }
}
