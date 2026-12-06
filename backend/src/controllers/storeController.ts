import { Response, NextFunction, Request } from 'express';
import { prisma } from '../config/db.js';
import { AppError } from '../middlewares/errorHandler.js';
import { AuthRequest } from '../middlewares/auth.js';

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
      include: { storeSettings: true }
    });
    if (!site) throw new AppError('Store not found', 404);
    if (site.status !== 'published') {
      throw new AppError('This store is not accepting orders yet. Publish the website first.', 400);
    }

    const storeSettings = site.storeSettings || { taxRate: 0, shippingRate: 0, freeShippingMin: null };

    // Validate products and compute total securely
    let subtotal = 0;
    const orderItemsData: { productId: string; productName: string; priceAtPurchase: number; quantity: number }[] = [];
    
    for (const item of items) {
      const product = await prisma.product.findUnique({ where: { id: item.id } });
      if (!product || product.siteId !== site.id || product.status !== 'active') {
        throw new AppError(`Product ${item.id} not available`, 400);
      }
      if (product.stockQty < item.quantity) {
        throw new AppError(`Not enough stock for ${product.name}`, 400);
      }
      
      const price = product.discountPrice ?? product.price;
      subtotal += price * item.quantity;
      
      orderItemsData.push({
        productId: product.id,
        productName: product.name,
        priceAtPurchase: price,
        quantity: item.quantity,
      });
    }

    // Shipping logic
    let shippingCost = storeSettings.shippingRate;
    if (storeSettings.freeShippingMin && subtotal >= storeSettings.freeShippingMin) {
      shippingCost = 0;
    }
    if (shippingMethod === 'express') {
      shippingCost += 15.0; // Flat express rate
    }

    const taxCost = subtotal * (storeSettings.taxRate / 100);
    const total = subtotal + shippingCost + taxCost;
    
    const orderNumber = `ORD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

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
          paymentMethod: paymentMethod || 'COD',
          paymentStatus: 'pending',
          subtotal,
          shipping: shippingCost,
          tax: taxCost,
          total,
          shippingAddress: JSON.stringify(shippingAddress),
          contactEmail: String(customer.email).trim().toLowerCase(),
          contactPhone: customer.phone ? String(customer.phone).trim() : null,
          items: {
            create: orderItemsData
          }
        }
      });
    });

    res.status(201).json({ success: true, order, orderNumber });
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

    const site = await prisma.site.findUnique({ where: { slug } });
    if (!site || site.status !== 'published') throw new AppError('Store not found', 404);

    const inquiry = await prisma.inquiry.create({
      data: {
        siteId: site.id,
        name: String(name).trim(),
        email: String(email).trim().toLowerCase(),
        phone: phone ? String(phone).trim() : null,
        subject: subject ? String(subject).trim() : null,
        message: String(message).trim(),
        metadata: metadata ? (typeof metadata === 'string' ? metadata : JSON.stringify(metadata)) : null,
        status: 'new',
      },
    });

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
