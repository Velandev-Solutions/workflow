"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcrypt_1 = __importDefault(require("bcrypt"));
const prisma = new client_1.PrismaClient();
async function main() {
    const passwordHash = await bcrypt_1.default.hash('password123', 10);
    const org = await prisma.organization.upsert({
        where: { slug: 'acme-corp' },
        update: {},
        create: {
            name: 'Acme Corp',
            slug: 'acme-corp',
        }
    });
    const user = await prisma.user.upsert({
        where: { email: 'admin@acme.com' },
        update: {},
        create: {
            email: 'admin@acme.com',
            name: 'Admin User',
            passwordHash,
            orgMembers: {
                create: {
                    orgId: org.id,
                    role: 'admin'
                }
            }
        }
    });
    const project = await prisma.project.upsert({
        where: { orgId_key: { orgId: org.id, key: 'CORE' } },
        update: {},
        create: {
            orgId: org.id,
            name: 'Core Platform',
            key: 'CORE',
            description: 'Main product development',
            createdBy: user.id,
            members: {
                create: { userId: user.id, role: 'owner' }
            }
        }
    });
    const statusTodo = await prisma.issueStatus.upsert({
        where: { projectId_position: { projectId: project.id, position: 1 } },
        update: {},
        create: { projectId: project.id, name: 'To Do', color: '#6b7280', category: 'todo', position: 1, isDefault: true }
    });
    const statusInProgress = await prisma.issueStatus.upsert({
        where: { projectId_position: { projectId: project.id, position: 2 } },
        update: {},
        create: { projectId: project.id, name: 'In Progress', color: '#3b82f6', category: 'in_progress', position: 2 }
    });
    const statusDone = await prisma.issueStatus.upsert({
        where: { projectId_position: { projectId: project.id, position: 3 } },
        update: {},
        create: { projectId: project.id, name: 'Done', color: '#10b981', category: 'done', position: 3 }
    });
    const issue = await prisma.issue.upsert({
        where: { projectId_issueNumber: { projectId: project.id, issueNumber: 1 } },
        update: {},
        create: {
            projectId: project.id,
            issueNumber: 1,
            title: 'Setup project repository',
            description: 'Initialize Git and push first commit',
            statusId: statusTodo.id,
            reporterId: user.id,
            assigneeId: user.id
        }
    });
    console.log('Database seeded successfully.');
}
main()
    .catch((e) => {
    console.error(e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
