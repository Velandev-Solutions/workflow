import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/authenticate';

/** A failure with a status code and a message that is safe to show the user. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Wraps an async handler: HttpError → proper 4xx/5xx JSON, anything else → errorHandler middleware. */
export function route(fn: (req: AuthRequest, res: Response) => Promise<unknown>) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: { code: err.code, message: err.message } });
      }
      next(err);
    }
  };
}
