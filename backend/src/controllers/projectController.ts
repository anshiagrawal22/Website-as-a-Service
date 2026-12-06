import { Response, NextFunction } from 'express';
import { prisma } from '../config/db.js';
import { AuthRequest } from '../middlewares/auth.js';
import { AppError } from '../middlewares/errorHandler.js';
import type { SiteConfig } from '../utils/siteConfig.js';
import { FASHION_CONFIG } from '../utils/templateDefaults.js';
import { renderStorefrontHtml } from '../utils/storefrontRenderer.js';
import { deploySiteToVercel, getPublicBackendUrl } from '../services/deploymentService.js';

function authenticatedUserId(req: AuthRequest): string {
  if (!req.user) throw new AppError('Authentication required.', 401);
  return req.user.id;
}

function parseConfig(jsonStr: string): SiteConfig {
  try {
    return JSON.parse(jsonStr || '{}');
  } catch {
    return {} as SiteConfig;
  }
}

function siteToProject(site: any) {
  const draft = parseConfig(site.draftConfig);
  const published = site.publishedConfig && site.publishedConfig !== '{}'
    ? parseConfig(site.publishedConfig)
    : null;
  const deployment = published?.deployment;
  const isPublished = site.status === 'published';
  const preferences = (draft as any).businessPreferences || {};
  const businessDetails = (draft as any).businessDetails || {};
  const productsCount = site._count?.products ?? (site.products?.length || 0);

  const defaultSteps = [
    { title: 'Brand styling & visual theme', completed: !!draft.theme?.primaryColor },
    { title: 'Add navigation & header layout', completed: (draft.navLinks?.length || 0) > 0 },
    { title: 'Curate product catalog & editorial gallery', completed: productsCount > 0 },
    { title: 'Connect custom domain', completed: false },
    { title: 'Payment gateway & checkout policies', completed: false },
  ];

  const steps = (draft as any).setupSteps || defaultSteps;
  const completedCount = steps.filter((s: any) => s.completed).length;
  const progress = Math.round((completedCount / steps.length) * 100);

  const heroSection = draft.sections?.find(s => s.type === 'hero');
  const heroProps: any = heroSection?.props || {};

  return {
    id: site.id,
    slug: site.slug,
    name: site.name,
    category: (draft as any).category || 'Fashion & Lifestyle',
    status: site.status as 'draft' | 'published',
    progress,
    lastEdited: 'Just now',
    url: isPublished ? (deployment?.url || undefined) : undefined,
    publishedUrl: isPublished ? (deployment?.url || undefined) : undefined,
    deploymentId: isPublished ? deployment?.deploymentId : undefined,
    deploymentStatus: isPublished ? deployment?.status : undefined,
    deployedAt: isPublished ? deployment?.deployedAt : undefined,
    customDomain: undefined,
    urlSlug: site.slug,
    activeTemplate: site.templateId || 'boutique-chic',
    primaryColor: draft.theme?.primaryColor || '#AF4418',
    announcement: draft.announcement || '',
    showHero: draft.sections?.find(s => s.type === 'hero')?.visible ?? true,
    showProducts: draft.sections?.find(s => s.type === 'product-grid')?.visible ?? true,
    showAbout: draft.sections?.find(s => s.type === 'about')?.visible ?? true,
    showContact: draft.sections?.find(s => s.type === 'contact')?.visible ?? true,
    thumbnailTheme: {
      bg: draft.theme?.bgColor || '#FFFFFF',
      accent: draft.theme?.primaryColor || '#AF4418',
      text: draft.theme?.textColor || '#1E1C24',
      headline: site.name,
      subtitle: draft.tagline || '',
    },
    setupSteps: steps,
    businessInfo: {
      businessName: site.name,
      category: (draft as any).category || 'Fashion & Lifestyle',
      description: draft.tagline || '',
      logoUrl: draft.logoUrl || '',
      email: draft.contact?.email || '',
      phone: draft.contact?.phone || '',
      streetAddress: draft.contact?.address || '',
      city: businessDetails.city || '',
      stateProvince: businessDetails.stateProvince || '',
      operatingHours: draft.contact?.hours || 'Mon - Sat: 10:00 AM – 6:30 PM',
      whatsappNumber: draft.socials?.whatsapp || '',
      instagramUrl: draft.socials?.instagram || '',
      facebookUrl: draft.socials?.facebook || '',
      otherWebsiteUrl: preferences.otherWebsiteUrl || '',
      currency: preferences.currency || '$ USD (United States Dollar)',
      displayPrices: preferences.displayPrices ?? true,
      displayContactForm: preferences.displayContactForm ?? true,
      customHeroHeadline: heroProps.headline || '',
    },
    draftConfig: draft,
    publishedConfig: site.publishedConfig ? parseConfig(site.publishedConfig) : null,
  };
}

