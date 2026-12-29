import { describe, expect, it } from 'vitest';
import {
  PluginCircuitBreaker,
  SAMPLE_WORD_STATS_PLUGIN_CODE,
  SAMPLE_WORD_STATS_PLUGIN_ID,
  buildPluginIframeSandbox,
  runSandboxedPlugin
} from '@workbench/plugin-sdk';
import { assertOfflineAllowed, createWorkbenchMcpServer, isOfflineEnforced } from '@workbench/mcp-cli';
import {
  buildScannableOpticalQr,
  decodeOpticalQrFrames,
  encodeOpticalQrFrames
} from '../../apps/web/src/lib/optical-qr.ts';
import { writeBackWithConfirmation } from '../../apps/web/src/lib/launch-queue.ts';

describe('Sandboxed Plugin SDK (QuickJS-WASM)', () => {
  it('runs the sample plugin with zero access to fetch, window, localStorage, or indexedDB', async () => {
    const res = await runSandboxedPlugin({
      pluginId: SAMPLE_WORD_STATS_PLUGIN_ID,
      code: SAMPLE_WORD_STATS_PLUGIN_CODE,
      inputPayload: { text: 'hello local workbench\nzero uploads' }
    });
    expect(res.ok).toBe(true);
    expect(res.data).toEqual({
      words: 5,
      lines: 2,
      characters: 34,
      hasFetch: false,
      hasWindow: false,
      hasLocalStorage: false,
      hasIndexedDB: false
    });
  });

  it('blocks plugin escape attempts (fetch / window.parent / timeout) and trips 3-crash circuit breaker', async () => {
    const breaker = new PluginCircuitBreaker(3, 5 * 60 * 1000);
    const badFetch = await runSandboxedPlugin({
      pluginId: 'evil.escape',
      code: 'export default await fetch("http://127.0.0.1:9999");',
      inputPayload: {},
      breaker
    });
    expect(badFetch.ok).toBe(false);
    expect(badFetch.circuitOpen).toBe(false);

    const badParent = await runSandboxedPlugin({
      pluginId: 'evil.escape',
      code: 'export default window.parent.location.href;',
      inputPayload: {},
      breaker
    });
    expect(badParent.ok).toBe(false);
    expect(badParent.circuitOpen).toBe(false);

    const timeout = await runSandboxedPlugin({
      pluginId: 'evil.escape',
      code: 'while (true) {}',
      inputPayload: {},
      timeoutMs: 80,
      breaker
    });
    expect(timeout.ok).toBe(false);
    expect(timeout.circuitOpen).toBe(true);

    // 4th call must be rejected immediately because circuit breaker is OPEN.
    const blocked = await runSandboxedPlugin({
      pluginId: 'evil.escape',
      code: 'export default 123;',
      inputPayload: {},
      breaker
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.circuitOpen).toBe(true);
  });

  it('forbids combining allow-scripts with allow-same-origin in iframe sandbox attributes', () => {
    expect(buildPluginIframeSandbox(['allow-scripts'])).toBe('allow-scripts');
    expect(() => buildPluginIframeSandbox(['allow-scripts', 'allow-same-origin'])).toThrow(
      /Security violation/
    );
  });
});

describe('Optical Air-Gap QR Transfer & PWA Overwrite Confirmation', () => {
  it('round-trips multi-frame WBQ1 optical payloads and rejects tampered frames', async () => {
    const payload = new TextEncoder().encode('Air-gapped secret handoff payload '.repeat(6));
    const frames = await encodeOpticalQrFrames(payload, 48);
    expect(frames.length).toBeGreaterThan(2);
    const qr = buildScannableOpticalQr(frames[0]!.encoded);
    expect(qr.version).toBeGreaterThanOrEqual(1);
    expect(qr.modules.length).toBe(qr.size * qr.size);
    // Top-left finder pattern corner must be dark (real ISO/IEC 18004 QR code).
    expect(qr.modules[0]).toBe(true);
    const decoded = await decodeOpticalQrFrames(frames.map((f) => f.encoded));
    expect(new TextDecoder().decode(decoded)).toBe(new TextDecoder().decode(payload));

    const tampered = frames.map((f, idx) =>
      idx === 0 ? f.encoded.replace(/0/g, 'A').slice(0, -1) + 'Z' : f.encoded
    );
    await expect(decodeOpticalQrFrames(tampered)).rejects.toThrow();
  });

  it('requires explicit user confirmation before overwriting a launched source handle', async () => {
    let wrote = false;
    const handle = {
      name: 'contract.pdf',
      getFile: async () => new File([], 'contract.pdf'),
      createWritable: async () => ({
        write: async () => {
          wrote = true;
        },
        close: async () => {}
      })
    };
    const denied = await writeBackWithConfirmation(handle, new Uint8Array([1, 2, 3]), 'application/pdf', () => false);
    expect(denied).toBe(false);
    expect(wrote).toBe(false);

    const allowed = await writeBackWithConfirmation(handle, new Uint8Array([1, 2, 3]), 'application/pdf', () => true);
    expect(allowed).toBe(true);
    expect(wrote).toBe(true);
  });
});

describe('Local MCP CLI Server (OFFLINE=true)', () => {
  it('defaults to fail-closed OFFLINE=true and rejects remote URLs', () => {
    expect(isOfflineEnforced({})).toBe(true);
    expect(isOfflineEnforced({ OFFLINE: 'true' })).toBe(true);
    expect(() => assertOfflineAllowed('https://example.invalid/data', { OFFLINE: 'true' })).toThrow(
      /OFFLINE=true fail-closed/
    );
    const server = createWorkbenchMcpServer({ OFFLINE: 'true' });
    expect(server).toBeDefined();
  });
});
