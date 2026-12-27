import { Response } from 'express';
import { AuthRequest } from '../../shared/middleware/authenticate';
import { AIService } from './ai.service';
import { prisma } from '../../server';

export class AIController {
  static async createWorkflow(req: AuthRequest, res: Response) {
    try {
      const { projectId, title, objective } = req.body;
      const workflow = await prisma.workflow.create({
        data: {
          projectId,
          title,
          objective,
          createdBy: req.user!.id,
          status: 'draft',
        },
      });
      return res.status(201).json({ data: workflow });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async decomposeWorkflow(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      
      // We don't await this so the request completes fast, but in a real app might use a queue
      // For this implementation we will await to return success, or send immediate and process async.
      // The task says "Trigger AI decomposition" so let's await it
      await AIService.decomposeWorkflow(id);
      
      const workflow = await prisma.workflow.findUnique({
        where: { id },
        include: { modules: { include: { tasks: true } } },
      });
      return res.status(200).json({ data: workflow });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async assignTasks(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      await AIService.assignTasks(id);
      return res.status(200).json({ data: { message: 'Tasks assigned successfully' } });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async iterateWorkflow(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const result = await AIService.generateIteration(id, 'manual');
      return res.status(200).json({ data: result });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async getWorkflow(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const workflow = await prisma.workflow.findUnique({
        where: { id },
        include: { 
          modules: { 
            include: { tasks: true } 
          },
          iterations: true,
        },
      });
      if (!workflow) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Workflow not found' } });
      return res.status(200).json({ data: workflow });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async updateWorkflow(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const { status, title, objective } = req.body;
      const workflow = await prisma.workflow.update({
        where: { id },
        data: { status, title, objective },
      });
      return res.status(200).json({ data: workflow });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async listWorkflows(req: AuthRequest, res: Response) {
    try {
      const { projectId } = req.query;
      const where = projectId ? { projectId: String(projectId) } : {};
      const workflows = await prisma.workflow.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });
      return res.status(200).json({ data: workflows });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async approveTask(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const issue = await AIService.approveTask(id, req.user!.id);
      return res.status(200).json({ data: issue });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async rejectTask(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const task = await AIService.rejectTask(id, req.user!.id);
      return res.status(200).json({ data: task });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async bulkApproveTasks(req: AuthRequest, res: Response) {
    try {
      const { moduleId } = req.body;
      const result = await AIService.bulkApproveTasks(moduleId, req.user!.id);
      return res.status(200).json({ data: result });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async getUserSkills(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const skills = await prisma.userSkill.findMany({
        where: { userId: id },
      });
      return res.status(200).json({ data: skills });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }

  static async inferSkills(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const skills = await AIService.inferUserSkills(id);
      return res.status(200).json({ data: skills });
    } catch (error: any) {
      return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: error.message } });
    }
  }
}
