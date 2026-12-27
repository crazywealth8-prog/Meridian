import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import syncHandler from './api/sync.ts';
import aiHandler from './api/ai.ts';
import authHandler from './api/auth.ts';
import rpsHandler from './api/rps.ts';
import appReleaseHandler from './api/app-release.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './api/_lib/syncCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.all('/api/auth', async (req, res) => {
    await authHandler(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  });

  app.all('/api/sync', async (req, res) => {
    await syncHandler(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  });

  app.all('/api/ai', async (req, res) => {
    await aiHandler(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  });

  app.all('/api/rps', async (req, res) => {
    await rpsHandler(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  });

  app.all('/api/app-release', async (req, res) => {
    await appReleaseHandler(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Meridian server:', err);
  process.exit(1);
});
