import type { NextRequest } from 'next/server';
import { processUploadedInvoice } from '@/services/invoice.service';
import { AppError, handleRouteError, ok } from '@/utils/api-response';
import {
  assertDemoAccess,
  getPublicDemoCallerContext,
} from '@/utils/auth';
import {
  FileValidationError,
  validateUploadedFileBuffer,
} from '@/utils/file-validation';
import { enforceRateLimit } from '@/utils/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    assertDemoAccess(request);
    const callerContext = getPublicDemoCallerContext(request);
    const rate = enforceRateLimit(request, 'extract', {
      publicDemoMode: callerContext.isPublicDemoVisitor,
    });

    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      throw new AppError(
        'INVALID_CONTENT_TYPE',
        'Request must use multipart/form-data with a single file field named "file".',
        415
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new AppError(
        'INVALID_MULTIPART_BODY',
        'Could not parse multipart/form-data request body.',
        400
      );
    }

    const fileEntries = formData.getAll('file');
    if (fileEntries.length === 0) {
      throw new AppError(
        'MISSING_FILE',
        'A single upload field named "file" is required.',
        400
      );
    }

    if (fileEntries.length > 1) {
      throw new AppError(
        'MULTIPLE_FILES_NOT_ALLOWED',
        'Only a single file named "file" may be uploaded per request.',
        400
      );
    }

    const entry = fileEntries[0];
    if (!(entry instanceof File)) {
      throw new AppError(
        'INVALID_FILE_FIELD',
        'The "file" field must be an uploaded file.',
        400
      );
    }

    const arrayBuffer = await entry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let validated;
    try {
      validated = validateUploadedFileBuffer({
        filename: entry.name,
        declaredMimeType: entry.type,
        buffer,
      });
    } catch (error: unknown) {
      if (error instanceof FileValidationError) {
        const status = error.code === 'FILE_TOO_LARGE' ? 413 : 400;
        throw new AppError(error.code, error.message, status);
      }
      throw error;
    }

    const invoice = await processUploadedInvoice({
      filename: validated.filename,
      mimeType: validated.mimeType,
      buffer: validated.buffer,
      demoSessionHash: callerContext.demoSessionHash,
      callerContext,
    });

    return ok('Invoice processed successfully', invoice, 201, {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
    });
  } catch (error: unknown) {
    return handleRouteError(error);
  }
}
