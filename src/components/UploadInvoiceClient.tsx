'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type DragEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { DocumentPreviewPanel } from '@/components/DocumentPreviewPanel';
import {
  FileTextIcon,
  FileUpIcon,
  InfoIcon,
  Loader2Icon,
  RefreshCwIcon,
  ReplaceIcon,
  ScanTextIcon,
  Trash2Icon,
  XCircleIcon,
} from '@/components/Icons';
import { saveEphemeralPreviewFile } from '@/lib/client-preview-cache';
import { formatFileSizeMb } from '@/lib/formatters';

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

interface UploadErrorState {
  title: string;
  message: string;
  keepFile: boolean;
}

function inferMimeType(file: File): string {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return file.type.toLowerCase();
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  return file.type || '';
}

async function detectBrowserFileMimeSignature(
  file: File
): Promise<string | null> {
  try {
    const headerBuffer = await file.slice(0, 8).arrayBuffer();
    const bytes = new Uint8Array(headerBuffer);
    if (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return 'application/pdf';
    }
    if (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    ) {
      return 'image/jpeg';
    }
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png';
    }
    return null;
  } catch {
    return null;
  }
}

export function UploadInvoiceClient() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedMime, setSelectedMime] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorState, setErrorState] = useState<UploadErrorState | null>(null);

  const hasValidFile = Boolean(selectedFile && selectedMime);

  const handleCandidateFiles = async (files: FileList | null | undefined) => {
    if (!files || files.length === 0) return;

    if (files.length > 1) {
      setSelectedFile(null);
      setSelectedMime(null);
      setErrorState({
        title: 'Multiple files not allowed',
        message: 'Please upload a single invoice file at a time.',
        keepFile: false,
      });
      return;
    }

    const file = files[0];
    if (!file) return;

    const mime = inferMimeType(file);
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      setSelectedFile(null);
      setSelectedMime(null);
      setErrorState({
        title: 'Unsupported file format',
        message:
          'The selected file is not supported. Please upload a PDF, JPG, JPEG, or PNG invoice.',
        keepFile: false,
      });
      return;
    }

    if (file.size === 0) {
      setSelectedFile(null);
      setSelectedMime(null);
      setErrorState({
        title: 'Empty file',
        message: 'The selected file is empty. Please choose a valid invoice document.',
        keepFile: false,
      });
      return;
    }

    if (file.size > MAX_BYTES) {
      setSelectedFile(null);
      setSelectedMime(null);
      setErrorState({
        title: 'File size exceeds the 4 MB limit',
        message: `The selected invoice is ${formatFileSizeMb(file.size)}. Compress or rescan the document under 4 MB and try again.`,
        keepFile: false,
      });
      return;
    }

    const signatureMime = await detectBrowserFileMimeSignature(file);
    if (!signatureMime || signatureMime !== mime) {
      setSelectedFile(null);
      setSelectedMime(null);
      setErrorState({
        title: 'Invalid or corrupted invoice file',
        message:
          'The file content does not match a valid PDF, JPG, JPEG, or PNG document. Please select a valid invoice file.',
        keepFile: false,
      });
      return;
    }

    setErrorState(null);
    setSelectedFile(file);
    setSelectedMime(signatureMime);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isProcessing) return;
    void handleCandidateFiles(event.dataTransfer.files);
  };

  const handleRemoveFile = () => {
    if (isProcessing) return;
    setSelectedFile(null);
    setSelectedMime(null);
    setErrorState(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleExtract = async () => {
    if (!selectedFile || isProcessing) return;

    setErrorState(null);
    setIsProcessing(true);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const response = await fetch('/api/workspace/invoices/extract', {
        method: 'POST',
        body: formData,
      });

      const payload = (await response.json()) as {
        success: boolean;
        message?: string;
        data?: { id: string; fileHash: string };
        error?: { code?: string; message?: string };
      };

      if (!response.ok || !payload.success || !payload.data) {
        setErrorState({
          title: 'AI extraction failed',
          message:
            payload.error?.message ??
            'The document could not be read or the extraction service returned an error. Please retry or upload a clearer scan.',
          keepFile: true,
        });
        setIsProcessing(false);
        return;
      }

      await saveEphemeralPreviewFile(payload.data.fileHash, selectedFile);
      router.push(`/invoices/${payload.data.id}`);
    } catch {
      setErrorState({
        title: 'AI extraction failed',
        message:
          'Unable to reach the extraction service. Please check your connection and try again.',
        keepFile: true,
      });
      setIsProcessing(false);
    }
  };

  return (
    <AppShell
      activeNav="upload"
      breadcrumbs={[{ label: 'InvoiceGuard' }, { label: 'Upload Invoice' }]}
      title="Upload Invoice"
      subtitle="Upload a supplier invoice to extract and verify its details using AI."
    >
      <main
        className={`flex-1 p-md lg:p-lg w-full mx-auto flex flex-col gap-lg ${
          hasValidFile ? 'max-w-6xl' : 'max-w-3xl'
        }`}
      >
        {/* Privacy Notice */}
        <div
          role="note"
          className="flex items-start gap-sm p-md rounded bg-primary-container border border-outline text-on-primary-container"
        >
          <InfoIcon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <span className="font-body text-body-sm">
            Public Demo Notice: Upload synthetic invoices only. Do not upload
            real, personal, or confidential financial documents. Uploaded invoices
            are scoped to your browser session.
          </span>
        </div>

        {/* Contextual Error Alert */}
        {errorState && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-md p-md rounded bg-error-container border border-outline text-on-error-container"
          >
            <div className="flex items-start gap-sm">
              <XCircleIcon className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <div className="flex flex-col gap-xs">
                <span className="font-label text-label-lg text-error">
                  {errorState.title}
                </span>
                <span className="font-body text-body-sm">{errorState.message}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (errorState.keepFile && selectedFile) {
                  void handleExtract();
                } else {
                  setErrorState(null);
                  fileInputRef.current?.click();
                }
              }}
              className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RefreshCwIcon className="w-3.5 h-3.5" />
              <span className="font-label text-label-md">Retry</span>
            </button>
          </div>
        )}

        {/* Responsive Upload Layout: Centered single-column initially, two-column split when previewing a valid file */}
        <div
          className={
            hasValidFile
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-lg items-start'
              : 'w-full'
          }
        >
          {/* Upload Controls Card */}
          <section
            className={`bg-surface border border-outline rounded p-lg flex flex-col gap-md ${
              hasValidFile ? 'lg:col-span-5' : 'w-full'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-on-surface">
                Invoice File
              </h2>
              <span className="font-label text-label-md text-on-surface-variant">
                Single file max 4 MB
              </span>
            </div>

            {/* Drag and Drop Zone */}
            <div
              tabIndex={0}
              role="button"
              aria-label="Drag and drop your invoice here or browse files"
              onClick={() => !isProcessing && fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !isProcessing) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (!isProcessing) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded p-lg transition-colors duration-state-change ease-state-change flex flex-col items-center justify-center text-center gap-sm cursor-pointer min-h-[200px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isDragging
                  ? 'border-primary bg-primary-container'
                  : 'border-outline-strong bg-background hover:bg-surface-container'
              } ${isProcessing ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="sr-only"
                onChange={(e) => {
                  void handleCandidateFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <div
                className="w-11 h-11 rounded bg-primary-container text-primary flex items-center justify-center"
                aria-hidden="true"
              >
                <FileUpIcon className="w-5 h-5" />
              </div>
              <div className="flex flex-col gap-xs">
                <p className="font-title text-title-md text-on-surface">
                  Drag and drop your invoice here
                </p>
                <p className="font-body text-body-sm text-primary underline">
                  or browse files
                </p>
              </div>
              <div className="pt-xs flex flex-col gap-xs text-on-surface-variant">
                <span className="font-body text-body-sm">
                  Supported formats: PDF, JPG, JPEG and PNG
                </span>
                <span className="font-label text-label-md">
                  Maximum file size: 4 MB · Single invoice upload at a time
                </span>
              </div>
            </div>

            {/* Selected File Metadata Card */}
            {selectedFile && (
              <div className="border border-outline rounded p-md bg-background flex flex-col gap-md">
                <div className="flex items-start justify-between gap-sm">
                  <div className="flex items-start gap-sm min-w-0">
                    <div
                      className="w-9 h-9 rounded bg-primary-container text-primary flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <FileTextIcon className="w-4 h-4" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-label text-label-lg text-on-surface break-all">
                        {selectedFile.name}
                      </span>
                      <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                        {selectedMime === 'application/pdf'
                          ? 'PDF Document'
                          : 'Image'}{' '}
                        · {formatFileSizeMb(selectedFile.size)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-sm pt-xs border-t border-outline">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                  >
                    <ReplaceIcon className="w-3.5 h-3.5" />
                    <span className="font-label text-label-md">Replace file</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleRemoveFile}
                    className="inline-flex items-center gap-xs px-sm py-xs rounded bg-transparent text-error hover:bg-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error disabled:opacity-50"
                  >
                    <Trash2Icon className="w-3.5 h-3.5" />
                    <span className="font-label text-label-md">Remove file</span>
                  </button>
                </div>
              </div>
            )}

            {/* Inline Processing State */}
            {isProcessing && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-sm p-md rounded bg-primary-container border border-outline text-on-primary-container"
              >
                <Loader2Icon className="w-4 h-4 text-primary animate-spin shrink-0" />
                <span className="font-body text-body-md">
                  Analyzing invoice and extracting information...
                </span>
              </div>
            )}

            {/* Primary Extraction Action (rendered only after a valid file is selected) */}
            {hasValidFile && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => void handleExtract()}
                className={`w-full inline-flex items-center justify-center gap-sm px-md py-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors duration-state-change ease-state-change ${
                  isProcessing
                    ? 'bg-primary text-on-primary opacity-50 cursor-not-allowed'
                    : 'bg-primary text-on-primary hover:bg-on-primary-container'
                }`}
              >
                {isProcessing ? (
                  <Loader2Icon className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanTextIcon className="w-4 h-4" />
                )}
                <span className="font-label text-label-lg">
                  {isProcessing
                    ? 'Extracting Invoice Data...'
                    : 'Extract Invoice Data'}
                </span>
              </button>
            )}
          </section>

          {/* Right Column: Document Preview (rendered only after a valid file is selected) */}
          {hasValidFile && selectedFile && (
            <div className="lg:col-span-7 min-w-0">
              <DocumentPreviewPanel
                mode="upload"
                filename={selectedFile.name}
                mimeType={selectedMime}
                blob={selectedFile}
              />
            </div>
          )}
        </div>
      </main>
    </AppShell>
  );
}
