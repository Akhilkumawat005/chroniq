import { describe, expect, it } from 'vitest';
import presetSpec from '../../apps/web/specs/presets.json';
import { CATEGORIES, TOOLS, TOOL_BY_SLUG, searchTools } from '../../apps/web/src/data/catalog-full.ts';
import { computeEmi, evaluateMathExpression, isPrime, toRoman } from '../../apps/web/src/lib/ops/calc-ops.ts';
import { flattenJson, jsonToTypeScript, jsonToYaml, simpleYamlToJson } from '../../apps/web/src/lib/ops/data-ops.ts';
import { chmodToSymbolic, computeSubnet, convertCurlToCode, explainCron } from '../../apps/web/src/lib/ops/dev-ops.ts';
import { contrastRatio } from '../../apps/web/src/lib/ops/design-ops.ts';
import { computeEan13CheckDigit, encodeCode39Bits, encodeEan13Bars, encodeQrMatrix } from '../../apps/web/src/lib/ops/qr-barcode.ts';
import { convertCase, extractTokens, stylizeText } from '../../apps/web/src/lib/ops/text-ops.ts';

describe('Chroniq full catalog & pure engines', () => {
  it('registers exact 575 unique tools across all 12 categories and valid preset statuses', () => {
    expect(TOOLS.length).toBe(575);
    const seen = new Set<string>();
    const catIds = new Set(CATEGORIES.map((c) => c.id));
    for (const tool of TOOLS) {
      expect(seen.has(tool.slug), `duplicate slug: ${tool.slug}`).toBe(false);
      seen.add(tool.slug);
      expect(catIds.has(tool.category)).toBe(true);
      expect(tool.name.toLowerCase()).not.toContain('jellykit');
      expect(tool.description.toLowerCase()).not.toContain('jellykit');
    }
    expect(TOOL_BY_SLUG['scrub-pdf-metadata']?.preset).toBe('scrub');
    expect(presetSpec.presets.length).toBe(35);
    for (const preset of presetSpec.presets) {
      expect(['ready', 'library-only', 'phase3']).toContain(preset.status);
    }
    expect(searchTools('pdf merge')[0]?.slug).toBe('pdf-merge');
  });

  it('evaluates scientific expressions safely without eval()', () => {
    expect(evaluateMathExpression('sqrt(144) + (2^5) * 3')).toBe(108);
    expect(() => evaluateMathExpression('alert(1)')).toThrow();
    expect(isPrime(97)).toBe(true);
    expect(toRoman(2026)).toBe('MMXXVI');
    expect(Math.round(computeEmi(100000, 12, 12).emi)).toBe(8885);
  });

  it('transforms text, data, YAML, TypeScript, and developer formats accurately', () => {
    expect(convertCase('Chroniq Studio Hub', 'snake')).toBe('chroniq_studio_hub');
    expect(convertCase('Chroniq Studio Hub', 'slug')).toBe('chroniq-studio-hub');
    expect(stylizeText('Hi', 'plain')).toBe('Hi');
    expect(extractTokens('a@b.test', 'emails')).toEqual(['a@b.test']);
    expect(flattenJson({ a: { b: [10] } })).toEqual({ 'a.b[0]': 10 });
    expect(jsonToTypeScript({ id: 1, name: 'x' }, 'Item')).toContain('export interface Item');
    expect(simpleYamlToJson(jsonToYaml({ name: 'chroniq', ok: true }))).toEqual({ name: 'chroniq', ok: true });
    expect(chmodToSymbolic('0755')).toBe('rwxr-xr-x');
    expect(computeSubnet('192.168.1.10', 24)?.network).toBe('192.168.1.0');
    expect(explainCron('*/15 * * * *')).toContain('every 15 minute');
    expect(convertCurlToCode("curl -X GET 'http://127.0.0.1/api'", 'fetch')).toContain('fetch(');
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  });

  it('encodes ISO/IEC 18004 QR codes and EAN-13 / Code39 barcodes offline', () => {
    const qr = encodeQrMatrix('CHRONIQ-OK');
    expect(qr.version).toBe(1);
    expect(qr.size).toBe(21);
    expect(qr.modules.length).toBe(441);
    // Top-left finder corners must be dark
    expect(qr.modules[0]).toBe(true);
    expect(qr.modules[6]).toBe(true);
    expect(qr.modules[2 * 21 + 2]).toBe(true);
    expect(computeEan13CheckDigit('590123412345')).toBe(7);
    expect(encodeEan13Bars('590123412345').bits.length).toBe(95);
    expect(encodeCode39Bits('CHQ').length).toBeGreaterThan(20);
  });
});
