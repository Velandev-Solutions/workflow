import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import crypto from 'crypto';

const prisma = new PrismaClient();

function tokenHash(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

async function main() {
  console.log('Seeding database...');

  const passwordHash = await bcrypt.hash('password123', 10);

  // ── Org ──────────────────────────────────────────────
  const org = await prisma.organization.upsert({
    where: { slug: 'demo-corp' },
    update: {},
    create: { name: 'Demo Corp', slug: 'demo-corp' }
  });

  // ── Users ─────────────────────────────────────────────
  const owner = await prisma.user.upsert({
    where: { email: 'demo@flowdesk.io' },
    update: {},
    create: { email: 'demo@flowdesk.io', name: 'Demo User', passwordHash, isEmailVerified: true }
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@flowdesk.io' },
    update: {},
    create: { email: 'admin@flowdesk.io', name: 'Alice Admin', passwordHash, isEmailVerified: true }
  });

  const manager = await prisma.user.upsert({
    where: { email: 'manager@flowdesk.io' },
    update: {},
    create: { email: 'manager@flowdesk.io', name: 'Bob Manager', passwordHash, isEmailVerified: true }
  });

  const member = await prisma.user.upsert({
    where: { email: 'member@flowdesk.io' },
    update: {},
    create: { email: 'member@flowdesk.io', name: 'Carol Member', passwordHash, isEmailVerified: true }
  });

  const viewer = await prisma.user.upsert({
    where: { email: 'viewer@flowdesk.io' },
    update: {},
    create: { email: 'viewer@flowdesk.io', name: 'Dan Viewer', passwordHash, isEmailVerified: true }
  });

  // ── Org memberships ───────────────────────────────────
  for (const [u, role] of [
    [owner, 'owner'],
    [admin, 'admin'],
    [manager, 'member'],
    [member, 'member'],
    [viewer, 'member'],
  ] as const) {
    await prisma.orgMember.upsert({
      where: { orgId_userId: { orgId: org.id, userId: u.id } },
      update: {},
      create: { orgId: org.id, userId: u.id, role }
    });
  }

  // ── Project ───────────────────────────────────────────
  const project = await prisma.project.upsert({
    where: { orgId_key: { orgId: org.id, key: 'FDA' } },
    update: {},
    create: {
      orgId: org.id,
      name: 'FlowDesk App',
      key: 'FDA',
      description: 'The main FlowDesk application development project',
      createdBy: owner.id
    }
  });

  // ── Project memberships ───────────────────────────────
  for (const [u, role] of [
    [owner, 'owner'],
    [admin, 'manager'],   // org admin → effective manager
    [manager, 'manager'],
    [member, 'member'],
    [viewer, 'viewer'],
  ] as const) {
    await prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: project.id, userId: u.id } },
      update: {},
      create: { projectId: project.id, userId: u.id, role }
    });
  }

  // ── Statuses ──────────────────────────────────────────
  const statusTodo = await prisma.issueStatus.upsert({
    where: { projectId_position: { projectId: project.id, position: 1 } },
    update: {},
    create: { projectId: project.id, name: 'Todo', color: '#6B7280', category: 'todo', position: 1, isDefault: true }
  });

  const statusInProgress = await prisma.issueStatus.upsert({
    where: { projectId_position: { projectId: project.id, position: 2 } },
    update: {},
    create: { projectId: project.id, name: 'In Progress', color: '#3B82F6', category: 'in_progress', position: 2 }
  });

  const statusInReview = await prisma.issueStatus.upsert({
    where: { projectId_position: { projectId: project.id, position: 3 } },
    update: {},
    create: { projectId: project.id, name: 'In Review', color: '#F59E0B', category: 'in_progress', position: 3 }
  });

  const statusDone = await prisma.issueStatus.upsert({
    where: { projectId_position: { projectId: project.id, position: 4 } },
    update: {},
    create: { projectId: project.id, name: 'Done', color: '#10B981', category: 'done', position: 4 }
  });

  // ── Labels ────────────────────────────────────────────
  await prisma.label.upsert({
    where: { id: `label-bug-${project.id}` },
    update: {},
    create: { id: `label-bug-${project.id}`, projectId: project.id, name: 'Bug', color: '#EF4444' }
  });
  await prisma.label.upsert({
    where: { id: `label-feature-${project.id}` },
    update: {},
    create: { id: `label-feature-${project.id}`, projectId: project.id, name: 'Feature', color: '#3B82F6' }
  });
  await prisma.label.upsert({
    where: { id: `label-improvement-${project.id}` },
    update: {},
    create: { id: `label-improvement-${project.id}`, projectId: project.id, name: 'Improvement', color: '#10B981' }
  });

  // ── Sprint ────────────────────────────────────────────
  const sprint = await prisma.sprint.upsert({
    where: { id: `sprint-1-${project.id}` },
    update: {},
    create: {
      id: `sprint-1-${project.id}`,
      projectId: project.id,
      name: 'Sprint 1',
      goal: 'Complete core auth and project management features',
      status: 'active',
      startDate: new Date(),
      endDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      startedAt: new Date(),
      createdBy: owner.id
    }
  });

  // ── Issues ────────────────────────────────────────────
  // Never lower the counter on re-seed — existing issues may be numbered higher
  if (project.issueCounter < 5) {
    await prisma.project.update({ where: { id: project.id }, data: { issueCounter: 5 } });
  }

  const issue1 = await prisma.issue.upsert({
    where: { projectId_issueNumber: { projectId: project.id, issueNumber: 1 } },
    update: {},
    create: {
      projectId: project.id, issueNumber: 1, title: 'Setup authentication system',
      description: 'Implement JWT-based authentication with refresh tokens stored in httpOnly cookies.',
      type: 'story', priority: 'high', statusId: statusDone.id,
      reporterId: owner.id, assigneeId: owner.id, sprintId: sprint.id, storyPoints: 8
    }
  });

  await prisma.issue.upsert({
    where: { projectId_issueNumber: { projectId: project.id, issueNumber: 2 } },
    update: {},
    create: {
      projectId: project.id, issueNumber: 2, title: 'Build Kanban board UI',
      description: 'Create a drag-and-drop Kanban board with real-time updates via Socket.io.',
      type: 'story', priority: 'high', statusId: statusInProgress.id,
      reporterId: owner.id, assigneeId: member.id, sprintId: sprint.id, storyPoints: 13
    }
  });

  await prisma.issue.upsert({
    where: { projectId_issueNumber: { projectId: project.id, issueNumber: 3 } },
    update: {},
    create: {
      projectId: project.id, issueNumber: 3, title: 'Fix login page validation bug',
      description: 'The login form does not show an error when the email format is invalid.',
      type: 'bug', priority: 'critical', statusId: statusInReview.id,
      reporterId: member.id, assigneeId: manager.id, sprintId: sprint.id, storyPoints: 2
    }
  });

  await prisma.issue.upsert({
    where: { projectId_issueNumber: { projectId: project.id, issueNumber: 4 } },
    update: {},
    create: {
      projectId: project.id, issueNumber: 4, title: 'Add sprint planning view',
      description: 'Allow users to assign issues to sprints and manage backlog.',
      type: 'task', priority: 'medium', statusId: statusTodo.id,
      reporterId: owner.id, sprintId: sprint.id, storyPoints: 5
    }
  });

  await prisma.issue.upsert({
    where: { projectId_issueNumber: { projectId: project.id, issueNumber: 5 } },
    update: {},
    create: {
      projectId: project.id, issueNumber: 5, title: 'Implement notification system',
      description: 'Send in-app notifications when issues are assigned or commented on.',
      type: 'task', priority: 'low', statusId: statusTodo.id,
      reporterId: owner.id, storyPoints: 3
    }
  });

  // ── Comments ──────────────────────────────────────────
  await prisma.issueComment.upsert({
    where: { id: `comment-1-${issue1.id}` },
    update: {},
    create: {
      id: `comment-1-${issue1.id}`, issueId: issue1.id, authorId: owner.id,
      content: 'Authentication is working with 15-min access tokens and 7-day refresh tokens.'
    }
  });
  await prisma.issueComment.upsert({
    where: { id: `comment-2-${issue1.id}` },
    update: {},
    create: {
      id: `comment-2-${issue1.id}`, issueId: issue1.id, authorId: member.id,
      content: 'Refresh token rotation has been implemented for extra security.'
    }
  });

  // ── Pending invitations (to populate the UI) ──────────
  const inv1Raw = 'seed-invite-001-demo-pending-token';
  await prisma.invitation.upsert({
    where: { tokenHash: tokenHash(inv1Raw) },
    update: {},
    create: {
      orgId: org.id,
      email: 'pending1@example.com',
      role: 'member',
      projectId: project.id,
      projectRole: 'member',
      tokenHash: tokenHash(inv1Raw),
      invitedById: owner.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: 'pending',
    }
  });

  const inv2Raw = 'seed-invite-002-demo-pending-token';
  await prisma.invitation.upsert({
    where: { tokenHash: tokenHash(inv2Raw) },
    update: {},
    create: {
      orgId: org.id,
      email: 'pending2@example.com',
      role: 'admin',
      tokenHash: tokenHash(inv2Raw),
      invitedById: owner.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: 'pending',
    }
  });

  console.log('\n✅ Database seeded successfully!');
  console.log(`   Org: ${org.name} (${org.slug})`);
  console.log('\n   Users (all passwords: password123):');
  console.log(`   📧 demo@flowdesk.io    — org owner, project owner`);
  console.log(`   📧 admin@flowdesk.io   — org admin, project manager`);
  console.log(`   📧 manager@flowdesk.io — org member, project manager`);
  console.log(`   📧 member@flowdesk.io  — org member, project member`);
  console.log(`   📧 viewer@flowdesk.io  — org member, project viewer`);
  console.log('\n   Pending invitations:');
  console.log(`   📨 pending1@example.com (member)`);
  console.log(`   📨 pending2@example.com (admin)`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
