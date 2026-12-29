import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const specPath = path.join(rootDir, 'apps', 'web', 'specs', 'presets.json');
const outManifestPath = path.join(rootDir, 'apps', 'web', 'public', 'presets-manifest.json');

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
if (!Array.isArray(spec.presets) || spec.presets.length < 30) {
  throw new Error(`Expected >= 30 presets in specs/presets.json, found ${spec.presets?.length ?? 0}`);
}

const seen = new Set();
const validStudios = new Set(['compress', 'pdf-compliance', 'media-webcodecs', 'data-forensics', 'ai-tier2']);
for (const p of spec.presets) {
  if (!/^[a-z0-9-]+$/.test(p.slug)) {
    throw new Error(`Invalid preset slug: ${p.slug}`);
  }
  if (seen.has(p.slug)) {
    throw new Error(`Duplicate preset slug: ${p.slug}`);
  }
  seen.add(p.slug);
  if (!validStudios.has(p.studio)) {
    throw new Error(`Invalid studio "${p.studio}" on preset "${p.slug}"`);
  }
}

fs.mkdirSync(path.dirname(outManifestPath), { recursive: true });
fs.writeFileSync(
  outManifestPath,
  JSON.stringify(
    {
      schemaVersion: spec.schemaVersion,
      generatedCount: spec.presets.length,
      routes: spec.presets.map((p) => ({
        ...p,
        path: `/${p.slug}`
      }))
    },
    null,
    2
  )
);

console.log(`[generate-presets] Validated and emitted ${spec.presets.length} preset routes to apps/web/public/presets-manifest.json.`);
