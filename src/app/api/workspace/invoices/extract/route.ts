import type { NextRequest } from 'next/server';
import { POST as backendExtractInvoice } from '@/app/api/invoices/extract/route';
import {
  applyDemoSessionCookie,
  handleWorkspaceProxyError,
  prepareAuthorizedWorkspaceRequest,
} from '@/utils/workspace-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const prepared = prepareAuthorizedWorkspaceRequest(request, true, {
      issueDemoSessionIfMissing: true,
    });
    const response = await backendExtractInvoice(prepared.request);
    if (response.ok) {
      applyDemoSessionCookie(
        response,
        request,
        prepared.demoSessionCookieToSet
      );
    }
    return response;
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}
