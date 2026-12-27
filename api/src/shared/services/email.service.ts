import nodemailer from 'nodemailer';
import { config } from '../../config';

let _transport: nodemailer.Transporter | null = null;

async function getTransport(): Promise<nodemailer.Transporter> {
  if (_transport) return _transport;

  if (config.email.host) {
    _transport = nodemailer.createTransport({
      host: config.email.host,
      port: config.email.port,
      secure: config.email.port === 465,
      auth: { user: config.email.user, pass: config.email.pass },
    });
  } else {
    // Dev fallback: Ethereal ephemeral account
    const testAccount = await nodemailer.createTestAccount();
    _transport = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass },
    });
    console.log('[EmailService] Using Ethereal test account:', testAccount.user);
  }

  return _transport;
}

async function send(to: string, subject: string, html: string, text: string) {
  try {
    const transport = await getTransport();
    const info = await transport.sendMail({
      from: config.email.from,
      to,
      subject,
      html,
      text,
    });
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log(`[EmailService] Preview: ${previewUrl}`);
    }
  } catch (err) {
    // Never throw — log and continue so onboarding isn't blocked
    console.error('[EmailService] Send failed:', err);
  }
}

export class EmailService {
  static async sendInvite(
    email: string,
    opts: { orgName: string; inviterName: string; role: string; link: string }
  ) {
    const subject = `You've been invited to ${opts.orgName} on FlowDesk`;
    const html = `
      <h2>Hi there!</h2>
      <p><strong>${opts.inviterName}</strong> has invited you to join <strong>${opts.orgName}</strong> on FlowDesk as a <strong>${opts.role}</strong>.</p>
      <p><a href="${opts.link}" style="background:#3B82F6;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Accept Invitation</a></p>
      <p>This link expires in ${config.inviteTtlHours / 24} days.</p>
      <p>If you didn't expect this invitation, you can ignore this email.</p>
    `;
    const text = `You've been invited to join ${opts.orgName} on FlowDesk as a ${opts.role}.\n\nAccept: ${opts.link}\n\nLink expires in ${config.inviteTtlHours / 24} days.`;
    await send(email, subject, html, text);
  }

  static async sendPasswordReset(email: string, opts: { name: string; link: string }) {
    const subject = 'Reset your FlowDesk password';
    const html = `
      <h2>Hi ${opts.name},</h2>
      <p>We received a request to reset your password.</p>
      <p><a href="${opts.link}" style="background:#3B82F6;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Reset Password</a></p>
      <p>This link expires in ${config.resetTtlMinutes} minutes.</p>
      <p>If you didn't request this, you can safely ignore this email.</p>
    `;
    const text = `Hi ${opts.name},\n\nReset your password: ${opts.link}\n\nExpires in ${config.resetTtlMinutes} minutes.`;
    await send(email, subject, html, text);
  }

  static async sendVerifyEmail(email: string, opts: { name: string; link: string }) {
    const subject = 'Verify your FlowDesk email address';
    const html = `
      <h2>Hi ${opts.name},</h2>
      <p>Please verify your email address to complete your FlowDesk account setup.</p>
      <p><a href="${opts.link}" style="background:#3B82F6;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Verify Email</a></p>
      <p>If you didn't create an account, you can safely ignore this email.</p>
    `;
    const text = `Hi ${opts.name},\n\nVerify your email: ${opts.link}`;
    await send(email, subject, html, text);
  }

  static async sendIssueAssigned(
    email: string,
    opts: { name: string; assignerName: string; issueKey: string; issueTitle: string; priority: string; link: string }
  ) {
    const subject = `[${opts.issueKey}] ${opts.assignerName} assigned you: ${opts.issueTitle}`;
    const html = `
      <h2>Hi ${opts.name},</h2>
      <p><strong>${opts.assignerName}</strong> assigned an issue to you on FlowDesk:</p>
      <p style="background:#F3F4F6;border-radius:8px;padding:12px 16px;margin:16px 0">
        <strong>${opts.issueKey}</strong> — ${opts.issueTitle}<br/>
        <span style="color:#6B7280;font-size:13px">Priority: ${opts.priority}</span>
      </p>
      <p><a href="${opts.link}" style="background:#3B82F6;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:8px 0">View Issue</a></p>
      <p style="color:#6B7280;font-size:13px">You're receiving this because the issue was assigned to you.</p>
    `;
    const text = `Hi ${opts.name},\n\n${opts.assignerName} assigned you ${opts.issueKey}: ${opts.issueTitle} (priority: ${opts.priority}).\n\nView it: ${opts.link}`;
    await send(email, subject, html, text);
  }

  // Legacy compat
  static async sendEmail(to: string, subject: string, body: string) {
    await send(to, subject, `<p>${body}</p>`, body);
  }
}
