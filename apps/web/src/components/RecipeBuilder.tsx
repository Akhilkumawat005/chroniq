import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Download,
  Play,
  Plus,
  Share2,
  Square,
  TerminalSquare,
  Trash2,
  Upload
} from 'lucide-react';
import type {
  ArtifactRef,
  NodeRegistry,
  RecipeAST,
  RecipeExecutionReport,
  StageSnapshot
} from '@workbench/core';
import { formatBytes } from '../lib/pack-manager.ts';

interface RecipeBuilderProps {
  readonly registry: NodeRegistry;
  readonly recipe: RecipeAST;
  readonly inputFile: ArtifactRef | null;
  readonly running: boolean;
  readonly progressPercent: number;
  readonly progressLabel: string;
  readonly report: RecipeExecutionReport | null;
  readonly error: string | null;
  readonly shareFeedback: string | null;
  readonly onPickFile: () => void;
  readonly onLoadSample: () => void;
  readonly onAddStep: (nodeId: string) => void;
  readonly onRemoveStep: (stepId: string) => void;
  readonly onMoveStep: (index: number, delta: -1 | 1) => void;
  readonly onUpdateStepConfig: (stepId: string, key: string, value: unknown) => void;
  readonly onRun: () => void;
  readonly onAbort: () => void;
  readonly onShareRecipe: () => void;
  readonly onOpenCli: () => void;
  readonly onChainOutput: (stage: StageSnapshot) => void;
  readonly onDownloadOutput: (artifact: ArtifactRef) => void;
}

