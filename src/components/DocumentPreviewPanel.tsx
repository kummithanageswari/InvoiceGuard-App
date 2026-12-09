'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  EyeIcon,
  FileSearchIcon,
  FileXIcon,
  UploadIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@/components/Icons';
import { computeBrowserSha256 } from '@/lib/client-preview-cache';

interface DocumentPreviewPanelProps {
  mode: 'upload' | 'review';
  filename: string;
  mimeType: string | null;
  blob: Blob | null;
  expectedFileHash?: string;
  onReselectFile?: (file: File) => void;
  stickyOnDesktop?: boolean;
}

export function DocumentPreviewPanel({
  mode,
  filename,
  mimeType,
  blob,
  expectedFileHash,
  onReselectFile,
  stickyOnDesktop = false,
}: DocumentPreviewPanelProps) {
  const [zoom, setZoom] = useState(100);
  const [hashMismatchWarning, setHashMismatchWarning] = useState<string | null>(null);
  const reselectInputRef = useRef<HTMLInputElement | null>(null);

  const objectUrl = useMemo(() => {
    if (!blob || typeof URL === 'undefined') return null;
    return URL.createObjectURL(blob);
  }, [blob]);

  useEffect(() => {
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  const handleReselectChange = async (file: File | undefined) => {
    if (!file) return;
    setHashMismatchWarning(null);
    if (expectedFileHash) {
      try {
        const digest = await computeBrowserSha256(file);
        if (digest !== expectedFileHash) {
          setHashMismatchWarning(
            'Warning: The selected file does not match the SHA-256 hash of the original uploaded invoice. Previewing locally for comparison.'
          );
        }
      } catch {
        // Non-fatal in non-secure contexts
      }
    }
    onReselectFile?.(file);
  };

  const isPdf = mimeType === 'application/pdf';
  const isImage = mimeType === 'image/jpeg' || mimeType === 'image/png';

  return (
    <section
      aria-labelledby="doc-preview-heading"
      className={`w-full min-w-0 bg-surface border border-outline rounded flex flex-col ${
        stickyOnDesktop ? 'lg:sticky lg:top-lg' : ''
      }`}
    >
      <div className="px-md py-sm border-b border-outline flex flex-wrap items-center justify-between gap-sm">
        <div className="flex items-center gap-sm min-w-0">
          {mode === 'upload' && (
            <EyeIcon className="w-4 h-4 text-on-surface-variant shrink-0" />
          )}
          <div className="flex flex-col min-w-0">
            <h2
              id="doc-preview-heading"
              className="font-title text-title-md text-on-surface"
            >
              {mode === 'upload' ? 'Document Preview' : 'Original Invoice'}
            </h2>
            {mode === 'review' && (
              <span className="font-body text-body-sm text-on-surface-variant truncate">
                {filename}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          {mode === 'upload' && (
            <span className="font-body text-body-sm text-on-surface-variant truncate max-w-[260px]">
              {blob ? filename : 'No file selected'}
            </span>
          )}

          {blob && (
            <div className="flex items-center border border-outline rounded bg-background">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(70, z - 10))}
                className="p-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-l"
              >
                <ZoomOutIcon className="w-4 h-4" />
              </button>
              <span className="font-label text-label-md text-on-surface px-sm tabular-nums">
                {zoom}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(150, z + 10))}
                className="p-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-r"
              >
                <ZoomInIcon className="w-4 h-4" />
              </button>
            </div>
          )}

          {mode === 'review' && blob && onReselectFile && (
            <button
              type="button"
              onClick={() => reselectInputRef.current?.click()}
              className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary font-label text-label-md"
            >
              <UploadIcon className="w-3.5 h-3.5" />
              <span>Change File</span>
            </button>
          )}
        </div>
      </div>

      {onReselectFile && (
        <input
          ref={reselectInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          className="sr-only"
          onChange={(e) => {
            void handleReselectChange(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      )}

      {hashMismatchWarning && (
        <div
          role="alert"
          className="m-md mb-0 flex items-start gap-sm p-sm rounded bg-warning-container border border-outline text-on-warning-container"
        >
          <AlertTriangleIcon className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <span className="font-body text-body-sm">{hashMismatchWarning}</span>
        </div>
      )}

      {/* Empty / Unavailable States */}
      {!blob || !objectUrl ? (
        mode === 'upload' ? (
          <div className="w-full p-2xl flex flex-col items-center justify-center text-center gap-sm min-h-[460px] bg-background">
            <div
              className="w-12 h-12 rounded bg-surface-container text-on-surface-variant flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <FileSearchIcon className="w-6 h-6" />
            </div>
            <p className="w-full text-center font-title text-title-md text-on-surface">
              No document selected
            </p>
            <p className="w-full max-w-[360px] text-center font-body text-body-sm text-on-surface-variant leading-relaxed">
              Select a PDF or image invoice on the left to inspect its contents before
              running AI extraction.
            </p>
          </div>
        ) : (
          <div className="w-full p-2xl flex flex-col items-center justify-center text-center gap-md bg-background min-h-[480px]">
            <div
              className="w-12 h-12 rounded bg-warning-container text-warning flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <FileXIcon className="w-6 h-6" />
            </div>
            <div className="w-full max-w-[360px] flex flex-col items-center gap-xs text-center">
              <p className="w-full font-title text-title-md text-on-surface">
                Original document unavailable
              </p>
              <p className="w-full font-body text-body-sm text-on-surface-variant leading-relaxed">
                Uploaded invoice files are not permanently stored. Reselect the
                original PDF or image file from your computer to compare it side by
                side.
              </p>
            </div>
            {onReselectFile && (
              <button
                type="button"
                onClick={() => reselectInputRef.current?.click()}
                className="inline-flex items-center gap-sm px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <UploadIcon className="w-4 h-4" />
                <span className="font-label text-label-lg">
                  Reselect Original File
                </span>
              </button>
            )}
          </div>
        )
      ) : (
        <div className="p-md bg-surface-container overflow-auto max-h-[680px]">
          {isImage ? (
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={objectUrl}
                alt={`Preview of ${filename}`}
                style={{ width: `${zoom}%`, maxWidth: 'none' }}
                className="h-auto rounded border border-outline bg-surface transition-all duration-state-change"
              />
            </div>
          ) : isPdf ? (
            <div className="flex flex-col gap-sm">
              <div className="overflow-auto rounded border border-outline bg-surface">
                <iframe
                  src={`${objectUrl}#zoom=${zoom}`}
                  title={`PDF preview of ${filename}`}
                  className="w-full h-[600px] border-0"
                />
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                If your browser blocks embedded PDF rendering,{' '}
                <a
                  href={objectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline"
                >
                  open the PDF in a new tab
                </a>
                .
              </p>
            </div>
          ) : (
            <div className="p-lg bg-surface border border-outline rounded text-center">
              <p className="font-body text-body-sm text-on-surface-variant">
                Preview unavailable for MIME type: {mimeType ?? 'unknown'}.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
