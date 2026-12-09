import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';

// No login needed: branding for an organization's sign-in page
const router = Router();
router.get('/organizations/:slug', authController.publicOrganization);
export default router;
