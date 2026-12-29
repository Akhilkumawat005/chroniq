import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(scriptDir, '../dist');
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4179);

const CSP_ZONE_A =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";

const CSP_ZONE_B =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  if (reqUrl.pathname === '/__isolation_probe__') {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('probe endpoint should be blocked by connect-src none before reaching server');
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request URI');
    return;
  }

  let safePath = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
  if (safePath === '/' || safePath === '\\') {
    safePath = 'index.html';
  } else if (safePath.startsWith('/') || safePath.startsWith('\\')) {
    safePath = safePath.slice(1);
  }

  let target = path.resolve(distDir, safePath);
  if (target !== distDir && !target.startsWith(distDir + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (path.extname(safePath) === '') {
      target = path.join(distDir, 'index.html');
    } else {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }

  const ext = path.extname(target).toLowerCase();
  const isIsolate = path.basename(target) === 'isolate.html';
  const headers = {
    'Content-Type': MIME_MAP[ext] ?? 'application/octet-stream',
    'Content-Security-Policy': isIsolate ? CSP_ZONE_B : CSP_ZONE_A,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': ext === '.html' || path.basename(target) === 'sw.js' ? 'no-cache' : 'public, max-age=31536000, immutable'
  };

  res.writeHead(200, headers);
  fs.createReadStream(target).pipe(res);
});

function listenWithFallback(startPort, maxAttempts = 20) {
  let current = startPort;
  const tryListen = () => {
    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && current - startPort < maxAttempts) {
        console.log(`Port ${current} is busy — trying ${current + 1}...`);
        current += 1;
        tryListen();
        return;
      }
      console.error(`Failed to start Chroniq server on ${host}:${current}:`, err);
      process.exit(1);
    });
    server.listen(current, host, () => {
      console.log(`Chroniq is running at http://127.0.0.1:${current}/`);
      console.log('Press Ctrl+C to stop.');
    });
  };
  tryListen();
}

listenWithFallback(port);

function shutdown() {
  server.closeAllConnections?.();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
