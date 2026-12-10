import type { NextRequest } from 'next/server';
import { deleteInvoiceById, getInvoiceById } from '@/services/invoice.service';
import { handleRouteError, ok } from '@/utils/api-response';
import {
  assertDemoAccess,
  getPublicDemoCallerContext,
} from '@/utils/auth';
import { enforceRateLimit } from '@/utils/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const rate = enforceRateLimit(request, 'detail');
    assertDemoAccess(request);
    const callerContext = getPublicDemoCallerContext(request);

    const { id } = await context.params;
    const invoice = await getInvoiceById(id, callerContext);

    return ok('Invoice retrieved successfully', invoice, 200, {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
    });
  } catch (error: unknown) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const rate = enforceRateLimit(request, 'delete');
    assertDemoAccess(request);
    const callerContext = getPublicDemoCallerContext(request);

    const { id } = await context.params;
    const result = await deleteInvoiceById(id, callerContext);

    return ok('Invoice deleted successfully', result, 200, {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
    });
  } catch (error: unknown) {
    return handleRouteError(error);
  }
}
