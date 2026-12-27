import { prisma } from '../../server';

export class SprintService {
  static async createSprint(projectId: string, userId: string, data: any) {
    return await prisma.sprint.create({
      data: {
        projectId,
        name: data.name,
        goal: data.goal,
        startDate: data.startDate ? new Date(data.startDate) : null,
        endDate: data.endDate ? new Date(data.endDate) : null,
        createdBy: userId,
      }
    });
  }

  static async updateSprint(sprintId: string, data: any) {
    if (data.status === 'active') {
      data.startedAt = new Date();
    } else if (data.status === 'completed') {
      data.completedAt = new Date();
      // Roll over incomplete issues
      await prisma.issue.updateMany({
        where: { sprintId, status: { category: { not: 'done' } } },
        data: { sprintId: null }
      });
      
      // Track sprint completion
      await prisma.userActivityLog.create({
        data: {
          userId: 'system', // Sprint completion is a system event
          action: 'sprint_completed',
          entityType: 'sprint',
          entityId: sprintId,
          metadata: JSON.stringify({ status: 'completed' }),
        },
      }).catch(() => {});
    }
    
    return await prisma.sprint.update({
      where: { id: sprintId },
      data: {
        name: data.name,
        goal: data.goal,
        status: data.status,
        ...(data.startDate ? { startDate: new Date(data.startDate) } : {}),
        ...(data.endDate ? { endDate: new Date(data.endDate) } : {}),
        ...(data.startedAt ? { startedAt: data.startedAt } : {}),
        ...(data.completedAt ? { completedAt: data.completedAt } : {}),
      }
    });
  }

  static async listSprints(projectId: string) {
    return await prisma.sprint.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' }
    });
  }
}
