import { prisma } from '../../server';

export class NotificationService {
  static async create(
    userId: string,
    type: string,
    title: string,
    body: string,
    metadata: object = {}
  ) {
    return prisma.notification.create({
      data: {
        userId,
        type,
        title,
        body,
        metadata: JSON.stringify(metadata)
      }
    });
  }

  static async notifyProjectMembers(
    projectId: string,
    excludeUserId: string,
    type: string,
    title: string,
    body: string,
    metadata: object = {}
  ) {
    const members = await prisma.projectMember.findMany({
      where: { projectId, userId: { not: excludeUserId } }
    });
    await Promise.all(
      members.map((m) => this.create(m.userId, type, title, body, metadata))
    );
  }
}
