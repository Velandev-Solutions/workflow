import { beforeAll, afterAll } from 'vitest';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';

/**
 * The real API on a throwaway SQLite database, with two companies in it.
 * Import this file in a test and call `call(who, method, url, body)`.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowdesk-access-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`;
process.env.SMTP_HOST = '127.0.0.1'; // never send real mail from tests
process.env.SMTP_PORT = '1';
process.env.UPLOAD_DIR = path.join(dir, 'uploads');

export let srv: typeof import('../src/server');
let secret: string;
let base: string;
export const id: Record<string, string> = {};

export async function call(as: string, method: string, url: string, body?: unknown) {
  return callWithToken(jwt.sign({ userId: id[as] }, secret), method, url, body);
}

export async function callWithToken(token: string, method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

beforeAll(async () => {
  execSync('npx prisma db push --skip-generate --force-reset', {
    cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'pipe',
  });
  srv = await import('../src/server');
  secret = (await import('../src/config')).config.jwtSecret;
  await new Promise<void>((r) => srv.server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(srv.server.address() as AddressInfo).port}/api/v1`;

  const db = srv.prisma;
  for (const org of ['ours', 'theirs']) {
    id[org] = (await db.organization.create({ data: { name: org, slug: org } })).id;
  }
  for (const [name, org, role] of [
    ['owner', 'ours', 'owner'], ['admin', 'ours', 'admin'], ['dev', 'ours', 'member'],
    ['viewer', 'ours', 'member'], ['outsider', 'ours', 'member'], ['stranger', 'theirs', 'owner'],
  ]) {
    id[name] = (await db.user.create({ data: { name, email: `${name}@example.test`, passwordHash: 'x' } })).id;
    await db.orgMember.create({ data: { orgId: id[org], userId: id[name], role } });
  }
  for (const [key, org, creator] of [['OUR', 'ours', 'owner'], ['THR', 'theirs', 'stranger']]) {
    id[key] = (await db.project.create({ data: { orgId: id[org], name: key, key, createdBy: id[creator] } })).id;
    await db.projectMember.create({ data: { projectId: id[key], userId: id[creator], role: 'owner' } });
    await db.issueStatus.create({ data: { projectId: id[key], name: 'To Do', color: '#000', category: 'todo', position: 0 } });
    id[`${key}label`] = (await db.label.create({ data: { projectId: id[key], name: 'Bug', color: '#f00' } })).id;
    id[`${key}sprint`] = (await db.sprint.create({ data: { projectId: id[key], name: 'S1', createdBy: id[creator] } })).id;
  }
  await db.projectMember.create({ data: { projectId: id.OUR, userId: id.dev, role: 'member' } });
  await db.projectMember.create({ data: { projectId: id.OUR, userId: id.viewer, role: 'viewer' } });
  id.issue = (await call('owner', 'POST', '/issues', { projectId: id.OUR, title: 'Ours' })).body.data.id;
  id.theirIssue = (await call('stranger', 'POST', '/issues', { projectId: id.THR, title: 'Theirs' })).body.data.id;
});

afterAll(async () => {
  srv?.io.close();
  await srv?.prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});
