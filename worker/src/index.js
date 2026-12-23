import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './routes/auth.js';
import { billingRoutes } from './routes/billing.js';
import { extRoutes } from './routes/ext.js';
import { stremioRoutes } from './routes/stremio.js';
import { vocabRoutes } from './routes/vocab.js';
import { LANGUAGES } from './stremio/languages.js';

export function createWorkerApp() {
  const app = new Hono();

  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-License-Token']
    })
  );

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      service: 'dualsub-platform',
      runtime: 'cloudflare-workers',
      timestamp: new Date().toISOString()
    })
  );

  app.get('/api/languages', (c) => c.json({ languages: LANGUAGES }));

  app.route('/api/auth', authRoutes);
  app.route('/api/billing', billingRoutes);
  app.route('/api/ext', extRoutes);
  app.route('/api/vocab', vocabRoutes);

  // Clean URL routing for static portal pages served from ASSETS binding
  const pageMap = {
    '/': '/index.html',
    '/configure': '/index.html',
    '/extension': '/extension.html',
    '/en/extension': '/extension.html',
    '/id/extension': '/extension.html',
    '/pricing': '/pricing.html',
    '/account': '/account.html',
    '/vocab': '/vocab.html'
  };

  for (const [routePath, assetFile] of Object.entries(pageMap)) {
    app.get(routePath, async (c) => {
      if (c.env?.ASSETS) {
        const assetUrl = new URL(assetFile, c.req.url);
        return c.env.ASSETS.fetch(new Request(assetUrl));
      }
      return c.text(`DualSub Platform Page: ${assetFile}`);
    });
  }

  app.get('/:config/configure', async (c) => {
    if (c.env?.ASSETS) {
      return c.env.ASSETS.fetch(new Request(new URL('/index.html', c.req.url)));
    }
    return c.text('DualSub Configure');
  });

  // Stremio Addon protocol routes
  app.route('/', stremioRoutes);

  // Static assets fallback (logo.svg, downloads, styles, etc.)
  app.all('*', async (c) => {
    if (c.env?.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.notFound();
  });

  return app;
}

const app = createWorkerApp();
export default app;
