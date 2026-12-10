import type { NextRequest } from 'next/server';
import { invoiceListQuerySchema } from '@/schemas/invoice.schema';
import { listInvoices } from '@/services/invoice.service';
import { handleRouteError, ok } from '@/utils/api-response';
import {
  assertDemoAccess,
  getPublicDemoCallerContext,
} from '@/utils/auth';
import { enforceRateLimit } from '@/utils/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const rate = enforceRateLimit(request, 'list');
    assertDemoAccess(request);
    const callerContext = getPublicDemoCallerContext(request);

    const searchParams = request.nextUrl.searchParams;
    const query = invoiceListQuerySchema.parse({
      q: searchParams.get('q') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
    });

    const result = await listInvoices(query, callerContext);

    return ok('Invoices retrieved successfully', result, 200, {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
    });
  } catch (error: unknown) {
    return handleRouteError(error);
  }
}
