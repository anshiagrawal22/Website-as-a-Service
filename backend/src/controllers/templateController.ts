import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/db.js';
import { AppError } from '../middlewares/errorHandler.js';
import type { SiteConfig } from '../utils/siteConfig.js';
import { renderStorefrontHtml } from '../utils/storefrontRenderer.js';
import { readJson, toNumber } from '../utils/json.js';

function parseSiteConfig(value: unknown): SiteConfig {
  const config = readJson<SiteConfig | null>(value, null);
  return config && typeof config === 'object' && !Array.isArray(config) ? config : ({} as SiteConfig);
}

export async function getAllTemplates(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const templates = await prisma.template.findMany({
      orderBy: { createdAt: 'asc' },
    });

    const formatted = templates.map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      description: t.description,
      popularity: t.popularity,
      palette: readJson<string[]>(t.palette, []),
    }));

    res.status(200).json({
      success: true,
      templates: formatted,
    });
  } catch (err) {
    next(err);
  }
}

// Renders a template's default design as a storefront page, so every template can be
// previewed from the catalogue even if no published website uses it yet.
export async function previewTemplate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const template = await prisma.template.findUnique({ where: { id } });
    if (!template) throw new AppError(`Template '${id}' not found.`, 404);

    const config = parseSiteConfig(template.defaultConfig);

    // Show real products from a published site built on this template, when one exists
    const exampleSite = await prisma.site.findFirst({
      where: { templateId: id, status: 'published' },
      include: { products: { where: { status: 'active' }, orderBy: { sortOrder: 'asc' }, take: 8 } },
      orderBy: { publishedAt: 'desc' },
    });
    const products = (exampleSite?.products || []).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: toNumber(p.price),
      discountPrice: p.discountPrice != null ? toNumber(p.discountPrice) : null,
      category: p.category,
      stockQty: p.stockQty,
      images: readJson<any[]>(p.images, []),
    }));

    res.send(renderStorefrontHtml(config.siteName || template.name, `template-${template.id}`, config, products));
  } catch (err) {
    next(err);
  }
}

export async function getTemplateById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const template = await prisma.template.findUnique({
      where: { id },
    });

    if (!template) {
      throw new AppError(`Template '${id}' not found.`, 404);
    }

    res.status(200).json({
      success: true,
      template: {
        id: template.id,
        name: template.name,
        category: template.category,
        description: template.description,
        popularity: template.popularity,
        palette: readJson<string[]>(template.palette, []),
      },
    });
  } catch (err) {
    next(err);
  }
}
