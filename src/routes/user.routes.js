import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { requireAuth, requireOrgMember, requireRole } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember, requireRole('admin'));
router.get('/', userController.list);
router.patch('/:userId', userController.update);
router.get('/invitations', userController.listInvitations);
router.post('/invitations', userController.createInvitation);
router.delete('/invitations/:invitationId', userController.revokeInvitation);
export default router;
