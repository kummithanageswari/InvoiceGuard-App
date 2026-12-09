import type { NextRequest } from 'next/server';
import { POST as backendExtractInvoice } from '@/app/api/invoices/extract/route';
import {
  buildAuthorizedServerRequest,
  handleWorkspaceProxyError,
} from '@/utils/workspace-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const authedReq = buildAuthorizedServerRequest(request, true);
    return await backendExtractInvoice(authedReq);
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}
