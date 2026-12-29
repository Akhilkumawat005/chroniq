import type { ArtifactRef, ErrorCode, NodeResult, ProgressEvent } from '../pipeline/types.ts';

export class WorkbenchError extends Error {
  readonly code: ErrorCode;
  readonly recoverable: boolean;

  constructor(code: ErrorCode, message: string, recoverable = false) {
    super(message);
    this.name = 'WorkbenchError';
    this.code = code;
    this.recoverable = recoverable;
  }
}

export type WorkerRequest =
  | {
      readonly type: 'init';
      readonly jobId: string;
      readonly nodeId: string;
      readonly volatileRamOnly: boolean;
      readonly packBaseUrl: string;
    }
  | {
      readonly type: 'run';
      readonly jobId: string;
      readonly nodeId: string;
      readonly input: ArtifactRef;
      readonly config: Record<string, unknown>;
      readonly volatileRamOnly: boolean;
    }
  | {
      readonly type: 'abort';
      readonly jobId: string;
      readonly reason: string;
    }
  | {
      readonly type: 'dispose';
      readonly jobId: string;
    };

export type WorkerResponse =
  | {
      readonly type: 'progress';
      readonly jobId: string;
      readonly event: ProgressEvent;
    }
  | {
      readonly type: 'result';
      readonly jobId: string;
      readonly result: NodeResult;
    }
  | {
      readonly type: 'error';
      readonly jobId: string;
      readonly code: ErrorCode;
      readonly message: string;
      readonly recoverable: boolean;
    }
  | {
      readonly type: 'disposed';
      readonly jobId: string;
    };

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerResponse>) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<WorkerResponse>) => void): void;
  terminate(): void;
}

export interface RunWorkerOptions {
  readonly jobId: string;
  readonly nodeId: string;
  readonly input: ArtifactRef;
  readonly config: Record<string, unknown>;
  readonly volatileRamOnly: boolean;
  readonly signal?: AbortSignal | undefined;
  readonly transfer?: Transferable[] | undefined;
  readonly onProgress?: ((event: ProgressEvent) => void) | undefined;
}

/**
 * Typed RPC client over a same-origin Dedicated Web Worker (zero blob: URLs).
 */
export class WorkerRpcClient {
  private readonly worker: WorkerLike;

  constructor(worker: WorkerLike) {
    this.worker = worker;
  }

  run(options: RunWorkerOptions): Promise<NodeResult> {
    const { jobId, signal } = options;
    if (signal?.aborted) {
      return Promise.reject(new WorkbenchError('ABORTED', 'Job aborted before launch', true));
    }

    return new Promise<NodeResult>((resolve, reject) => {
      const cleanup = (): void => {
        this.worker.removeEventListener('message', onMessage);
        signal?.removeEventListener('abort', onAbort);
      };

      const onAbort = (): void => {
        this.worker.postMessage({
          type: 'abort',
          jobId,
          reason: 'Caller aborted execution'
        } satisfies WorkerRequest);
        cleanup();
        reject(new WorkbenchError('ABORTED', 'Job cancelled by user', true));
      };

      const onMessage = (ev: MessageEvent<WorkerResponse>): void => {
        const msg = ev.data;
        if (msg.jobId !== jobId) return;
        if (msg.type === 'progress') {
          options.onProgress?.(msg.event);
        } else if (msg.type === 'result') {
          cleanup();
          resolve(msg.result);
        } else if (msg.type === 'error') {
          cleanup();
          reject(new WorkbenchError(msg.code, msg.message, msg.recoverable));
        }
      };

      this.worker.addEventListener('message', onMessage);
      signal?.addEventListener('abort', onAbort, { once: true });

      const request: WorkerRequest = {
        type: 'run',
        jobId,
        nodeId: options.nodeId,
        input: options.input,
        config: options.config,
        volatileRamOnly: options.volatileRamOnly
      };

      if (options.transfer !== undefined && options.transfer.length > 0) {
        this.worker.postMessage(request, options.transfer);
      } else {
        this.worker.postMessage(request);
      }
    });
  }

  dispose(jobId = 'global'): Promise<void> {
    return new Promise<void>((resolve) => {
      const onMessage = (ev: MessageEvent<WorkerResponse>): void => {
        if (ev.data.jobId === jobId && ev.data.type === 'disposed') {
          this.worker.removeEventListener('message', onMessage);
          resolve();
        }
      };
      this.worker.addEventListener('message', onMessage);
      this.worker.postMessage({ type: 'dispose', jobId } satisfies WorkerRequest);
    });
  }

  terminate(): void {
    this.worker.terminate();
  }
}
