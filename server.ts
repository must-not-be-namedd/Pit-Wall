import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './server/routes/api';
import { createRequestId, logError, logInfo } from './server/utils/logger';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD =
  process.env.NODE_ENV === 'production' || process.argv.includes('--production');

export async function createPitWallApp(options?: {
  production?: boolean;
  skipViteMiddleware?: boolean;
}): Promise<Express> {
  const isProd = options?.production ?? IS_PROD;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // CRITICAL: Mount all /api/* routes FIRST before Vite middleware or static SPA fallback.
  // This guarantees API calls NEVER return frontend index.html.
  app.use('/api', apiRouter);

  // Explicit belt-and-braces JSON guard for bare /api or any unmatched /api* path
  app.all(['/api', '/api/*'], (req: Request, res: Response) => {
    const requestId = req.requestId || createRequestId();
    res.status(404).json({
      ok: false,
      error: {
        code: 'API_ROUTE_NOT_FOUND',
        message: `API route ${req.method} ${req.originalUrl} does not exist.`,
      },
      requestId,
    });
  });

  if (!isProd && !options?.skipViteMiddleware) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');

    app.use(express.static(distDir, { index: false }));

    // SPA fallback ONLY for non-API GET/HEAD navigation requests
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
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

  // Top-level Express error safety net (always returns JSON for /api/*)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = req.requestId || createRequestId();
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    logError({
      requestId,
      operation: 'express.unhandled',
      statusCode: 500,
      detail: message,
    });
    if (req.originalUrl.startsWith('/api')) {
      res.status(500).json({
        ok: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message,
        },
        requestId,
      });
      return;
    }
    res.status(500).type('text/plain').send('Internal Server Error');
  });

  return app;
}

async function startServer() {
  const app = await createPitWallApp();
  app.listen(PORT, '0.0.0.0', () => {
    logInfo({
      operation: 'server.start',
      detail: `Pit Wall server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`,
    });
  });
}

// Start listener only when executed directly (allows clean import in integration tests)
const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = path.resolve(fileURLToPath(import.meta.url));
if (entryPath === currentPath) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
