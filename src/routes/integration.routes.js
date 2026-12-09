import { Router } from 'express';
import * as integrationController from '../controllers/integration.controller.js';
import { requireAuth, requireOrgMember, requireRole } from '../middleware/auth.middleware.js';
import { requireModule } from '../middleware/module.middleware.js';

const router = Router();
router.use(requireAuth, requireOrgMember, requireModule('integrations'), requireRole('admin'));
router.get('/api-keys', integrationController.listApiKeys);
router.post('/api-keys', integrationController.createApiKey);
router.delete('/api-keys/:id', integrationController.revokeApiKey);
router.get('/webhooks', integrationController.listWebhooks);
router.post('/webhooks', integrationController.createWebhook);
router.patch('/webhooks/:id', integrationController.updateWebhook);
router.delete('/webhooks/:id', integrationController.deleteWebhook);
router.post('/webhooks/:id/test', integrationController.testWebhook);
router.get('/webhooks/:id/deliveries', integrationController.listDeliveries);
export default router;