export async function getAllProjects(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = req.query.status as string | undefined;
    const where: any = { userId: authenticatedUserId(req) };
    if (status) where.status = status;

    const sites = await prisma.site.findMany({
      where,
      include: {
        _count: { select: { products: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const formatted = sites.map(siteToProject);

    res.status(200).json({
      success: true,
      count: formatted.length,
      projects: formatted,
    });
  } catch (err) {
    next(err);
  }
}

export async function getProjectById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
      include: {
        _count: { select: { products: true } },
      },
    });

    if (!site) {
      throw new AppError(`Project '${id}' not found.`, 404);
    }

    res.status(200).json({
      success: true,
      project: siteToProject(site),
    });
  } catch (err) {
    next(err);
  }
}

export async function createProject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id, name, category, templateId, activeTemplate, primaryColor, businessInfo } = req.body;
    if (!name) throw new AppError('Site name is required.', 400);

    const userId = authenticatedUserId(req);

    const baseSlug = (id || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    let slug = baseSlug;
    let counter = 1;
    while (await prisma.site.findUnique({ where: { slug } })) {
      slug = `${baseSlug}-${counter++}`;
    }

    // Start from the chosen template's own default configuration
    const chosenTemplateId = templateId || activeTemplate || 'boutique-chic';
    const template = await prisma.template.findUnique({ where: { id: chosenTemplateId } });
    const baseConfig = template ? parseConfig(template.defaultConfig) : (FASHION_CONFIG as SiteConfig);
    const startConfig: SiteConfig = {
      ...baseConfig,
      siteName: name,
      tagline: businessInfo?.description || baseConfig.tagline || '',
    };
    if (category) (startConfig as any).category = category;
    if (primaryColor) {
      startConfig.theme.primaryColor = primaryColor;
    }

    const newSite = await prisma.site.create({
      data: {
        userId,
        name: name.trim(),
        slug,
        templateId: template ? chosenTemplateId : 'boutique-chic',
        status: 'draft',
        draftConfig: JSON.stringify(startConfig),
        publishedConfig: '{}',
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(201).json({
      success: true,
      project: siteToProject(newSite),
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const body = req.body;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
    });
    if (!site) throw new AppError(`Project '${id}' not found.`, 404);

    const draft = parseConfig(site.draftConfig);

    if (body.name) {
      site.name = body.name;
      draft.siteName = body.name;
    }
    if (body.primaryColor) {
      draft.theme.primaryColor = body.primaryColor;
    }
    if (body.announcement !== undefined) {
      draft.announcement = body.announcement;
    }
    if (body.setupSteps) {
      (draft as any).setupSteps = body.setupSteps;
    }
    if (body.showHero !== undefined) {
      const h = draft.sections?.find(s => s.type === 'hero');
      if (h) h.visible = body.showHero;
    }
    if (body.showProducts !== undefined) {
      const p = draft.sections?.find(s => s.type === 'product-grid');
      if (p) p.visible = body.showProducts;
    }
    if (body.showAbout !== undefined) {
      const a = draft.sections?.find(s => s.type === 'about');
      if (a) a.visible = body.showAbout;
    }
    if (body.showContact !== undefined) {
      const c = draft.sections?.find(s => s.type === 'contact');
      if (c) c.visible = body.showContact;
    }

    const updated = await prisma.site.update({
      where: { id: site.id },
      // Status is deliberately not editable here: going live must go through Publish,
      // which copies the draft into the published configuration and saves a version.
      data: {
        name: site.name,
        draftConfig: JSON.stringify(draft),
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      project: siteToProject(updated),
    });
  } catch (err) {
    next(err);
  }
}

export async function updateBusinessInfo(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { updatedInfo, updatedName } = req.body;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
    });
    if (!site) throw new AppError(`Project '${id}' not found.`, 404);

    const draft = parseConfig(site.draftConfig);

    if (updatedName) {
      site.name = updatedName;
      draft.siteName = updatedName;
    }
    if (updatedInfo) {
      if (updatedInfo.category !== undefined) (draft as any).category = updatedInfo.category;
      if (updatedInfo.description !== undefined) draft.tagline = updatedInfo.description;
      if (updatedInfo.logoUrl !== undefined) draft.logoUrl = updatedInfo.logoUrl;
      if (['email', 'phone', 'streetAddress', 'operatingHours', 'city', 'stateProvince'].some(key => updatedInfo[key] !== undefined)) {
        draft.contact = {
          ...draft.contact,
          email: updatedInfo.email ?? draft.contact?.email ?? '',
          phone: updatedInfo.phone ?? draft.contact?.phone ?? '',
          address: updatedInfo.streetAddress ?? draft.contact?.address ?? '',
          hours: updatedInfo.operatingHours ?? draft.contact?.hours ?? '',
        };
        (draft as any).businessDetails = {
          ...(draft as any).businessDetails,
          ...(updatedInfo.city !== undefined ? { city: updatedInfo.city } : {}),
          ...(updatedInfo.stateProvince !== undefined ? { stateProvince: updatedInfo.stateProvince } : {}),
        };
      }
      if (['instagramUrl', 'facebookUrl', 'whatsappNumber'].some(key => updatedInfo[key] !== undefined)) {
        draft.socials = {
          instagram: updatedInfo.instagramUrl ?? draft.socials?.instagram,
          facebook: updatedInfo.facebookUrl ?? draft.socials?.facebook,
          whatsapp: updatedInfo.whatsappNumber ?? draft.socials?.whatsapp,
        };
      }
      (draft as any).businessPreferences = {
        ...(draft as any).businessPreferences,
        ...(updatedInfo.currency !== undefined ? { currency: updatedInfo.currency } : {}),
        ...(updatedInfo.displayPrices !== undefined ? { displayPrices: updatedInfo.displayPrices } : {}),
        ...(updatedInfo.displayContactForm !== undefined ? { displayContactForm: updatedInfo.displayContactForm } : {}),
        ...(updatedInfo.otherWebsiteUrl !== undefined ? { otherWebsiteUrl: updatedInfo.otherWebsiteUrl } : {}),
      };
      const hero = draft.sections?.find(s => s.type === 'hero');
      if (hero && updatedInfo.customHeroHeadline !== undefined) {
        (hero.props as any).headline = updatedInfo.customHeroHeadline;
      }
    }

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: {
        name: site.name,
        draftConfig: JSON.stringify(draft),
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      project: siteToProject(updated),
    });
  } catch (err) {
    next(err);
  }
}

