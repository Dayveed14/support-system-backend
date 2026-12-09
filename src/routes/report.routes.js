import { Router } from 'express';
import * as reportController from '../controllers/report.controller.js';
import { requireAuth, requireOrgMember, requireRole } from '../middleware/auth.middleware.js';
import { requireModule } from '../middleware/module.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember, requireModule('reports'), requireRole('admin'));
router.get('/summary', reportController.summary);
export default router;
