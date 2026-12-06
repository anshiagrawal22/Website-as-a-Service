import crypto from 'crypto';
import { AppError } from '../middlewares/errorHandler.js';

export async function createRazorpayOrder(params: {
  keyId: string;
  keySecret: string;
  amount: number;
  currency: string;
  receipt: string;
}): Promise<{ id: string; amount: number; currency: string }> {
  const auth = Buffer.from(`${params.keyId}:${params.keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(params.amount * 100),
      currency: params.currency.toUpperCase(),
      receipt: params.receipt,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Failed to initialize Razorpay order: ${errText || res.status}`, 502);
  }

  return (await res.json()) as { id: string; amount: number; currency: string };
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const expected = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(expected, 'utf8'),
    Buffer.from(params.signature, 'utf8')
  );
}

export async function createStripePaymentIntent(params: {
  secretKey: string;
  amount: number;
  currency: string;
  receiptEmail: string;
  orderNumber: string;
}): Promise<{ id: string; client_secret: string }> {
  const body = new URLSearchParams({
    amount: String(Math.round(params.amount * 100)),
    currency: params.currency.toLowerCase(),
    receipt_email: params.receiptEmail,
    'metadata[orderNumber]': params.orderNumber,
  });

  const res = await fetch('https://api.stripe.com/v1/payment_intents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new AppError(`Failed to initialize Stripe PaymentIntent: ${errText || res.status}`, 502);
  }

  return (await res.json()) as { id: string; client_secret: string };
}

export async function verifyStripePaymentIntent(
  secretKey: string,
  paymentIntentId: string
): Promise<boolean> {
  const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
    headers: {
      Authorization: `Bearer ${secretKey}`,
    },
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { status?: string };
  return data.status === 'succeeded';
}