export async function publishProject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
      include: {
        products: {
          where: { status: 'active' },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!site) throw new AppError(`Project '${id}' not found.`, 404);

    const draftObj = parseConfig(site.draftConfig);
    const prevPublishedObj = site.publishedConfig && site.publishedConfig !== '{}'
      ? parseConfig(site.publishedConfig)
      : ({} as Partial<SiteConfig>);
    const mergedConfig: SiteConfig = { ...prevPublishedObj, ...draftObj };

    const formattedProducts = site.products.map(p => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: p.price,
      discountPrice: p.discountPrice,
      category: p.category,
      stockQty: p.stockQty,
      images: JSON.parse(p.images || '[]'),
    }));

    const html = renderStorefrontHtml(site.name, site.slug, mergedConfig, formattedProducts, getPublicBackendUrl());
    const deployment = await deploySiteToVercel({
      slug: site.slug,
      siteName: site.name,
      html,
    });

    const publishedWithDeployment: SiteConfig = {
      ...mergedConfig,
      deployment,
    };

    await prisma.siteVersion.create({
      data: {
        siteId: site.id,
        label: `Published ${new Date().toLocaleDateString()}`,
        configSnapshot: site.draftConfig,
      },
    });

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: {
        status: 'published',
        publishedAt: new Date(),
        publishedConfig: JSON.stringify(publishedWithDeployment),
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      project: siteToProject(updated),
    });
  } catch (err) {
    next(err);
  }
}

export async function revertToDraft(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
    });
    if (!site) throw new AppError(`Project '${id}' not found.`, 404);

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: {
        status: 'draft',
        publishedAt: null,
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      project: siteToProject(updated),
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteProject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: authenticatedUserId(req) },
    });
    if (!site) throw new AppError(`Project '${id}' not found.`, 404);

    await prisma.site.delete({ where: { id: site.id } });

    res.status(200).json({
      success: true,
      message: 'Project deleted successfully.',
    });
  } catch (err) {
    next(err);
  }
}
