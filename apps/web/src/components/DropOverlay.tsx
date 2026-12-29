import { useEffect, useState } from 'react';
import { UploadCloud } from 'lucide-react';

interface DropOverlayProps {
  readonly onFilesSelected: (files: FileList | readonly File[]) => void;
}

/**
 * Universal drag-and-drop overlay and global Ctrl/Cmd+V paste intake.
 */
export function DropOverlay({ onFilesSelected }: DropOverlayProps) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let depth = 0;

    const onDragEnter = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      depth += 1;
      setDragging(true);
    };

    const onDragOver = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };

    const onDragLeave = (e: DragEvent): void => {
      e.preventDefault();
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };

    const onDrop = (e: DragEvent): void => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        onFilesSelected(e.dataTransfer.files);
      }
    };

    const onPaste = (e: ClipboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        onFilesSelected(files);
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      if (text && text.length > 0) {
        e.preventDefault();
        const blob = new File([text], 'pasted-text.txt', { type: 'text/plain' });
        onFilesSelected([blob]);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [onFilesSelected]);

  if (!dragging) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="wb-backdrop fixed inset-0 z-50 flex items-center justify-center p-6"
    >
      <div className="wb-surface flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-teal-500 p-10 text-center shadow-xl">
        <UploadCloud className="h-10 w-10 text-teal-500" />
        <h2 className="text-lg font-semibold">Drop files to inspect locally</h2>
        <p className="wb-text-muted text-sm">
          Processed strictly inside your browser tab via Dedicated Web Workers and magic-byte detection. Zero uploads.
        </p>
      </div>
    </div>
  );
}
