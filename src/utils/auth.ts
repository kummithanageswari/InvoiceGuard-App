import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getAuthEnv } from '@/lib/env';
import { AppError } from '@/utils/api-response';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export const DEMO_SESSION_COOKIE_NAME = 'ig_demo_session';
export const INTERNAL_PUBLIC_DEMO_HEADER = 'x-invoiceguard-public-demo';
export const INTERNAL_DEMO_SESSION_HASH_HEADER = 'x-invoiceguard-demo-session-hash';

export interface PublicDemoCallerContext {
  isPublicDemoVisitor: boolean;
  demoSessionHash: string | null;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function isPublicDemoModeEnabled(): boolean {
  return process.env.PUBLIC_DEMO_MODE?.trim().toLowerCase() === 'true';
}

function getDemoSessionSigningKey(): Buffer {
  const { DEMO_ACCESS_TOKEN } = getAuthEnv();
  return sha256Buffer(`invoiceguard-public-demo-session:${DEMO_ACCESS_TOKEN}`);
}

export function hashDemoSessionId(sessionId: string): string {
  return sha256Buffer(sessionId).toString('hex');
}

export function createSignedDemoSessionCookieValue(): {
  sessionId: string;
  sessionHash: string;
  cookieValue: string;
} {
  const sessionId = crypto.randomBytes(18).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getDemoSessionSigningKey())
    .update(sessionId, 'utf8')
    .digest('base64url');

  return {
    sessionId,
    sessionHash: hashDemoSessionId(sessionId),
    cookieValue: `${sessionId}.${signature}`,
  };
}

export function verifySignedDemoSessionCookieValue(
  cookieValue: string | null | undefined
): { sessionId: string; sessionHash: string } | null {
  if (!cookieValue) return null;
  const dotIndex = cookieValue.indexOf('.');
  if (dotIndex <= 0) return null;

  const sessionId = cookieValue.slice(0, dotIndex).trim();
  const providedSig = cookieValue.slice(dotIndex + 1).trim();
  if (!sessionId || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getDemoSessionSigningKey())
      .update(sessionId, 'utf8')
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }
    return {
      sessionId,
      sessionHash: hashDemoSessionId(sessionId),
    };
  } catch {
    return null;
  }
}

export function getPublicDemoCallerContext(
  request: NextRequest
): PublicDemoCallerContext {
  const isPublicDemoVisitor =
    request.headers.get(INTERNAL_PUBLIC_DEMO_HEADER) === 'true';
  const rawHash =
    request.headers.get(INTERNAL_DEMO_SESSION_HASH_HEADER)?.trim() || null;

  return {
    isPublicDemoVisitor,
    demoSessionHash:
      isPublicDemoVisitor && rawHash && /^[a-f0-9]{64}$/i.test(rawHash)
        ? rawHash
        : null,
  };
}

export function verifyDemoTokenMatch(providedToken: string): boolean {
  const { DEMO_ACCESS_TOKEN } = getAuthEnv();
  const expectedDigest = sha256Buffer(DEMO_ACCESS_TOKEN);
  const providedDigest = sha256Buffer(providedToken);
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

/**
 * Allows browser workspace access without prompting ONLY when explicitly
 * configured for local development (NODE_ENV=development, ALLOW_LOCAL_DEV_BYPASS=true,
 * non-Vercel environment, and localhost request host). Public deployments fail closed.
 */
export function isLocalDevAuthBypassActive(
  requestHost?: string | null
): boolean {
  if (process.env.NODE_ENV !== 'development') return false;
  if (process.env.VERCEL === '1' || process.env.VERCEL_ENV) return false;
  if (process.env.ALLOW_LOCAL_DEV_BYPASS !== 'true') return false;

  if (requestHost) {
    const trimmed = requestHost.trim().toLowerCase();
    const hostname = trimmed.startsWith('[')
      ? trimmed.slice(0, trimmed.indexOf(']') + 1)
      : trimmed.split(':')[0] ?? '';
    if (!LOCALHOST_HOSTNAMES.has(hostname)) {
      return false;
    }
  }

  return true;
}

export function extractBasicAuthPasswordOrUser(
  authHeader: string
): string | null {
  const basicMatch = /^Basic\s+(.+)$/i.exec(authHeader.trim());
  if (!basicMatch?.[1]) return null;
  try {
    const decoded = Buffer.from(basicMatch[1].trim(), 'base64').toString('utf8');
    const colonIdx = decoded.indexOf(':');
    if (colonIdx === -1) {
      return decoded.trim() || null;
    }
    const password = decoded.slice(colonIdx + 1).trim();
    const username = decoded.slice(0, colonIdx).trim();
    return password || username || null;
  } catch {
    return null;
  }
}

export function extractDemoTokenFromHeaders(headers: {
  get(name: string): string | null;
}): string | null {
  const authHeader = headers.get('authorization');
  if (authHeader) {
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (bearerMatch?.[1]) {
      return bearerMatch[1].trim();
    }

    const basicToken = extractBasicAuthPasswordOrUser(authHeader);
    if (basicToken) {
      return basicToken;
    }
  }

  const demoHeader = headers.get('x-demo-token');
  if (demoHeader && demoHeader.trim().length > 0) {
    return demoHeader.trim();
  }

  return null;
}

export function extractDemoToken(request: NextRequest): string | null {
  return extractDemoTokenFromHeaders(request.headers);
}

export function resolveSsrCallerContext(params: {
  host?: string | null;
  headers: { get(name: string): string | null };
  sessionCookieValue?: string | null;
}): PublicDemoCallerContext {
  if (isLocalDevAuthBypassActive(params.host)) {
    return { isPublicDemoVisitor: false, demoSessionHash: null };
  }

  const providedToken = extractDemoTokenFromHeaders(params.headers);
  if (providedToken) {
    try {
      if (verifyDemoTokenMatch(providedToken)) {
        return { isPublicDemoVisitor: false, demoSessionHash: null };
      }
    } catch {
      // Fall through to fail-closed or public demo context
    }
  }

  if (isPublicDemoModeEnabled()) {
    const verified = verifySignedDemoSessionCookieValue(params.sessionCookieValue);
    return {
      isPublicDemoVisitor: true,
      demoSessionHash: verified?.sessionHash ?? null,
    };
  }

  // Protected mode fallback if an SSR route is somehow evaluated without valid token
  return {
    isPublicDemoVisitor: true,
    demoSessionHash: null,
  };
}

export function assertDemoAccess(request: NextRequest): void {
  const providedToken = extractDemoToken(request);

  if (!providedToken) {
    throw new AppError(
      'UNAUTHORIZED',
      'Missing demo access token. Provide Authorization: Bearer <token>, HTTP Basic auth, or x-demo-token header.',
      401
    );
  }

  if (!verifyDemoTokenMatch(providedToken)) {
    throw new AppError('FORBIDDEN', 'Invalid demo access token.', 403);
  }
}
