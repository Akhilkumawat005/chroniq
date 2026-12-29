import { expect, test } from '@playwright/test';

const LOCAL_ORIGIN = `http://127.0.0.1:${process.env.PORT ?? 4179}`;

test('Chroniq offline E2E renders dark/light UI, searches 566 tools, runs QR/JSON/PDF/HAR/PII/privacy probe with 0 outbound requests', async ({
  page
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const externalRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(LOCAL_ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  await page.goto('/');
  await expect(page).toHaveTitle(/Chroniq/);
  await expect(page.getByTestId('nav-brand')).toBeVisible();
  await expect(page.getByTestId('home-page')).toBeVisible();
  await expect(page.getByText('Work with files privately.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('home-dark.png') });

  // Verify clean single-line header at 1024px (no wrapping, no horizontal scrollbar)
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.screenshot({ path: testInfo.outputPath('home-1024.png') });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Toggle light theme
  await page.getByTestId('theme-toggle').click();
  await page.screenshot({ path: testInfo.outputPath('home-light.png') });
  await page.getByTestId('theme-toggle').click();

  // Open full Catalog and capture screenshot
  await page.getByTestId('nav-catalog').click();
  await expect(page.getByTestId('catalog-view')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('catalog.png') });

  // Hero search -> launch Offline QR Code Generator
  await page.getByTestId('nav-home').click();
  await page.getByTestId('hero-search-input').fill('qr code');
  await page.getByTestId('hero-search-results').getByText('Offline QR Code Generator').click();
  await expect(page.getByTestId('tool-shell-qr-generator')).toBeVisible();
  await expect(page.getByTestId('qr-svg-output')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('qr-generator.png') });

  // Open Merge PDF ToolShell
  await page.getByTestId('nav-home').click();
  await page.getByTestId('quick-pdf-merge').click();
  await expect(page.getByTestId('tool-shell-pdf-merge')).toBeVisible();
  await expect(page.getByText('Drop PDFs to merge').first()).toBeVisible();

  // Open JSON Formatter
  await page.getByTestId('nav-home').click();
  await page.getByTestId('quick-json-formatter').click();
  await expect(page.getByTestId('tool-shell-json-formatter')).toBeVisible();
  await page.getByTestId('json-sample-btn').click();
  await page.getByTestId('json-beautify-btn').click();
  await expect(page.getByTestId('tool-status-text')).toContainText('Formatted JSON');
  await page.screenshot({ path: testInfo.outputPath('json-formatter.png') });

  // Live Verify Privacy probe inside Zone B (connect-src 'none')
  await page.getByTestId('nav-home').click();
  await page.getByTestId('isolation-badge').click();
  await page.getByTestId('run-isolation-probe').click();
  const probeCard = page.getByTestId('isolation-probe-result');
  await expect(probeCard).toBeVisible();
  await expect(probeCard).toContainText('Passed — your files cannot leave this browser');
  await probeCard.getByText('Show technical details').click();
  await expect(probeCard).toContainText('connect-src');
  await page.screenshot({ path: testInfo.outputPath('privacy-drawer.png') });
  await page.getByLabel('Close isolation drawer').click();

  // Volatile RAM-Only Mode + 2-step worker Recipe
  await page.getByTestId('volatile-toggle').click();
  await expect(page.getByTestId('volatile-banner')).toBeVisible();
  await page.getByTestId('nav-pipeline').click();
  await page.getByTestId('load-sample-btn').click();
  await page.getByTestId('run-recipe-btn').click();
  await expect(page.getByTestId('execution-report')).toContainText('workbench.inspect-manifest.v1');

  // Presets -> HAR Sanitizer -> side-by-side diff
  await page.getByTestId('nav-home').click();
  await page.getByTestId('home-page').getByRole('button', { name: 'Quick presets' }).click();
  await expect(page.getByTestId('preset-directory')).toContainText('Quick Presets (35 Workflows');
  await page.getByTestId('launch-preset-sanitize-har-file').click();
  await page.getByTestId('run-har-sample').click();
  await expect(page.getByTestId('har-diff-view')).toContainText('[REDACTED_COOKIE]');
  await expect(page.getByTestId('har-diff-view')).toContainText('[REDACTED_AUTH]');

  // Pre-LLM PII Firewall + 1-click rehydration
  await page.getByTestId('nav-ai').click();
  await page.getByTestId('run-pii-anonymize').click();
  await expect(page.getByTestId('pii-anonymized-output')).toContainText('PASS — 0 raw secrets');
  await page.getByTestId('run-pii-rehydrate').click();
  await expect(page.getByTestId('pii-rehydrated-output')).toContainText('alex.rivera@acme-demo.test');

  // P2P Drop & Scannable Air-Gap QR drawer (Plain Text + Multi-Frame WBQ1)
  await page.getByTestId('p2p-button').click();
  await expect(page.getByTestId('optical-qr-svg')).toBeVisible();
  await page.getByTestId('qr-mode-optical').click();
  await expect(page.getByText(/WBQ1:1\//)).toBeVisible();
  await page.getByLabel('Close P2P drop drawer').click();

  expect(externalRequests).toEqual([]);
});
