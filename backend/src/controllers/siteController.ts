import { Response, NextFunction } from 'express';
import { prisma } from '../config/db.js';
import { AuthRequest } from '../middlewares/auth.js';
import { AppError } from '../middlewares/errorHandler.js';
import type { SiteConfig } from '../utils/siteConfig.js';
import { renderStorefrontHtml } from '../utils/storefrontRenderer.js';
import { renderStoreAdminHtml } from '../utils/storeAdminRenderer.js';
import { deploySiteToVercel, getPublicBackendUrl, getRenderServiceStatus } from '../services/deploymentService.js';
import { assertCanCreateSite } from '../services/planGuard.js';
import { isEmptyJson, readJson, toJson, toNumber } from '../utils/json.js';
import { completeSiteConfig, defaultConfigForCategory } from '../utils/templateDefaults.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SITE_INCLUDE = {
  template: { select: { category: true } },
  _count: { select: { products: true } },
} as const;

function parseSiteConfig(value: unknown): SiteConfig {
  const config = readJson<SiteConfig | null>(value, null);
  return config && typeof config === 'object' && !Array.isArray(config) ? config : ({} as SiteConfig);
}

function parseJsonArray(value: unknown): any[] {
  const list = readJson<any[]>(value, []);
  return Array.isArray(list) ? list : [];
}

function formatSite(site: any, includeConfig = true) {
  const draft = completeSiteConfig(parseSiteConfig(site.draftConfig), site.category);
  const published = !isEmptyJson(site.publishedConfig)
    ? parseSiteConfig(site.publishedConfig)
    : null;
  const deployment = published?.deployment;
  const isPublished = site.status === 'published';

  const preferences = (draft as any).businessPreferences || {};
  const businessDetails = (draft as any).businessDetails || {};
  const productsCount = site._count?.products ?? (site.products?.length || 0);
  const resolvedCategory =
    (site.category && site.category !== 'General' ? site.category : undefined) ||
    (draft as any).category ||
    site.template?.category ||
    'General';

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
    category: resolvedCategory,
    status: site.status,
    progress,
    lastEdited: 'Just now',
    publishedAt: site.publishedAt,
    url: isPublished ? (deployment?.url || undefined) : undefined,
    publishedUrl: isPublished ? (deployment?.url || undefined) : undefined,
    deploymentId: isPublished ? deployment?.deploymentId : undefined,
    deploymentStatus: isPublished ? deployment?.status : undefined,
    deployedAt: isPublished ? deployment?.deployedAt : undefined,
    customDomain: undefined,
    urlSlug: site.slug,
    templateId: site.templateId,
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
      category: resolvedCategory,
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
    createdAt: site.createdAt,
    updatedAt: site.updatedAt,
    ...(includeConfig ? { draftConfig: draft, publishedConfig: published } : {}),
  };
}

// ─── List sites for logged-in user ───────────────────────────────────────────

export async function getSites(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const status = req.query.status as string | undefined;
    const where: any = { userId: req.user.id };
    if (status) where.status = status;

    const sites = await prisma.site.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: SITE_INCLUDE,
    });

    res.json({ success: true, count: sites.length, sites: sites.map(s => formatSite(s, true)) });
  } catch (err) { next(err); }
}

// ─── Get single site ──────────────────────────────────────────────────────────

export async function getSiteById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
      include: SITE_INCLUDE,
    });
    if (!site) throw new AppError('Site not found.', 404);

    res.json({ success: true, site: formatSite(site) });
  } catch (err) { next(err); }
}

// ─── Create site ──────────────────────────────────────────────────────────────

