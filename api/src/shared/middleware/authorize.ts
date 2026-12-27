import { Response, NextFunction } from 'express';
import { AuthRequest } from './authenticate';
import { prisma } from '../../server';

export const authorize = (roles: string[]) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User not found' } });
      
      const orgMember = await prisma.orgMember.findFirst({
        where: { userId: req.user.id }
      });
      
      if (!orgMember || !roles.includes(orgMember.role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient org permissions' } });
      }
      
      req.user.role = orgMember.role;
      next();
    } catch (err) {
      next(err);
    }
  };
};
