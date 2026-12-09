import type { NextRequest } from 'next/server';
import { PATCH as backendReviewInvoice } from '@/app/api/invoices/[id]/review/route';
import {
  buildAuthorizedServerRequest,
  handleWorkspaceProxyError,
} from '@/utils/workspace-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authedReq = buildAuthorizedServerRequest(request, true);
    return await backendReviewInvoice(authedReq, context);
  } catch (error: unknown) {
    return handleWorkspaceProxyError(error);
  }
}
