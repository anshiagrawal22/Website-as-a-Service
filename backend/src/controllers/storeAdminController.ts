import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import { AppError } from '../middlewares/errorHandler.js';
import { AuthRequest, getJwtSecret } from '../middlewares/auth.js';
import { assertCanCreateProduct, getUserPlanLimits } from '../services/planGuard.js';
import { encryptSecret } from '../utils/crypto.js';

const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const INQUIRY_STATUSES = ['new', 'read', 'replied', 'resolved', 'archived'];

function parseJsonArray(val: unknown): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val !== 'string') return [];
  try {
    const parsed = JSON.parse(val || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getInventoryStatus(stockQty: number, threshold: number): 'In Stock' | 'Low Stock' | 'Out of Stock' {
  if (stockQty <= 0) return 'Out of Stock';
  if (stockQty <= threshold) return 'Low Stock';
  return 'In Stock';
}

function escapeCsv(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// ─── Public Live Catalog (for dynamic stock/price on static Vercel storefronts) ─

export async function getPublicStoreCatalog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const site = await prisma.site.findUnique({
      where: { slug },
      select: { id: true, status: true },
    });
    if (!site || site.status !== 'published') {
      throw new AppError('Store not found.', 404);
    }

    const products = await prisma.product.findMany({
      where: { siteId: site.id, status: 'active' },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    res.json({
      success: true,
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        discountPrice: p.discountPrice,
        category: p.category,
        stockQty: p.stockQty,
        images: parseJsonArray(p.images),
      })),
    });
  } catch (err) {
    next(err);
  }
}

// ─── Store Admin Auth ─────────────────────────────────────────────────────────

