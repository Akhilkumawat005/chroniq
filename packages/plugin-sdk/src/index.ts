import variant from '@jitl/quickjs-ng-wasmfile-release-sync';
import { loadQuickJs } from '@sebastianwessel/quickjs';

export const PLUGIN_MAX_CRASHES = 3;
export const PLUGIN_CRASH_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_PLUGIN_TIMEOUT_MS = 1_500;
export const DEFAULT_PLUGIN_MEMORY_LIMIT_BYTES = 16 * 1024 * 1024; // 16 MiB

export interface PluginExecutionResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly error?: string | undefined;
  readonly circuitOpen: boolean;
}

/**
 * Crash-cap circuit breaker: opens after 3 crashes within 5 minutes.
 */
export class PluginCircuitBreaker {
  private readonly timestamps = new Map<string, number[]>();
  private readonly maxCrashes: number;
  private readonly windowMs: number;

  constructor(maxCrashes = PLUGIN_MAX_CRASHES, windowMs = PLUGIN_CRASH_WINDOW_MS) {
    this.maxCrashes = maxCrashes;
    this.windowMs = windowMs;
  }

  private prune(pluginId: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const recent = (this.timestamps.get(pluginId) ?? []).filter((t) => t > cutoff);
    this.timestamps.set(pluginId, recent);
    return recent;
  }

  recordCrash(pluginId: string, now = Date.now()): boolean {
    const recent = this.prune(pluginId, now);
    recent.push(now);
    return recent.length >= this.maxCrashes;
  }

  isOpen(pluginId: string, now = Date.now()): boolean {
    return this.prune(pluginId, now).length >= this.maxCrashes;
  }

  reset(pluginId: string): void {
    this.timestamps.delete(pluginId);
  }
}

/**
 * Enforces strict iframe sandbox attributes for untrusted plugin UIs.
 * NEVER allows combining allow-scripts with allow-same-origin.
 */
export function buildPluginIframeSandbox(requestedTokens: readonly string[] = ['allow-scripts']): string {
  const ALLOWED = new Set(['allow-scripts']);
  for (const raw of requestedTokens) {
    const token = raw.trim().toLowerCase();
    if (token.length === 0) continue;
    if (token === 'allow-same-origin') {
      throw new Error(
        'Security violation: plugin iframe MUST NEVER combine allow-scripts with allow-same-origin.'
      );
    }
    if (!ALLOWED.has(token)) {
      throw new Error(`Security violation: disallowed plugin iframe sandbox token "${token}".`);
    }
  }
  return 'allow-scripts';
}

let cachedRunnerPromise: ReturnType<typeof loadQuickJs> | null = null;

async function getQuickJsRunner() {
  cachedRunnerPromise ??= loadQuickJs(variant);
  return cachedRunnerPromise;
}

export interface RunPluginOptions {
  readonly pluginId: string;
  readonly code: string;
  readonly inputPayload: Record<string, unknown>;
  readonly breaker?: PluginCircuitBreaker | undefined;
  readonly timeoutMs?: number | undefined;
  readonly memoryLimitBytes?: number | undefined;
}

/**
 * Runs untrusted plugin JavaScript inside a real QuickJS-WASM sandbox with:
 * - allowFetch: false (no network)
 * - allowFs: false (no filesystem)
 * - explicit executionTimeout & memoryLimit
 * - 3-crash / 5-minute circuit breaker
 */
export async function runSandboxedPlugin(options: RunPluginOptions): Promise<PluginExecutionResult> {
  const breaker = options.breaker;
  if (breaker?.isOpen(options.pluginId)) {
    return {
      ok: false,
      error: `Plugin "${options.pluginId}" circuit breaker is OPEN (max ${PLUGIN_MAX_CRASHES} crashes in 5 min).`,
      circuitOpen: true
    };
  }

  try {
    const { runSandboxed } = await getQuickJsRunner();
    const res = await runSandboxed(
      async ({ evalCode }) => {
        // Wrap untrusted plugin code so host injects only pure JSON input (zero DOM/storage/network handles).
        const inputJson = JSON.stringify(options.inputPayload);
        const wrapped = `
          try { Object.defineProperty(globalThis, 'fetch', { value: undefined, writable: false, configurable: false }); } catch { globalThis.fetch = undefined; }
          const __INPUT__ = ${inputJson};
          ${options.code}
        `;
        return evalCode(wrapped);
      },
      {
        allowFetch: false,
        allowFs: false,
        fetchAdapter: () => Promise.reject(new Error('Network disabled in plugin sandbox')),
        executionTimeout: options.timeoutMs ?? DEFAULT_PLUGIN_TIMEOUT_MS,
        memoryLimit: options.memoryLimitBytes ?? DEFAULT_PLUGIN_MEMORY_LIMIT_BYTES,
        maxStackSize: 512 * 1024
      }
    );

    if (!res.ok) {
      const opened = breaker?.recordCrash(options.pluginId) ?? false;
      const errMsg =
        typeof res.error === 'object' && res.error !== null && 'message' in res.error
          ? String((res.error as { message?: unknown }).message)
          : String(res.error);
      return {
        ok: false,
        error: errMsg,
        circuitOpen: opened
      };
    }

    return {
      ok: true,
      data: res.data,
      circuitOpen: false
    };
  } catch (err) {
    const opened = breaker?.recordCrash(options.pluginId) ?? false;
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      circuitOpen: opened
    };
  }
}

export * from './sample-plugin.ts';
