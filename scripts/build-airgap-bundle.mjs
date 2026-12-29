import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDist = path.join(rootDir, 'apps', 'web', 'dist');
const outDir = path.join(rootDir, 'dist-airgap');

if (!fs.existsSync(srcDist)) {
  throw new Error('Build apps/web first (npm run build) before bundling air-gap release.');
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(srcDist, outDir, { recursive: true });

// Bundle audited license matrix for offline compliance inspection.
fs.copyFileSync(path.join(rootDir, 'docs', 'LICENSES.md'), path.join(outDir, 'THIRD_PARTY_NOTICES.md'));

// Strip source maps if any ever appear in production output.
function stripMaps(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) stripMaps(full);
    else if (entry.name.endsWith('.map')) fs.unlinkSync(full);
  }
}
stripMaps(outDir);

console.log(`[build-airgap] Prepared stripped air-gap static bundle at dist-airgap/ (includes self-hosted WASM packs, sri-manifest.json, and THIRD_PARTY_NOTICES.md).`);
