import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { EnvConfigError } from '@/lib/env';
import { GeminiConfigurationError } from '@/lib/gemini';
import { DatabaseConnectionError } from '@/lib/mongodb';
import type { ApiErrorResponse, ApiSuccessResponse } from '@/types/invoice.types';

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
  Vary: 'Cookie, Authorization',
};

function mergeNoStoreHeaders(headers?: HeadersInit): Headers {
  const merged = new Headers(NO_STORE_HEADERS);
  if (headers) {
    const incoming = new Headers(headers);
    incoming.forEach((value, key) => {
      merged.set(key, value);
    });
  }
  return merged;
}

export function ok<T>(
  message: string,
  data: T,
  status = 200,
  headers?: HeadersInit
): NextResponse<ApiSuccessResponse<T>> {
  return NextResponse.json(
    {
      success: true,
      message,
      data,
    },
    { status, headers: mergeNoStoreHeaders(headers) }
  );
}

export function fail(
  code: string,
  message: string,
  status = 400,
  details?: unknown,
  headers?: HeadersInit
): NextResponse<ApiErrorResponse> {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status, headers: mergeNoStoreHeaders(headers) }
  );
}

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function isMongooseCastError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'CastError' || error.name === 'BSONError')
  );
}

export function handleRouteError(error: unknown): NextResponse<ApiErrorResponse> {
  if (error instanceof AppError) {
    return fail(error.code, error.message, error.statusCode, error.details);
  }

  if (error instanceof ZodError) {
    return fail(
      'VALIDATION_ERROR',
      'Request validation failed.',
      400,
      error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }

  if (error instanceof EnvConfigError) {
    return fail('CONFIGURATION_ERROR', error.message, 500, {
      keys: error.missingOrInvalidKeys,
    });
  }

  if (error instanceof GeminiConfigurationError) {
    return fail('GEMINI_CONFIGURATION_ERROR', error.message, 502);
  }

  if (error instanceof DatabaseConnectionError) {
    return fail('DATABASE_UNAVAILABLE', error.message, 503);
  }

  if (isMongooseCastError(error)) {
    return fail('INVALID_ID', 'The provided invoice ID is not a valid MongoDB ObjectId.', 400);
  }

  if (isMongoDuplicateKeyError(error)) {
    return fail(
      'CONCURRENT_DUPLICATE_CONFIRMATION',
      'Another reviewed invoice already exists with the same file hash or vendor and invoice number.',
      409
    );
  }

  // Never log raw credentials or full document payloads on unexpected errors.
  const safeMessage =
    error instanceof Error ? error.message : 'An unexpected server error occurred.';
  console.error('[InvoiceGuard API Error]', safeMessage);

  return fail('INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.', 500);
}
