export interface HarSanitizeOptions {
  readonly stripCookies?: boolean | undefined;
  readonly stripAuthHeaders?: boolean | undefined;
  readonly stripPostBodies?: boolean | undefined;
  readonly stripUrlCredentials?: boolean | undefined;
  readonly stripJwtAndApiKeys?: boolean | undefined;
  readonly customKeys?: readonly string[] | undefined;
}

export interface DiffLine {
  readonly lineNumber: number;
  readonly kind: 'same' | 'removed' | 'added' | 'changed';
  readonly before: string;
  readonly after: string;
}

export interface HarSanitizeResult {
  readonly sanitizedJson: string;
  readonly findingsCount: number;
  readonly countsByCategory: Readonly<Record<string, number>>;
  readonly diffLines: readonly DiffLine[];
  readonly diffTruncated: boolean;
}

const DEFAULT_SENSITIVE_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
  'x-access-token',
  'api-key'
]);

const COOKIE_HEADERS = new Set(['cookie', 'set-cookie']);

const SECRET_QUERY_PARAMS = new Set([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'api_key',
  'apikey',
  'key',
  'secret',
  'sig',
  'signature',
  'password',
  'passwd',
  'auth'
]);

const TOKEN_PATTERNS: readonly { readonly category: string; readonly regex: RegExp }[] = [
  { category: 'jwt', regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { category: 'api-key', regex: /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g }
];

function redactStringSecrets(
  input: string,
  bump: (category: string, count?: number) => void
): string {
  let text = input;
  for (const pat of TOKEN_PATTERNS) {
    text = text.replace(pat.regex, () => {
      bump(pat.category);
      return `[REDACTED_${pat.category.toUpperCase()}]`;
    });
  }
  return text;
}

interface NormalizedHarOptions {
  readonly stripCookies: boolean;
  readonly stripAuthHeaders: boolean;
  readonly stripPostBodies: boolean;
  readonly stripUrlCredentials: boolean;
  readonly stripJwtAndApiKeys: boolean;
  readonly customKeys: readonly string[];
}

function sanitizeUrl(
  rawUrl: string,
  opts: NormalizedHarOptions,
  bump: (category: string) => void
): string {
  try {
    const parsed = new URL(rawUrl);
    if (opts.stripUrlCredentials && (parsed.username !== '' || parsed.password !== '')) {
      parsed.username = 'REDACTED';
      parsed.password = 'REDACTED';
      bump('url-credentials');
    }
    const customLower = new Set(opts.customKeys.map((k) => k.toLowerCase()));
    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (SECRET_QUERY_PARAMS.has(lower) || customLower.has(lower)) {
        parsed.searchParams.set(key, '[REDACTED]');
        bump('query-secret');
      }
    }
    if (parsed.hash.length > 1) {
      const rawHash = parsed.hash.slice(1);
      if (rawHash.includes('=')) {
        const fragParams = new URLSearchParams(rawHash);
        let changed = false;
        for (const key of Array.from(fragParams.keys())) {
          const lower = key.toLowerCase();
          if (SECRET_QUERY_PARAMS.has(lower) || customLower.has(lower)) {
            fragParams.set(key, '[REDACTED]');
            bump('fragment-secret');
            changed = true;
          }
        }
        if (changed) parsed.hash = `#${fragParams.toString()}`;
      }
      if (opts.stripJwtAndApiKeys) {
        parsed.hash = `#${redactStringSecrets(parsed.hash.slice(1), bump)}`;
      }
    }
    return opts.stripJwtAndApiKeys ? redactStringSecrets(parsed.toString(), bump) : parsed.toString();
  } catch {
    return opts.stripJwtAndApiKeys ? redactStringSecrets(rawUrl, bump) : rawUrl;
  }
}

/**
 * Strips cookies, auth headers, JWTs, API keys, URL credentials, secret query params,
 * POST bodies, and custom keys from HAR captures, returning a line-level diff.
 */
