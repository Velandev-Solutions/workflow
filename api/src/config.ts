import dotenv from 'dotenv';
import path from 'path';
dotenv.config();

export const config = {
  port: process.env.PORT || 3001,
  jwtSecret: process.env.JWT_SECRET || 'secret',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'refresh_secret',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  appUrl: process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:5173',
  email: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'FlowDesk <noreply@flowdesk.dev>',
  },
  inviteTtlHours: parseInt(process.env.INVITE_TTL_HOURS || '168', 10),
  resetTtlMinutes: parseInt(process.env.RESET_TTL_MINUTES || '60', 10),

  // ── AI planner ──
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    maxTokens: parseInt(process.env.ANTHROPIC_MAX_TOKENS || '48000', 10),
    effort: (process.env.ANTHROPIC_EFFORT || 'high') as 'low' | 'medium' | 'high' | 'xhigh' | 'max',
    // Retry a refused request on a fallback model inside the same API call
    useFallbacks: process.env.ANTHROPIC_FALLBACKS !== 'off',
  },
  // Optional: lets the planner read private repos. Public repos work without it.
  githubToken: process.env.GITHUB_TOKEN || '',
  uploadDir: process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'),
};

// Never allow fallback secrets in production
if (process.env.NODE_ENV === 'production') {
  if (!process.env.JWT_SECRET || !process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be set in production');
  }
}
