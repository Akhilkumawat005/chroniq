import { AlertTriangle, CheckCircle2, Play, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import type { IsolationProbeResult } from '../lib/isolate-bridge.ts';
import { useDialogA11y } from '../lib/useDialogA11y.ts';

interface VerifyIsolationDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly result: IsolationProbeResult | null;
  readonly onRunProbe: () => Promise<void>;
}

export function VerifyIsolationDrawer({
  open,
  onClose,
  result,
  onRunProbe
}: VerifyIsolationDrawerProps) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useDialogA11y(open, onClose);

  if (!open) return null;

  const handleRun = async (): Promise<void> => {
    setRunning(true);
    setError(null);
    try {
      await onRunProbe();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="wb-backdrop fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div ref={dialogRef} className="flex h-full w-full max-w-lg">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Verify privacy drawer"
        className="wb-surface flex h-full w-full flex-col gap-4 overflow-y-auto border-y-0 border-ie-0 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wb-border flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <h2 className="text-base font-semibold">Verify Privacy</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close isolation drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg cq-btn-ghost"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="wb-text-muted text-sm leading-relaxed">
          Chroniq processes every file right inside your browser tab. Run this quick check to confirm your browser blocks outbound network requests from the file processor — proving your files stay on this device.
        </p>

        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          data-testid="run-isolation-probe"
          className="wb-accent inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium disabled:opacity-60"
        >
          <Play className="h-4 w-4" />
          <span>{running ? 'Checking…' : 'Run Privacy Test'}</span>
        </button>

        {error !== null && (
          <div className="wb-danger-soft rounded-xl p-3 text-xs">{error}</div>
        )}

        {result !== null && (
          <div
            data-testid="isolation-probe-result"
            className={`rounded-xl border p-4 text-xs ${
              result.blocked ? 'wb-local-pill' : 'wb-danger-soft border-red-500/40'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              {result.cspViolationCaptured ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>
                {result.cspViolationCaptured
                  ? 'Passed — your files cannot leave this browser'
                  : 'Check failed — CSP did not block the test request'}
              </span>
            </div>
            <p className="mt-1.5 opacity-90">
              {result.cspViolationCaptured
                ? 'Your browser security policy blocked the simulated upload attempt immediately.'
                : 'See technical details below.'}
            </p>

            <details className="mt-3 rounded-lg bg-black/10 p-2.5">
              <summary className="cursor-pointer text-[11px] font-medium">
                Show technical details
              </summary>
              <dl className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                <dt className="opacity-70">Policy</dt>
                <dd>{result.violatedDirective}</dd>
                <dt className="opacity-70">Test URL</dt>
                <dd className="truncate">{result.blockedUri}</dd>
                <dt className="opacity-70">Browser block event</dt>
                <dd>{String(result.cspViolationCaptured)}</dd>
                <dt className="opacity-70">Status</dt>
                <dd className="truncate">{result.errorMessage}</dd>
              </dl>
            </details>
          </div>
        )}

        <details className="wb-surface-muted rounded-xl p-3 text-xs">
          <summary className="cursor-pointer font-medium">How does this work?</summary>
          <div className="mt-2 space-y-2 leading-relaxed wb-text-muted">
            <p>
              <strong>App Shell (Zone A):</strong> Uses <code>connect-src &apos;self&apos;</code> so optional downloads can only come from this site when you click download.
            </p>
            <p>
              <strong>File Processor (Zone B):</strong> Runs inside an isolated context with <code>connect-src &apos;none&apos;</code>, where the browser forbids outbound network requests.
            </p>
          </div>
        </details>

        <div className="wb-surface-muted mt-auto rounded-xl p-3 text-xs">
          <h3 className="mb-1.5 text-sm font-semibold">Try it offline yourself</h3>
          <ol className="list-decimal space-y-1 pl-4 leading-relaxed wb-text-muted">
            <li>Turn on Airplane Mode or disconnect Wi-Fi.</li>
            <li>Open any tool and drop a file to process it.</li>
            <li>Everything still works with zero internet connection.</li>
          </ol>
        </div>
      </aside>
      </div>
    </div>
  );
}
