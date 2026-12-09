import type { NextRequest } from 'next/server';
import {
  DELETE as backendDeleteInvoice,
  GET as backendGetInvoice,
} from '@/app/api/invoices/[id]/route';
import {
  buildAuthorizedServerRequest,
  handleWorkspaceProxyError,
} from '@/utils/workspace-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authedReq = buildAuthorizedServerRequest(request, false);
    return await backendGetInvoice(authedReq, context);
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authedReq = buildAuthorizedServerRequest(request, true);
    return await backendDeleteInvoice(authedReq, context);
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}
