export const SAMPLE_WORD_STATS_PLUGIN_ID = 'sample.word-stats';

/**
 * Sample pure-JS plugin computing word, line, and character counts safely inside QuickJS-WASM.
 */
export const SAMPLE_WORD_STATS_PLUGIN_CODE = `
const text = typeof __INPUT__.text === 'string' ? __INPUT__.text : '';
const trimmed = text.trim();
const words = trimmed.length === 0 ? 0 : trimmed.split(/\\s+/).length;
const lines = text.length === 0 ? 0 : text.split(/\\r?\\n/).length;
export default {
  words,
  lines,
  characters: text.length,
  hasFetch: typeof fetch !== 'undefined',
  hasWindow: typeof window !== 'undefined',
  hasLocalStorage: typeof localStorage !== 'undefined',
  hasIndexedDB: typeof indexedDB !== 'undefined'
};
`;
