import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
env.HTTP_PROXY = '';
env.HTTPS_PROXY = '';
env.http_proxy = '';
env.https_proxy = '';
env.NO_PROXY = '127.0.0.1,localhost';
env.no_proxy = '127.0.0.1,localhost';

const serverScript = path.join(rootDir, 'apps', 'web', 'scripts', 'preview-server.mjs');
const playwrightCli = path.join(rootDir, 'node_modules', '@playwright', 'test', 'cli.js');

async function pickPort() {
  if (env.PORT) return Number(env.PORT);
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const addr = probe.address();
      const chosen = typeof addr === 'object' && addr !== null ? addr.port : 4179;
      probe.close(() => resolve(chosen));
    });
  });
}

const port = await pickPort();
env.PORT = String(port);

async function waitForServer(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until preview server accepts connections.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not become ready at ${url} within ${timeoutMs}ms`);
}

const server = spawn(process.execPath, [serverScript], {
  cwd: rootDir,
  env,
  stdio: ['ignore', 'ignore', 'inherit']
});

let exitCode = 1;
try {
  await waitForServer(`http://127.0.0.1:${port}/`);
  const result = spawnSync(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
    cwd: rootDir,
    env,
    stdio: 'inherit'
  });
  exitCode = result.status ?? 1;
} finally {
  server.kill();
}

process.exit(exitCode);