export async function storeAdminLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      throw new AppError('Email and password are required.', 400);
    }

    const site = await prisma.site.findUnique({
      where: { slug },
      select: { id: true, slug: true, name: true, userId: true, status: true },
    });
    if (!site) throw new AppError('Store not found.', 404);
    if (site.status !== 'published') {
      throw new AppError('Store admin is unavailable until the website is published.', 403);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new AppError('Invalid credentials.', 401);
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      throw new AppError('Invalid credentials.', 401);
    }

    const isOwner = site.userId === user.id;
    let storeRole = isOwner ? 'STORE_ADMIN' : '';
    if (!isOwner) {
      const membership = await prisma.storeMember.findUnique({
        where: { siteId_userId: { siteId: site.id, userId: user.id } },
        select: { role: true },
      });
      if (!membership) {
        throw new AppError('You are not authorized to administer this store.', 403);
      }
      storeRole = membership.role;
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        scope: 'store_admin',
        siteId: site.id,
        siteSlug: site.slug,
        storeRole,
      },
      getJwtSecret(),
      { expiresIn: '2h' }
    );

    res.status(200).json({
      success: true,
      token,
      admin: {
        id: user.id,
        name: user.name,
        email: user.email,
        storeRole,
        siteId: site.id,
        siteSlug: site.slug,
        siteName: site.name,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function storeAdminLogout(_req: Request, res: Response): Promise<void> {
  res.status(200).json({ success: true, message: 'Signed out of store admin.' });
}

export async function storeAdminMe(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user || !req.storeSite) throw new AppError('Authentication required.', 401);
    res.json({
      success: true,
      admin: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        storeRole: req.storeRole || 'STORE_ADMIN',
        siteId: req.storeSite.id,
        siteSlug: req.storeSite.slug,
        siteName: req.storeSite.name,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Dashboard Overview ───────────────────────────────────────────────────────

export async function getStoreDashboard(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;

    const [orders, products] = await Promise.all([
      prisma.order.findMany({
        where: { siteId },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.product.findMany({
        where: { siteId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const confirmedStatuses = new Set(['paid', 'processing', 'shipped', 'delivered']);
    let confirmedRevenue = 0;
    let pendingRevenue = 0;
    let cancelledOrRefundedAmount = 0;
    let pendingOrders = 0;

    const statusCounts: Record<string, number> = {};
    const revenueByDayMap: Record<string, number> = {};
    const productSalesMap: Record<string, { productId: string; name: string; unitsSold: number; revenue: number }> = {};

    for (const o of orders) {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
      const isConfirmed = o.paymentStatus === 'success' || confirmedStatuses.has(o.status);

      const totalNum = Number(o.total);
      if (o.status === 'cancelled' || o.status === 'refunded') {
        cancelledOrRefundedAmount += totalNum;
      } else if (isConfirmed) {
        confirmedRevenue += totalNum;
        const day = o.createdAt.toISOString().slice(0, 10);
        revenueByDayMap[day] = (revenueByDayMap[day] || 0) + totalNum;
      } else {
        pendingRevenue += totalNum;
        if (o.status === 'pending') pendingOrders += 1;
      }

      if (o.status !== 'cancelled' && o.status !== 'refunded') {
        for (const item of o.items) {
          const key = item.productId || item.productName;
          if (!productSalesMap[key]) {
            productSalesMap[key] = {
              productId: key,
              name: item.productName,
              unitsSold: 0,
              revenue: 0,
            };
          }
          productSalesMap[key].unitsSold += item.quantity;
          productSalesMap[key].revenue += Number(item.priceAtPurchase) * item.quantity;
        }
      }
    }

    const lowStockAlerts = products
      .filter((p) => p.stockQty > 0 && p.stockQty <= p.lowStockThreshold)
      .map((p) => ({ id: p.id, name: p.name, stockQty: p.stockQty, lowStockThreshold: p.lowStockThreshold }));

    const outOfStockProducts = products.filter((p) => p.stockQty <= 0).length;

    const revenueChart = Object.entries(revenueByDayMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([date, revenue]) => ({ date, revenue: Number(revenue.toFixed(2)) }));

    const bestSellingProducts = Object.values(productSalesMap)
      .sort((a, b) => b.unitsSold - a.unitsSold)
      .slice(0, 5);

    res.json({
      success: true,
      kpis: {
        totalOrders: orders.length,
        confirmedRevenue: Number(confirmedRevenue.toFixed(2)),
        pendingRevenue: Number(pendingRevenue.toFixed(2)),
        cancelledOrRefundedAmount: Number(cancelledOrRefundedAmount.toFixed(2)),
        pendingOrders,
        totalProducts: products.length,
        lowStockProducts: lowStockAlerts.length,
        outOfStockProducts,
      },
      revenueChart,
      orderStatusDistribution: statusCounts,
      recentOrders: orders.slice(0, 8),
      lowStockAlerts,
      bestSellingProducts,
    });
  } catch (err) {
    next(err);
  }
}

// ─── Orders ───────────────────────────────────────────────────────────────────

export async function getStoreAdminOrders(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { status, search, format } = req.query as Record<string, string>;

    const where: any = { siteId };
    if (status && status !== 'all') where.status = status;
    if (search) {
      where.OR = [
        { orderNumber: { contains: search } },
        { contactEmail: { contains: search } },
      ];
    }

    const orders = await prisma.order.findMany({
      where,
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });

    if (format === 'csv') {
      const header = ['Order ID', 'Email', 'Items', 'Quantity', 'Total', 'Payment Method', 'Payment Status', 'Order Status', 'Date'];
      const rows = orders.map((o) => {
        const qty = o.items.reduce((s, i) => s + i.quantity, 0);
        const names = o.items.map((i) => `${i.productName} x${i.quantity}`).join('; ');
        return [
          o.orderNumber,
          o.contactEmail,
          names,
          qty,
          Number(o.total).toFixed(2),
          o.paymentMethod,
          o.paymentStatus,
          o.status,
          o.createdAt.toISOString(),
        ].map(escapeCsv).join(',');
      });
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${req.storeSite!.slug}-orders.csv"`);
      res.send([header.join(','), ...rows].join('\n'));
      return;
    }

    res.json({ success: true, orders });
  } catch (err) {
    next(err);
  }
}

export async function getStoreAdminOrderById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { orderId } = req.params;

    const order = await prisma.order.findFirst({
      where: { id: orderId, siteId },
      include: { items: true },
    });
    if (!order) throw new AppError('Order not found.', 404);

    res.json({ success: true, order });
  } catch (err) {
    next(err);
  }
}

export async function updateStoreAdminOrder(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { orderId } = req.params;
    const { status, paymentStatus, trackingNumber } = req.body;

    const existing = await prisma.order.findFirst({
      where: { id: orderId, siteId },
      include: { items: true },
    });
    if (!existing) throw new AppError('Order not found.', 404);

    if (status && !ORDER_STATUSES.includes(status)) {
      throw new AppError(`Invalid order status. Use one of: ${ORDER_STATUSES.join(', ')}.`, 400);
    }

    if (paymentStatus !== undefined) {
      if (existing.paymentMethod !== 'COD' && paymentStatus === 'success') {
        throw new AppError(
          'Online payment status cannot be marked successful manually without gateway verification.',
          400
        );
      }
      if (!['pending', 'success', 'failed'].includes(paymentStatus)) {
        throw new AppError('Invalid payment status.', 400);
      }
    }

    const shouldRestoreStock =
      (status === 'cancelled' || status === 'refunded') &&
      existing.status !== 'cancelled' &&
      existing.status !== 'refunded';

    const updated = await prisma.$transaction(async (tx) => {
      if (shouldRestoreStock) {
        for (const item of existing.items) {
          if (item.productId) {
            await tx.product.updateMany({
              where: { id: item.productId, siteId },
              data: { stockQty: { increment: item.quantity } },
            });
          }
        }
      }

      return tx.order.update({
        where: { id: existing.id },
        data: {
          ...(status ? { status } : {}),
          ...(paymentStatus ? { paymentStatus } : {}),
          ...(trackingNumber !== undefined ? { trackingNumber: trackingNumber || null } : {}),
        },
        include: { items: true },
      });
    });

    res.json({ success: true, order: updated });
  } catch (err) {
    next(err);
  }
}

// ─── Products ─────────────────────────────────────────────────────────────────

export async function getStoreAdminProducts(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const products = await prisma.product.findMany({
      where: { siteId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    res.json({
      success: true,
      products: products.map((p) => ({ ...p, images: parseJsonArray(p.images) })),
    });
  } catch (err) {
    next(err);
  }
}

export async function createStoreAdminProduct(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    await assertCanCreateProduct(req.user!.id, siteId);

    const { name, description, price, discountPrice, category, stockQty, lowStockThreshold, status, images } = req.body;
    if (!name) throw new AppError('Product name is required.', 400);
    const parsedPrice = parseFloat(price);
    if (isNaN(parsedPrice) || parsedPrice < 0) throw new AppError('Valid price is required.', 400);

    const parsedStock = stockQty !== undefined ? Number(stockQty) : 0;
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      throw new AppError('Stock quantity must be a whole number of 0 or more.', 400);
    }

    const last = await prisma.product.findFirst({ where: { siteId }, orderBy: { sortOrder: 'desc' } });
    const created = await prisma.product.create({
      data: {
        siteId,
        name: String(name).trim(),
        description: String(description || ''),
        price: parsedPrice,
        discountPrice: discountPrice !== undefined && discountPrice !== null && discountPrice !== '' ? parseFloat(discountPrice) : null,
        category: String(category || 'General'),
        stockQty: parsedStock,
        lowStockThreshold: lowStockThreshold !== undefined ? Math.max(0, Number(lowStockThreshold)) : 5,
        status: status === 'hidden' ? 'hidden' : 'active',
        images: Array.isArray(images) ? images : [],
        sortOrder: (last?.sortOrder ?? 0) + 1,
      },
    });

    res.status(201).json({ success: true, product: { ...created, images: parseJsonArray(created.images) } });
  } catch (err) {
    next(err);
  }
}

export async function updateStoreAdminProduct(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { productId } = req.params;

    const existing = await prisma.product.findFirst({ where: { id: productId, siteId } });
    if (!existing) throw new AppError('Product not found.', 404);

    const { name, description, price, discountPrice, category, stockQty, lowStockThreshold, status, images } = req.body;
    const data: Record<string, any> = {};
    if (name !== undefined) data.name = String(name).trim();
    if (description !== undefined) data.description = String(description);
    if (price !== undefined) data.price = parseFloat(price);
    if (discountPrice !== undefined) {
      data.discountPrice = discountPrice === null || discountPrice === '' ? null : parseFloat(discountPrice);
    }
    if (category !== undefined) data.category = String(category);
    if (stockQty !== undefined) {
      const s = Number(stockQty);
      if (!Number.isInteger(s) || s < 0) throw new AppError('Stock must be >= 0.', 400);
      data.stockQty = s;
    }
    if (lowStockThreshold !== undefined) data.lowStockThreshold = Math.max(0, Number(lowStockThreshold));
    if (status !== undefined) data.status = status === 'hidden' ? 'hidden' : 'active';
    if (images !== undefined) data.images = Array.isArray(images) ? images : [];

    const updated = await prisma.product.update({ where: { id: existing.id }, data });
    res.json({ success: true, product: { ...updated, images: parseJsonArray(updated.images) } });
  } catch (err) {
    next(err);
  }
}

export async function deleteStoreAdminProduct(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { productId } = req.params;

    const existing = await prisma.product.findFirst({ where: { id: productId, siteId } });
    if (!existing) throw new AppError('Product not found.', 404);

    await prisma.product.delete({ where: { id: existing.id } });
    res.json({ success: true, message: 'Product deleted.' });
  } catch (err) {
    next(err);
  }
}

// ─── Inventory ────────────────────────────────────────────────────────────────

export async function getStoreAdminInventory(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { format, search, status } = req.query as Record<string, string>;

    const [products, orderItems] = await Promise.all([
      prisma.product.findMany({
        where: { siteId, ...(search ? { name: { contains: search } } : {}) },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.orderItem.findMany({
        where: { order: { siteId, status: { notIn: ['cancelled', 'refunded'] } } },
        select: { productId: true, quantity: true },
      }),
    ]);

    const soldMap: Record<string, number> = {};
    for (const item of orderItems) {
      if (item.productId) {
        soldMap[item.productId] = (soldMap[item.productId] || 0) + item.quantity;
      }
    }

    let inventory = products.map((p) => {
      const inventoryStatus = getInventoryStatus(p.stockQty, p.lowStockThreshold);
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        price: Number(p.discountPrice ?? p.price),
        stockQty: p.stockQty,
        lowStockThreshold: p.lowStockThreshold,
        unitsSold: soldMap[p.id] || 0,
        inventoryStatus,
        images: parseJsonArray(p.images),
        updatedAt: p.updatedAt,
      };
    });

    if (status && status !== 'all') {
      inventory = inventory.filter((i) => i.inventoryStatus.toLowerCase().replace(/\s+/g, '_') === status);
    }

    if (format === 'csv') {
      const header = ['Product', 'Category', 'Selling Price', 'Available Stock', 'Units Sold', 'Status', 'Updated At'];
      const rows = inventory.map((i) =>
        [i.name, i.category, i.price.toFixed(2), i.stockQty, i.unitsSold, i.inventoryStatus, i.updatedAt.toISOString()]
          .map(escapeCsv)
          .join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${req.storeSite!.slug}-inventory.csv"`);
      res.send([header.join(','), ...rows].join('\n'));
      return;
    }

    res.json({ success: true, inventory });
  } catch (err) {
    next(err);
  }
}

export async function updateStoreAdminInventory(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { productId } = req.params;
    const { stockQty, delta, lowStockThreshold } = req.body;

    const existing = await prisma.product.findFirst({ where: { id: productId, siteId } });
    if (!existing) throw new AppError('Product not found.', 404);

    let nextStock = existing.stockQty;
    if (stockQty !== undefined) {
      nextStock = Number(stockQty);
    } else if (delta !== undefined) {
      nextStock = existing.stockQty + Number(delta);
    }

    if (!Number.isInteger(nextStock) || nextStock < 0) {
      throw new AppError('Stock quantity cannot be negative.', 400);
    }

    const updated = await prisma.product.update({
      where: { id: existing.id },
      data: {
        stockQty: nextStock,
        ...(lowStockThreshold !== undefined ? { lowStockThreshold: Math.max(0, Number(lowStockThreshold)) } : {}),
      },
    });

    res.json({
      success: true,
      product: {
        id: updated.id,
        name: updated.name,
        stockQty: updated.stockQty,
        lowStockThreshold: updated.lowStockThreshold,
        inventoryStatus: getInventoryStatus(updated.stockQty, updated.lowStockThreshold),
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Customers (Registered + Guest Orders) ────────────────────────────────────

export async function getStoreAdminCustomers(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;

    const [customers, orders] = await Promise.all([
      prisma.customer.findMany({
        where: { siteId },
        select: { id: true, name: true, email: true, phone: true, createdAt: true },
      }),
      prisma.order.findMany({
        where: { siteId },
        select: {
          id: true,
          orderNumber: true,
          contactEmail: true,
          contactPhone: true,
          total: true,
          status: true,
          paymentStatus: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const confirmedStatuses = new Set(['paid', 'processing', 'shipped', 'delivered']);
    const map = new Map<string, any>();

    for (const c of customers) {
      const email = c.email.toLowerCase();
      map.set(email, {
        id: c.id,
        name: c.name,
        email,
        phone: c.phone,
        totalOrders: 0,
        totalConfirmedSpending: 0,
        orders: [],
      });
    }

    for (const o of orders) {
      const email = o.contactEmail.toLowerCase();
      if (!map.has(email)) {
        map.set(email, {
          id: `guest-${email}`,
          name: 'Guest Customer',
          email,
          phone: o.contactPhone,
          totalOrders: 0,
          totalConfirmedSpending: 0,
          orders: [],
        });
      }
      const entry = map.get(email);
      entry.totalOrders += 1;
      if (!entry.phone && o.contactPhone) entry.phone = o.contactPhone;
      if (o.status !== 'cancelled' && o.status !== 'refunded' && (o.paymentStatus === 'success' || confirmedStatuses.has(o.status))) {
        entry.totalConfirmedSpending += Number(o.total);
      }
      entry.orders.push(o);
    }

    const result = Array.from(map.values()).map((c) => ({
      ...c,
      totalConfirmedSpending: Number(c.totalConfirmedSpending.toFixed(2)),
    }));

    res.json({ success: true, customers: result });
  } catch (err) {
    next(err);
  }
}

// ─── Inquiries & Settings (Store Admin Scoped) ────────────────────────────────

export async function getStoreAdminInquiries(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const inquiries = await prisma.inquiry.findMany({
      where: { siteId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, inquiries });
  } catch (err) {
    next(err);
  }
}

export async function updateStoreAdminInquiry(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const { inquiryId } = req.params;
    const { status } = req.body;
    if (!INQUIRY_STATUSES.includes(status)) {
      throw new AppError(`Invalid inquiry status. Use one of: ${INQUIRY_STATUSES.join(', ')}.`, 400);
    }

    const existing = await prisma.inquiry.findFirst({ where: { id: inquiryId, siteId } });
    if (!existing) throw new AppError('Inquiry not found.', 404);

    const updated = await prisma.inquiry.update({ where: { id: existing.id }, data: { status } });
    res.json({ success: true, inquiry: updated });
  } catch (err) {
    next(err);
  }
}

export async function getStoreAdminSettings(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const s = await prisma.storeSettings.findUnique({ where: { siteId } });
    res.json({
      success: true,
      settings: s
        ? {
            currency: s.currency,
            shippingRate: s.shippingRate,
            freeShippingMin: s.freeShippingMin,
            taxRate: s.taxRate,
            codEnabled: s.codEnabled,
            razorpayEnabled: s.razorpayEnabled,
            razorpayKeyId: s.razorpayKeyId,
            hasRazorpaySecret: Boolean(s.razorpayKeySecret),
            stripeEnabled: s.stripeEnabled,
            stripeKeyId: s.stripeKeyId,
            hasStripeSecret: Boolean(s.stripeKeySecret),
          }
        : {
            currency: 'USD',
            shippingRate: 0,
            freeShippingMin: null,
            taxRate: 0,
            codEnabled: true,
            razorpayEnabled: false,
            razorpayKeyId: null,
            hasRazorpaySecret: false,
            stripeEnabled: false,
            stripeKeyId: null,
            hasStripeSecret: false,
          },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateStoreAdminSettings(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const siteId = req.storeSite!.id;
    const {
      currency,
      shippingRate,
      freeShippingMin,
      taxRate,
      codEnabled,
      razorpayEnabled,
      razorpayKeyId,
      razorpayKeySecret,
      stripeEnabled,
      stripeKeyId,
      stripeKeySecret,
    } = req.body;

    if (razorpayEnabled || stripeEnabled) {
      const limits = await getUserPlanLimits(req.user!.id);
      if (!limits.allowOnlinePayments) {
        throw new AppError(
          `Online payments require Studio Pro or higher (current plan: ${limits.planName}).`,
          403
        );
      }
    }

    const data: Record<string, any> = {
      ...(currency !== undefined ? { currency: String(currency) } : {}),
      ...(shippingRate !== undefined ? { shippingRate: Number(shippingRate) } : {}),
      ...(freeShippingMin !== undefined ? { freeShippingMin: freeShippingMin === null ? null : Number(freeShippingMin) } : {}),
      ...(taxRate !== undefined ? { taxRate: Number(taxRate) } : {}),
      ...(codEnabled !== undefined ? { codEnabled: Boolean(codEnabled) } : {}),
      ...(razorpayEnabled !== undefined ? { razorpayEnabled: Boolean(razorpayEnabled) } : {}),
      ...(razorpayKeyId !== undefined ? { razorpayKeyId: razorpayKeyId || null } : {}),
      ...(razorpayKeySecret ? { razorpayKeySecret: encryptSecret(String(razorpayKeySecret)) } : {}),
      ...(stripeEnabled !== undefined ? { stripeEnabled: Boolean(stripeEnabled) } : {}),
      ...(stripeKeyId !== undefined ? { stripeKeyId: stripeKeyId || null } : {}),
      ...(stripeKeySecret ? { stripeKeySecret: encryptSecret(String(stripeKeySecret)) } : {}),
    };

    const saved = await prisma.storeSettings.upsert({
      where: { siteId },
      create: { siteId, ...data },
      update: data,
    });

    res.json({
      success: true,
      settings: {
        currency: saved.currency,
        shippingRate: saved.shippingRate,
        freeShippingMin: saved.freeShippingMin,
        taxRate: saved.taxRate,
        codEnabled: saved.codEnabled,
        razorpayEnabled: saved.razorpayEnabled,
        razorpayKeyId: saved.razorpayKeyId,
        hasRazorpaySecret: Boolean(saved.razorpayKeySecret),
        stripeEnabled: saved.stripeEnabled,
        stripeKeyId: saved.stripeKeyId,
        hasStripeSecret: Boolean(saved.stripeKeySecret),
      },
    });
  } catch (err) {
    next(err);
  }
}