export function sanitizeHar(rawHarJson: string, options: HarSanitizeOptions = {}): HarSanitizeResult {
  const opts: NormalizedHarOptions = {
    stripCookies: options.stripCookies ?? true,
    stripAuthHeaders: options.stripAuthHeaders ?? true,
    stripPostBodies: options.stripPostBodies ?? true,
    stripUrlCredentials: options.stripUrlCredentials ?? true,
    stripJwtAndApiKeys: options.stripJwtAndApiKeys ?? true,
    customKeys: options.customKeys ?? []
  };

  const parsed = JSON.parse(rawHarJson) as {
    log?: { entries?: Array<{ request?: Record<string, unknown>; response?: Record<string, unknown> }> };
  };
  const beforePretty = JSON.stringify(parsed, null, 2);
  const sanitized = JSON.parse(beforePretty) as typeof parsed;

  const counts: Record<string, number> = {};
  let totalFindings = 0;
  const bump = (cat: string, n = 1): void => {
    counts[cat] = (counts[cat] ?? 0) + n;
    totalFindings += n;
  };
  const customLower = new Set(opts.customKeys.map((k) => k.toLowerCase()));

  const scrubHeaders = (headers: unknown): void => {
    if (!Array.isArray(headers)) return;
    for (const h of headers as Array<{ name?: string; value?: string }>) {
      const nameLower = (h.name ?? '').toLowerCase();
      if (opts.stripCookies && COOKIE_HEADERS.has(nameLower)) {
        h.value = '[REDACTED_COOKIE]';
        bump('cookie-header');
      } else if (opts.stripAuthHeaders && DEFAULT_SENSITIVE_HEADERS.has(nameLower)) {
        h.value = '[REDACTED_AUTH]';
        bump('auth-header');
      } else if (customLower.has(nameLower)) {
        h.value = '[REDACTED_CUSTOM]';
        bump('custom-key');
      } else if (opts.stripJwtAndApiKeys && typeof h.value === 'string') {
        h.value = redactStringSecrets(h.value, bump);
      }
    }
  };

  const scrubCookies = (cookies: unknown): unknown => {
    if (!opts.stripCookies || !Array.isArray(cookies)) return cookies;
    if (cookies.length > 0) bump('cookie-entry', cookies.length);
    return cookies.map((c: Record<string, unknown>) => ({ ...c, value: '[REDACTED_COOKIE]' }));
  };

  const scrubQueryArray = (queryString: unknown): void => {
    if (!Array.isArray(queryString)) return;
    for (const q of queryString as Array<{ name?: string; value?: string }>) {
      const nameLower = (q.name ?? '').toLowerCase();
      if (SECRET_QUERY_PARAMS.has(nameLower) || customLower.has(nameLower)) {
        q.value = '[REDACTED]';
        bump('query-secret');
      } else if (opts.stripJwtAndApiKeys && typeof q.value === 'string') {
        q.value = redactStringSecrets(q.value, bump);
      }
    }
  };

  for (const entry of sanitized.log?.entries ?? []) {
    if (entry.request !== undefined) {
      if (typeof entry.request.url === 'string') {
        entry.request.url = sanitizeUrl(entry.request.url, opts, bump);
      }
      scrubQueryArray(entry.request.queryString);
      scrubHeaders(entry.request.headers);
      entry.request.cookies = scrubCookies(entry.request.cookies);
      if (opts.stripPostBodies && entry.request.postData !== undefined) {
        const pd = entry.request.postData as Record<string, unknown>;
        if (typeof pd.text === 'string' && pd.text.length > 0) {
          pd.text = '[REDACTED_POST_BODY]';
          bump('post-body');
        }
        if (Array.isArray(pd.params) && pd.params.length > 0) {
          pd.params = [];
          bump('post-body');
        }
      }
    }

    if (entry.response !== undefined) {
      if (typeof entry.response.redirectURL === 'string' && entry.response.redirectURL.length > 0) {
        entry.response.redirectURL = sanitizeUrl(entry.response.redirectURL, opts, bump);
      }
      scrubHeaders(entry.response.headers);
      entry.response.cookies = scrubCookies(entry.response.cookies);
      const content = entry.response.content as Record<string, unknown> | undefined;
      if (opts.stripJwtAndApiKeys && content !== undefined && typeof content.text === 'string') {
        content.text = redactStringSecrets(content.text, bump);
      }
    }
  }

  const sanitizedJson = JSON.stringify(sanitized, null, 2);
  const beforeLines = beforePretty.split('\n');
  const afterLines = sanitizedJson.split('\n');
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  const diffLines: DiffLine[] = [];

  for (let i = 0; i < Math.min(maxLen, 500); i += 1) {
    const b = beforeLines[i] ?? '';
    const a = afterLines[i] ?? '';
    const kind: DiffLine['kind'] =
      b === a ? 'same' : b === '' ? 'added' : a === '' ? 'removed' : 'changed';
    diffLines.push({
      lineNumber: i + 1,
      kind,
      before: b,
      after: a
    });
  }

  return {
    sanitizedJson,
    findingsCount: totalFindings,
    countsByCategory: counts,
    diffLines,
    diffTruncated: maxLen > 500
  };
}
