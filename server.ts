import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { adminRouter } from './server/admin/router.ts';
import { ipRevRouter } from './server/iprev/router';
import { v1Router } from './server/v1/router.ts';
import { walletRouter } from './server/wallet/router';

async function startServer() {
  const app = express();
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  // Panel Administrativo Independiente de TroPass (RBAC + Finanzas + Operaciones + Auditoría)
  app.use('/api/admin', adminRouter);

  // API REST Versionada Independiente de TroPass (PostgreSQL + JWT + API Keys + Webhooks + OpenAPI)
  app.use('/api/v1', v1Router);

  // Rutas del Motor Backend de Interoperabilidad IP/REV (Res. 20213040035125)
  app.use('/api/iprev', ipRevRouter);

  // Rutas de Billetera Digital, Integración OnePay Colombia y Libro Contable
  app.use('/api/wallet', walletRouter);

  // Salud interna del servidor API (sin exponer secretos ni configuración sensible)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'tropass-backend', apiVersion: 'v1' });
  });

  // Manejo controlado de JSON malformado en rutas /api/*
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number })?.status || 400;
    res.status(status).json({
      error: 'BAD_REQUEST',
      message: 'Cuerpo JSON inválido o fuera de límite.',
    });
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
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TroPass full-stack server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
