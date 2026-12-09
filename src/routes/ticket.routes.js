import { Router } from 'express';
import * as ticketController from '../controllers/ticket.controller.js';
import { requireAuth, requireOrgMember } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember);
router.get('/agents', ticketController.agents);
router.get('/', ticketController.list);
router.post('/', ticketController.create);
router.get('/:ticketId', ticketController.get);
router.post('/:ticketId/replies', ticketController.reply);
router.patch('/:ticketId/status', ticketController.updateStatus);
router.patch('/:ticketId/assignment', ticketController.assign);
export default router;
