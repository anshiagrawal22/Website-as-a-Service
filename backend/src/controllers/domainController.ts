import { Response, NextFunction } from 'express';
import crypto from 'crypto';
import dns from 'dns/promises';
import { prisma } from '../config/db.js';
import { AuthRequest } from '../middlewares/auth.js';
import { AppError } from '../middlewares/errorHandler.js';
import { assertCanUseCustomDomain } from '../services/planGuard.js';

export async function getAllDomains(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const domains = await prisma.customDomain.findMany({
      where: { userId: req.user.id },
      include: {
        site: {
          select: { id: true, name: true, status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      domains: domains.map(({ site, ...domain }) => ({
        ...domain,
        project: site,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function createDomain(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    await assertCanUseCustomDomain(req.user.id);
    const { domain } = req.body;
    const siteId = req.body.siteId || req.body.projectId;

    if (typeof domain !== 'string' || !domain.trim()) {
      throw new AppError('Domain name is required.', 400);
    }

    const cleanDomain = domain.toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const site = siteId
      ? await prisma.site.findFirst({ where: { OR: [{ id: siteId }, { slug: siteId }], userId: req.user.id } })
      : null;
    if (siteId && !site) throw new AppError('Site not found.', 404);

    const existing = await prisma.customDomain.findUnique({
      where: { domain: cleanDomain },
    });

    if (existing) {
      throw new AppError('This domain is already mapped.', 409);
    }

    const verificationToken = `verdant-verify=${crypto.randomBytes(12).toString('hex')}`;
    const newDomain = await prisma.customDomain.create({
      data: {
        domain: cleanDomain,
        userId: req.user.id,
        siteId: site?.id || null,
        status: 'pending_verification',
        dnsTarget: '76.76.21.21',
        sslStatus: 'pending',
        verificationToken,
      },
      include: { site: { select: { id: true, name: true, status: true } } },
    });

    res.status(201).json({
      success: true,
      domain: { ...newDomain, project: newDomain.site },
      message: 'Domain added. Configure your DNS records and run verification.',
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteDomain(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const domain = await prisma.customDomain.findFirst({
      where: { id, userId: req.user.id },
    });

    if (!domain) {
      throw new AppError(`Domain '${id}' was not found.`, 404);
    }

    await prisma.customDomain.delete({ where: { id: domain.id } });

    res.status(200).json({
      success: true,
      message: `Domain '${domain.domain}' was successfully disconnected.`,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyDomain(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { id } = req.params;

    const domain = await prisma.customDomain.findFirst({
      where: { id, userId: req.user.id },
    });
    if (!domain) {
      throw new AppError(`Domain '${id}' was not found.`, 404);
    }

    let dnsPointsToTarget = false;
    let txtVerified = false;
    const errors: string[] = [];

    try {
      const aRecords = await dns.resolve4(domain.domain);
      if (aRecords.includes(domain.dnsTarget)) dnsPointsToTarget = true;
    } catch (err: any) {
      errors.push(`A record lookup failed: ${err?.code || err?.message}`);
    }

    if (!dnsPointsToTarget) {
      try {
        const cnameRecords = await dns.resolveCname(domain.domain);
        if (cnameRecords.some((c) => c.toLowerCase().includes('vercel') || c.toLowerCase().includes('onrender'))) {
          dnsPointsToTarget = true;
        }
      } catch {
        // CNAME optional if A record is used
      }
    }

    if (domain.verificationToken) {
      try {
        const txtRecords = await dns.resolveTxt(`_verdant-verify.${domain.domain}`);
        if (txtRecords.flat().some((val) => val.includes(domain.verificationToken))) {
          txtVerified = true;
        }
      } catch (err: any) {
        errors.push(`TXT lookup failed: ${err?.code || err?.message}`);
      }
    }

    const verified = dnsPointsToTarget || txtVerified;
    const updated = await prisma.customDomain.update({
      where: { id: domain.id },
      data: {
        status: verified ? 'verified' : 'failed',
        sslStatus: verified ? 'active' : 'pending',
        lastCheckedAt: new Date(),
        verificationError: verified
          ? null
          : `Point an A record to ${domain.dnsTarget} or add TXT record at _verdant-verify.${domain.domain} with "${domain.verificationToken}".`,
      },
      include: { site: { select: { id: true, name: true, status: true } } },
    });

    res.status(200).json({
      success: true,
      verified,
      domain: { ...updated, project: updated.site },
      message: verified
        ? 'Domain DNS verified and active.'
        : 'DNS records not detected yet. Check your DNS configuration and retry.',
    });
  } catch (err) {
    next(err);
  }
}
