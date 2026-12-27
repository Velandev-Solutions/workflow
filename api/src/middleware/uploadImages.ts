import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from '../controllers/planner.controller';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCREENSHOT_BYTES, files: MAX_SCREENSHOTS },
});

/** Turn multer's errors into 400s instead of letting them surface as 500s. */
export function uploadImages(req: Request, res: Response, next: NextFunction) {
  upload.array('files', MAX_SCREENSHOTS)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Each image must be ${MAX_SCREENSHOT_BYTES / 1024 / 1024} MB or smaller.`
          : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? `Upload at most ${MAX_SCREENSHOTS} images at a time.`
            : 'Upload failed.';
      return res.status(400).json({ error: { code: 'UPLOAD_ERROR', message } });
    }
    next(err);
  });
}
