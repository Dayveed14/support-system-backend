import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

// Brute-force protection on the routes that take passwords or tokens.
// /me is called on every page load, so it is not limited here.
const credentialLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message: 'Too many attempts. Please wait a few minutes and try again.' } });

const router = Router();
router.post('/login', credentialLimit, authController.login);
router.post('/register', credentialLimit, authController.register);
router.get('/me', requireAuth, authController.me);
router.post('/change-password', credentialLimit, requireAuth, authController.changePassword);
router.get('/invitations/:token', credentialLimit, authController.previewInvitation);
router.post('/invitations/:token/accept', credentialLimit, authController.acceptInvitation);
export default router;
