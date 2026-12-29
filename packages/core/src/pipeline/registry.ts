import type { ArtifactRef, MediaPortType, PipelineNode, RuntimeCapabilities } from './types.ts';

export function isMimeCompatible(actual: MediaPortType, accepted: MediaPortType): boolean {
  if (accepted === '*/*' || accepted === 'application/octet-stream') {
    return true;
  }
  if (actual === accepted) {
    return true;
  }
  if (accepted.endsWith('/*')) {
    const prefix = accepted.slice(0, accepted.length - 1);
    return actual.startsWith(prefix);
  }
  return false;
}

export function nodeAcceptsMime(
  accepts: readonly MediaPortType[],
  actual: MediaPortType
): boolean {
  return accepts.some((pattern) => isMimeCompatible(actual, pattern));
}

export function arePortsChainable(
  producerProduces: readonly MediaPortType[],
  consumerAccepts: readonly MediaPortType[]
): boolean {
  return producerProduces.some((prod) =>
    consumerAccepts.some((acc) => {
      if (acc === '*/*' || acc === 'application/octet-stream' || prod === '*/*') {
        return true;
      }
      if (prod === acc) {
        return true;
      }
      if (acc.endsWith('/*')) {
        return prod.startsWith(acc.slice(0, acc.length - 1));
      }
      if (prod.endsWith('/*')) {
        return acc.startsWith(prod.slice(0, prod.length - 1));
      }
      return false;
    })
  );
}

export class NodeRegistry {
  private readonly nodes = new Map<string, PipelineNode<unknown>>();

  register<TConfig>(node: PipelineNode<TConfig>): this {
    if (this.nodes.has(node.id)) {
      throw new Error(`PipelineNode already registered: ${node.id}`);
    }
    this.nodes.set(node.id, node as PipelineNode<unknown>);
    return this;
  }

  get(id: string): PipelineNode<unknown> | undefined {
    return this.nodes.get(id);
  }

  list(): readonly PipelineNode<unknown>[] {
    return Array.from(this.nodes.values());
  }

  findCompatible(
    input: ArtifactRef,
    capabilities: RuntimeCapabilities
  ): readonly PipelineNode<unknown>[] {
    return this.list().filter((node) => node.canProcess(input, capabilities).ok);
  }
}
