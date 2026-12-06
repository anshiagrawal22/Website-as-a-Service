// End-to-end API tests. They use the separate `waas_test` Postgres database, reload the seed
// data, start the app on a random port and exercise it over HTTP. Your dev database is never
// touched and nothing is published to Vercel.
//
// Needs the Docker database running (docker compose up -d db). When it can't be reached these
// tests are skipped. Point TEST_DATABASE_URL elsewhere to use another test database.
import { describe, it, beforeAll, afterAll, vi } from 'vitest';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';

// Emails are captured here instead of being sent
const sentEmails = vi.hoisted(() => [] as { kind: string; to: string; args: unknown[] }[]);
vi.mock('../src/services/emailService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/emailService.js')>();
  const record = (kind: string) => async (to: string, ...args: unknown[]) => {
    sentEmails.push({ kind, to, args });
    return { sent: false, preview: true };
  };
  return {
    ...actual,
    sendWelcomeEmail: record('welcome'),
    sendPasswordResetEmail: record('passwordReset'),
    sendOrderConfirmationEmail: record('orderConfirmation'),
    sendOwnerNewOrderEmail: record('ownerNewOrder'),
    sendOwnerNewInquiryEmail: record('ownerNewInquiry'),
  };
});

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/waas_test?schema=public';
// The database is wiped before every run, so refuse anything that isn't clearly a test database
if (!/test/i.test(new URL(TEST_DATABASE_URL).pathname)) {
  throw new Error('TEST_DATABASE_URL must point to a database with "test" in its name.');
}

function canReach(url: string): Promise<boolean> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve) => {
    const socket = net.connect(Number(port || 5432), hostname);
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(1500);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}
const dbReady = await canReach(TEST_DATABASE_URL);

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JWT_SECRET = 'test-secret';

let server: Server;
let base = '';
let prisma: typeof import('../src/config/db.js')['prisma'];
let tmpDir = '';

interface CallOptions {
  token?: string;
  body?: unknown;
  form?: FormData;
  accept?: string;
}

async function call(method: string, url: string, { token, body, form, accept }: CallOptions = {}) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (accept) headers.Accept = accept;
  let payload: BodyInit | undefined;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + url, { method, headers, body: payload });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* HTML or empty body */ }
  return { status: res.status, json, text };
}

const pngBytes = () =>
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const password = 'TestPass123';
const stamp = Date.now();
const ownerEmail = `owner-${stamp}@example.test`;
let T = '';   // owner token
let T2 = '';  // second user's token
let siteA: any; // published shop
let siteB: any; // stays a draft
const P: any[] = [];

