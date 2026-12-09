import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import publicRoutes from './routes/public.routes.js';
import platformRoutes from './routes/platform.routes.js';
import userRoutes from './routes/user.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import ticketRoutes from './routes/ticket.routes.js';
import slaRoutes from './routes/sla.routes.js';
import reportRoutes from './routes/report.routes.js';
import integrationRoutes from './routes/integration.routes.js';
import publicApiRoutes from './routes/publicApi.routes.js';
import { notFound, errorHandler } from './middleware/error.middleware.js';

// Step 7: https://<org-slug>.<PLATFORM_DOMAIN> is allowed alongside the fixed list
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const subdomainOrigin = env.platformDomain
  ? new RegExp(`^https://[a-z0-9-]+\\.${escapeRegExp(env.platformDomain)}$`)
  : null;
const isAllowedOrigin = (origin) => !origin || env.clientOrigins.includes(origin) || Boolean(subdomainOrigin?.test(origin));

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Api-Key'],
}));
app.use(express.json({ limit: '20kb' }));

app.get('/api/health', (req, res) => res.json({ success: true, message: 'SupportDesk API is running.' }));
app.use('/api/auth', authRoutes);
app.use('/api/public', rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false }), publicRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api/users', userRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/sla', slaRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/integrations', integrationRoutes);
app.use('/api/v1', publicApiRoutes);

app.use(notFound);
app.use(errorHandler);
export default app;
