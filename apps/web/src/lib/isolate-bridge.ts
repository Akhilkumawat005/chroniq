import type { ArtifactRef, NodeResult, ProgressEvent } from '@workbench/core';

export interface IsolationProbeResult {
  readonly blocked: boolean;
  readonly cspViolationCaptured: boolean;
  readonly violatedDirective: string;
  readonly blockedUri: string;
  readonly errorMessage: string;
  readonly timestamp: number;
}

interface IsolateInbound {
  readonly kind: string;
  readonly probeId?: string;
  readonly jobId?: string;
  readonly blocked?: boolean;
  readonly cspViolationCaptured?: boolean;
  readonly violatedDirective?: string;
  readonly blockedUri?: string;
  readonly errorMessage?: string;
  readonly timestamp?: number;
  readonly event?: ProgressEvent;
  readonly result?: NodeResult;
  readonly message?: string;
}

/**
 * Structured postMessage bridge to Zone B (/isolate.html), which enforces
 * connect-src 'none' for every compute worker and live isolation probe.
 */
export class IsolateBridge {
  private iframe: HTMLIFrameElement | null = null;
  private ready = false;
  private readyResolvers: (() => void)[] = [];
  private seq = 0;

  private readonly pendingProbes = new Map<
    string,
    { resolve: (r: IsolationProbeResult) => void; reject: (e: Error) => void }
  >();
  private readonly pendingJobs = new Map<
    string,
    {
      resolve: (r: NodeResult) => void;
      reject: (e: Error) => void;
      onProgress?: ((ev: ProgressEvent) => void) | undefined;
    }
  >();

  private readonly onMessage = (ev: MessageEvent<IsolateInbound>): void => {
    if (ev.origin !== window.location.origin || ev.source !== this.iframe?.contentWindow) return;
    const data = ev.data;
    if (data === null || typeof data !== 'object') return;

    if (data.kind === 'isolate-ready') {
      this.ready = true;
      const waiters = this.readyResolvers.splice(0, this.readyResolvers.length);
      for (const resolve of waiters) resolve();
      return;
    }

    if (data.kind === 'isolation-probe-result' && data.probeId !== undefined) {
      const waiter = this.pendingProbes.get(data.probeId);
      if (waiter !== undefined) {
        this.pendingProbes.delete(data.probeId);
        waiter.resolve({
          blocked: data.blocked === true,
          cspViolationCaptured: data.cspViolationCaptured === true,
          violatedDirective: data.violatedDirective ?? 'unknown',
          blockedUri: data.blockedUri ?? '/__isolation_probe__',
          errorMessage: data.errorMessage ?? '',
          timestamp: data.timestamp ?? Date.now()
        });
      }
      return;
    }

    if (data.jobId === undefined) return;
    const job = this.pendingJobs.get(data.jobId);
    if (job === undefined) return;

    if (data.kind === 'worker-progress' && data.event !== undefined) {
      job.onProgress?.(data.event);
    } else if (data.kind === 'worker-result' && data.result !== undefined) {
      this.pendingJobs.delete(data.jobId);
      job.resolve(data.result);
    } else if (data.kind === 'worker-error') {
      this.pendingJobs.delete(data.jobId);
      job.reject(new Error(data.message ?? 'Isolated worker failed'));
    }
  };

  attach(iframe: HTMLIFrameElement): void {
    if (this.iframe === iframe) return;
    this.detach();
    this.iframe = iframe;
    this.ready = false;
    window.addEventListener('message', this.onMessage);
  }

  detach(): void {
    window.removeEventListener('message', this.onMessage);
    this.iframe = null;
    this.ready = false;
  }

  private waitReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('Isolated processing zone did not report ready within 5s.'));
      }, 5000);
      this.readyResolvers.push(() => {
        window.clearTimeout(timer);
        resolve();
      });
    });
  }

  async runIsolationProbe(): Promise<IsolationProbeResult> {
    await this.waitReady();
    const target = this.iframe?.contentWindow;
    if (target === null || target === undefined) {
      throw new Error('Isolated processing frame is not mounted.');
    }
    const probeId = `probe-${++this.seq}`;
    return new Promise<IsolationProbeResult>((resolve, reject) => {
      this.pendingProbes.set(probeId, { resolve, reject });
      target.postMessage({ kind: 'isolation-probe', probeId }, window.location.origin);
    });
  }

  disposeAll(): void {
    const target = this.iframe?.contentWindow;
    if (target !== null && target !== undefined) {
      target.postMessage({ kind: 'worker-dispose' }, window.location.origin);
    }
  }

  async runWorker(
    workerKind: 'inspect' | 'transform' | 'forensics' | 'pdf-ooxml' | 'pii',
    nodeId: string,
    input: ArtifactRef,
    config: Record<string, unknown>,
    volatileRamOnly: boolean,
    jobId: string,
    onProgress?: (ev: ProgressEvent) => void
  ): Promise<NodeResult> {
    await this.waitReady();
    const target = this.iframe?.contentWindow;
    if (target === null || target === undefined) {
      throw new Error('Isolated processing frame is not mounted.');
    }

    // Clone buffer before transferring so caller retains stage snapshot bytes for inspection.
    const clonedBuffer = input.buffer !== undefined ? input.buffer.slice(0) : undefined;
    const transfer: Transferable[] = clonedBuffer !== undefined ? [clonedBuffer] : [];

    return new Promise<NodeResult>((resolve, reject) => {
      this.pendingJobs.set(jobId, { resolve, reject, onProgress });
      target.postMessage(
        {
          kind: 'worker-run',
          workerKind,
          request: {
            type: 'run',
            jobId,
            nodeId,
            input: {
              ...input,
              buffer: clonedBuffer,
              stream: undefined
            },
            config,
            volatileRamOnly
          }
        },
        window.location.origin,
        transfer
      );
    });
  }
}

export const isolateBridge = new IsolateBridge();
