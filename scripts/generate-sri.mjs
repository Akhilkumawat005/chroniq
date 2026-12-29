import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'apps', 'web', 'dist');
const outFile = path.join(distDir, 'sri-manifest.json');

function walk(dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, list);
    else if (full !== outFile) list.push(full);
  }
  return list;
}

if (!fs.existsSync(distDir)) {
  throw new Error('apps/web/dist does not exist. Build @workbench/web before generating SRI.');
}

const entries = {};
for (const file of walk(distDir).sort()) {
  const rel = path.relative(distDir, file).replace(/\\/g, '/');
  const buf = fs.readFileSync(file);
  const hash = crypto.createHash('sha384').update(buf).digest('base64');
  entries[rel] = {
    integrity: `sha384-${hash}`,
    sizeBytes: buf.byteLength
  };
}

fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      algorithm: 'sha384',
      generatedAt: new Date().toISOString(),
      assetCount: Object.keys(entries).length,
      assets: entries
    },
    null,
    2
  )
);

console.log(`[generate-sri] Wrote SHA-384 SRI manifest for ${Object.keys(entries).length} assets to apps/web/dist/sri-manifest.json.`);
