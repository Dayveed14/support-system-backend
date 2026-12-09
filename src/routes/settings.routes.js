import { Router } from 'express';
import * as settingsController from '../controllers/settings.controller.js';
import { requireAuth, requireOrgMember, requireRole } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember);
// Any member: org branding, modules and the lists needed to raise a ticket
router.get('/context', settingsController.context);

router.use(requireRole('admin'));
router.get('/', settingsController.get);
router.patch('/organization', settingsController.updateProfile);
router.post('/departments', settingsController.createDepartment);
router.patch('/departments/:id', settingsController.updateDepartment);
router.post('/categories', settingsController.createCategory);
router.patch('/categories/:id', settingsController.updateCategory);
router.post('/priorities', settingsController.createPriority);
router.patch('/priorities/:id', settingsController.updatePriority);
export default router;
