// server.ts
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import apiRouter from './src/server/routes.ts';
import { ensureSeeded } from './src/db/seed.ts';
import { ensureUploadsDir } from './src/server/media.ts';
import { runEscalationSweep } from './src/server/escalation.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production';

  ensureUploadsDir();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Lightweight health check without eager DB probe
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CivicResolve API' });
  });

  // Ensure initial reference data is seeded lazily on first API request
  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureSeeded();
    } catch (err) {
      console.error('Lazy seed warning:', err);
    }
    next();
  });

  app.use('/api', apiRouter);

  // Unknown API route returns JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  // Periodic background SLA escalation sweep every 15 minutes (never on boot before DB seed)
  setInterval(() => {
    void ensureSeeded()
      .then(() => runEscalationSweep())
      .catch((err) => console.error('Background escalation sweep error:', err));
  }, 15 * 60 * 1000).unref();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicResolve server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
