import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@workbench/core': path.resolve(rootDir, 'packages/core/src/index.ts'),
      '@workbench/engine-compress': path.resolve(rootDir, 'packages/engines/compress/src/index.ts'),
      '@workbench/engine-pdf-compliance': path.resolve(rootDir, 'packages/engines/pdf-compliance/src/index.ts'),
      '@workbench/engine-data-forensics': path.resolve(rootDir, 'packages/engines/data-forensics/src/index.ts'),
      '@workbench/engine-ai-shared': path.resolve(rootDir, 'packages/engines/ai-shared/src/index.ts'),
      '@workbench/engine-pii-firewall': path.resolve(rootDir, 'packages/engines/pii-firewall/src/index.ts'),
      '@workbench/engine-bg-remove': path.resolve(rootDir, 'packages/engines/bg-remove/src/index.ts'),
      '@workbench/engine-ocr': path.resolve(rootDir, 'packages/engines/ocr/src/index.ts'),
      '@workbench/engine-transcribe': path.resolve(rootDir, 'packages/engines/transcribe/src/index.ts'),
      '@workbench/plugin-sdk': path.resolve(rootDir, 'packages/plugin-sdk/src/index.ts'),
      '@workbench/mcp-cli': path.resolve(rootDir, 'packages/mcp-cli/src/server.ts')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    globals: false
  }
});
