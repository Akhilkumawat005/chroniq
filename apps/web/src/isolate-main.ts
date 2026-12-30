import {
  WorkerRpcClient,
  type NodeResult,
  type ProgressEvent,
  type WorkerRequest
} from '@workbench/core';

interface IsolateProbeMessage {
  readonly kind: 'isolation-probe';
  readonly probeId: string;
}

interface IsolateRunMessage {
  readonly kind: 'worker-run';
  readonly workerKind: 'inspect' | 'transform' | 'forensics' | 'pdf-ooxml' | 'pii';
  readonly request: Extract<WorkerRequest, { type: 'run' }>;
}

interface IsolateDisposeMessage {
  readonly kind: 'worker-dispose';
}

type InboundMessage = IsolateProbeMessage | IsolateRunMessage | IsolateDisposeMessage;

const inspectClient = new WorkerRpcClient(
  new Worker(new URL('./workers/inspect.worker.ts', import.meta.url), { type: 'module' })
);
const transformClient = new WorkerRpcClient(
  new Worker(new URL('./workers/transform.worker.ts', import.meta.url), { type: 'module' })
);
let forensicsClient: WorkerRpcClient | null = null;
let pdfOoxmlClient: WorkerRpcClient | null = null;
let piiClient: WorkerRpcClient | null = null;

function getClient(kind: IsolateRunMessage['workerKind']): WorkerRpcClient {
  if (kind === 'inspect') return inspectClient;
  if (kind === 'transform') return transformClient;
  if (kind === 'forensics') {
    forensicsClient ??= new WorkerRpcClient(
      new Worker(new URL('./workers/forensics.worker.ts', import.meta.url), { type: 'module' })
    );
    return forensicsClient;
  }
  if (kind === 'pii') {
    piiClient ??= new WorkerRpcClient(
      new Worker(new URL('./workers/pii-firewall.worker.ts', import.meta.url), { type: 'module' })
    );
    return piiClient;
  }
  pdfOoxmlClient ??= new WorkerRpcClient(
    new Worker(new URL('./workers/pdf-ooxml.worker.ts', import.meta.url), { type: 'module' })
  );
  return pdfOoxmlClient;
}

function reply(targetOrigin: string, payload: unknown, transfer?: Transferable[]): void {
  if (transfer !== undefined && transfer.length > 0) {
    window.parent.postMessage(payload, targetOrigin, transfer);
  } else {
    window.parent.postMessage(payload, targetOrigin);
  }
}

window.addEventListener('message', (event: MessageEvent<InboundMessage>) => {
  if (event.origin !== window.location.origin || event.source !== window.parent) return;
  const data = event.data;
  if (data === null || typeof data !== 'object') return;

  if (data.kind === 'isolation-probe') {
    void (async () => {
      let violationDirective = '';
      let blockedUri = '';
      let fetchErrorMessage = '';

      const onViolation = (ev: SecurityPolicyViolationEvent): void => {
        violationDirective = ev.effectiveDirective || ev.violatedDirective;
        blockedUri = ev.blockedURI;
      };
      document.addEventListener('securitypolicyviolation', onViolation, { once: true });

      try {
        const res = await fetch('./__isolation_probe__', { cache: 'no-store' });
        fetchErrorMessage = `Unexpected HTTP response status ${res.status}`;
      } catch (err) {
        fetchErrorMessage = err instanceof Error ? err.message : String(err);
      }

      // Give the browser a microtask tick to deliver the SecurityPolicyViolationEvent.
      await new Promise((r) => setTimeout(r, 40));
      document.removeEventListener('securitypolicyviolation', onViolation);

      const cspBlocked = violationDirective.startsWith('connect-src');
      reply(window.location.origin, {
        kind: 'isolation-probe-result',
        probeId: data.probeId,
        blocked: cspBlocked,
        cspViolationCaptured: cspBlocked,
        violatedDirective: violationDirective || (fetchErrorMessage.startsWith('Unexpected HTTP') ? 'none (server reached!)' : 'network-rejected'),
        blockedUri: blockedUri || '/__isolation_probe__',
        errorMessage: fetchErrorMessage,
        timestamp: Date.now()
      });
    })();
    return;
  }

  if (data.kind === 'worker-dispose') {
    for (const c of [inspectClient, transformClient, forensicsClient, pdfOoxmlClient, piiClient]) {
      if (c !== null) void c.dispose();
    }
    return;
  }

  if (data.kind === 'worker-run') {
    const client = getClient(data.workerKind);
    const req = data.request;
    const transfer = req.input.buffer !== undefined ? [req.input.buffer] : undefined;

    void client
      .run({
        jobId: req.jobId,
        nodeId: req.nodeId,
        input: req.input,
        config: req.config,
        volatileRamOnly: req.volatileRamOnly,
        transfer,
        onProgress: (ev: ProgressEvent) => {
          reply(window.location.origin, {
            kind: 'worker-progress',
            jobId: req.jobId,
            event: ev
          });
        }
      })
      .then((result: NodeResult) => {
        const outTransfer = result.output.buffer !== undefined ? [result.output.buffer] : undefined;
        reply(
          window.location.origin,
          { kind: 'worker-result', jobId: req.jobId, result },
          outTransfer
        );
      })
      .catch((err: unknown) => {
        reply(window.location.origin, {
          kind: 'worker-error',
          jobId: req.jobId,
          message: err instanceof Error ? err.message : String(err)
        });
      });
  }
});

// Signal parent Zone A shell that Zone B is live and listening.
window.parent.postMessage({ kind: 'isolate-ready' }, window.location.origin);
