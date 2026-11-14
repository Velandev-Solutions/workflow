import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

/** console.error(err) can itself throw on some Node versions for exotic error objects. */
function logError(err: unknown) {
  try {
    console.error(err);
  } catch {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
  }
}

export function errorHandler(err: any, req: Request, res: Response, next: NextFunction) {
  // Validation errors are the caller's mistake, not a server fault: answer first, never log-and-crash.
  // (Logging a ZodError with console.error throws a TypeError on Node 24, which turned every
  // validation failure into a 500.)
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: first?.message || 'Invalid input data',
        field: first?.path.join('.'),
      }
    });
  }

  logError(err);

  const message = process.env.NODE_ENV === 'production'
    ? 'Internal Server Error'
    : (err.message || 'Internal Server Error');
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message }
  });
}
