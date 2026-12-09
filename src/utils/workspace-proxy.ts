import { NextRequest, NextResponse } from 'next/server';
import { getAuthEnv } from '@/lib/env';
import { AppError, fail } from '@/utils/api-response';
import {
  assertDemoAccess,
  isLocalDevAuthBypassActive,
} from '@/utils/auth';

/**
 * Proxies browser BFF requests to backend route handlers while keeping
 * DEMO_ACCESS_TOKEN and API keys strictly server-side.
 * - In explicitly configured local development mode (localhost + ALLOW_LOCAL_DEV_BYPASS=true),
 *   same-origin CSRF checks protect mutating routes while allowing direct UI usage.
 * - In public deployments / production / test environments, valid Bearer, Basic,
 *   or x-demo-token authorization is strictly required on every workspace route.
 */
export function buildAuthorizedServerRequest(
  request: NextRequest,
  requireSameOriginCheck = false
): NextRequest {
  const host = request.headers.get('host');
  const localDevBypass = isLocalDevAuthBypassActive(host);

  if (!localDevBypass) {
    assertDemoAccess(request);
  }

  if (requireSameOriginCheck) {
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

  const { DEMO_ACCESS_TOKEN } = getAuthEnv();
  const headers = new Headers(request.headers);
  headers.set('authorization', `Bearer ${DEMO_ACCESS_TOKEN}`);

  return new NextRequest(request.url, {
    method: request.method,
    headers,
    ...(request.body ? { body: request.body, duplex: 'half' } : {}),
  } as NonNullable<ConstructorParameters<typeof NextRequest>[1]>);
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
