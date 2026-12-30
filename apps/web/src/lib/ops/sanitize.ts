/**
 * Shared pure sanitization & escaping helpers for SVG markup, QR payloads, and XML attributes.
 */
export const SAFE_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'title', 'desc', 'rect', 'circle', 'ellipse', 'line',
  'polyline', 'polygon', 'path', 'text', 'tspan', 'lineargradient', 'radialgradient',
  'stop', 'clippath', 'mask', 'pattern', 'symbol', 'use'
]);

const SAFE_STYLE_PROPS = new Set([
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-opacity', 'fill-opacity', 'opacity',
  'font-family', 'font-size', 'font-weight', 'font-style',
  'text-anchor', 'dominant-baseline', 'display', 'visibility',
  'stop-color', 'stop-opacity'
]);

/**
 * Strict SVG inline-style sanitizer: blocks CSS escapes (`\`), resource functions
 * (`url`, `image-set`, `image`, `cross-fade`, `src`), `@` at-rules, and non-visual props.
 */
export function sanitizeSvgStyle(rawStyle: string): string {
  if (
    rawStyle.includes('\\') ||
    /(?:url|image-set|image|cross-fade|src|expression|var)\s*\(/i.test(rawStyle) ||
    /javascript:|@import|behavior\s*:|-moz-binding/i.test(rawStyle)
  ) {
    return '';
  }
  const kept: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) || val.length === 0) continue;
    kept.push(`${prop}: ${val}`);
  }
  return kept.join('; ');
}

/**
 * Strict DOMParser SVG sanitizer: keeps only allowlisted ELEMENT_NODEs and TEXT_NODEs
 * (drops scripts, foreignObject, PIs, CDATA, comments), removes on* handlers and external refs,
 * and sanitizes `style` declarations.
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  const doc = new DOMParser().parseFromString(rawSvg, 'image/svg+xml');
  if (doc.querySelector('parsererror') !== null) {
    throw new Error('Invalid SVG XML markup.');
  }
  const root = doc.documentElement;
  if (root.localName.toLowerCase() !== 'svg') {
    throw new Error('Root element must be <svg>.');
  }
  const scrubNode = (el: Element): void => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 1 /* ELEMENT_NODE */) {
        const ce = child as Element;
        if (!SAFE_SVG_TAGS.has(ce.localName.toLowerCase())) {
          ce.remove();
        } else {
          scrubNode(ce);
        }
      } else if (child.nodeType !== 3 /* TEXT_NODE */) {
        // Removes COMMENT_NODE (8), PROCESSING_INSTRUCTION_NODE (7), CDATA_SECTION_NODE (4), etc.
        child.remove();
      }
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const local = (attr.localName || name).toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'xml:base' || local === 'base') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'style') {
        const cleanStyle = sanitizeSvgStyle(val);
        if (cleanStyle.length > 0) el.setAttribute('style', cleanStyle);
        else el.removeAttribute(attr.name);
        continue;
      }
      if (local === 'href' || local === 'src') {
        if (!val.startsWith('#')) el.removeAttribute(attr.name);
        continue;
      }
      if (
        val.includes('\\') ||
        /(?:url\s*\(\s*['"]?(?!#)|image-set\s*\(|image\s*\(|cross-fade\s*\(|expression\s*\(|javascript:)/i.test(val)
      ) {
        el.removeAttribute(attr.name);
      }
    }
  };
  scrubNode(root);
  return new XMLSerializer().serializeToString(root).replace(/>\s+</g, '><').trim();
}

export function escapeWifiField(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/:/g, '\\:')
    .replace(/"/g, '\\"');
}

export function escapeVcardField(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

export function escapeVcardUrl(raw: string): string {
  return raw.replace(/[\r\n]+/g, '').trim();
}

export function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeHexColor(raw: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback;
}
