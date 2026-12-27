import OpenAI from 'openai';
import { config } from '../../config';
import { prisma } from '../../server';
import { buildDecomposePrompt } from './prompts/decompose.prompt';
import { buildAssignPrompt } from './prompts/assign.prompt';
import { buildIteratePrompt } from './prompts/iterate.prompt';

export class AIService {
  private static getClient() {
    return new OpenAI({ apiKey: config.openai.apiKey });
  }

  private static async callOpenAI(
    promptType: string,
    system: string,
    user: string,
    workflowId?: string
  ): Promise<any> {
    const start = Date.now();
    const openai = this.getClient();
    try {
      const response = await openai.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
      });

      const end = Date.now();
      const content = response.choices[0].message.content || '{}';
      
      await prisma.aIPromptLog.create({
        data: {
          workflowId,
          promptType,
          inputTokens: response.usage?.prompt_tokens || 0,
          outputTokens: response.usage?.completion_tokens || 0,
          model: 'gpt-4o',
          prompt: `System: ${system}\n\nUser: ${user}`,
          response: content,
          latencyMs: end - start,
        },
      });

      return JSON.parse(content);
    } catch (error) {
      console.error('Error calling OpenAI:', error);
      throw error;
    }
  }

  static async decomposeWorkflow(workflowId: string): Promise<void> {
    await prisma.workflow.update({
      where: { id: workflowId },
      data: { status: 'decomposing' },
    });

    try {
      const workflow = await prisma.workflow.findUnique({
        where: { id: workflowId },
        include: { project: true },
      });

      if (!workflow) throw new Error('Workflow not found');

      // Project members count
      const members = await prisma.projectMember.count({
        where: { projectId: workflow.projectId },
      });

      // Existing labels
      const labels = await prisma.label.findMany({
        where: { projectId: workflow.projectId },
      });
      const labelNames = labels.map((l) => l.name);

      const { system, user } = buildDecomposePrompt(workflow.objective, {
        projectName: workflow.project.name,
        teamSize: members,
        template: 'Software Development', // default or could be fetched
        existingLabels: labelNames,
      });

      const result = await this.callOpenAI('decompose', system, user, workflowId);

      const modules = result.modules || [];
      for (const mod of modules) {
        const createdModule = await prisma.workflowModule.create({
          data: {
            workflowId,
            name: mod.name,
            description: mod.description,
            position: mod.position,
            aiRationale: mod.rationale,
          },
        });

        if (mod.tasks && Array.isArray(mod.tasks)) {
          for (const task of mod.tasks) {
            await prisma.workflowTask.create({
              data: {
                moduleId: createdModule.id,
                title: task.title,
                description: task.description,
                type: task.type || 'task',
                priority: task.priority || 'medium',
                estimatedHours: task.estimatedHours,
                requiredSkills: JSON.stringify(task.requiredSkills || []),
                position: task.position || 1,
              },
            });
          }
        }
      }

      await prisma.workflow.update({
        where: { id: workflowId },
        data: {
          status: 'active',
          totalModules: modules.length,
        },
      });
    } catch (error) {
      await prisma.workflow.update({
        where: { id: workflowId },
        data: { status: 'draft' }, // Revert or go to error state
      });
      throw error;
    }
  }

  static async assignTasks(workflowId: string): Promise<void> {
    const workflow = await prisma.workflow.findUnique({
      where: { id: workflowId },
      include: { modules: { include: { tasks: { where: { status: 'pending_approval' } } } } },
    });
    
    if (!workflow) throw new Error('Workflow not found');

    const tasks: any[] = [];
    workflow.modules.forEach((mod) => {
      mod.tasks.forEach((task) => {
        tasks.push({
          id: task.id,
          title: task.title,
          requiredSkills: JSON.parse(task.requiredSkills || '[]'),
          priority: task.priority,
          estimatedHours: task.estimatedHours || 0,
        });
      });
    });

    if (tasks.length === 0) return; // Nothing to assign

    const members = await prisma.projectMember.findMany({
      where: { projectId: workflow.projectId },
      include: { user: true },
    });

    const teamMembersData = [];
    for (const member of members) {
      // Workload
      const inProgressIssues = await prisma.issue.findMany({
        where: {
          assigneeId: member.userId,
          status: { category: 'in_progress' },
        },
      });
      const currentWorkloadHours = inProgressIssues.reduce((acc, issue) => acc + (issue.storyPoints || 0), 0);

      // Recent tasks
      const recentActivity = await prisma.userActivityLog.findMany({
        where: { userId: member.userId, action: 'task_completed' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      const recentTaskTypes = recentActivity.map((a) => {
        try {
          const meta = JSON.parse(a.metadata || '{}');
          return meta.type || 'task';
        } catch {
          return 'task';
        }
      });

      const userSkills = await prisma.userSkill.findMany({ where: { userId: member.userId } });
      teamMembersData.push({
        id: member.userId,
        name: member.user.name,
        skills: userSkills.map((s: any) => ({ skill: s.skill, proficiency: s.proficiency })),
        currentWorkloadHours,
        recentTaskTypes,
      });
    }

    const { system, user } = buildAssignPrompt(tasks, teamMembersData);
    const result = await this.callOpenAI('assign', system, user, workflowId);

    const assignments = result.assignments || [];
    for (const assign of assignments) {
      if (assign.taskId && assign.userId) {
        await prisma.workflowTask.update({
          where: { id: assign.taskId },
          data: {
            suggestedAssigneeId: assign.userId,
            assignmentReason: assign.reason,
          },
        });
      }
    }
  }

  static async generateIteration(workflowId: string, trigger: string): Promise<any> {
    const workflow = await prisma.workflow.findUnique({
      where: { id: workflowId },
      include: { modules: { include: { tasks: true } } },
    });
    if (!workflow) throw new Error('Workflow not found');

    const completedModules = workflow.modules
      .filter((m) => m.status === 'completed')
      .map((m) => ({ name: m.name, tasksCompleted: m.tasks.filter((t) => t.status === 'done').length }));

    const remainingModules = workflow.modules
      .filter((m) => m.status !== 'completed')
      .map((m) => ({ name: m.name, status: m.status, completionPct: m.completionPct }));

    // Estimate team velocity - just dummy implementation for now
    const teamVelocity = { avgTasksPerWeek: 10, avgHoursPerTask: 3 };

    const { system, user } = buildIteratePrompt(
      { objective: workflow.objective, title: workflow.title },
      completedModules,
      remainingModules,
      teamVelocity
    );

    const result = await this.callOpenAI('iterate', system, user, workflowId);

    let generatedTaskCount = 0;
    if (result.newTasks && Array.isArray(result.newTasks)) {
      for (const task of result.newTasks) {
        const mod = workflow.modules.find((m) => m.id === task.moduleId) || workflow.modules[0];
        if (mod) {
          await prisma.workflowTask.create({
            data: {
              moduleId: mod.id,
              title: task.title,
              description: task.description,
              type: task.type || 'task',
              priority: task.priority || 'medium',
              estimatedHours: task.estimatedHours,
              requiredSkills: JSON.stringify(task.requiredSkills || []),
              position: mod.tasks.length + 1,
            },
          });
          generatedTaskCount++;
        }
      }
    }

    const iterationCount = await prisma.workflowIteration.count({ where: { workflowId } });
    await prisma.workflowIteration.create({
      data: {
        workflowId,
        iterationNumber: iterationCount + 1,
        trigger,
        inputContext: JSON.stringify({ completedModules, remainingModules, teamVelocity }),
        outputSummary: JSON.stringify(result),
        tasksGenerated: generatedTaskCount,
      },
    });

    return result;
  }

  static async approveTask(taskId: string, userId: string): Promise<any> {
    const task = await prisma.workflowTask.findUnique({
      where: { id: taskId },
      include: { module: { include: { workflow: true } } },
    });
    if (!task) throw new Error('Task not found');

    const projectId = task.module.workflow.projectId;
    
    const defaultStatus = await prisma.issueStatus.findFirst({
      where: { projectId, category: 'todo' },
      orderBy: { position: 'asc' },
    });
    if (!defaultStatus) throw new Error('Default issue status not found for project');

    const project = await prisma.project.update({
      where: { id: projectId },
      data: { issueCounter: { increment: 1 } },
    });

    const issue = await prisma.issue.create({
      data: {
        projectId,
        title: task.title,
        description: task.description,
        type: task.type,
        priority: task.priority,
        statusId: defaultStatus.id,
        reporterId: userId,
        assigneeId: task.suggestedAssigneeId,
        storyPoints: task.estimatedHours,
        issueNumber: project.issueCounter,
      },
    });

    await prisma.workflowTask.update({
      where: { id: taskId },
      data: {
        status: 'approved',
        issueId: issue.id,
        assignedById: userId,
      },
    });

    return issue;
  }

  static async rejectTask(taskId: string, userId: string): Promise<any> {
    const task = await prisma.workflowTask.update({
      where: { id: taskId },
      data: {
        status: 'rejected',
        assignedById: userId,
      },
    });
    return task;
  }

  static async bulkApproveTasks(moduleId: string, userId: string): Promise<any> {
    const tasks = await prisma.workflowTask.findMany({
      where: { moduleId, status: 'pending_approval' },
    });
    
    let count = 0;
    for (const task of tasks) {
      await this.approveTask(task.id, userId);
      count++;
    }
    return { count };
  }

  static async inferUserSkills(userId: string): Promise<any> {
    const userIssues = await prisma.issue.findMany({
      where: { assigneeId: userId, status: { category: 'done' } },
      include: { workflowTasks: true },
    });

    const skillCounts: Record<string, number> = {};

    for (const issue of userIssues) {
      // Look at workflow tasks linked to this issue
      for (const wt of issue.workflowTasks) {
        try {
          const skills = JSON.parse(wt.requiredSkills || '[]');
          skills.forEach((s: string) => {
            skillCounts[s] = (skillCounts[s] || 0) + 1;
          });
        } catch {}
      }

      // Infer from issue types
      if (issue.type === 'bug') {
        skillCounts['testing'] = (skillCounts['testing'] || 0) + 1;
      } else if (issue.type === 'story') {
        skillCounts['frontend'] = (skillCounts['frontend'] || 0) + 1; // Arbitrary example
      }
    }

    const updatedSkills = [];
    for (const [skill, tasksCompleted] of Object.entries(skillCounts)) {
      const proficiency = Math.min(1.0, tasksCompleted * 0.1 + 0.3);
      const userSkill = await prisma.userSkill.upsert({
        where: { userId_skill: { userId, skill } },
        update: {
          proficiency,
          tasksCompleted,
          lastActiveAt: new Date(),
        },
        create: {
          userId,
          skill,
          proficiency,
          tasksCompleted,
          lastActiveAt: new Date(),
          source: 'inferred',
        },
      });
      updatedSkills.push(userSkill);
    }
    
    return updatedSkills;
  }

  static async recalculateModuleCompletion(moduleId: string): Promise<void> {
    const tasks = await prisma.workflowTask.findMany({
      where: { moduleId },
    });
    if (tasks.length === 0) return;

    const doneTasks = tasks.filter(t => t.status === 'done').length;
    const completionPct = (doneTasks / tasks.length) * 100;

    let status = 'in_progress';
    if (completionPct === 100) status = 'completed';

    const mod = await prisma.workflowModule.update({
      where: { id: moduleId },
      data: { completionPct, status },
    });

    if (status === 'completed') {
      const workflow = await prisma.workflow.findUnique({
        where: { id: mod.workflowId },
        include: { modules: true },
      });
      if (workflow) {
        const totalCompleted = workflow.modules.filter(m => m.status === 'completed').length;
        await prisma.workflow.update({
          where: { id: workflow.id },
          data: { completedModules: totalCompleted },
        });
      }
    }
  }
}
