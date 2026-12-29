import { Copy, TerminalSquare, X } from 'lucide-react';
import { useState } from 'react';
import { formatRecipeCliPreview, type RecipeAST } from '@workbench/core';
import { useDialogA11y } from '../lib/useDialogA11y.ts';

interface WebCliDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly recipe: RecipeAST;
  readonly shareFragment: string;
}

export function WebCliDrawer({ open, onClose, recipe, shareFragment }: WebCliDrawerProps) {
  const [copied, setCopied] = useState<'json' | 'url' | null>(null);
  const dialogRef = useDialogA11y(open, onClose);

  if (!open) return null;

  const jsonPreview = formatRecipeCliPreview(recipe);

  const copyText = (kind: 'json' | 'url', value: string): void => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1500);
    });
  };

  return (
    <div className="wb-backdrop fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div ref={dialogRef} className="flex h-full w-full max-w-lg">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Web-CLI JSON recipe drawer"
        className="wb-surface flex h-full w-full flex-col border-y-0 border-ie-0 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wb-border flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <TerminalSquare className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold">Web-CLI Progressive Disclosure</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Web-CLI drawer" className="inline-flex h-8 w-8 items-center justify-center rounded-lg cq-btn-ghost">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="wb-text-muted mt-3 text-xs leading-relaxed">
          Every visual step compiles to this strict JSON recipe AST (compatible with the local stdio MCP CLI). Sharing uses the <code>#recipe=</code> URL fragment so nothing ever leaves your browser.
        </p>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs font-semibold">Recipe AST & Flags</span>
          <button
            type="button"
            onClick={() => copyText('json', jsonPreview)}
            className="wb-surface-muted inline-flex items-center gap-1 rounded px-2 py-1 text-xs"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied === 'json' ? 'Copied' : 'Copy JSON'}
          </button>
        </div>

        <pre className="wb-surface-muted mt-2 flex-1 overflow-auto rounded-xl p-3 text-xs leading-relaxed">
          {jsonPreview}
        </pre>

        <div className="mt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Shareable URL Fragment</span>
            <button
              type="button"
              onClick={() => copyText('url', shareFragment)}
              className="wb-surface-muted inline-flex items-center gap-1 rounded px-2 py-1 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied === 'url' ? 'Copied' : 'Copy #recipe='}
            </button>
          </div>
          <code className="wb-surface-muted mt-1.5 block max-h-24 overflow-auto break-all rounded-lg p-2 text-[11px]">
            {shareFragment}
          </code>
        </div>
      </aside>
      </div>
    </div>
  );
}
