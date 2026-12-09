import { SUPPORTED_MIME_TYPES, type SupportedMimeType } from '@/types/invoice.types';

export const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB

export class FileValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FileValidationError';
    this.code = code;
  }
}

export interface ValidatedUploadFile {
  filename: string;
  mimeType: SupportedMimeType;
  sizeBytes: number;
  buffer: Buffer;
}

export function sanitizeFilename(rawName: string | null | undefined): string {
  const base = (rawName ?? 'invoice')
    .replace(/^.*[\\/]/, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();

  if (!base) {
    return 'invoice';
  }
  return base.slice(0, 200);
}

export function detectFileMimeFromSignature(buffer: Buffer): SupportedMimeType | null {
  // PDF: "%PDF-" (25 50 44 46 2D)
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  return null;
}

export function validateUploadedFileBuffer(params: {
  filename: string;
  declaredMimeType: string;
  buffer: Buffer;
}): ValidatedUploadFile {
  const { declaredMimeType, buffer } = params;
  const filename = sanitizeFilename(params.filename);

  if (!buffer || buffer.length === 0) {
    throw new FileValidationError('EMPTY_FILE', 'Uploaded file is empty.');
  }

  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new FileValidationError(
      'FILE_TOO_LARGE',
      'Uploaded file exceeds the maximum allowed size of 4 MB.'
    );
  }

  const normalizedDeclaredMime = declaredMimeType.trim().toLowerCase();
  if (!SUPPORTED_MIME_TYPES.includes(normalizedDeclaredMime as SupportedMimeType)) {
    throw new FileValidationError(
      'INVALID_FILE',
      'Only PDF, JPEG and PNG files are supported.'
    );
  }

  const detectedMime = detectFileMimeFromSignature(buffer);
  if (!detectedMime) {
    throw new FileValidationError(
      'INVALID_FILE_SIGNATURE',
      'File signature does not match a valid PDF, JPEG or PNG document.'
    );
  }

  if (detectedMime !== normalizedDeclaredMime) {
    throw new FileValidationError(
      'MIME_SIGNATURE_MISMATCH',
      `Declared MIME type (${normalizedDeclaredMime}) does not match actual file signature (${detectedMime}).`
    );
  }

  return {
    filename,
    mimeType: detectedMime,
    sizeBytes: buffer.length,
    buffer,
  };
}