export function RecipeBuilder(props: RecipeBuilderProps) {
  const nodes = props.registry.list();

  return (
    <div className="space-y-4">
      <section className="wb-surface rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {props.recipe.title}
            </h1>
            <p className="wb-text-muted mt-1 text-sm">
              Zero-upload composable pipeline. Every step executes in a same-origin Dedicated Web Worker inside Zone B (<code>connect-src 'none'</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={props.onShareRecipe}
              className="wb-surface-muted inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{props.shareFeedback ?? 'Share #recipe='}</span>
            </button>
            <button
              type="button"
              onClick={props.onOpenCli}
              className="wb-surface-muted inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <TerminalSquare className="h-3.5 w-3.5" />
              <span>Web-CLI</span>
            </button>
          </div>
        </div>

        <div className="wb-surface-muted mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-dashed p-3.5">
          {props.inputFile === null ? (
            <>
              <div className="text-sm">
                <span className="font-medium">No input loaded.</span>{' '}
                <span className="wb-text-muted">Drop a file anywhere, press Ctrl+V to paste, or try a synthetic sample.</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={props.onLoadSample}
                  data-testid="load-sample-btn"
                  className="wb-surface inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                >
                  Load Sample PNG
                </button>
                <button
                  type="button"
                  onClick={props.onPickFile}
                  className="wb-accent inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Choose File</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0 text-xs">
                <div className="truncate text-sm font-semibold" data-testid="loaded-filename">
                  {props.inputFile.filename}
                </div>
                <div className="wb-text-muted mt-0.5 font-mono">
                  {props.inputFile.mimeType} · {formatBytes(props.inputFile.byteLength)} ·{' '}
                  {props.inputFile.volatile ? 'RAM-Only (Volatile)' : 'OPFS/Memory Ready'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={props.onPickFile}
                  className="wb-surface h-9 rounded-lg px-3 text-xs font-medium"
                >
                  Replace
                </button>
                {props.running ? (
                  <button
                    type="button"
                    onClick={props.onAbort}
                    className="wb-danger-soft inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Abort</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={props.onRun}
                    data-testid="run-recipe-btn"
                    className="wb-accent inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run Recipe</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {props.running && (
          <div className="mt-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span>{props.progressLabel}</span>
              <span className="font-mono">{props.progressPercent}%</span>
            </div>
            <progress className="wb-progress" value={props.progressPercent} max={100} />
          </div>
        )}

        {props.error !== null && (
          <div role="alert" className="wb-danger-soft mt-3 rounded-xl p-3 text-xs font-medium">
            {props.error}
          </div>
        )}
      </section>

      <section className="wb-surface rounded-2xl p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Pipeline Steps ({props.recipe.steps.length})</h2>
          <div className="flex flex-wrap gap-1.5">
            {nodes.map((node) => (
              <button
                key={node.id}
                type="button"
                onClick={() => props.onAddStep(node.id)}
                className="wb-surface-muted inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add {node.id === 'core.inspect.magic_hash' ? 'Inspector' : 'Manifest'}</span>
              </button>
            ))}
          </div>
        </div>

        <ol className="space-y-2.5">
          {props.recipe.steps.map((step, index) => {
            const node = props.registry.get(step.nodeId);
            return (
              <li key={step.id} className="wb-surface-muted rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="wb-accent inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold">
                      {index + 1}
                    </span>
                    <div>
                      <div className="text-sm font-semibold">{node?.label ?? step.nodeId}</div>
                      <div className="wb-text-muted font-mono text-[11px]">{step.nodeId}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => props.onMoveStep(index, -1)}
                      aria-label={`Move step ${index + 1} up`}
                      className="wb-surface rounded p-1 disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === props.recipe.steps.length - 1}
                      onClick={() => props.onMoveStep(index, 1)}
                      aria-label={`Move step ${index + 1} down`}
                      className="wb-surface rounded p-1 disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onRemoveStep(step.id)}
                      aria-label={`Remove step ${index + 1}`}
                      className="wb-danger-soft rounded p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {step.nodeId === 'core.inspect.magic_hash' && (
                  <label className="mt-2.5 flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={step.config.includeEntropy !== false}
                      onChange={(e) =>
                        props.onUpdateStepConfig(step.id, 'includeEntropy', e.target.checked)
                      }
                    />
                    <span>Compute Shannon entropy (bits/byte)</span>
                  </label>
                )}

                {step.nodeId === 'core.encode.bytes_report' && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5">
                      <span className="wb-text-muted">Preview Format:</span>
                      <select
                        value={step.config.format === 'base64-preview' ? 'base64-preview' : 'hex-manifest'}
                        onChange={(e) =>
                          props.onUpdateStepConfig(step.id, 'format', e.target.value)
                        }
                        className="wb-surface rounded px-2 py-1 text-xs"
                      >
                        <option value="hex-manifest">Hex bytes</option>
                        <option value="base64-preview">Base64 slice</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="wb-text-muted">Sample Bytes:</span>
                      <input
                        type="number"
                        min={16}
                        max={4096}
                        value={typeof step.config.maxPreviewBytes === 'number' ? step.config.maxPreviewBytes : 128}
                        onChange={(e) =>
                          props.onUpdateStepConfig(
                            step.id,
                            'maxPreviewBytes',
                            Number(e.target.value) || 128
                          )
                        }
                        className="wb-surface w-20 rounded px-2 py-1 font-mono text-xs"
                      />
                    </label>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {props.report !== null && (
        <section
          data-testid="execution-report"
          className="wb-surface rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Intermediate Stage Inspector</h2>
              <p className="wb-text-muted font-mono text-xs">
                {props.report.stages.length} stage(s) · {props.report.totalDurationMs} ms ·{' '}
                {props.report.volatileRamOnly ? 'Volatile RAM-Only' : 'Standard Local'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => props.onDownloadOutput(props.report!.finalOutput)}
              className="wb-accent inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Output</span>
            </button>
          </div>

          <div className="mt-3 space-y-3">
            {props.report.stages.map((stage, idx) => (
              <article key={stage.stepId} className="wb-surface-muted rounded-xl p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold">
                    Stage {idx + 1}: {stage.nodeLabel}{' '}
                    <span className="wb-text-muted font-mono font-normal">
                      ({formatBytes(stage.inputBytes)} → {formatBytes(stage.outputBytes)}, {stage.durationMs} ms)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => props.onChainOutput(stage)}
                    className="wb-accent-soft inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium"
                  >
                    <span>Chain Output</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                {stage.warnings.length > 0 && (
                  <ul className="wb-warn-soft mt-2 rounded-lg p-2">
                    {stage.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}

                <dl className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] sm:grid-cols-2">
                  {Object.entries(stage.metadata).map(([k, v]) => (
                    <div key={k} className="flex gap-1.5 truncate">
                      <dt className="wb-text-muted shrink-0">{k}:</dt>
                      <dd className="truncate">{String(v)}</dd>
                    </div>
                  ))}
                </dl>

                {stage.outputMimeType === 'application/json' && stage.artifact.buffer !== undefined && (
                  <pre className="wb-surface mt-2 max-h-48 overflow-auto rounded-lg p-2 text-[11px]">
                    {new TextDecoder().decode(stage.artifact.buffer)}
                  </pre>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
