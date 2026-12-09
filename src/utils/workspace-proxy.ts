import { NextRequest, NextResponse } from 'next/server';
import { getAuthEnv } from '@/lib/env';
import { AppError, fail } from '@/utils/api-response';
import {
  DEMO_SESSION_COOKIE_NAME,
  INTERNAL_DEMO_SESSION_HASH_HEADER,
  INTERNAL_PUBLIC_DEMO_HEADER,
  assertDemoAccess,
  createSignedDemoSessionCookieValue,
  extractDemoToken,
  isLocalDevAuthBypassActive,
  isPublicDemoModeEnabled,
  verifyDemoTokenMatch,
  verifySignedDemoSessionCookieValue,
} from '@/utils/auth';

export interface PreparedWorkspaceRequest {
  request: NextRequest;
  isPublicDemoVisitor: boolean;
  demoSessionCookieToSet: string | null;
}

function assertSameOriginWorkspaceRequest(
  request: NextRequest,
  host: string | null
): void {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    throw new AppError(
      'FORBIDDEN_ORIGIN',
      'Cross-site workspace requests are not allowed.',
      403
    );
  }

  const origin = request.headers.get('origin');
  if (origin && host) {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError('FORBIDDEN_ORIGIN', 'Invalid request origin.', 403);
    }
    if (originHost !== host) {
      throw new AppError(
        'FORBIDDEN_ORIGIN',
        'Cross-origin workspace requests are not allowed.',
        403
      );
    }
  }
}

function hasValidProvidedDemoToken(request: NextRequest): boolean {
  const providedToken = extractDemoToken(request);
  if (!providedToken) return false;
  try {
    return verifyDemoTokenMatch(providedToken);
  } catch {
    return false;
  }
}

/**
 * Proxies browser BFF requests to backend route handlers while keeping
 * DEMO_ACCESS_TOKEN and API keys strictly server-side.
 * - When PUBLIC_DEMO_MODE=false (default): requires HTTP Basic / Bearer /
 *   x-demo-token authorization except in explicitly configured localhost dev mode.
 * - When PUBLIC_DEMO_MODE=true: allows browser workspace access without login,
 *   enforces same-origin CSRF checks on mutations, and scopes unauthenticated
 *   writes/deletes via signed HttpOnly session cookies so existing baseline
 *   records remain protected against unauthorized modification or deletion.
 */
export function prepareAuthorizedWorkspaceRequest(
  request: NextRequest,
  requireSameOriginCheck = false,
  options?: { issueDemoSessionIfMissing?: boolean }
): PreparedWorkspaceRequest {
  const host = request.headers.get('host');
  const localDevBypass = isLocalDevAuthBypassActive(host);
  const publicDemoMode = isPublicDemoModeEnabled();
  const hasPrivilegedToken =
    localDevBypass || (publicDemoMode ? hasValidProvidedDemoToken(request) : false);

  if (!localDevBypass && !publicDemoMode) {
    assertDemoAccess(request);
  }

  if (requireSameOriginCheck) {
    assertSameOriginWorkspaceRequest(request, host);
  }

  const { DEMO_ACCESS_TOKEN } = getAuthEnv();
  const headers = new Headers(request.headers);
  // Strip internal trust headers so external clients cannot spoof public-demo scoping.
  headers.delete(INTERNAL_PUBLIC_DEMO_HEADER);
  headers.delete(INTERNAL_DEMO_SESSION_HASH_HEADER);
  headers.set('authorization', `Bearer ${DEMO_ACCESS_TOKEN}`);

  const isPublicDemoVisitor = publicDemoMode && !hasPrivilegedToken;
  let demoSessionCookieToSet: string | null = null;

  if (isPublicDemoVisitor) {
    headers.set(INTERNAL_PUBLIC_DEMO_HEADER, 'true');
    const existingCookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)?.value;
    const verifiedSession = verifySignedDemoSessionCookieValue(existingCookie);

    if (verifiedSession) {
      headers.set(INTERNAL_DEMO_SESSION_HASH_HEADER, verifiedSession.sessionHash);
    } else if (options?.issueDemoSessionIfMissing) {
      const minted = createSignedDemoSessionCookieValue();
      headers.set(INTERNAL_DEMO_SESSION_HASH_HEADER, minted.sessionHash);
      demoSessionCookieToSet = minted.cookieValue;
    }
  }

  const forwardedRequest = new NextRequest(request.url, {
    method: request.method,
    headers,
    ...(request.body ? { body: request.body, duplex: 'half' } : {}),
  } as NonNullable<ConstructorParameters<typeof NextRequest>[1]>);

  return {
    request: forwardedRequest,
    isPublicDemoVisitor,
    demoSessionCookieToSet,
  };
}

export function buildAuthorizedServerRequest(
  request: NextRequest,
  requireSameOriginCheck = false
): NextRequest {
  return prepareAuthorizedWorkspaceRequest(request, requireSameOriginCheck).request;
}

export function applyDemoSessionCookie(
  response: NextResponse,
  request: NextRequest,
  cookieValue: string | null
): NextResponse {
  if (!cookieValue) return response;

  const isHttps =
    request.nextUrl.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https';

  response.cookies.set(DEMO_SESSION_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24,
    secure: isHttps,
  });

  return response;
}

export function handleWorkspaceProxyError(error: unknown) {
  if (error instanceof AppError) {
    const res: NextResponse = fail(
      error.code,
      error.message,
      error.statusCode,
      error.details
    );
    if (error.statusCode === 401) {
      res.headers.set('WWW-Authenticate', 'Basic realm="InvoiceGuard Workspace"');
    }
    return res;
  }
  const message =
    error instanceof Error ? error.message : 'Workspace request failed.';
  return fail('WORKSPACE_PROXY_ERROR', message, 500);
}
