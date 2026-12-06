import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/db.js';
import { AppError } from '../middlewares/errorHandler.js';
import type { SiteConfig } from '../utils/siteConfig.js';
import { renderStorefrontHtml } from '../utils/storefrontRenderer.js';
import { readJson, toNumber } from '../utils/json.js';

const SIMPLIFIED_TEMPLATE_META: Record<string, { name: string; description: string }> = {
  'boutique-chic': {
    name: 'Minimal Editorial Store',
    description: 'Minimalist fashion store with clean serif typography and warm terracotta accents.',
  },
  'kanso-ceramics': {
    name: 'Earthy Ceramic Store',
    description: 'Warm earth-toned storefront built for handmade ceramics and home goods.',
  },
  'solis-portfolio': {
    name: 'Creative Studio Portfolio',
    description: 'Clean grid portfolio for design studios, creative teams, and showcases.',
  },
  'domaine-winery': {
    name: 'Vineyard & Winery',
    description: 'Warm vineyard layout with wine listings, tasting hours, and booking form.',
  },
  'levain-bakery': {
    name: 'Artisan Bakery',
    description: 'Warm-toned bakery store featuring daily menu items, hours, and preorder info.',
  },
  'forma-interior': {
    name: 'Modern Architecture Portfolio',
    description: 'Clean architectural portfolio for residential projects, services, and consultations.',
  },
  'prism-photography': {
    name: 'Editorial Photography Portfolio',
    description: 'Dark gallery portfolio with photo collections, lightbox viewer, and booking form.',
  },
};

function parseSiteConfig(value: unknown): SiteConfig {
  const config = readJson<SiteConfig | null>(value, null);
  return config && typeof config === 'object' && !Array.isArray(config) ? config : ({} as SiteConfig);
}

function formatTemplate(t: any) {
  const override = SIMPLIFIED_TEMPLATE_META[t.id];
  return {
    id: t.id,
    name: override?.name || t.name,
    category: t.category,
    description: override?.description || t.description,
    popularity: '',
    palette: readJson<string[]>(t.palette, []),
  };
}

export async function getAllTemplates(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const templates = await prisma.template.findMany({
      orderBy: { createdAt: 'asc' },
    });

    const formatted = templates.map(formatTemplate);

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

    const override = SIMPLIFIED_TEMPLATE_META[template.id];
    const displayName = override?.name || template.name;
    const config = parseSiteConfig(template.defaultConfig);
    if (override?.name) {
      config.siteName = override.name;
    }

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

    res.send(renderStorefrontHtml(displayName, `template-${template.id}`, config, products));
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
      template: formatTemplate(template),
    });
  } catch (err) {
    next(err);
  }
}