export async function createSite(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    await assertCanCreateSite(req.user.id);

    const { id, name, category, templateId, activeTemplate, primaryColor, businessInfo, draftConfig } = req.body;
    if (!name) throw new AppError('Site name is required.', 400);

    const baseSlug = (id || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';

    const chosenTemplateId = templateId || activeTemplate || null;
    const tpl = chosenTemplateId
      ? await prisma.template.findUnique({ where: { id: chosenTemplateId } })
      : null;

    // Resolve starting config
    let startConfig: SiteConfig;
    if (draftConfig) {
      startConfig = typeof draftConfig === 'string' ? JSON.parse(draftConfig) : draftConfig;
    } else if (tpl) {
      startConfig = parseSiteConfig(tpl.defaultConfig);
    } else {
      startConfig = defaultConfigForCategory(category);
    }
    startConfig = completeSiteConfig(startConfig, category || tpl?.category);

    // Always stamp the correct site name & category
    startConfig.siteName = name.trim();
    if (businessInfo?.description) {
      startConfig.tagline = businessInfo.description;
    }
    const resolvedCategory = category || (startConfig as any).category || tpl?.category || 'General';
    (startConfig as any).category = resolvedCategory;
    if (primaryColor && startConfig.theme) {
      startConfig.theme.primaryColor = primaryColor;
    }

    let site: any = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt}`;
      try {
        site = await prisma.site.create({
          data: {
            userId: req.user.id,
            templateId: tpl ? chosenTemplateId : null,
            name: name.trim(),
            slug,
            category: resolvedCategory,
            status: 'draft',
            draftConfig: toJson(startConfig),
            publishedConfig: {},
          },
          include: SITE_INCLUDE,
        });
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 9) continue;
        throw err;
      }
    }

    res.status(201).json({ success: true, site: formatSite(site) });
  } catch (err) { next(err); }
}

// ─── Update site summary / toggles ────────────────────────────────────────────

export async function updateSite(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;
    const body = req.body;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const draft = completeSiteConfig(parseSiteConfig(site.draftConfig), site.category);

    if (body.name) {
      site.name = body.name;
      draft.siteName = body.name;
    }
    if (body.category !== undefined) {
      (draft as any).category = body.category;
    }
    if (body.primaryColor && draft.theme) {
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
      data: {
        name: site.name,
        ...(body.category !== undefined ? { category: body.category } : {}),
        draftConfig: toJson(draft),
      },
      include: SITE_INCLUDE,
    });

    res.json({ success: true, site: formatSite(updated) });
  } catch (err) { next(err); }
}

// ─── Update business info ─────────────────────────────────────────────────────

export async function updateSiteBusinessInfo(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;
    const { updatedInfo, updatedName } = req.body;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const draft = completeSiteConfig(parseSiteConfig(site.draftConfig), site.category);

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
        ...(updatedInfo?.category !== undefined ? { category: updatedInfo.category } : {}),
        draftConfig: toJson(draft),
      },
      include: SITE_INCLUDE,
    });

    res.json({ success: true, site: formatSite(updated) });
  } catch (err) { next(err); }
}

// ─── Get draft config ─────────────────────────────────────────────────────────

export async function getSiteConfig(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    res.json({
      success: true,
      siteId: site.id,
      slug: site.slug,
      status: site.status,
      draftConfig: completeSiteConfig(parseSiteConfig(site.draftConfig), site.category),
      publishedConfig: !isEmptyJson(site.publishedConfig) ? parseSiteConfig(site.publishedConfig) : null,
    });
  } catch (err) { next(err); }
}

// ─── Save (autosave) draft config ────────────────────────────────────────────

export async function saveSiteConfig(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;
    const { config, createVersion, versionLabel } = req.body;

    if (!config) throw new AppError('Config payload is required.', 400);

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const nextConfig = typeof config === 'string' ? readJson<unknown>(config, null) : config;
    if (!nextConfig || typeof nextConfig !== 'object' || Array.isArray(nextConfig)) {
      throw new AppError('Config must be an object.', 400);
    }

    // Optionally save a version snapshot first
    if (createVersion) {
      await prisma.$transaction(async (tx) => {
        await tx.siteVersion.create({
          data: {
            siteId: site.id,
            label: versionLabel || 'Auto-saved',
            configSnapshot: toJson(site.draftConfig),
          },
        });
        const versions = await tx.siteVersion.findMany({
          where: { siteId: site.id },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (versions.length > 20) {
          const toDelete = versions.slice(20).map(v => v.id);
          await tx.siteVersion.deleteMany({ where: { id: { in: toDelete } } });
        }
      });
    }

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: { draftConfig: toJson(nextConfig) },
    });

    res.json({ success: true, site: formatSite(updated) });
  } catch (err) { next(err); }
}

// ─── Publish site ─────────────────────────────────────────────────────────────

export async function publishSite(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
      include: {
        products: {
          where: { status: 'active' },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const draftObj = completeSiteConfig(parseSiteConfig(site.draftConfig), site.category);
    const prevPublishedObj = !isEmptyJson(site.publishedConfig)
      ? parseSiteConfig(site.publishedConfig)
      : ({} as Partial<SiteConfig>);
    const mergedConfig: SiteConfig = { ...prevPublishedObj, ...draftObj };

    const formattedProducts = site.products.map(p => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: toNumber(p.price),
      discountPrice: p.discountPrice != null ? toNumber(p.discountPrice) : null,
      category: p.category,
      stockQty: p.stockQty,
      images: parseJsonArray(p.images),
    }));

    const html = renderStorefrontHtml(site.name, site.slug, mergedConfig, formattedProducts, getPublicBackendUrl());
    const adminHtml = renderStoreAdminHtml(site.name, site.slug, mergedConfig.logoUrl || '', getPublicBackendUrl());
    const deployment = await deploySiteToVercel({
      slug: site.slug,
      siteName: site.name,
      html,
      adminHtml,
    });

    const publishedWithDeployment: SiteConfig = {
      ...mergedConfig,
      deployment,
    };

    // Save a version snapshot only after deployment and URL verification succeed
    await prisma.siteVersion.create({
      data: {
        siteId: site.id,
        label: `Published ${new Date().toLocaleDateString()}`,
        configSnapshot: toJson(site.draftConfig),
      },
    });

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: {
        status: 'published',
        publishedAt: new Date(),
        publishedConfig: toJson(publishedWithDeployment),
      },
    });

    res.json({ success: true, site: formatSite(updated), message: 'Site published and verified live.' });
  } catch (err) { next(err); }
}

export async function getBackendDeploymentStatus(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const renderStatus = await getRenderServiceStatus();
    res.json({ success: true, backend: renderStatus });
  } catch (err) { next(err); }
}

// ─── Revert to draft ──────────────────────────────────────────────────────────

export async function revertToDraft(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: { status: 'draft', publishedAt: null },
    });

    res.json({ success: true, site: formatSite(updated) });
  } catch (err) { next(err); }
}

// ─── Apply template to existing site ─────────────────────────────────────────

export async function applyTemplate(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;
    const { templateId } = req.body;
    if (!templateId) throw new AppError('templateId is required.', 400);

    const [site, tpl] = await Promise.all([
      prisma.site.findFirst({ where: { OR: [{ id }, { slug: id }], userId: req.user.id } }),
      prisma.template.findUnique({ where: { id: templateId } }),
    ]);
    if (!site) throw new AppError('Site not found.', 404);
    if (!tpl) throw new AppError('Template not found.', 404);

    // Snapshot the current config before switching
    await prisma.siteVersion.create({
      data: {
        siteId: site.id,
        label: `Before switching to ${tpl.name}`,
        configSnapshot: toJson(site.draftConfig),
      },
    });

    const newConfig = parseSiteConfig(tpl.defaultConfig);
    const existingConfig = parseSiteConfig(site.draftConfig);
    // Preserve the business's own information; only layout and styling come from the template
    newConfig.siteName = existingConfig.siteName || site.name;
    if (existingConfig.logoUrl) newConfig.logoUrl = existingConfig.logoUrl;
    if (existingConfig.tagline) newConfig.tagline = existingConfig.tagline;
    if (existingConfig.contact && Object.values(existingConfig.contact).some(Boolean)) {
      newConfig.contact = { ...newConfig.contact, ...existingConfig.contact };
    }
    if (existingConfig.socials && Object.values(existingConfig.socials).some(Boolean)) {
      newConfig.socials = { ...newConfig.socials, ...existingConfig.socials };
    }
    for (const key of ['category', 'businessDetails', 'businessPreferences', 'setupSteps']) {
      if ((existingConfig as any)[key] !== undefined) (newConfig as any)[key] = (existingConfig as any)[key];
    }

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: { templateId, draftConfig: toJson(newConfig) },
    });

    res.json({ success: true, site: formatSite(updated) });
  } catch (err) { next(err); }
}

// ─── Delete site ──────────────────────────────────────────────────────────────

export async function deleteSite(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    await prisma.site.delete({ where: { id: site.id } });
    res.json({ success: true, message: 'Site deleted.' });
  } catch (err) { next(err); }
}

// ─── Version history ──────────────────────────────────────────────────────────

export async function getVersions(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const versions = await prisma.siteVersion.findMany({
      where: { siteId: site.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, label: true, createdAt: true },
    });

    res.json({ success: true, versions });
  } catch (err) { next(err); }
}

export async function restoreVersion(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id, versionId } = req.params;

    const site = await prisma.site.findFirst({
      where: { OR: [{ id }, { slug: id }], userId: req.user.id },
    });
    if (!site) throw new AppError('Site not found.', 404);

    const version = await prisma.siteVersion.findFirst({
      where: { id: versionId, siteId: site.id },
    });
    if (!version) throw new AppError('Version not found.', 404);

    // Save current as a new version before restoring
    await prisma.siteVersion.create({
      data: {
        siteId: site.id,
        label: `Before restore to "${version.label}"`,
        configSnapshot: toJson(site.draftConfig),
      },
    });

    const updated = await prisma.site.update({
      where: { id: site.id },
      data: { draftConfig: toJson(version.configSnapshot) },
    });

    res.json({ success: true, site: formatSite(updated), message: 'Version restored.' });
  } catch (err) { next(err); }
}

// ─── Public: render published site by slug ────────────────────────────────────

export async function getPublicSite(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;

    const site = await prisma.site.findUnique({
      where: { slug },
      include: {
        products: {
          where: { status: 'active' },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!site || site.status !== 'published') {
      throw new AppError('Site not found or not published.', 404);
    }

    const config = !isEmptyJson(site.publishedConfig)
      ? parseSiteConfig(site.publishedConfig)
      : parseSiteConfig(site.draftConfig);

    const products = site.products.map(p => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: toNumber(p.price),
      discountPrice: p.discountPrice != null ? toNumber(p.discountPrice) : null,
      category: p.category,
      stockQty: p.stockQty,
      images: parseJsonArray(p.images),
    }));

    if (req.accepts('html')) {
      const html = renderStorefrontHtml(site.name, site.slug, config, products);
      res.send(html);
      return;
    }

    res.json({ success: true, config, products, slug: site.slug, name: site.name });
  } catch (err) { next(err); }
}

export async function getPublicSiteAdmin(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const site = await prisma.site.findUnique({
      where: { slug },
      select: { name: true, slug: true, status: true, publishedConfig: true, draftConfig: true },
    });
    if (!site || site.status !== 'published') {
      throw new AppError('Store admin is unavailable for unpublished or missing sites.', 404);
    }
    const config = site.publishedConfig !== '{}'
      ? parseSiteConfig(site.publishedConfig)
      : parseSiteConfig(site.draftConfig);

    const html = renderStoreAdminHtml(site.name, site.slug, config.logoUrl || '', getPublicBackendUrl());
    res.send(html);
  } catch (err) {
    next(err);
  }
}
