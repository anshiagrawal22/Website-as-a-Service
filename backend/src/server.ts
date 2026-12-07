import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import authRoutes from './routes/authRoutes.js';
import siteRoutes from './routes/siteRoutes.js';
import { getPublicSite, getPublicSiteAdmin } from './controllers/siteController.js';
import uploadRoutes from './routes/uploadRoutes.js';
import productRoutes from './routes/productRoutes.js';
import assetRoutes from './routes/assetRoutes.js';
import templateRoutes from './routes/templateRoutes.js';
import domainRoutes from './routes/domainRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import storeRoutes from './routes/storeRoutes.js';
import pricingRoutes from './routes/pricingRoutes.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { prisma } from './config/db.js';
import { ensureTemplates } from './utils/templateCatalog.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5001;
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: false,
  // Published storefronts live on their own Vercel domains and load
  // /storefront.css and uploaded images from this server.
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// ─── Ensure uploads directory exists ─────────────────────────────────────────
const uploadsDir = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(__dirname, '../uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// ─── CORS ─────────────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
      if (
        process.env.NODE_ENV !== 'production' &&
        (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))
      ) {
        return callback(null, true);
      }
      if (process.env.NODE_ENV !== 'production') {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);

// ─── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── Static uploads & compiled storefront CSS ─────────────────────────────────
app.use('/uploads', express.static(uploadsDir));
const publicDir = path.resolve(__dirname, '../public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}

// ─── Request logging (dev) ────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'production') {
  app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
    next();
  });
}

// ─── Health & Readiness ───────────────────────────────────────────────────────
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'Nexsite API',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: 'ready',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      status: 'not_ready',
      database: 'unavailable',
      timestamp: new Date().toISOString(),
    });
  }
});

// ─── Path Normalization (/api/api/ -> /api/) ──────────────────────────────────
app.use((req, _res, next) => {
  if (req.url.startsWith('/api/api/')) {
    req.url = req.url.replace('/api/api/', '/api/');
  }
  next();
});

// ─── Direct Storefront Routes ─────────────────────────────────────────────
app.get('/s/:slug/admin', getPublicSiteAdmin);
app.get('/s/:slug/admin/*splat', getPublicSiteAdmin);
app.get('/s/:slug', getPublicSite);
app.get('/site/:slug', getPublicSite);

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/sites', siteRoutes);
app.use('/api/sites/:siteId/products', productRoutes);
app.use('/api/assets', assetRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/domains', domainRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/pricing', pricingRoutes);

// ─── 404 ──────────────────────────────────────────────────────────────────────
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.method} ${req.originalUrl} not found.`,
  });
});

// ─── Error handler ────────────────────────────────────────────────────────────
app.use(errorHandler);

// ─── Start ────────────────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  // A brand-new database (e.g. a fresh hosted one) starts without templates; add any that are missing
  ensureTemplates(prisma)
    .then((added) => { if (added > 0) console.log(`Added ${added} missing template(s).`); })
    .catch((err) => console.error('Could not check templates:', err));

  const server = app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`
╔═══════════════════════════════════════════════════════════════╗
║   Nexsite API                                                   ║
║   Port  : ${PORT}                                                ║
║   Health: http://localhost:${PORT}/api/health                    ║
╚═══════════════════════════════════════════════════════════════╝
  `);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}. Closing HTTP server and database pool...`);
    server.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export default app;
