import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server.js';
import { prisma } from '../src/config/db.js';
import { getJwtSecret } from '../src/middlewares/auth.js';
import { renderStoreAdminHtml } from '../src/utils/storeAdminRenderer.js';

const STORE_A = { id: 'site-a', slug: 'store-a', name: 'Store A', userId: 'user-a', status: 'published' };
const STORE_B = { id: 'site-b', slug: 'store-b', name: 'Store B', userId: 'user-b', status: 'published' };
const STORE_DRAFT = { id: 'site-draft', slug: 'store-draft', name: 'Draft Store', userId: 'user-a', status: 'draft' };

const USER_A = { id: 'user-a', email: 'a@example.com', name: 'Owner A', role: 'user' };
const USER_B = { id: 'user-b', email: 'b@example.com', name: 'Owner B', role: 'user' };

function makeStoreToken(user: typeof USER_A, site: typeof STORE_A) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      scope: 'store_admin',
      siteId: site.id,
      siteSlug: site.slug,
      storeRole: 'STORE_ADMIN',
    },
    getJwtSecret(),
    { expiresIn: '2h' }
  );
}

function makePlatformToken(user: typeof USER_A) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role },
    getJwtSecret(),
    { expiresIn: '2h' }
  );
}

describe('Store Admin Portal & Multi-Tenant RBAC Isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Store Admin HTML without embedding any secrets or passwords', () => {
    const html = renderStoreAdminHtml('Store A', 'store-a', '', 'https://api.example.com');
    expect(html).toContain('Store A');
    expect(html).toContain('Store Admin Portal Sign In');
    expect(html).not.toContain('JWT_SECRET');
    expect(html).not.toContain('passwordHash');
    expect(html).not.toContain('password123');
  });

  it('rejects unauthenticated visitors with 401 on protected store admin APIs', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_A as any);

    const res = await request(app).get('/api/store/store-a/admin/dashboard');
    expect(res.status).toBe(401);
  });

  it('rejects access to unpublished store admin with 403', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_DRAFT as any);
    const token = makeStoreToken(USER_A, STORE_A);

    const res = await request(app)
      .get('/api/store/store-draft/admin/dashboard')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it('blocks Account A store token from accessing Store B admin APIs (cross-tenant 403)', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_B as any);
    const tokenA = makeStoreToken(USER_A, STORE_A);

    const res = await request(app)
      .get('/api/store/store-b/admin/orders')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/cross-store/i);
  });

  it('blocks platform-scoped tokens from store admin endpoints and store-scoped tokens from platform endpoints', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_A as any);
    const platformToken = makePlatformToken(USER_A);
    const storeToken = makeStoreToken(USER_A, STORE_A);

    const res1 = await request(app)
      .get('/api/store/store-a/admin/dashboard')
      .set('Authorization', `Bearer ${platformToken}`);
    expect(res1.status).toBe(403);

    const res2 = await request(app)
      .get('/api/sites')
      .set('Authorization', `Bearer ${storeToken}`);
    expect(res2.status).toBe(403);
  });

  it('prevents IDOR when Account A requests an order belonging to Store B', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_A as any);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(USER_A as any);
    vi.spyOn(prisma.order, 'findFirst').mockResolvedValue(null);

    const tokenA = makeStoreToken(USER_A, STORE_A);
    const res = await request(app)
      .get('/api/store/store-a/admin/orders/order-belonging-to-store-b')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(res.status).toBe(404);
  });

  it('blocks manually marking an online payment order as paymentStatus=success', async () => {
    vi.spyOn(prisma.site, 'findUnique').mockResolvedValue(STORE_A as any);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(USER_A as any);
    vi.spyOn(prisma.order, 'findFirst').mockResolvedValue({
      id: 'ord-1',
      siteId: STORE_A.id,
      paymentMethod: 'Razorpay',
      paymentStatus: 'pending',
      status: 'pending',
      items: [],
    } as any);

    const tokenA = makeStoreToken(USER_A, STORE_A);
    const res = await request(app)
      .patch('/api/store/store-a/admin/orders/ord-1')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ paymentStatus: 'success' });
    expect(res.status).toBe(400);
  });
});
