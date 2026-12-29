import { Copy, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sha256Hex } from '@workbench/core';
import {
  decryptAes256GcmWithPassword,
  encryptAes256GcmWithPassword,
  inspectX509Certificate,
  type AesGcmEnvelope
} from '@workbench/engine-data-forensics';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { base32Decode } from '../../lib/ops/dev-ops.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

const WORDLIST = ['orbit', 'cipher', 'quartz', 'beacon', 'cobalt', 'vector', 'signal', 'atlas', 'prism', 'pulse', 'delta', 'helix', 'ember', 'frost', 'matrix', 'timber', 'chronos', 'ledger', 'vertex', 'zenith'];

function csprngInt(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] ?? 0) % max;
}

function arrayToPem(buf: ArrayBuffer, label: string): string {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
  const lines = b64.match(/.{1,64}/g)?.join('\n') ?? b64;
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

async function computeTotp(secretBase32: string, stepSec = 30): Promise<string> {
  const keyBytes = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / stepSec);
  const msg = new ArrayBuffer(8);
  const view = new DataView(msg);
  view.setUint32(4, counter, false);
  const rawKey = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(rawKey).set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey('raw', rawKey, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, msg));
  const offset = (hmac[19] ?? 0) & 0x0f;
  const bin =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

export default function SecurityCryptoWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [text, setText] = useState(p === 'x509' ? '' : 'Sensitive secret payload');
  const [password, setPassword] = useState('');
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // TOTP
  const [totpSecret, setTotpSecret] = useState('JBSWY3DPEHPK3PXP');
  const [totpCode, setTotpCode] = useState('------');
  const [totpRemain, setTotpRemain] = useState(30);

  // Key tester
  const [lastKey, setLastKey] = useState<{ key: string; code: string; repeat: boolean } | null>(null);

  useEffect(() => {
    if (p !== 'totp') return;
    const tick = (): void => {
      const rem = 30 - (Math.floor(Date.now() / 1000) % 30);
      setTotpRemain(rem);
      void computeTotp(totpSecret).then(setTotpCode).catch(() => setTotpCode('INVALID'));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [p, totpSecret]);

  useEffect(() => {
    if (p !== 'keyboard') return;
    const onKey = (e: KeyboardEvent): void => {
      setLastKey({ key: e.key, code: e.code, repeat: e.repeat });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  const generateRandom = (): void => {
    setError(null);
    switch (p) {
      case 'uuid':
        setOutput(Array.from({ length: 8 }, () => crypto.randomUUID()).join('\n'));
        break;
      case 'password': {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_+=';
        setOutput(Array.from({ length: 5 }, () => Array.from({ length: 20 }, () => chars[csprngInt(chars.length)]!).join('')).join('\n'));
        break;
      }
      case 'passphrase':
        setOutput(Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => WORDLIST[csprngInt(WORDLIST.length)]!).join('-')).join('\n'));
        break;
      case 'pin':
        setOutput(Array.from({ length: 8 }, () => String(csprngInt(1_000_000)).padStart(6, '0')).join('\n'));
        break;
      case 'nanoid': {
        const alpha = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-';
        setOutput(Array.from({ length: 8 }, () => Array.from({ length: 21 }, () => alpha[csprngInt(alpha.length)]!).join('')).join('\n'));
        break;
      }
      case 'rand-hex': {
        const b = new Uint8Array(32);
        crypto.getRandomValues(b);
        setOutput(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
        break;
      }
      case 'rand-color':
        setOutput(Array.from({ length: 6 }, () => `#${Array.from({ length: 3 }, () => csprngInt(256).toString(16).padStart(2, '0')).join('')}`).join('\n'));
        break;
      case 'rand-name': {
        const adj = ['Swift', 'Silent', 'Cobalt', 'Steady', 'Solar', 'Lucid'];
        const noun = ['Falcon', 'Node', 'Vector', 'Compass', 'Beacon', 'Harbor'];
        setOutput(Array.from({ length: 6 }, () => `${adj[csprngInt(adj.length)]}${noun[csprngInt(noun.length)]}-${csprngInt(999)}`).join('\n'));
        break;
      }
      case 'rand-num':
        setOutput(`CSPRNG Draw (1–1000): ${csprngInt(1000) + 1}`);
        break;
      case 'rand-pick': {
        const items = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        setOutput(items.length > 0 ? `Selected: ${items[csprngInt(items.length)]!}` : 'Add one option per line above.');
        break;
      }
      case 'dice':
        setOutput(`d6: ${csprngInt(6) + 1} · d20: ${csprngInt(20) + 1} · d100: ${csprngInt(100) + 1}`);
        break;
      default: {
        const b = new Uint8Array(32);
        crypto.getRandomValues(b);
        setOutput(btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
      }
    }
  };

  const runAes = async (mode: 'enc' | 'dec'): Promise<void> => {
    setBusy(true);
    setError(null);
    const pw = password;
    setPassword('');
    try {
      if (mode === 'enc') {
        const env = await encryptAes256GcmWithPassword(new TextEncoder().encode(text), pw, 'argon2id');
        setOutput(JSON.stringify(env, null, 2));
      } else {
        const plain = await decryptAes256GcmWithPassword(JSON.parse(text) as AesGcmEnvelope, pw);
        setOutput(new TextDecoder().decode(plain));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runKeypair = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const pair = await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
        true,
        ['encrypt', 'decrypt']
      );
      const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
      const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
      const fp = await sha256Hex(new Uint8Array(spki));
      setOutput(`SHA-256 Fingerprint: ${fp}\n\n${arrayToPem(spki, 'PUBLIC KEY')}\n\n${arrayToPem(pkcs8, 'PRIVATE KEY')}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFileCrypto = async (file: File): Promise<void> => {
    setError(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (p === 'file-hash') {
      const hex = await sha256Hex(bytes);
      setOutput(`File: ${file.name} (${bytes.byteLength} bytes)\nSHA-256: ${hex}`);
      return;
    }
    const pw = password;
    setPassword('');
    if (!pw) { setError('Enter password before encrypting/decrypting a file.'); return; }
    setBusy(true);
    try {
      if (file.name.endsWith('.chqenc')) {
        const env = JSON.parse(new TextDecoder().decode(bytes)) as AesGcmEnvelope;
        const plain = await decryptAes256GcmWithPassword(env, pw);
        const outName = file.name.slice(0, -'.chqenc'.length) || 'decrypted.bin';
        const copy = new Uint8Array(plain.byteLength);
        copy.set(plain);
        const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = outName; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        plain.fill(0);
        copy.fill(0);
        setOutput(`Decrypted ${file.name} → ${outName} (${plain.byteLength} bytes)`);
      } else {
        const env = await encryptAes256GcmWithPassword(bytes, pw, 'argon2id');
        const blob = new Blob([JSON.stringify(env)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = `${file.name}.chqenc`; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setOutput(`Encrypted ${file.name} → ${file.name}.chqenc (Argon2id + AES-256-GCM)`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText="Audited Web Crypto + @noble/hashes + @noble/ciphers (OWASP Argon2id)"
      headerActions={
        output && (
          <button type="button" onClick={() => void navigator.clipboard?.writeText(output)} className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium">
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        )
      }
    >
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {p === 'totp' ? (
          <div className="space-y-4">
            <input type="text" value={totpSecret} onChange={(e) => setTotpSecret(e.target.value)} className="cq-well w-full max-w-sm rounded-lg px-3 py-2 font-mono" aria-label="Base32 TOTP Secret" />
            <div className="cq-panel-elevated flex items-center justify-between rounded-xl p-6 max-w-sm">
              <span className="font-mono text-4xl font-bold tracking-widest cq-tabular">{totpCode}</span>
              <span className="cq-chip-brand rounded-full px-2.5 py-1 font-mono font-semibold">{totpRemain}s</span>
            </div>
          </div>
        ) : p === 'keyboard' ? (
          <div className="cq-panel-elevated rounded-xl p-8 text-center">
            <p className="cq-text-soft text-sm">Press any key on your keyboard to inspect the event locally.</p>
            {lastKey && (
              <div className="mt-4 font-mono text-2xl font-bold">
                {lastKey.key} <span className="cq-text-dim text-base">({lastKey.code})</span>
              </div>
            )}
          </div>
        ) : p === 'aes-text' || p === 'aes-file' ? (
          <div className="space-y-3">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Strong password (wiped immediately after submit)" className="cq-well w-full max-w-md rounded-lg px-3 py-2" />
            {p === 'aes-text' ? (
              <>
                <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} className="cq-well w-full rounded-xl p-3 font-mono" />
                <div className="flex gap-2">
                  <button type="button" disabled={busy || !password} onClick={() => void runAes('enc')} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold disabled:opacity-40"><Lock className="h-3.5 w-3.5" /> Encrypt (Argon2id)</button>
                  <button type="button" disabled={busy || !password} onClick={() => void runAes('dec')} className="cq-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold disabled:opacity-40"><ShieldCheck className="h-3.5 w-3.5" /> Decrypt</button>
                </div>
              </>
            ) : (
              <div>
                <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand rounded-lg px-4 py-2 font-semibold">Choose File to Encrypt / Decrypt (.chqenc)</button>
                <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileCrypto(f); }} />
              </div>
            )}
          </div>
        ) : p === 'file-hash' ? (
          <div>
            <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand rounded-lg px-4 py-2 font-semibold">Choose File to Compute SHA-256</button>
            <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileCrypto(f); }} />
          </div>
        ) : p === 'keypair' ? (
          <button type="button" disabled={busy} onClick={() => void runKeypair()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
            <KeyRound className="h-3.5 w-3.5" /> {busy ? 'Generating RSA-2048…' : 'Generate RSA-2048 Key Pair (Offline)'}
          </button>
        ) : p === 'x509' ? (
          <div className="space-y-2">
            <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste -----BEGIN CERTIFICATE----- PEM here" className="cq-well w-full rounded-xl p-3 font-mono" />
            <button type="button" onClick={() => {
              void inspectX509Certificate(new TextEncoder().encode(text))
                .then((res) => setOutput(JSON.stringify(res, null, 2)))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
            }} className="cq-btn-brand rounded-lg px-4 py-2 font-semibold">Inspect Certificate</button>
          </div>
        ) : (
          <div className="space-y-3">
            {p === 'rand-pick' && <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Option A\nOption B\nOption C" className="cq-well w-full rounded-xl p-3 font-mono" />}
            <button type="button" onClick={generateRandom} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
              <RefreshCw className="h-3.5 w-3.5" /> Generate with CSPRNG
            </button>
          </div>
        )}

        {error && <div role="alert" className="cq-danger-box rounded-xl p-3">{error}</div>}
        {output && <pre className="cq-panel-elevated overflow-auto whitespace-pre-wrap break-all rounded-xl p-4 font-mono text-xs">{output}</pre>}
      </div>
    </WorkspaceFrame>
  );
}
