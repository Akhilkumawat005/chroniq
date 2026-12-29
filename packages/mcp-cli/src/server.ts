import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

/**
 * Enforces fail-closed offline mode on the local stdio MCP server.
 * When OFFLINE=true (default), any attempt to supply remote URLs is rejected immediately.
 */
export function isOfflineEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.OFFLINE ?? 'true').toLowerCase() !== 'false';
}

export function assertOfflineAllowed(target: string | undefined, env: NodeJS.ProcessEnv = process.env): void {
  if (!isOfflineEnforced(env) || target === undefined) return;
  if (/^https?:\/\//i.test(target) || /^wss?:\/\//i.test(target)) {
    throw new Error(`OFFLINE=true fail-closed: refused remote target "${target}".`);
  }
}

export function createWorkbenchMcpServer(env: NodeJS.ProcessEnv = process.env): McpServer {
  const server = new McpServer({
    name: 'chroniq-mcp',
    version: '0.1.0'
  });

  // Session-scoped AES-256-GCM vault map so anonymize_pii is genuinely reversible locally.
  const vaultStore = new Map<string, { key: CryptoKey; vault: import('@workbench/engine-pii-firewall').EncryptedPiiVault }>();

  server.registerTool(
    'sanitize_har',
    {
      description: 'Offline HAR secret sanitizer (strips cookies, Authorization, JWTs, API keys, URL creds, POST bodies).',
      inputSchema: {
        harJson: z.string().min(2),
        customKeys: z.array(z.string()).optional(),
        sourceUrl: z.string().optional()
      }
    },
    async ({ harJson, customKeys, sourceUrl }) => {
      assertOfflineAllowed(sourceUrl, env);
      // Lazy per-tool module import keeps CLI startup instant.
      const { sanitizeHar } = await import('@workbench/engine-data-forensics');
      const res = sanitizeHar(harJson, { customKeys });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              findingsCount: res.findingsCount,
              countsByCategory: res.countsByCategory,
              diffTruncated: res.diffTruncated,
              sanitizedJson: res.sanitizedJson
            })
          }
        ]
      };
    }
  );

  server.registerTool(
    'anonymize_pii',
    {
      description: 'Reversible Pre-LLM PII Firewall with AES-256-GCM encrypted local session vault and leak check.',
      inputSchema: {
        text: z.string().min(1)
      }
    },
    async ({ text }) => {
      const { anonymizeForLlm, generateVaultKey } = await import('@workbench/engine-pii-firewall');
      const key = await generateVaultKey();
      const res = await anonymizeForLlm(text, key);
      const vaultId = crypto.randomUUID();
      vaultStore.set(vaultId, { key, vault: res.vault });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              vaultId,
              anonymizedText: res.anonymizedText,
              leakCheckPassed: res.leakCheckPassed,
              entityCounts: res.entityCounts,
              vaultTokenCount: res.vault.tokenCount
            })
          }
        ]
      };
    }
  );

  server.registerTool(
    'rehydrate_pii',
    {
      description: 'Restores placeholders in an LLM reply using a session-scoped AES-256-GCM vaultId returned by anonymize_pii.',
      inputSchema: {
        vaultId: z.string().uuid(),
        text: z.string().min(1),
        dropVault: z.boolean().optional()
      }
    },
    async ({ vaultId, text, dropVault }) => {
      const entry = vaultStore.get(vaultId);
      if (entry === undefined) {
        throw new Error(`Unknown or expired PII vaultId "${vaultId}".`);
      }
      const { rehydrateFromLlm } = await import('@workbench/engine-pii-firewall');
      const { restoredText, restoredCount } = await rehydrateFromLlm(text, entry.vault, entry.key);
      if (dropVault !== false) vaultStore.delete(vaultId);
      return {
        content: [{ type: 'text', text: JSON.stringify({ restoredText, restoredCount }) }]
      };
    }
  );

  server.registerTool(
    'inspect_pdf_forensics',
    {
      description: 'Inventories PDF %%EOF revisions, /Info vs XMP mismatch, embedded JS, external URIs, and encryption.',
      inputSchema: {
        pdfBase64: z.string().min(4)
      }
    },
    async ({ pdfBase64 }) => {
      const { inspectPdfForensics } = await import('@workbench/engine-pdf-compliance');
      const bytes = new Uint8Array(Buffer.from(pdfBase64, 'base64'));
      const report = inspectPdfForensics(bytes);
      return {
        content: [{ type: 'text', text: JSON.stringify(report) }]
      };
    }
  );

  server.registerTool(
    'scrub_image_metadata',
    {
      description: 'Losslessly strips JPEG EXIF/GPS/XMP/MPF/COM + trailing EOI bytes, or PNG text/EXIF/time chunks.',
      inputSchema: {
        imageBase64: z.string().min(4)
      }
    },
    async ({ imageBase64 }) => {
      const { scrubImageForensics } = await import('@workbench/engine-pdf-compliance');
      const bytes = new Uint8Array(Buffer.from(imageBase64, 'base64'));
      const res = scrubImageForensics(bytes);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              format: res.format,
              removedBytes: res.removedBytes,
              trailingBytesRemoved: res.trailingBytesRemoved,
              findings: res.findings,
              cleanedBase64: Buffer.from(res.bytes).toString('base64')
            })
          }
        ]
      };
    }
  );

  server.registerTool(
    'scrub_ooxml_metadata',
    {
      description: 'Deep-scrubs DOCX/PPTX/XLSX docProps, comments, rsids, w:del, pivotCache, canary links, and media EXIF.',
      inputSchema: {
        ooxmlBase64: z.string().min(4)
      }
    },
    async ({ ooxmlBase64 }) => {
      const { scrubOoxmlForensics } = await import('@workbench/engine-pdf-compliance');
      const bytes = new Uint8Array(Buffer.from(ooxmlBase64, 'base64'));
      const res = scrubOoxmlForensics(bytes);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              skipped: res.skipped,
              findings: res.findings,
              strippedEntries: res.strippedEntries,
              externalLinksNeutralized: res.externalLinksNeutralized,
              mediaFilesScrubbed: res.mediaFilesScrubbed,
              cleanedBase64: Buffer.from(res.bytes).toString('base64')
            })
          }
        ]
      };
    }
  );

  server.registerTool(
    'compute_digests',
    {
      description: 'Computes real audited SHA-256, SHA-512, and BLAKE3 digests over UTF-8 text or base64 bytes.',
      inputSchema: {
        payloadBase64: z.string()
      }
    },
    async ({ payloadBase64 }) => {
      const { computeDigests } = await import('@workbench/engine-data-forensics');
      const bytes = new Uint8Array(Buffer.from(payloadBase64, 'base64'));
      return {
        content: [{ type: 'text', text: JSON.stringify(computeDigests(bytes)) }]
      };
    }
  );

  return server;
}

export async function startStdioMcpServer(): Promise<void> {
  const server = createWorkbenchMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
