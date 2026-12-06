import nodemailer from 'nodemailer';

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

function getTransporter() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_PORT === '465',
    auth: { user, pass },
  });
}

export async function sendEmail(payload: EmailPayload): Promise<{ sent: boolean; preview: boolean }> {
  const transporter = getTransporter();
  const from = process.env.SMTP_FROM || 'Verdant Studio <noreply@verdant.local>';

  if (!transporter) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Email Preview] To: ${payload.to} | Subject: ${payload.subject}\n${payload.text}`);
    }
    return { sent: false, preview: true };
  }

  try {
    await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    });
    return { sent: true, preview: false };
  } catch (err: any) {
    console.error('[Email Error]', err?.message || err);
    return { sent: false, preview: false };
  }
}

export async function sendWelcomeEmail(to: string, name: string) {
  return sendEmail({
    to,
    subject: 'Welcome to Verdant Studio',
    text: `Hi ${name},\n\nWelcome to Verdant Studio! Your workspace is ready to create and publish your storefront.\n\n— Verdant Studio`,
    html: `<p>Hi ${name},</p><p>Welcome to <strong>Verdant Studio</strong>! Your workspace is ready to create and publish your storefront.</p>`,
  });
}

export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string) {
  return sendEmail({
    to,
    subject: 'Reset your Verdant Studio password',
    text: `Hi ${name},\n\nUse this link within 30 minutes to reset your password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `<p>Hi ${name},</p><p>Click the link below within 30 minutes to reset your password:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>If you did not request this, you can safely ignore this email.</p>`,
  });
}

export async function sendOrderConfirmationEmail(
  to: string,
  siteName: string,
  orderNumber: string,
  total: number
) {
  return sendEmail({
    to,
    subject: `Order ${orderNumber} confirmed — ${siteName}`,
    text: `Thank you for your order with ${siteName}!\n\nOrder Number: ${orderNumber}\nTotal: $${total.toFixed(2)}\n`,
    html: `<p>Thank you for your order with <strong>${siteName}</strong>!</p><p>Order Number: <strong>${orderNumber}</strong><br/>Total: <strong>$${total.toFixed(2)}</strong></p>`,
  });
}

export async function sendOwnerNewOrderEmail(
  to: string,
  siteName: string,
  orderNumber: string,
  customerEmail: string,
  total: number
) {
  return sendEmail({
    to,
    subject: `New order ${orderNumber} on ${siteName}`,
    text: `You received a new order on ${siteName}.\n\nOrder: ${orderNumber}\nCustomer: ${customerEmail}\nTotal: $${total.toFixed(2)}`,
    html: `<p>You received a new order on <strong>${siteName}</strong>.</p><p>Order: <strong>${orderNumber}</strong><br/>Customer: ${customerEmail}<br/>Total: <strong>$${total.toFixed(2)}</strong></p>`,
  });
}

export async function sendOwnerNewInquiryEmail(
  to: string,
  siteName: string,
  senderName: string,
  senderEmail: string,
  subject: string | null,
  message: string
) {
  return sendEmail({
    to,
    subject: `New inquiry on ${siteName}${subject ? `: ${subject}` : ''}`,
    text: `New inquiry from ${senderName} (${senderEmail}):\n\n${message}`,
    html: `<p>New inquiry on <strong>${siteName}</strong> from ${senderName} (${senderEmail}):</p><p>${message}</p>`,
  });
}
