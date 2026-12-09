import type { NextRequest } from 'next/server';
import { GET as backendListInvoices } from '@/app/api/invoices/route';
import {
  buildAuthorizedServerRequest,
  handleWorkspaceProxyError,
} from '@/utils/workspace-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const authedReq = buildAuthorizedServerRequest(request, false);
    return await backendListInvoices(authedReq);
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}
