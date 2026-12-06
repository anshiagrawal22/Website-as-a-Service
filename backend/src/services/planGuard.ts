import { prisma } from '../config/db.js';
import { AppError } from '../middlewares/errorHandler.js';

export interface PlanLimits {
  planName: string;
  maxSites: number;
  maxProductsPerSite: number;
  allowCustomDomains: boolean;
  allowOnlinePayments: boolean;
}

const STARTER_DEFAULTS: PlanLimits = {
  planName: 'Starter',
  maxSites: 1,
  maxProductsPerSite: 15,
  allowCustomDomains: false,
  allowOnlinePayments: false,
};

export async function getUserPlanLimits(userId: string): Promise<PlanLimits> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { pricingPlan: true },
  });

  if (!user) throw new AppError('User not found.', 404);

  let plan = user.pricingPlan;
  if (!plan && user.plan) {
    plan = await prisma.pricingPlan.findUnique({ where: { name: user.plan } });
  }

  if (!plan) return STARTER_DEFAULTS;

  return {
    planName: plan.name,
    maxSites: plan.maxSites,
    maxProductsPerSite: plan.maxProductsPerSite,
    allowCustomDomains: plan.allowCustomDomains,
    allowOnlinePayments: plan.allowOnlinePayments,
  };
}

export async function assertCanCreateSite(userId: string): Promise<void> {
  const [limits, siteCount] = await Promise.all([
    getUserPlanLimits(userId),
    prisma.site.count({ where: { userId } }),
  ]);

  if (siteCount >= limits.maxSites) {
    throw new AppError(
      `Your ${limits.planName} plan allows up to ${limits.maxSites} site(s). Upgrade your plan to create more.`,
      403
    );
  }
}

export async function assertCanCreateProduct(userId: string, siteId: string): Promise<void> {
  const [limits, productCount] = await Promise.all([
    getUserPlanLimits(userId),
    prisma.product.count({ where: { siteId } }),
  ]);

  if (productCount >= limits.maxProductsPerSite) {
    throw new AppError(
      `Your ${limits.planName} plan allows up to ${limits.maxProductsPerSite} product(s) per site. Upgrade to add more.`,
      403
    );
  }
}

export async function assertCanUseCustomDomain(userId: string): Promise<void> {
  const limits = await getUserPlanLimits(userId);
  if (!limits.allowCustomDomains) {
    throw new AppError(
      `Custom domains are not available on the ${limits.planName} plan. Upgrade to Studio Pro or higher.`,
      403
    );
  }
}
