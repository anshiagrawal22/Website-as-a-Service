import { Response, NextFunction, Request } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';
import { toJson } from '../utils/json.js';
import { AppError } from '../middlewares/errorHandler.js';
import { AuthRequest } from '../middlewares/auth.js';
import { encryptSecret, decryptSecret } from '../utils/crypto.js';
import {
  sendOrderConfirmationEmail,
  sendOwnerNewOrderEmail,
  sendOwnerNewInquiryEmail,
} from '../services/emailService.js';
import {
  createRazorpayOrder,
  verifyRazorpaySignature,
  createStripePaymentIntent,
  verifyStripePaymentIntent,
} from '../services/paymentService.js';
import { getUserPlanLimits } from '../services/planGuard.js';

const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const PAYMENT_STATUSES = ['pending', 'success', 'failed'];
const INQUIRY_STATUSES = ['new', 'read', 'replied', 'resolved', 'archived'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createCheckout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const { items, customer, shippingAddress, shippingMethod, paymentMethod } = req.body;

    if (!Array.isArray(items) || items.length === 0) throw new AppError('Cart is empty', 400);
    for (const item of items) {
      if (!item?.id || !Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new AppError('Each cart item needs a product and a quantity of at least 1.', 400);
      }
    }
    if (!customer?.name || !customer?.email || !EMAIL_PATTERN.test(String(customer.email))) {
      throw new AppError('Please provide your name and a valid email address.', 400);
    }
    if (!shippingAddress || typeof shippingAddress !== 'object') {
      throw new AppError('A shipping address is required.', 400);
    }

    const site = await prisma.site.findUnique({
      where: { slug },
      include: { storeSettings: true, user: { select: { email: true } } },
    });
    if (!site) throw new AppError('Store not found', 404);
    if (site.status !== 'published') {
      throw new AppError('This store is not accepting orders yet. Publish the website first.', 400);
    }

    const storeSettings = site.storeSettings;
    const taxRate = storeSettings?.taxRate ?? 0;
    const shippingRate = storeSettings?.shippingRate ?? 0;
    const freeShippingMin = storeSettings?.freeShippingMin ?? null;
    const currency = storeSettings?.currency ?? 'USD';
    const chosenMethod = String(paymentMethod || 'COD');

    if (chosenMethod === 'Razorpay') {
      if (!storeSettings?.razorpayEnabled || !storeSettings.razorpayKeyId || !storeSettings.razorpayKeySecret) {
        throw new AppError('Razorpay online payments are not configured for this store.', 400);
      }
    } else if (chosenMethod === 'Stripe') {
      if (!storeSettings?.stripeEnabled || !storeSettings.stripeKeySecret) {
        throw new AppError('Stripe online payments are not configured for this store.', 400);
      }
    } else if (chosenMethod !== 'COD') {
      throw new AppError(`Unsupported payment method: ${chosenMethod}.`, 400);
    }

    // Validate products and compute totals with exact decimals, so amounts never pick up
    // floating-point rounding errors (e.g. 0.1 + 0.2)
    let subtotal = new Prisma.Decimal(0);
    const orderItemsData: { productId: string; productName: string; priceAtPurchase: Prisma.Decimal; quantity: number }[] = [];
    
    for (const item of items) {
      const product = await prisma.product.findUnique({ where: { id: item.id } });
      if (!product || product.siteId !== site.id || product.status !== 'active') {
        throw new AppError(`Product ${item.id} not available`, 400);
      }
      if (product.stockQty < item.quantity) {
        throw new AppError(`Not enough stock for ${product.name}`, 400);
      }
      
      const price = product.discountPrice ?? product.price;
      subtotal = subtotal.plus(price.times(item.quantity));
      
      orderItemsData.push({
        productId: product.id,
        productName: product.name,
        priceAtPurchase: price,
        quantity: item.quantity,
      });
    }

    // Shipping logic
    let shippingCost = new Prisma.Decimal(shippingRate);
    if (freeShippingMin && freeShippingMin.greaterThan(0) && subtotal.greaterThanOrEqualTo(freeShippingMin)) {
      shippingCost = new Prisma.Decimal(0);
    }
    if (shippingMethod === 'express') {
      shippingCost = shippingCost.plus(15); // Flat express rate
    }

    const taxCost = subtotal.times(taxRate).dividedBy(100).toDecimalPlaces(2);
    const total = subtotal.plus(shippingCost).plus(taxCost);
    const totalAmount = total.toNumber();

    const orderNumber = `ORD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    let paymentIntentId: string | null = null;
    let paymentConfig: Record<string, any> | undefined;

    if (chosenMethod === 'Razorpay' && storeSettings?.razorpayKeyId && storeSettings?.razorpayKeySecret) {
      const rzpOrder = await createRazorpayOrder({
        keyId: storeSettings.razorpayKeyId,
        keySecret: decryptSecret(storeSettings.razorpayKeySecret),
        amount: totalAmount,
        currency,
        receipt: orderNumber,
      });
      paymentIntentId = rzpOrder.id;
      paymentConfig = {
        provider: 'Razorpay',
        keyId: storeSettings.razorpayKeyId,
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
      };
    } else if (chosenMethod === 'Stripe' && storeSettings?.stripeKeySecret) {
      const intent = await createStripePaymentIntent({
        secretKey: decryptSecret(storeSettings.stripeKeySecret),
        amount: totalAmount,
        currency,
        receiptEmail: String(customer.email).trim().toLowerCase(),
        orderNumber,
      });
      paymentIntentId = intent.id;
      paymentConfig = {
        provider: 'Stripe',
        publishableKey: storeSettings.stripeKeyId,
        clientSecret: intent.client_secret,
        paymentIntentId: intent.id,
      };
    }

    // Create the order and deduct stock together, so a failure never leaves them out of sync
    const order = await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const updated = await tx.product.updateMany({
          where: { id: item.id, stockQty: { gte: item.quantity } },
          data: { stockQty: { decrement: item.quantity } },
        });
        if (updated.count === 0) throw new AppError('Some items just went out of stock. Please review your cart.', 409);
      }
      return tx.order.create({
        data: {
          siteId: site.id,
          orderNumber,
          status: 'pending',
          paymentMethod: chosenMethod,
          paymentStatus: 'pending',
          paymentIntentId,
          subtotal,
          shipping: shippingCost,
          tax: taxCost,
          total,
          shippingAddress: toJson(shippingAddress),
          contactEmail: String(customer.email).trim().toLowerCase(),
          contactPhone: customer.phone ? String(customer.phone).trim() : null,
          items: {
            create: orderItemsData
          }
        }
      });
    });

    sendOrderConfirmationEmail(order.contactEmail, site.name, orderNumber, totalAmount).catch(() => {});
    if (site.user?.email) {
      sendOwnerNewOrderEmail(site.user.email, site.name, orderNumber, order.contactEmail, totalAmount).catch(() => {});
    }

    res.status(201).json({ success: true, order, orderNumber, ...(paymentConfig ? { paymentConfig } : {}) });
  } catch (err) {
    next(err);
  }
}

export async function getOrders(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    if (!req.user) throw new AppError('Authentication required.', 401);
    
    const site = await prisma.site.findFirst({ where: { slug, userId: req.user.id } });
    if (!site) throw new AppError('Site not found', 404);

    const orders = await prisma.order.findMany({
      where: { siteId: site.id },
      include: { items: true },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ success: true, orders });
  } catch (err) {
    next(err);
  }
}

export async function updateOrderStatus(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug, orderId } = req.params;
    const { status, paymentStatus } = req.body;
    if (!req.user) throw new AppError('Authentication required.', 401);

    const site = await prisma.site.findFirst({ where: { slug, userId: req.user.id } });
    if (!site) throw new AppError('Site not found', 404);

    if (status && !ORDER_STATUSES.includes(status)) {
      throw new AppError(`Invalid order status. Use one of: ${ORDER_STATUSES.join(', ')}.`, 400);
    }
    if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) {
      throw new AppError(`Invalid payment status. Use one of: ${PAYMENT_STATUSES.join(', ')}.`, 400);
    }

    const existingOrder = await prisma.order.findFirst({ where: { id: orderId, siteId: site.id } });
    if (!existingOrder) throw new AppError('Order not found.', 404);

    const data: any = {};
    if (status) data.status = status;
    if (paymentStatus) data.paymentStatus = paymentStatus;

    const updated = await prisma.order.update({
      where: { id: existingOrder.id },
      data,
      include: { items: true }
    });

    res.json({ success: true, order: updated });
  } catch (err) {
    next(err);
  }
}

export async function createInquiry(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const { name, email, phone, subject, message, metadata } = req.body;

    if (!name || !email || !message) {
      throw new AppError('Name, email, and message are required.', 400);
    }
    if (!EMAIL_PATTERN.test(String(email).trim())) {
      throw new AppError('Please provide a valid email address.', 400);
    }

    const site = await prisma.site.findUnique({
      where: { slug },
      include: { user: { select: { email: true } } },
    });
    if (!site || site.status !== 'published') throw new AppError('Store not found', 404);

    const inquiry = await prisma.inquiry.create({
      data: {
        siteId: site.id,
        name: String(name).trim(),
        email: String(email).trim().toLowerCase(),
        phone: phone ? String(phone).trim() : null,
        subject: subject ? String(subject).trim() : null,
        message: String(message).trim(),
        metadata: metadata === undefined || metadata === null || metadata === '' ? Prisma.DbNull : toJson(metadata),
        status: 'new',
      },
    });

    if (site.user?.email) {
      sendOwnerNewInquiryEmail(
        site.user.email,
        site.name,
        inquiry.name,
        inquiry.email,
        inquiry.subject,
        inquiry.message
      ).catch(() => {});
    }

    res.status(201).json({
      success: true,
      message: 'Inquiry received successfully.',
      inquiry,
    });
  } catch (err) {
    next(err);
  }
}

export async function getInquiries(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    if (!req.user) throw new AppError('Authentication required.', 401);

    const site = await prisma.site.findFirst({ where: { slug, userId: req.user.id } });
    if (!site) throw new AppError('Store not found', 404);

    const inquiries = await prisma.inquiry.findMany({
      where: { siteId: site.id },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      inquiries,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateInquiryStatus(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug, inquiryId } = req.params;
    const { status } = req.body;
    if (!req.user) throw new AppError('Authentication required.', 401);
    if (!INQUIRY_STATUSES.includes(status)) {
      throw new AppError(`Invalid inquiry status. Use one of: ${INQUIRY_STATUSES.join(', ')}.`, 400);
    }

    const site = await prisma.site.findFirst({ where: { slug, userId: req.user.id } });
    if (!site) throw new AppError('Store not found', 404);

    const existingInquiry = await prisma.inquiry.findFirst({ where: { id: inquiryId, siteId: site.id } });
    if (!existingInquiry) throw new AppError('Inquiry not found.', 404);
    const updated = await prisma.inquiry.update({
      where: { id: existingInquiry.id },
      data: { status },
    });

    res.status(200).json({
      success: true,
      inquiry: updated,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const { orderNumber, razorpayPaymentId, razorpaySignature, stripePaymentIntentId } = req.body;

    if (!orderNumber) throw new AppError('Order number is required.', 400);

    const site = await prisma.site.findUnique({
      where: { slug },
      include: { storeSettings: true },
    });
    if (!site) throw new AppError('Store not found.', 404);

    const order = await prisma.order.findFirst({
      where: { orderNumber, siteId: site.id },
    });
    if (!order) throw new AppError('Order not found.', 404);

    let verified = false;
    if (order.paymentMethod === 'Razorpay') {
      if (!site.storeSettings?.razorpayKeySecret || !order.paymentIntentId || !razorpayPaymentId || !razorpaySignature) {
        throw new AppError('Missing Razorpay verification details.', 400);
      }
      verified = verifyRazorpaySignature({
        orderId: order.paymentIntentId,
        paymentId: String(razorpayPaymentId),
        signature: String(razorpaySignature),
        keySecret: decryptSecret(site.storeSettings.razorpayKeySecret),
      });
    } else if (order.paymentMethod === 'Stripe') {
      const intentId = String(stripePaymentIntentId || order.paymentIntentId || '');
      if (!site.storeSettings?.stripeKeySecret || !intentId) {
        throw new AppError('Missing Stripe verification details.', 400);
      }
      verified = await verifyStripePaymentIntent(
        decryptSecret(site.storeSettings.stripeKeySecret),
        intentId
      );
    } else {
      throw new AppError('Payment verification is only required for online payments.', 400);
    }

    if (!verified) {
      await prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'failed' },
      });
      throw new AppError('Payment signature or status could not be verified.', 400);
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'success', status: 'paid' },
      include: { items: true },
    });

    res.json({ success: true, order: updated });
  } catch (err) {
    next(err);
  }
}

export async function getStoreSettings(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { slug } = req.params;
    const site = await prisma.site.findFirst({
      where: { slug, userId: req.user.id },
      include: { storeSettings: true },
    });
    if (!site) throw new AppError('Store not found.', 404);

    const s = site.storeSettings;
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

export async function updateStoreSettings(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new AppError('Authentication required.', 401);
    const { slug } = req.params;
    const site = await prisma.site.findFirst({
      where: { slug, userId: req.user.id },
    });
    if (!site) throw new AppError('Store not found.', 404);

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
      const limits = await getUserPlanLimits(req.user.id);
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
      where: { siteId: site.id },
      create: { siteId: site.id, ...data },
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
