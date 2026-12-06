import { Router } from 'express';
import {
  getSites,
  getSiteById,
  createSite,
  updateSite,
  updateSiteBusinessInfo,
  getSiteConfig,
  saveSiteConfig,
  publishSite,
  revertToDraft,
  applyTemplate,
  deleteSite,
  getVersions,
  restoreVersion,
  getPublicSite,
  getBackendDeploymentStatus,
} from '../controllers/siteController.js';
import { authenticateToken } from '../middlewares/auth.js';

const router = Router();

// ─── Public: render published site by slug ────────────────────────────────────
router.get('/public/:slug', getPublicSite);

// ─── All other site routes require authentication ─────────────────────────────
router.use(authenticateToken);

router.get('/backend-status', getBackendDeploymentStatus);
router.get('/', getSites);
router.post('/', createSite);
router.get('/:id', getSiteById);
router.put('/:id', updateSite);
router.patch('/:id/business-info', updateSiteBusinessInfo);
router.delete('/:id', deleteSite);

// Config (autosave + publish)
router.get('/:id/config', getSiteConfig);
router.put('/:id/config', saveSiteConfig);
router.post('/:id/publish', publishSite);
router.post('/:id/revert-draft', revertToDraft);
router.post('/:id/apply-template', applyTemplate);

// Version history
router.get('/:id/versions', getVersions);
router.post('/:id/versions/:versionId/restore', restoreVersion);

export default router;
