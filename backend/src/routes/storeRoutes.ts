import { Router } from 'express';
import { authenticateToken } from '../middlewares/auth.js';
import { publicStoreRateLimiter } from '../middlewares/rateLimiter.js';
import {
  createCheckout,
  getOrders,
  updateOrderStatus,
  createInquiry,
  getInquiries,
  updateInquiryStatus,
  verifyPayment,
  getStoreSettings,
  updateStoreSettings,
} from '../controllers/storeController.js';

const router = Router();

// ─── Public Store Endpoints ───────────────────────────────────────────────────

router.post('/:slug/checkout/init', publicStoreRateLimiter, createCheckout);
router.post('/:slug/payments/verify', publicStoreRateLimiter, verifyPayment);
router.get('/:slug/settings', authenticateToken, getStoreSettings);
router.put('/:slug/settings', authenticateToken, updateStoreSettings);
router.get('/:slug/orders', authenticateToken, getOrders);
router.put('/:slug/orders/:orderId', authenticateToken, updateOrderStatus);

// Inquiries & Bookings
router.post('/:slug/inquiries', publicStoreRateLimiter, createInquiry);
router.post('/:slug/inquiry', publicStoreRateLimiter, createInquiry); // alias
router.get('/:slug/inquiries', authenticateToken, getInquiries);
router.patch('/:slug/inquiries/:inquiryId', authenticateToken, updateInquiryStatus);

export default router;
