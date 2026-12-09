import { NextRequest, NextResponse } from 'next/server';
import {
  extractDemoToken,
  isLocalDevAuthBypassActive,
  isPublicDemoModeEnabled,
  verifyDemoTokenMatch,
} from '@/utils/auth';

/**
 * Protects UI routes (/, /invoices, /invoices/[id]) and /api/workspace/*
 * when deployed publicly (unless PUBLIC_DEMO_MODE=true or explicitly configured
 * local development mode) using standard HTTP Basic / Bearer authorization.
 */
export function proxy(request: NextRequest) {
  const host = request.headers.get('host');
  if (isLocalDevAuthBypassActive(host) || isPublicDemoModeEnabled()) {
    return NextResponse.next();
  }

  const token = extractDemoToken(request);
  if (token) {
    try {
      if (verifyDemoTokenMatch(token)) {
        return NextResponse.next();
      }
    } catch {
      return new NextResponse(
        JSON.stringify({
          success: false,
          error: {
            code: 'CONFIGURATION_ERROR',
            message: 'Server access configuration is invalid.',
          },
        }),
        { status: 503, headers: { 'content-type': 'application/json' } }
      );
    }
  }

  const isApiRoute = request.nextUrl.pathname.startsWith('/api/');
  if (isApiRoute) {
    return new NextResponse(
      JSON.stringify({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message:
            'Workspace authorization required. Provide Authorization: Bearer <token>, HTTP Basic auth, or x-demo-token.',
        },
      }),
      {
        status: 401,
        headers: {
          'content-type': 'application/json',
          'WWW-Authenticate': 'Basic realm="InvoiceGuard Workspace"',
        },
      }
    );
  }

  return new NextResponse('Authentication required to access InvoiceGuard.', {
    status: 401,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'WWW-Authenticate': 'Basic realm="InvoiceGuard Workspace"',
    },
  });
}

export const config = {
  matcher: ['/', '/invoices', '/invoices/:path*', '/api/workspace/:path*'],
};
