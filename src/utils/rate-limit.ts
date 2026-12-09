import type { NextRequest } from 'next/server';
import {
  getPublicUploadRateLimitEnv,
  getRateLimitEnv,
} from '@/lib/env';
import { AppError } from '@/utils/api-response';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

declare global {
  var __invoiceGuardRateLimitStore: Map<string, RateLimitBucket> | undefined;
}

const store: Map<string, RateLimitBucket> =
  globalThis.__invoiceGuardRateLimitStore ?? new Map<string, RateLimitBucket>();

globalThis.__invoiceGuardRateLimitStore = store;

export interface RateLimitResult {
  limit: number;
  remaining: number;
  resetAt: number;
}

function getClientIdentifier(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstIp = forwarded.split(',')[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }
  return 'local-client';
}

export function resetRateLimitStore(): void {
  store.clear();
}

export interface EnforceRateLimitOptions {
  publicDemoMode?: boolean;
}

export function enforceRateLimit(
  request: NextRequest,
  bucketPrefix = 'api',
  options?: EnforceRateLimitOptions
): RateLimitResult {
  const isPublicUpload =
    Boolean(options?.publicDemoMode) && bucketPrefix === 'extract';
  const { maxRequests, windowMs } = isPublicUpload
    ? (() => {
        const publicLimits = getPublicUploadRateLimitEnv();
        return {
          maxRequests: publicLimits.PUBLIC_UPLOAD_RATE_LIMIT_MAX,
          windowMs: publicLimits.PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS,
        };
      })()
    : (() => {
        const standardLimits = getRateLimitEnv();
        return {
          maxRequests: standardLimits.RATE_LIMIT_MAX_REQUESTS,
          windowMs: standardLimits.RATE_LIMIT_WINDOW_MS,
        };
      })();

  const now = Date.now();
  const effectivePrefix = isPublicUpload ? 'public-extract' : bucketPrefix;
  const key = `${effectivePrefix}:${getClientIdentifier(request)}`;

  // Periodic cleanup of expired buckets to keep memory bounded
  if (store.size > 5000) {
    for (const [entryKey, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(entryKey);
      }
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    const fresh: RateLimitBucket = {
      count: 1,
      resetAt: now + windowMs,
    };
    store.set(key, fresh);
    return {
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: fresh.resetAt,
    };
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new AppError(
      'RATE_LIMITED',
      isPublicUpload
        ? `Public demo upload limit reached (${maxRequests} uploads per window). Try again in ${retryAfterSec} second(s).`
        : `Rate limit exceeded. Try again in ${retryAfterSec} second(s).`,
      429,
      { retryAfterSeconds: retryAfterSec }
    );
  }

  return {
    limit: maxRequests,
    remaining: Math.max(0, maxRequests - existing.count),
    resetAt: existing.resetAt,
  };
}
