import { Router } from 'express';
import * as platformController from '../controllers/platform.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';

// Platform owner only: onboard organizations and switch modules on or off
const router = Router();
router.use(requireAuth, requireRole('super_admin'));
router.get('/modules', platformController.modules);
router.get('/organizations', platformController.list);
router.post('/organizations', platformController.create);
router.get('/organizations/:orgId', platformController.get);
router.patch('/organizations/:orgId', platformController.update);
router.put('/organizations/:orgId/modules/:moduleKey', platformController.setModule);
router.post('/organizations/:orgId/admin-invitations', platformController.inviteAdmin);
export default router;
