import { WorkbenchError } from '../worker-rpc/protocol.ts';
import type { NodeRegistry } from './registry.ts';
import { nodeAcceptsMime } from './registry.ts';
import type {
  ArtifactRef,
  ProgressEvent,
  RecipeAST,
  RecipeExecutionReport,
  RuntimeCapabilities,
  StageSnapshot
} from './types.ts';

export interface ExecuteRecipeOptions {
  readonly recipe: RecipeAST;
  readonly input: ArtifactRef;
  readonly registry: NodeRegistry;
  readonly capabilities: RuntimeCapabilities;
  readonly volatileRamOnly: boolean;
  readonly signal?: AbortSignal | undefined;
  readonly jobId?: string | undefined;
  readonly onProgress?: ((event: ProgressEvent) => void) | undefined;
  readonly onStageComplete?: ((stage: StageSnapshot) => void) | undefined;
}

function makeJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `job-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

/**
 * Executes a validated RecipeAST sequentially across registered PipelineNodes,
 * preserving stage snapshots for inspection and ensuring volatile/abort safety.
 */
export async function executeRecipe(options: ExecuteRecipeOptions): Promise<RecipeExecutionReport> {
  const { recipe, input, registry, capabilities, volatileRamOnly } = options;
  const jobId = options.jobId ?? makeJobId();
  const signal = options.signal ?? new AbortController().signal;
  const startedAt = performance.now();

  if (volatileRamOnly && input.opfsPath !== undefined) {
    throw new WorkbenchError(
      'VOLATILE_WRITE_DENIED',
      'Refused to run disk-backed OPFS artifact while Volatile RAM-Only Mode is active.'
    );
  }

  let current: ArtifactRef = input;
  const stages: StageSnapshot[] = [];
  const usedNodes = new Set<{ dispose?: (() => Promise<void>) | undefined }>();

  try {
    for (let i = 0; i < recipe.steps.length; i += 1) {
      if (signal.aborted) {
        return {
          recipeTitle: recipe.title,
          jobId,
          volatileRamOnly,
          totalDurationMs: Math.round(performance.now() - startedAt),
          stages,
          finalOutput: current,
          aborted: true
        };
      }

      const step = recipe.steps[i];
      if (step === undefined) continue;

      const node = registry.get(step.nodeId);
      if (node === undefined) {
        throw new WorkbenchError('RECIPE_INVALID', `Unknown node "${step.nodeId}" at step ${i + 1}`);
      }

      if (!nodeAcceptsMime(node.accepts, current.mimeType)) {
        throw new WorkbenchError(
          'INCOMPATIBLE_MIME',
          `Node "${node.id}" does not accept "${current.mimeType}" from previous stage.`
        );
      }

      const compat = node.canProcess(current, capabilities);
      if (!compat.ok) {
        throw new WorkbenchError(
          'CAPABILITY_MISSING',
          compat.reason ?? `Node "${node.id}" cannot process current input.`
        );
      }

      const configResult = node.configSchema.safeParse(step.config);
      if (!configResult.success) {
        throw new WorkbenchError(
          'RECIPE_INVALID',
          `Invalid config for "${node.id}": ${configResult.error.message}`
        );
      }

      usedNodes.add(node);

      const stepStart = performance.now();
      const result = await node.execute(current, configResult.data, {
        jobId: `${jobId}:step-${i + 1}`,
        signal,
        volatileRamOnly,
        capabilities,
        onProgress: (event) => {
          const overallPercent = Math.min(
            100,
            Math.round(((i + event.percent / 100) / Math.max(1, recipe.steps.length)) * 100)
          );
          options.onProgress?.({
            ...event,
            jobId,
            percent: overallPercent,
            phase: `Step ${i + 1}/${recipe.steps.length}: ${node.label}`
          });
        }
      });

      if (volatileRamOnly && result.output.opfsPath !== undefined) {
        throw new WorkbenchError(
          'VOLATILE_WRITE_DENIED',
          `Node "${node.id}" returned an OPFS path while Volatile RAM-Only Mode is active.`
        );
      }

      const snapshot: StageSnapshot = {
        stepId: step.id,
        nodeId: node.id,
        nodeLabel: node.label,
        inputBytes: result.metrics.inputBytes,
        outputBytes: result.metrics.outputBytes,
        durationMs: result.metrics.durationMs || Math.round(performance.now() - stepStart),
        outputMimeType: result.output.mimeType,
        outputFilename: result.output.filename,
        metadata: result.output.metadata,
        warnings: result.warnings,
        guardTriggered: result.metrics.guardTriggered,
        artifact: result.output
      };

      stages.push(snapshot);
      options.onStageComplete?.(snapshot);
      current = result.output;
    }

    return {
      recipeTitle: recipe.title,
      jobId,
      volatileRamOnly,
      totalDurationMs: Math.round(performance.now() - startedAt),
      stages,
      finalOutput: current,
      aborted: signal.aborted
    };
  } finally {
    // Allow nodes that retain WASM/WebGPU sessions to dispose deterministically.
    for (const node of usedNodes) {
      if (typeof node.dispose === 'function') {
        await node.dispose().catch(() => {
          // Swallow cleanup faults so primary errors propagate cleanly.
        });
      }
    }
  }
}
