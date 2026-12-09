import type { NextRequest } from 'next/server';
import { getEnvHealthStatus } from '@/lib/env';
import { verifyConfiguredGeminiModel } from '@/lib/gemini';
import { getDatabaseHealth } from '@/lib/mongodb';
import { fail, ok } from '@/utils/api-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const envStatus = getEnvHealthStatus();
  const checkGemini = request.nextUrl.searchParams.get('checkGemini') === 'true';

  const canCheckDb = !envStatus.missingOrInvalidKeys.includes('MONGODB_URI');
  const database = canCheckDb
    ? await getDatabaseHealth()
    : { status: 'down' as const, error: 'MONGODB_URI is not configured.' };

  if (!envStatus.configured) {
    return fail(
      'CONFIGURATION_ERROR',
      'Backend environment configuration is incomplete.',
      503,
      {
        status: 'degraded',
        environment: envStatus,
        database,
      }
    );
  }
  let gemini: {
    status: 'up' | 'down' | 'not-checked';
    model?: string;
    supportsDocumentInput?: boolean;
    supportsStructuredOutput?: boolean;
    error?: string;
  } = {
    status: 'not-checked',
  };

  if (checkGemini) {
    try {
      const verification = await verifyConfiguredGeminiModel();
      gemini = {
        status: verification.verified ? 'up' : 'down',
        model: verification.model,
        supportsDocumentInput: verification.supportsDocumentInput,
        supportsStructuredOutput: verification.supportsStructuredOutput,
      };
    } catch (error: unknown) {
      gemini = {
        status: 'down',
        error:
          error instanceof Error ? error.message : 'Gemini model verification failed.',
      };
    }
  }

  const healthy =
    database.status === 'up' && (!checkGemini || gemini.status === 'up');

  if (!healthy) {
    return fail(
      'HEALTH_CHECK_DEGRADED',
      'One or more backend dependencies are unhealthy.',
      503,
      {
        status: 'degraded',
        timestamp: new Date().toISOString(),
        environment: envStatus,
        database,
        gemini,
      }
    );
  }

  return ok('InvoiceGuard backend is healthy.', {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    environment: envStatus,
    database,
    gemini,
  });
}
