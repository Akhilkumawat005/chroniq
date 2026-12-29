import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  AiSessionManager,
  configureLocalOnlyTransformers,
  resolveAiExecutionProvider
} from '@workbench/engine-ai-shared';
import {
  anonymizeForLlm,
  generateVaultKey,
  isValidIbanMod97,
  isValidLuhn,
  openPiiVault,
  rehydrateFromLlm
} from '@workbench/engine-pii-firewall';
import { applyAlphaMask, runBen2BackgroundRemoval } from '@workbench/engine-bg-remove';
import {
  PADDLE_OCR_PACK_ID,
  TESSERACT_FALLBACK_PACK_ID,
  embedSearchableTextLayer,
  selectOcrBackend
} from '@workbench/engine-ocr';
import {
  formatSrt,
  formatWebVtt,
  parseSrt,
  prepareTranscriptionProvider,
  validateSubtitleTiming
} from '@workbench/engine-transcribe';

describe('Phase 3 AI Shared Runtime', () => {
  it('falls back cleanly from WebGPU to WASM CPU when requestAdapter() returns null', async () => {
    const noGpu = await resolveAiExecutionProvider({});
    expect(noGpu.provider).toBe('wasm');

    const nullAdapter = await resolveAiExecutionProvider({
      navigator: { gpu: { requestAdapter: async () => null } }
    });
    expect(nullAdapter.provider).toBe('wasm');
    expect(nullAdapter.webgpuApiPresent).toBe(true);
    expect(nullAdapter.webgpuAdapterAvailable).toBe(false);

    const okGpu = await resolveAiExecutionProvider({
      navigator: { gpu: { requestAdapter: async () => ({}) } }
    });
    expect(okGpu.provider).toBe('webgpu');
  });

  it('hard-locks Transformers.js env to local same-origin paths only', () => {
    const env = { allowRemoteModels: true, allowLocalModels: false, localModelPath: '' };
    configureLocalOnlyTransformers(env, '/packs/models');
    expect(env.allowRemoteModels).toBe(false);
    expect(env.allowLocalModels).toBe(true);
    expect(env.localModelPath).toBe('/packs/models/');
    expect(() => configureLocalOnlyTransformers(env, 'https://huggingface.co/models')).toThrow(
      /Remote model base paths are forbidden/
    );
  });

  it('invokes unload() and dispose() deterministically on session cleanup', async () => {
    let unloaded = false;
    let disposed = false;
    const manager = new AiSessionManager();
    manager.register({
      id: 'sess-1',
      provider: 'webgpu',
      unload: async () => {
        unloaded = true;
      },
      dispose: async () => {
        disposed = true;
      }
    });
    expect(manager.activeCount).toBe(1);
    await manager.disposeAll();
    expect(manager.activeCount).toBe(0);
    expect(manager.totalDisposedCount).toBe(1);
    expect(unloaded).toBe(true);
    expect(disposed).toBe(true);
  });
});

