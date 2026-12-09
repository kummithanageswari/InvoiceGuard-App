import type { NextRequest } from 'next/server';
import { reviewRequestSchema } from '@/schemas/review.schema';
import { reviewInvoice } from '@/services/invoice.service';
import { AppError, handleRouteError, ok } from '@/utils/api-response';
import {
  assertDemoAccess,
  getPublicDemoCallerContext,
} from '@/utils/auth';
import { enforceRateLimit } from '@/utils/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const rate = enforceRateLimit(request, 'review');
    assertDemoAccess(request);
    const callerContext = getPublicDemoCallerContext(request);

    const { id } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError(
        'INVALID_JSON',
        'Request body must be valid JSON.',
        400
      );
    }

    const parsed = reviewRequestSchema.parse(body);
    const updated = await reviewInvoice(id, parsed, callerContext);

    const messageByAction = {
      revalidate: 'Invoice revalidated successfully',
      confirm: 'Invoice confirmed as REVIEWED',
      hold: 'Invoice placed ON_HOLD',
    } as const;

    return ok(messageByAction[parsed.action], updated, 200, {
      'X-RateLimit-Limit': String(rate.limit),
      'X-RateLimit-Remaining': String(rate.remaining),
    });
  } catch (error: unknown) {
    return handleRouteError(error);
  }
}
