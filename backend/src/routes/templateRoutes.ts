import { Router } from 'express';
import { getAllTemplates, getTemplateById, previewTemplate } from '../controllers/templateController.js';

const router = Router();

router.get('/', getAllTemplates);
router.get('/:id/preview', previewTemplate);
router.get('/:id', getTemplateById);

export default router;
