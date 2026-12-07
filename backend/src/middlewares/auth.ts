import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import { AppError } from './errorHandler.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface StoreAdminTokenPayload {
  id: string;
  email: string;
  name: string;
  scope: 'store_admin';
  siteId: string;
  siteSlug: string;
  storeRole: 'STORE_ADMIN';
}

export interface AuthorizedSite {
  id: string;
  slug: string;
  name: string;
  userId: string;
  status: string;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
  storeSite?: AuthorizedSite;
  storeRole?: string;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new AppError('JWT_SECRET must be set in production.', 500);
    }
    return 'verdant-studio-dev-secret-key';
  }
  return secret;
}

async function resolveUserFromAuthorization(authHeader: string): Promise<AuthenticatedUser> {
  if (!authHeader.startsWith('Bearer ')) {
    throw new AppError('Invalid authorization header.', 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) throw new AppError('Authentication required. Provide a bearer token.', 401);

  let decoded: AuthenticatedUser & { scope?: string };
  try {
    decoded = jwt.verify(token, getJwtSecret()) as AuthenticatedUser & { scope?: string };
  } catch {
    throw new AppError('Invalid or expired authentication token.', 401);
  }

  // Prevent site-scoped store_admin tokens from being used on global platform endpoints
  if (decoded.scope === 'store_admin') {
    throw new AppError('Store-scoped tokens cannot access platform-wide endpoints.', 403);
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user) throw new AppError('User belonging to this token no longer exists.', 401);
  return user;
}

export async function authenticateToken(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) throw new AppError('Authentication required. Provide a bearer token.', 401);
    req.user = await resolveUserFromAuthorization(authHeader);
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    next();
    return;
  }
  try {
    req.user = await resolveUserFromAuthorization(authHeader);
    next();
  } catch (err) {
    next(err);
  }
}

export async function resolveAuthorizedSite(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { slug } = req.params;
    if (!slug) throw new AppError('Store slug is required.', 400);

    const site = await prisma.site.findUnique({
      where: { slug },
      select: { id: true, slug: true, name: true, userId: true, status: true },
    });

    if (!site) {
      throw new AppError('Store not found.', 404);
    }
    if (site.status !== 'published') {
      throw new AppError('Store admin is unavailable for unpublished websites.', 403);
    }

    req.storeSite = site;
    next();
  } catch (err) {
    next(err);
  }
}

export async function authenticateStoreAdmin(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Store admin authentication required.', 401);
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) throw new AppError('Store admin authentication required.', 401);

    let decoded: StoreAdminTokenPayload;
    try {
      decoded = jwt.verify(token, getJwtSecret()) as StoreAdminTokenPayload;
    } catch {
      throw new AppError('Invalid or expired store admin session.', 401);
    }

    if (decoded.scope !== 'store_admin' || !decoded.siteId || !decoded.id) {
      throw new AppError('Invalid token scope for store administration.', 403);
    }

    const site = req.storeSite || (await prisma.site.findUnique({
      where: { slug: req.params.slug },
      select: { id: true, slug: true, name: true, userId: true, status: true },
    }));

    if (!site) throw new AppError('Store not found.', 404);
    if (site.status !== 'published') {
      throw new AppError('Store admin is unavailable for unpublished websites.', 403);
    }
    if (decoded.siteId !== site.id) {
      throw new AppError('Cross-store access denied.', 403);
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!user) throw new AppError('Account no longer exists.', 401);

    const isOwner = site.userId === user.id;
    let storeRole = isOwner ? 'STORE_ADMIN' : '';

    if (!isOwner) {
      const membership = await prisma.storeMember.findUnique({
        where: { siteId_userId: { siteId: site.id, userId: user.id } },
        select: { role: true },
      });
      if (!membership) {
        throw new AppError('You do not have permission to administer this store.', 403);
      }
      storeRole = membership.role;
    }

    req.user = user;
    req.storeSite = site;
    req.storeRole = storeRole;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireStoreAdmin(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user || !req.storeSite || req.storeRole !== 'STORE_ADMIN') {
    next(new AppError('Store admin privileges required.', 403));
    return;
  }
  next();
}
