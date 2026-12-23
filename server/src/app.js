// Express app: sessions, security headers, API routes, uploads and the built web app.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import session from 'express-session';
import { config, isProd } from './config.js';
import { getKnex } from './db/knex.js';
import { KnexSessionStore } from './http/sessionStore.js';
import { errorHandler, AppError } from './http/errors.js';
import { originCheck } from './http/auth.js';
import authRoutes from './http/routes/auth.js';
import adminRoutes from './http/routes/admin.js';
import publicRoutes from './http/routes/public.js';
import uploadRoutes from './http/routes/uploads.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);

  const sessionMiddleware = session({
    name: 'sb.sid',
    secret: config.SESSION_SECRET,
    store: new KnexSessionStore(getKnex),
    resave: false,
    saveUninitialized: false,
    rolling: false,
    // Secure cookies only over https, so the laptop fallback on plain http still works.
    cookie: { httpOnly: true, secure: isProd && config.PUBLIC_URL.startsWith('https://'), sameSite: 'lax', maxAge: 12 * 3600 * 1000 },
  });

  // Security headers. Nginx may add more; these keep the app safe on its own too.
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    const framable = /^\/(overlay|embed)\//.test(req.path);
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws: wss:; media-src 'self' data:" +
        (framable ? '' : "; frame-ancestors 'none'"),
    );
    if (!framable) res.set('X-Frame-Options', 'DENY');
    next();
  });

  app.use('/api', express.json({ limit: '64kb' }), sessionMiddleware, originCheck(config.PUBLIC_URL));
  app.use('/api/auth', authRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api', publicRoutes);
  app.use('/api', adminRoutes);
  app.use('/api', (_req, _res, next) => next(new AppError('NOT_FOUND')));

  app.use('/uploads', express.static(config.UPLOAD_DIR, { maxAge: '7d', immutable: true, fallthrough: false }));

  // The built React app (production). In development Vite serves it and proxies /api here.
  const dist = config.WEB_DIST;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api|uploads|socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return { app, sessionMiddleware };
}
