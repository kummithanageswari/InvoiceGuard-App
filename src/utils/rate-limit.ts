import type { NextRequest } from 'next/server';
import { getRateLimitEnv } from '@/lib/env';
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

export function enforceRateLimit(
  request: NextRequest,
  bucketPrefix = 'api'
): RateLimitResult {
  const { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS } = getRateLimitEnv();
  const now = Date.now();
  const key = `${bucketPrefix}:${getClientIdentifier(request)}`;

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
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    };
    store.set(key, fresh);
    return {
      limit: RATE_LIMIT_MAX_REQUESTS,
      remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - 1),
      resetAt: fresh.resetAt,
    };
  }

  existing.count += 1;
  if (existing.count > RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new AppError(
      'RATE_LIMITED',
      `Rate limit exceeded. Try again in ${retryAfterSec} second(s).`,
      429,
      { retryAfterSeconds: retryAfterSec }
    );
  }

  return {
    limit: RATE_LIMIT_MAX_REQUESTS,
    remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - existing.count),
    resetAt: existing.resetAt,
  };
}
