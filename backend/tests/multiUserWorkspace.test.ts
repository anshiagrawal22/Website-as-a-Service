import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { prisma } from '../src/config/db.js';

describe('Multi-user authentication & workspace isolation', () => {
  const runId = Date.now();
  const userAEmail = `phase1-a-${runId}@example.com`;
  const userBEmail = `phase1-b-${runId}@example.com`;
  const password = 'Password123!';

  const createdUserIds: string[] = [];
  let tokenA = '';
  let tokenB = '';
  let siteAId = '';
  let siteASlug = '';
  let productAId = '';
  let siteBId = '';

  afterAll(async () => {
    // Clean up only the test accounts and records created in this run
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('registers a new user with hashed password and rejects duplicate emails', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice Tester', email: userAEmail, password });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user.email).toBe(userAEmail);
    tokenA = res.body.token;
    createdUserIds.push(res.body.user.id);

    const dbUser = await prisma.user.findUnique({ where: { id: res.body.user.id } });
    expect(dbUser).not.toBeNull();
    expect(dbUser!.passwordHash).not.toBe(password);
    expect(dbUser!.passwordHash.startsWith('$2')).toBe(true);

    // Duplicate email (with mixed case/spaces) must fail with 409
    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice Duplicate', email: ` ${userAEmail.toUpperCase()} `, password });

    expect(dup.status).toBe(409);
  });

  it('authenticates valid credentials, rejects wrong passwords, and blocks unauthenticated workspace access', async () => {
    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: userAEmail, password: 'WrongPassword123' });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: userAEmail, password });
    expect(goodLogin.status).toBe(200);
    expect(typeof goodLogin.body.token).toBe('string');
    tokenA = goodLogin.body.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(userAEmail);

    // Simulate signed-out / missing token
    const noAuth = await request(app).get('/api/sites');
    expect(noAuth.status).toBe(401);
  });

  it('isolates sites, products, orders, inquiries, and settings per user workspace', async () => {
    // Register second independent user
    const regB = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bob Tester', email: userBEmail, password });
    expect(regB.status).toBe(201);
    tokenB = regB.body.token;
    createdUserIds.push(regB.body.user.id);

    // User A creates a site and a product inside it
    const siteARes = await request(app)
      .post('/api/sites')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: `Alice Studio ${runId}`, category: 'Design' });
    expect(siteARes.status).toBe(201);
    siteAId = siteARes.body.site.id;
    siteASlug = siteARes.body.site.slug;

    const prodARes = await request(app)
      .post(`/api/sites/${siteAId}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Private Draft Product', price: 45, status: 'hidden' });
    expect(prodARes.status).toBe(201);
    productAId = prodARes.body.product.id;

    // User B creates their own site
    const siteBRes = await request(app)
      .post('/api/sites')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: `Bob Studio ${runId}`, category: 'Photography' });
    expect(siteBRes.status).toBe(201);
    siteBId = siteBRes.body.site.id;

    // Listing sites only shows each user's own workspace
    const listA = await request(app)
      .get('/api/sites')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listA.status).toBe(200);
    expect(listA.body.sites.map((s: any) => s.id)).toEqual([siteAId]);

    const listB = await request(app)
      .get('/api/sites')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.sites.map((s: any) => s.id)).toEqual([siteBId]);

    // User B cannot view, edit, publish, delete, or read draft products / store data of User A's site
    const getAByB = await request(app)
      .get(`/api/sites/${siteAId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(getAByB.status).toBe(404);

    const updateAByB = await request(app)
      .put(`/api/sites/${siteAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Hijacked Name' });
    expect(updateAByB.status).toBe(404);

    const deleteAByB = await request(app)
      .delete(`/api/sites/${siteAId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(deleteAByB.status).toBe(404);

    const listProductsAByB = await request(app)
      .get(`/api/sites/${siteAId}/products`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listProductsAByB.status).toBe(404);

    const getProductAByB = await request(app)
      .get(`/api/sites/${siteAId}/products/${productAId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(getProductAByB.status).toBe(404);

    const createProductAByB = await request(app)
      .post(`/api/sites/${siteAId}/products`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Unauthorized Item', price: 10 });
    expect(createProductAByB.status).toBe(404);

    const ordersAByB = await request(app)
      .get(`/api/store/${siteASlug}/orders`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(ordersAByB.status).toBe(404);

    const inquiriesAByB = await request(app)
      .get(`/api/store/${siteASlug}/inquiries`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(inquiriesAByB.status).toBe(404);

    // Owner (User A) can still read their own draft product
    const getProductAByOwner = await request(app)
      .get(`/api/sites/${siteAId}/products/${productAId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(getProductAByOwner.status).toBe(200);
    expect(getProductAByOwner.body.product.name).toBe('Private Draft Product');
  });

  it('preserves website editing, config versioning, revert-draft, and publish/deployment checks per workspace', async () => {
    // Owner can edit site metadata and draftConfig with version snapshot
    const editRes = await request(app)
      .put(`/api/sites/${siteAId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: `Alice Updated Studio ${runId}`, announcement: 'Now open' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.site.name).toBe(`Alice Updated Studio ${runId}`);

    const cfgRes = await request(app)
      .put(`/api/sites/${siteAId}/config`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        config: { siteName: `Alice Updated Studio ${runId}`, tagline: 'Curated goods' },
        createVersion: true,
        versionLabel: 'Phase 1 edit check',
      });
    expect(cfgRes.status).toBe(200);

    const versionsRes = await request(app)
      .get(`/api/sites/${siteAId}/versions`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.versions.length).toBeGreaterThanOrEqual(1);

    // Cross-user publish/revert attempts must be rejected
    const publishByB = await request(app)
      .post(`/api/sites/${siteAId}/publish`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(publishByB.status).toBe(404);

    // Owner publish invokes deployment gate (live 200 if VERCEL_TOKEN is configured, 503 guard otherwise)
    const publishByA = await request(app)
      .post(`/api/sites/${siteAId}/publish`)
      .set('Authorization', `Bearer ${tokenA}`);
    if (process.env.VERCEL_TOKEN?.trim()) {
      expect(publishByA.status).toBe(200);
      expect(publishByA.body.site.status).toBe('published');
      expect(publishByA.body.site.publishedUrl).toMatch(/^https:\/\//);
    } else {
      expect(publishByA.status).toBe(503);
      expect(publishByA.body.message).toMatch(/VERCEL_TOKEN/i);
    }

    // Backend deployment status endpoint stays accessible to authenticated users
    const backendStatusRes = await request(app)
      .get('/api/sites/backend-status')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(backendStatusRes.status).toBe(200);
    expect(backendStatusRes.body.success).toBe(true);
    expect(backendStatusRes.body.backend.provider).toBe('render');

    const revertRes = await request(app)
      .post(`/api/sites/${siteAId}/revert-draft`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(revertRes.status).toBe(200);
    expect(revertRes.body.site.status).toBe('draft');
  });
});