describe.skipIf(!dbReady)('API (Postgres test database)', () => {
  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waas-test-'));
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      UPLOADS_DIR: path.join(tmpDir, 'uploads'),
      STORAGE_DRIVER: 'local',
      JWT_SECRET,
      SKIP_VERCEL_DEPLOY: 'true',
      FRONTEND_URL: 'http://localhost:5173',
    });

    const run = (cmd: string) => execSync(cmd, { cwd: backendDir, env: process.env, stdio: 'pipe' });
    // Bring the test database's tables up to date; the seed then clears and reloads the data
    run('npx prisma db push --skip-generate');
    run('npx tsx prisma/seed.ts');

    const { default: app } = await import('../src/server.js');
    prisma = (await import('../src/config/db.js')).prisma;

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma?.$disconnect();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ─── Authentication ────────────────────────────────────────────────────────

  describe('authentication', () => {
    it('register, reject duplicates and invalid input', async () => {
      let r = await call('POST', '/api/auth/register', { body: { name: 'Owner', email: ownerEmail, password } });
      assert.equal(r.status, 201);
      assert.ok(r.json.token);
      r = await call('POST', '/api/auth/register', { body: { name: 'Owner', email: ownerEmail, password } });
      assert.equal(r.status, 409);
      r = await call('POST', '/api/auth/register', { body: { name: 'X', email: 'not-an-email', password: '1' } });
      assert.equal(r.status, 400);
      r = await call('POST', '/api/auth/register', { body: { name: 'Other', email: `other-${stamp}@example.test`, password } });
      T2 = r.json.token;
    });

    it('login and wrong password', async () => {
      let r = await call('POST', '/api/auth/login', { body: { email: ownerEmail, password } });
      assert.equal(r.status, 200);
      T = r.json.token;
      r = await call('POST', '/api/auth/login', { body: { email: ownerEmail, password: 'wrong-pass' } });
      assert.equal(r.status, 401);
    });

    it('protected routes and token expiry', async () => {
      assert.equal((await call('GET', '/api/auth/me', { token: T })).json.user.email, ownerEmail);
      assert.equal((await call('GET', '/api/sites')).status, 401);
      assert.equal((await call('GET', '/api/sites', { token: T + 'x' })).status, 401);
      const decoded = jwt.decode(T) as jwt.JwtPayload;
      assert.equal(typeof decoded.exp, 'number');
      const expired = jwt.sign({ id: decoded.id, email: ownerEmail, exp: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET);
      assert.equal((await call('GET', '/api/sites', { token: expired })).status, 401);
    });
  });

  // ─── Password reset ────────────────────────────────────────────────────────

  describe('password reset', () => {
    let resetToken = '';
    const resetEmails = () => sentEmails.filter((m) => m.kind === 'passwordReset');

    it('forgot-password emails a one-time link', async () => {
      const r = await call('POST', '/api/auth/forgot-password', { body: { email: ownerEmail } });
      assert.equal(r.status, 200);
      const mail = resetEmails().filter((m) => m.to === ownerEmail).pop();
      assert.ok(mail, 'reset email was sent');
      resetToken = /resetToken=([a-f0-9]+)/.exec(String(mail.args[1]))?.[1] || '';
      assert.ok(resetToken);
    });

    it('unknown email gets the same answer and no email', async () => {
      const sentBefore = resetEmails().length;
      const r = await call('POST', '/api/auth/forgot-password', { body: { email: `nobody-${stamp}@example.test` } });
      assert.equal(r.status, 200);
      assert.equal(resetEmails().length, sentBefore);
    });

    it('reset changes the password and the link works only once', async () => {
      let r = await call('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'short' } });
      assert.equal(r.status, 400);
      r = await call('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'NewPass456' } });
      assert.equal(r.status, 200);
      r = await call('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'Another789' } });
      assert.equal(r.status, 400);
      assert.equal((await call('POST', '/api/auth/login', { body: { email: ownerEmail, password } })).status, 401);
      r = await call('POST', '/api/auth/login', { body: { email: ownerEmail, password: 'NewPass456' } });
      assert.equal(r.status, 200);
      T = r.json.token;
    });
  });

  // ─── Plans ─────────────────────────────────────────────────────────────────

  describe('plan limits', () => {
    it('the free plan allows one website', async () => {
      assert.equal((await call('POST', '/api/sites', { token: T2, body: { name: 'First' } })).status, 201);
      assert.equal((await call('POST', '/api/sites', { token: T2, body: { name: 'Second' } })).status, 403);
      // The rest of the suite needs several sites for the owner
      const agency = await prisma.pricingPlan.findUniqueOrThrow({ where: { name: 'Agency & Enterprise' } });
      await prisma.user.update({ where: { email: ownerEmail }, data: { plan: agency.name, planId: agency.id } });
    });
  });

  // ─── Website creation and templates ────────────────────────────────────────

  describe('website creation and templates', () => {
    it('sites get a unique id and slug', async () => {
      siteA = (await call('POST', '/api/sites', { token: T, body: { name: 'Test Shop', templateId: 'boutique-chic' } })).json.site;
      siteB = (await call('POST', '/api/sites', { token: T, body: { name: 'Test Shop', templateId: 'boutique-chic' } })).json.site;
      assert.notEqual(siteA.id, siteB.id);
      assert.notEqual(siteA.slug, siteB.slug);
      assert.equal((await call('POST', '/api/sites', { token: T, body: { name: '' } })).status, 400);
      assert.ok([403, 404].includes((await call('GET', `/api/sites/${siteA.id}`, { token: T2 })).status));
    });

    it('the chosen template is used when creating from the dashboard', async () => {
      const r = await call('POST', '/api/sites', {
        token: T,
        body: { id: `winery-${stamp}`, name: 'Winery', templateId: 'domaine-winery', activeTemplate: 'domaine-winery' },
      });
      assert.equal(r.status, 201);
      const fromUi = (await call('GET', `/api/sites/${r.json.site.id}/config`, { token: T })).json.draftConfig;
      const ref = (await call('POST', '/api/sites', { token: T, body: { name: 'Ref', templateId: 'domaine-winery' } })).json.site;
      const refCfg = (await call('GET', `/api/sites/${ref.id}/config`, { token: T })).json.draftConfig;
      assert.deepEqual(fromUi.theme, refCfg.theme);
    });

    it('all 7 templates render, switch and preview', async () => {
      const templates = (await call('GET', '/api/templates')).json.templates;
      assert.equal(templates.length, 7);
      assert.ok(Array.isArray(templates[0].palette), 'palette is a list');
      for (const tpl of templates) {
        assert.equal((await call('POST', `/api/sites/${siteA.id}/apply-template`, { token: T, body: { templateId: tpl.id } })).status, 200);
        assert.equal((await call('POST', `/api/sites/${siteA.id}/publish`, { token: T })).status, 200);
        const page = await call('GET', `/s/${siteA.slug}`, { accept: 'text/html' });
        assert.equal(page.status, 200, `storefront for ${tpl.id}`);
        const preview = await call('GET', `/api/templates/${tpl.id}/preview`, { accept: 'text/html' });
        assert.equal(preview.status, 200, `preview for ${tpl.id}`);
      }
    });

    it('business details survive a template switch', async () => {
      let cfg = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      cfg.tagline = 'Kept tagline';
      cfg.contact = { ...(cfg.contact || {}), email: 'shop@example.test' };
      await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: { config: cfg } });
      await call('POST', `/api/sites/${siteA.id}/apply-template`, { token: T, body: { templateId: 'levain-bakery' } });
      cfg = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      assert.equal(cfg.tagline, 'Kept tagline');
      assert.equal(cfg.contact.email, 'shop@example.test');
    });
  });

  // ─── Editor, publishing and versions ───────────────────────────────────────

  describe('editor, publishing and version history', () => {
    it('colours, fonts, navigation and sections save', async () => {
      const cfg = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      cfg.theme = { ...cfg.theme, primaryColor: '#123456', fontSerif: 'Lora' };
      cfg.navLinks = [{ label: 'Shop', href: '#shop' }, { label: 'Visit', href: '#contact' }];
      cfg.sections[0].visible = false;
      assert.equal((await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: { config: cfg } })).status, 200);
      const saved = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      assert.equal(saved.theme.primaryColor, '#123456');
      assert.equal(saved.navLinks.length, 2);
      assert.equal(saved.sections[0].visible, false);
      assert.equal((await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: {} })).status, 400);
      assert.equal((await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: { config: 'not json' } })).status, 400);
      assert.ok([403, 404].includes((await call('PUT', `/api/sites/${siteA.id}/config`, { token: T2, body: { config: cfg } })).status));
    });

    it('drafts stay private until published', async () => {
      let live = (await call('GET', `/s/${siteA.slug}`, { accept: 'application/json' })).json;
      assert.notEqual(live.config.theme.primaryColor, '#123456');
      assert.equal((await call('POST', `/api/sites/${siteA.id}/publish`, { token: T })).status, 200);
      live = (await call('GET', `/s/${siteA.slug}`, { accept: 'application/json' })).json;
      assert.equal(live.config.theme.primaryColor, '#123456');
      // Editing the site summary must not be able to make a site live without publishing
      await call('PUT', `/api/sites/${siteB.id}`, { token: T, body: { status: 'published' } });
      assert.equal((await call('GET', `/s/${siteB.slug}`, { accept: 'text/html' })).status, 404);
    });

    it('restoring a version keeps a copy of current work', async () => {
      const versions = (await call('GET', `/api/sites/${siteA.id}/versions`, { token: T })).json.versions;
      assert.ok(versions.length >= 3);
      const cfg = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      cfg.tagline = 'Work in progress';
      await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: { config: cfg } });
      const oldest = versions[versions.length - 1];
      assert.equal((await call('POST', `/api/sites/${siteA.id}/versions/${oldest.id}/restore`, { token: T })).status, 200);
      const safety = (await call('GET', `/api/sites/${siteA.id}/versions`, { token: T })).json.versions
        .find((v: any) => v.label.startsWith('Before restore'));
      assert.ok(safety);
      await call('POST', `/api/sites/${siteA.id}/versions/${safety.id}/restore`, { token: T });
      const back = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      assert.equal(back.tagline, 'Work in progress');
      await call('POST', `/api/sites/${siteA.id}/publish`, { token: T });
    });
  });

  // ─── Products and uploads ───────────────────────────────────────────────────

  describe('products and image uploads', () => {
    it('add, validate, edit, reorder, hide and delete', async () => {
      for (const [name, price] of [['Alpha', 10], ['Beta', 20], ['Gamma', 30]] as const) {
        const r = await call('POST', `/api/sites/${siteA.id}/products`, { token: T, body: { name, price, stockQty: 5 } });
        assert.equal(r.status, 201);
        assert.equal(typeof r.json.product.price, 'number', 'prices are sent as numbers');
        assert.ok(Array.isArray(r.json.product.images), 'images are a list');
        P.push(r.json.product);
      }
      assert.equal((await call('POST', `/api/sites/${siteA.id}/products`, { token: T, body: { name: 'Bad', price: -5 } })).status, 400);
      assert.equal((await call('POST', `/api/sites/${siteA.id}/products`, { token: T, body: { name: 'Bad', price: 5, discountPrice: 9 } })).status, 400);

      const edit = await call('PUT', `/api/sites/${siteA.id}/products/${P[0].id}`, { token: T, body: { name: 'Alpha 2', price: 12, discountPrice: 9 } });
      assert.equal(edit.json.product.name, 'Alpha 2');
      assert.equal(edit.json.product.discountPrice, 9);

      await call('PUT', `/api/sites/${siteA.id}/products/reorder`, { token: T, body: { order: [P[2].id, P[0].id, P[1].id] } });
      const listed = (await call('GET', `/api/sites/${siteA.id}/products`, { token: T })).json.products;
      assert.equal(listed[0].id, P[2].id);

      const hidden = await call('PATCH', `/api/sites/${siteA.id}/products/${P[1].id}/status`, { token: T });
      assert.equal(hidden.json.product.status, 'hidden');
      const live = (await call('GET', `/s/${siteA.slug}`, { accept: 'application/json' })).json;
      assert.ok(!live.products.some((p: any) => p.id === P[1].id));
      assert.equal((await call('DELETE', `/api/sites/${siteA.id}/products/${P[1].id}`, { token: T })).status, 200);
      assert.ok([403, 404].includes((await call('POST', `/api/sites/${siteA.id}/products`, { token: T2, body: { name: 'X', price: 1 } })).status));
    });

    it('image validation, storage and serving', async () => {
      let fd = new FormData();
      fd.append('images', new Blob([pngBytes()], { type: 'image/png' }), 'pic.png');
      let r = await call('POST', `/api/sites/${siteA.id}/products/${P[0].id}/images`, { token: T, form: fd });
      assert.equal(r.status, 200);
      const url = r.json.product.images[0].url;
      assert.equal((await fetch(new URL(url, base))).status, 200);

      fd = new FormData();
      fd.append('images', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
      assert.equal((await call('POST', `/api/sites/${siteA.id}/products/${P[0].id}/images`, { token: T, form: fd })).status, 400);

      fd = new FormData();
      fd.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'x.svg');
      fd.append('siteId', siteA.id);
      assert.equal((await call('POST', '/api/assets/upload', { token: T, form: fd })).status, 400);

      fd = new FormData();
      fd.append('file', new Blob([Buffer.alloc(6 * 1024 * 1024)], { type: 'image/png' }), 'big.png');
      fd.append('siteId', siteA.id);
      assert.ok([400, 413].includes((await call('POST', '/api/assets/upload', { token: T, form: fd })).status));

      fd = new FormData();
      fd.append('file', new Blob([pngBytes()], { type: 'image/png' }), 'logo.png');
      fd.append('siteId', siteA.id);
      r = await call('POST', '/api/uploads/logo', { token: T, form: fd });
      assert.equal(r.status, 200);
    });
  });

  // ─── Public storefront ──────────────────────────────────────────────────────

  describe('public storefront', () => {
    it('published sites are public at their own address, drafts are not', async () => {
      assert.equal((await call('GET', `/s/${siteA.slug}`, { accept: 'text/html' })).status, 200);
      assert.equal((await call('GET', `/site/${siteA.slug}`, { accept: 'text/html' })).status, 200);
      assert.ok((await call('GET', `/api/sites/public/${siteA.slug}`, { accept: 'application/json' })).json.config);
      assert.equal((await call('GET', `/s/${siteB.slug}`, { accept: 'text/html' })).status, 404);
    });

    it('theme colours come from CSS variables that the compiled stylesheet covers', async () => {
      const html = (await call('GET', `/s/${siteA.slug}`, { accept: 'text/html' })).text;
      assert.ok(!html.includes('cdn.tailwindcss.com'));
      assert.ok(html.includes('--primary: #123456'));
      assert.ok(html.includes('--border:'));
      const css = await (await fetch(`${base}/storefront.css`)).text();
      const used = new Set(html.match(/[a-z:-]+-\[var\(--[a-z]+\)\]/g) || []);
      assert.ok(used.size > 0);
      for (const cls of used) {
        const escaped = cls.replace(/[[\]():]/g, (c) => `\\${c}`);
        assert.ok(css.includes(`.${escaped}`), `storefront.css is missing ${cls}`);
      }
    });

    it('unsafe theme colours are replaced', async () => {
      const cfg = (await call('GET', `/api/sites/${siteA.id}/config`, { token: T })).json.draftConfig;
      cfg.theme.primaryColor = 'red;}</style><script>alert(1)</script>';
      await call('PUT', `/api/sites/${siteA.id}/config`, { token: T, body: { config: cfg } });
      await call('POST', `/api/sites/${siteA.id}/publish`, { token: T });
      const html = (await call('GET', `/s/${siteA.slug}`, { accept: 'text/html' })).text;
      assert.ok(!html.includes('<script>alert(1)</script>'));
    });
  });

  // ─── Checkout and orders ────────────────────────────────────────────────────

  describe('checkout and order management', () => {
    const customer = { name: 'Buyer', email: 'buyer@example.test', phone: '1' };
    const order = { customer, shippingAddress: { line1: 'x', city: 'y' }, shippingMethod: 'standard', paymentMethod: 'COD' };
    let orderId = '';
    let orderNumber = '';

    it('places an order at the sale price and reduces stock', async () => {
      const r = await call('POST', `/api/store/${siteA.slug}/checkout/init`, { body: { ...order, items: [{ id: P[0].id, quantity: 2 }] } });
      assert.equal(r.status, 201);
      orderId = r.json.order.id;
      orderNumber = r.json.orderNumber;
      assert.equal(r.json.order.subtotal, 18); // discount price 9 x 2
      const product = (await call('GET', `/api/sites/${siteA.id}/products/${P[0].id}`, { token: T })).json.product;
      assert.equal(product.stockQty, 3);
    });

    it('totals are exact (no floating point drift)', async () => {
      const cheap = (await call('POST', `/api/sites/${siteA.id}/products`, { token: T, body: { name: 'Sticker', price: 0.1, stockQty: 10 } })).json.product;
      const r = await call('POST', `/api/store/${siteA.slug}/checkout/init`, { body: { ...order, items: [{ id: cheap.id, quantity: 3 }] } });
      assert.equal(r.status, 201);
      assert.equal(r.json.order.subtotal, 0.3); // 0.1 * 3 in floating point would be 0.30000000000000004
    });

    it('sends a confirmation to the customer and an alert to the owner', async () => {
      assert.ok(sentEmails.some((m) => m.kind === 'orderConfirmation' && m.to === customer.email && m.args[1] === orderNumber));
      assert.ok(sentEmails.some((m) => m.kind === 'ownerNewOrder' && m.to === ownerEmail && m.args[1] === orderNumber));
    });

    it('rejects bad orders', async () => {
      const bad = async (body: unknown, slug = siteA.slug) => (await call('POST', `/api/store/${slug}/checkout/init`, { body })).status;
      assert.equal(await bad({ ...order, items: [{ id: P[0].id, quantity: 999 }] }), 400);
      assert.equal(await bad({ ...order, items: [{ id: P[0].id, quantity: -3 }] }), 400);
      assert.equal(await bad({ items: [{ id: P[0].id, quantity: 1 }] }), 400);
      assert.ok([400, 404].includes(await bad({ ...order, items: [{ id: P[0].id, quantity: 1 }] }, siteB.slug)));
    });

    it('owners manage orders; others cannot see them', async () => {
      const list = await call('GET', `/api/store/${siteA.slug}/orders`, { token: T });
      const listed = list.json.orders.find((o: any) => o.orderNumber === orderNumber);
      assert.ok(listed);
      assert.equal(typeof listed.shippingAddress, 'object');
      assert.equal(typeof listed.total, 'number');
      let r = await call('PUT', `/api/store/${siteA.slug}/orders/${orderId}`, { token: T, body: { status: 'shipped' } });
      assert.equal(r.json.order.status, 'shipped');
      r = await call('PUT', `/api/store/${siteA.slug}/orders/${orderId}`, { token: T, body: { status: 'banana' } });
      assert.equal(r.status, 400);
      assert.equal((await call('PUT', `/api/store/${siteA.slug}/orders/missing`, { token: T, body: { status: 'shipped' } })).status, 404);
      assert.ok([403, 404].includes((await call('GET', `/api/store/${siteA.slug}/orders`, { token: T2 })).status));
    });
  });

  // ─── Inquiries ──────────────────────────────────────────────────────────────

  describe('inquiries', () => {
    let inquiryId = '';

    it('visitors submit inquiries and the owner is emailed', async () => {
      const r = await call('POST', `/api/store/${siteA.slug}/inquiries`, {
        body: { name: 'Visitor', email: 'v@example.test', message: 'Hello there', metadata: { guests: 4 } },
      });
      assert.equal(r.status, 201);
      inquiryId = r.json.inquiry.id;
      assert.deepEqual(r.json.inquiry.metadata, { guests: 4 });
      assert.ok(sentEmails.some((m) => m.kind === 'ownerNewInquiry' && m.to === ownerEmail));
      assert.equal((await call('POST', `/api/store/${siteA.slug}/inquiries`, { body: { name: 'V' } })).status, 400);
      assert.ok([400, 404].includes((await call('POST', `/api/store/${siteB.slug}/inquiries`, { body: { name: 'V', email: 'v@example.test', message: 'Hi' } })).status));
    });

    it('owners list and update inquiries; others cannot', async () => {
      assert.ok((await call('GET', `/api/store/${siteA.slug}/inquiries`, { token: T })).json.inquiries.length >= 1);
      let r = await call('PATCH', `/api/store/${siteA.slug}/inquiries/${inquiryId}`, { token: T, body: { status: 'resolved' } });
      assert.equal(r.json.inquiry.status, 'resolved');
      r = await call('PATCH', `/api/store/${siteA.slug}/inquiries/${inquiryId}`, { token: T, body: { status: 'banana' } });
      assert.equal(r.status, 400);
      assert.ok([403, 404].includes((await call('GET', `/api/store/${siteA.slug}/inquiries`, { token: T2 })).status));
    });
  });
});
