import { defineConfig } from '@playwright/test';

const port = Number(process.env.PORT ?? 4179);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
    launchOptions: {
      args: ['--no-proxy-server']
    }
  }
});
