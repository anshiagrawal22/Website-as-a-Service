import { Response, NextFunction } from 'express';
import { AppError } from '../middlewares/errorHandler.js';
import { prisma } from '../config/db.js';
import { AuthRequest } from '../middlewares/auth.js';
import { storage, upload, generateFilename } from '../utils/storage.js';
import { isEmptyJson, readJson, toJson } from '../utils/json.js';

export { upload };

export async function handleUploadLogo(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError('No image file uploaded.', 400);
    }

    if (!req.user) throw new AppError('Authentication required.', 401);
    const siteId = req.body.siteId;
    if (typeof siteId !== 'string' || !siteId.trim()) {
      throw new AppError('Select a website before uploading its logo.', 400);
    }
    const site = await prisma.site.findFirst({
      where: { OR: [{ id: siteId }, { slug: siteId }], userId: req.user.id },
      select: { id: true, draftConfig: true, publishedConfig: true },
    });
    if (!site) throw new AppError('Site not found or access denied.', 404);

    const filename = generateFilename(req.file.originalname, 'logo', req.file.mimetype);
    await storage.save(filename, req.file.buffer, req.file.mimetype);
    const fileUrl = storage.publicUrl(filename, req);
    const draft = readJson<Record<string, any>>(site.draftConfig, {});
    const published = isEmptyJson(site.publishedConfig)
      ? undefined
      : readJson<Record<string, any>>(site.publishedConfig, {});
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      throw new AppError('The saved website configuration is invalid.', 500);
    }
    draft.logoUrl = fileUrl;
    if (published) published.logoUrl = fileUrl;
    await prisma.site.update({
      where: { id: site.id },
      data: {
        draftConfig: toJson(draft),
        ...(published ? { publishedConfig: toJson(published) } : {}),
      },
    });

    res.status(200).json({
      success: true,
      url: fileUrl,
      filename,
      size: req.file.size,
    });
  } catch (err) {
    next(err);
  }
}
