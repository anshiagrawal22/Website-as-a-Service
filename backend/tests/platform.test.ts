import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { encryptSecret, decryptSecret } from '../src/utils/crypto.js';
import { verifyRazorpaySignature } from '../src/services/paymentService.js';
import { renderStorefrontHtml, renderSocialLinks } from '../src/utils/storefrontRenderer.js';
import { FASHION_CONFIG, BAKERY_CONFIG, completeSiteConfig } from '../src/utils/templateDefaults.js';
import type { SiteConfig } from '../src/utils/siteConfig.js';
import app from '../src/server.js';
import { prisma } from '../src/config/db.js';

describe('AES-256-GCM Secret Encryption', () => {
  it('encrypts and decrypts payment gateway secrets round-trip', () => {
    const raw = 'rzp_live_super_secret_12345';
    const encrypted = encryptSecret(raw);
    expect(encrypted).not.toContain(raw);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(raw);
  });

  it('throws when ciphertext is tampered with', () => {
    const encrypted = encryptSecret('secret-value');
    const [iv, tag, data] = encrypted.split(':');
    // Flip every bit of the last byte, so the ciphertext is always changed
    const flippedByte = (parseInt(data.slice(-2), 16) ^ 0xff).toString(16).padStart(2, '0');
    const tampered = `${iv}:${tag}:${data.slice(0, -2)}${flippedByte}`;
    expect(tampered).not.toBe(encrypted);
    expect(() => decryptSecret(tampered)).toThrow();
  });
});

describe('Razorpay HMAC Signature Verification', () => {
  it('accepts valid HMAC-SHA256 signatures and rejects invalid ones', () => {
    const keySecret = 'rzp_test_secret_key';
    const orderId = 'order_12345';
    const paymentId = 'pay_67890';
    const validSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyRazorpaySignature({ orderId, paymentId, signature: validSig, keySecret })
    ).toBe(true);

    const badSig = '0'.repeat(validSig.length);
    expect(
      verifyRazorpaySignature({ orderId, paymentId, signature: badSig, keySecret })
    ).toBe(false);
  });
});

describe('Storefront HTML Renderer', () => {
  it('uses precompiled /storefront.css instead of cdn.tailwindcss.com', () => {
    const html = renderStorefrontHtml(
      'Levain & Co.',
      'levain-sourdough',
      FASHION_CONFIG as SiteConfig,
      [],
      'https://api.example.com'
    );
    expect(html).not.toContain('cdn.tailwindcss.com');
    expect(html).toContain('https://api.example.com/storefront.css');
    expect(html).toContain('Levain &amp; Co.'.replace('&amp;', '&'));
  });

  it('shows the social links saved for the business in the footer', () => {
    const config = {
      ...FASHION_CONFIG,
      socials: { instagram: '@levain.bakes', facebook: 'facebook.com/levainbakery', whatsapp: '+91 98765 43210' },
    } as SiteConfig;
    const html = renderStorefrontHtml('Levain', 'levain', config, []);
    expect(html).toContain('href="https://instagram.com/levain.bakes"');
    expect(html).toContain('href="https://facebook.com/levainbakery"');
    expect(html).toContain('href="https://wa.me/919876543210"');
  });

  it('leaves out social links that are empty or not web addresses', () => {
    const links = renderSocialLinks({ instagram: '', facebook: 'javascript:alert(1)', twitter: 'https://x.com/a" onmouseover="alert(1)' });
    expect(links).not.toContain('Instagram');
    expect(links).not.toContain('Facebook');
    expect(links).not.toContain('javascript:');
    expect(links).not.toContain('" onmouseover');
  });
});

describe('Starting site config', () => {
  it('gives a site saved without sections the default layout for its category', () => {
    const config = completeSiteConfig({ siteName: 'Crumb' } as SiteConfig, 'Artisanal Cafe & Bakery');
    expect(config.siteName).toBe('Crumb');
    expect(config.sections.map((s) => s.type)).toEqual(BAKERY_CONFIG.sections.map((s) => s.type));
    expect(Array.isArray(config.navLinks)).toBe(true);
    expect(config.theme.primaryColor).toBeTruthy();
  });

  it('leaves a config that already has sections unchanged', () => {
    const config = { ...FASHION_CONFIG, sections: [] } as SiteConfig;
    expect(completeSiteConfig(config, 'Fashion')).toBe(config);
  });
});

describe('Express API Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/health returns 200 ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/ready returns 200 when database is reachable and 503 when unavailable', async () => {
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }] as any);
    const okRes = await request(app).get('/api/ready');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ready');

    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Connection refused'));
    const failRes = await request(app).get('/api/ready');
    expect(failRes.status).toBe(503);
    expect(failRes.body.status).toBe('not_ready');
  });

  it('lets published storefronts on other domains load the storefront stylesheet', async () => {
    const res = await request(app).get('/storefront.css');
    expect(res.status).toBe(200);
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('GET /api/unknown-route returns 404 JSON', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('POST /api/auth/login validates missing credentials', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('POST /api/auth/forgot-password validates missing email', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('POST /api/ai/generate-content returns winery-specific fallback copy', async () => {
    const res = await request(app)
      .post('/api/ai/generate-content')
      .send({ businessName: 'Domaine Test', category: 'Winery & Vineyard', type: 'headline' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.result.toLowerCase()).toContain('vintage');
  });
});