describe('Reversible Pre-LLM PII Firewall', () => {
  it('validates Luhn credit cards and ISO 13616 IBAN mod-97 accurately', () => {
    expect(isValidLuhn('4111 1111 1111 1111')).toBe(true);
    expect(isValidLuhn('4111 1111 1111 1112')).toBe(false);
    expect(isValidIbanMod97('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(isValidIbanMod97('GB82 WEST 1234 5698 7654 33')).toBe(false);
  });

  it('anonymizes hybrid regex + NER entities, passes leak check, seals AES-256-GCM vault, and rehydrates 1:1', async () => {
    const key = await generateVaultKey();
    const raw =
      'Alice Mercer at Acme Labs (alice@acme.test, 415-555-0199) used SSN 123-45-6789, card 4111 1111 1111 1111, IBAN GB82 WEST 1234 5698 7654 32, and key sk-demoSecretApiKey9876543210.';

    const res = await anonymizeForLlm(raw, key, {
      nerDetector: async () => [
        { type: 'PERSON', start: 0, end: 12, text: 'Alice Mercer' },
        { type: 'ORG', start: 16, end: 25, text: 'Acme Labs' }
      ]
    });

    expect(res.leakCheckPassed).toBe(true);
    expect(res.anonymizedText).toContain('[PERSON_1]');
    expect(res.anonymizedText).toContain('[ORG_1]');
    expect(res.anonymizedText).toContain('[SSN_1]');
    expect(res.anonymizedText).toContain('[CREDIT_CARD_1]');
    expect(res.anonymizedText).toContain('[IBAN_1]');
    expect(res.anonymizedText).toContain('[EMAIL_1]');
    expect(res.anonymizedText).toContain('[PHONE_1]');
    expect(res.anonymizedText).toContain('[API_KEY_1]');
    expect(res.anonymizedText).not.toContain('123-45-6789');
    expect(res.anonymizedText).not.toContain('sk-demoSecretApiKey9876543210');

    // Vault tamper check: wrong key must fail decryption.
    const wrongKey = await generateVaultKey();
    await expect(openPiiVault(res.vault, wrongKey)).rejects.toThrow();

    // 1-click rehydration restores exact originals.
    const reply = await rehydrateFromLlm(
      'Approved for [PERSON_1] at [ORG_1] ([EMAIL_1]).',
      res.vault,
      key
    );
    expect(reply.restoredCount).toBe(3);
    expect(reply.restoredText).toBe('Approved for Alice Mercer at Acme Labs (alice@acme.test).');
  });
});

describe('BEN2, Multi-Engine OCR & Moonshine Subtitles', () => {
  it('fails closed when Tier 2 AI packs are not installed (zero auto-download)', async () => {
    await expect(
      runBen2BackgroundRemoval(new Uint8Array(16) as unknown as Uint8ClampedArray, 2, 2, [], async () => {
        throw new Error('Should not initialize');
      })
    ).rejects.toThrow(/Offline Pack Manager/);

    await expect(selectOcrBackend([])).rejects.toThrow(/Offline Pack Manager/);
    await expect(prepareTranscriptionProvider([])).rejects.toThrow(/Offline Pack Manager/);
  });

  it('applies BEN2 alpha mask cleanly and disposes session after inference', async () => {
    let disposed = false;
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
    const out = await runBen2BackgroundRemoval(
      rgba,
      2,
      1,
      ['ai-ben2-bg-remove'],
      async (provider) => ({
        id: 'ben2-test',
        provider,
        predictAlphaMask: async () => new Uint8Array([0, 255]),
        dispose: async () => {
          disposed = true;
        }
      })
    );
    expect(disposed).toBe(true);
    expect(out.sessionDisposed).toBe(true);
    expect(out.rgba[3]).toBe(0);
    expect(out.rgba[7]).toBe(255);
    expect(applyAlphaMask(rgba, new Uint8Array([100, 200]), 0.5, false)[3]).toBe(0);
  });

  it('selects PaddleOCR or Tesseract Data-Saver fallback and embeds invisible searchable PDF text layer', async () => {
    const paddle = await selectOcrBackend([PADDLE_OCR_PACK_ID, TESSERACT_FALLBACK_PACK_ID], {
      preferEngine: 'auto',
      dataSaver: false
    });
    expect(paddle.engine).toBe('paddleocr-onnx');

    const tess = await selectOcrBackend([PADDLE_OCR_PACK_ID, TESSERACT_FALLBACK_PACK_ID], {
      preferEngine: 'auto',
      dataSaver: true
    });
    expect(tess.engine).toBe('tesseract-js');
    expect(tess.selfHostedBaseUrl).toBe('/packs/tessdata/');

    const blankPdf = await PDFDocument.create();
    blankPdf.addPage([612, 792]);
    const baseBytes = await blankPdf.save();
    const searchable = await embedSearchableTextLayer(baseBytes, [
      {
        pageIndex: 0,
        pageWidth: 612,
        pageHeight: 792,
        boxes: [{ text: 'Searchable OCR Layer', x: 50, y: 100, width: 200, height: 24, confidence: 99 }]
      }
    ]);
    expect(searchable.byteLength).toBeGreaterThan(0);
    expect((await PDFDocument.load(searchable)).getPageCount()).toBe(1);
  });

  it('round-trips SRT and emits valid WebVTT with overlap validation', () => {
    const cues = [
      { id: 1, startSec: 0, endSec: 2.5, text: 'Hello local AI.' },
      { id: 2, startSec: 3.0, endSec: 5.25, text: 'Zero cloud uploads.' }
    ];
    expect(validateSubtitleTiming(cues)).toEqual([]);
    const srt = formatSrt(cues);
    expect(srt).toContain('00:00:00,000 --> 00:00:02,500');
    expect(parseSrt(srt)).toEqual(cues);
    const vtt = formatWebVtt(cues);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:03.000 --> 00:00:05.250');
    expect(validateSubtitleTiming([cues[0]!, { id: 2, startSec: 2.0, endSec: 4.0, text: 'Overlap' }]).length).toBe(1);
  });
});
