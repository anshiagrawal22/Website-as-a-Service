import { Router } from 'express';
import {
  authenticateToken,
  authenticateStoreAdmin,
  requireStoreAdmin,
  resolveAuthorizedSite,
} from '../middlewares/auth.js';
import { authRateLimiter, publicStoreRateLimiter } from '../middlewares/rateLimiter.js';
import {
  storeAdminLogin,
  storeAdminLogout,
  storeAdminMe,
  getStoreDashboard,
  getStoreAdminOrders,
  getStoreAdminOrderById,
  updateStoreAdminOrder,
  getStoreAdminProducts,
  createStoreAdminProduct,
  updateStoreAdminProduct,
  deleteStoreAdminProduct,
  getStoreAdminInventory,
  updateStoreAdminInventory,
  getStoreAdminCustomers,
  getStoreAdminInquiries,
  updateStoreAdminInquiry,
  getStoreAdminSettings,
  updateStoreAdminSettings,
  getPublicStoreCatalog,
} from '../controllers/storeAdminController.js';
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

router.get('/:slug/catalog', getPublicStoreCatalog);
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

// ─── Site-Scoped Store Admin Portal APIs ──────────────────────────────────────

router.post('/:slug/admin/login', authRateLimiter, resolveAuthorizedSite, storeAdminLogin);
router.post('/:slug/admin/logout', storeAdminLogout);
router.get('/:slug/admin/me', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, storeAdminMe);

router.get('/:slug/admin/dashboard', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreDashboard);

router.get('/:slug/admin/orders', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminOrders);
router.get('/:slug/admin/orders/:orderId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminOrderById);
router.patch('/:slug/admin/orders/:orderId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, updateStoreAdminOrder);

router.get('/:slug/admin/inventory', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminInventory);
router.patch('/:slug/admin/inventory/:productId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, updateStoreAdminInventory);

router.get('/:slug/admin/customers', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminCustomers);

router.get('/:slug/admin/products', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminProducts);
router.post('/:slug/admin/products', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, createStoreAdminProduct);
router.put('/:slug/admin/products/:productId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, updateStoreAdminProduct);
router.delete('/:slug/admin/products/:productId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, deleteStoreAdminProduct);

router.get('/:slug/admin/inquiries', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminInquiries);
router.patch('/:slug/admin/inquiries/:inquiryId', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, updateStoreAdminInquiry);

router.get('/:slug/admin/settings', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, getStoreAdminSettings);
router.put('/:slug/admin/settings', resolveAuthorizedSite, authenticateStoreAdmin, requireStoreAdmin, updateStoreAdminSettings);

export default router;
