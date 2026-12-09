import { Router } from 'express';
import * as slaController from '../controllers/sla.controller.js';
import { requireAuth, requireOrgMember, requireRole } from '../middleware/auth.middleware.js';
import { requireModule } from '../middleware/module.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember, requireModule('sla'), requireRole('admin', 'agent'));
router.get('/overview', slaController.overview);
export default router;
