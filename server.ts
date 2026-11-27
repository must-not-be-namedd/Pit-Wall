import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './server/routes/api';
import { logInfo } from './server/utils/logger';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // CRITICAL: Mount all /api/* routes BEFORE Vite middleware or static SPA fallback.
  // This guarantees API calls NEVER return frontend index.html.
  app.use('/api', apiRouter);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');

    app.use(express.static(distDir, { index: false }));

    // SPA fallback ONLY for non-API GET requests
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/api') {
        next();
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).json({
          ok: false,
          error: {
            code: 'FRONTEND_NOT_BUILT',
            message: 'Frontend bundle not found. Run npm run build first.',
          },
        });
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    logInfo({
      operation: 'server.start',
      detail: `Pit Wall server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`,
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
