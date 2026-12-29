import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const appDir = path.dirname(fileURLToPath(import.meta.url));

const CSP_ZONE_A =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";

const CSP_ZONE_B =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const twoZoneCspDevPlugin = {
  name: 'chroniq-two-zone-csp-dev',
  configureServer(server: {
    middlewares: {
      use: (fn: (req: { url?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b?: string) => void }, next: () => void) => void) => void;
    };
  }) {
    server.middlewares.use((req, res, next) => {
      const pathname = (req.url ?? '/').split('?')[0] ?? '/';
      if (pathname === '/__isolation_probe__') {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end('probe blocked by CSP connect-src none');
        return;
      }
      if (pathname === '/isolate.html') {
        res.setHeader('Content-Security-Policy', CSP_ZONE_B);
      }
      next();
    });
  }
};

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss(), twoZoneCspDevPlugin],
  resolve: {
    alias: {
      '@workbench/core': path.resolve(appDir, '../../packages/core/src/index.ts'),
      '@workbench/engine-compress': path.resolve(appDir, '../../packages/engines/compress/src/index.ts'),
      '@workbench/engine-pdf-compliance': path.resolve(appDir, '../../packages/engines/pdf-compliance/src/index.ts'),
      '@workbench/engine-media-webcodecs': path.resolve(appDir, '../../packages/engines/media-webcodecs/src/index.ts'),
      '@workbench/engine-data-forensics': path.resolve(appDir, '../../packages/engines/data-forensics/src/index.ts'),
      '@workbench/engine-ai-shared': path.resolve(appDir, '../../packages/engines/ai-shared/src/index.ts'),
      '@workbench/engine-pii-firewall': path.resolve(appDir, '../../packages/engines/pii-firewall/src/index.ts'),
      '@workbench/engine-bg-remove': path.resolve(appDir, '../../packages/engines/bg-remove/src/index.ts'),
      '@workbench/engine-ocr': path.resolve(appDir, '../../packages/engines/ocr/src/index.ts'),
      '@workbench/engine-transcribe': path.resolve(appDir, '../../packages/engines/transcribe/src/index.ts')
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5179,
    headers: {
      'Content-Security-Policy': CSP_ZONE_A,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rolldownOptions: {
      input: {
        main: path.resolve(appDir, 'index.html'),
        isolate: path.resolve(appDir, 'isolate.html')
      }
    }
  },
  worker: {
    format: 'es'
  }
});
