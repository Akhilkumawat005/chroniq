import type { IsolationProbeResult } from '../lib/isolate-bridge.ts';
import { ChroniqLogo } from './ChroniqLogo.tsx';

interface ChroniqFooterProps {
  readonly toolCount: number;
  readonly volatileRamOnly: boolean;
  readonly isolationResult: IsolationProbeResult | null;
  readonly onOpenCapabilities: () => void;
  readonly onOpenPresets: () => void;
  readonly onOpenPacks: () => void;
  readonly onOpenP2p: () => void;
  readonly onOpenIsolation: () => void;
}

export function ChroniqFooter(props: ChroniqFooterProps) {
  const verified = props.isolationResult?.cspViolationCaptured === true;

  return (
    <footer className="cq-footer-rail mt-auto">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-xs cq-text-dim sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <ChroniqLogo compact />
          <span className="font-medium text-current">Chroniq</span>
          <span className="inline-flex items-center gap-1.5 text-[11px]">
            <span className="cq-ok-dot" />
            {verified ? 'Privacy verified' : 'Private & offline-ready'}
          </span>
          <span className="text-[11px]">{props.toolCount} tools</span>
          {props.volatileRamOnly && (
            <span className="text-[11px] font-medium">Private Mode on</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={props.onOpenPresets} className="inline-flex min-h-7 items-center px-1 hover:text-current">Quick presets</button>
          <button type="button" onClick={props.onOpenCapabilities} className="inline-flex min-h-7 items-center px-1 hover:text-current">Browser status</button>
          <button type="button" onClick={props.onOpenPacks} className="inline-flex min-h-7 items-center px-1 hover:text-current">Offline downloads</button>
          <button type="button" onClick={props.onOpenP2p} className="inline-flex min-h-7 items-center px-1 hover:text-current">Send to phone</button>
          <button type="button" onClick={props.onOpenIsolation} className="inline-flex min-h-7 items-center px-1 hover:text-current">Verify privacy</button>
        </div>
      </div>
    </footer>
  );
}
