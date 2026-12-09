import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as publicApiController from '../controllers/publicApi.controller.js';
import { requireApiKey } from '../middleware/apiKey.middleware.js';
import { requireModule } from '../middleware/module.middleware.js';

// /api/v1: for an organization's own systems, authenticated with X-Api-Key
const router = Router();
router.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
router.use(requireApiKey, requireModule('integrations'));
router.get('/tickets', publicApiController.listTickets);
router.post('/tickets', publicApiController.createTicket);
router.get('/tickets/:number', publicApiController.getTicket);
export default router;
