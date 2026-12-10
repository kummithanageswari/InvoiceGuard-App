import { cookies, headers } from 'next/headers';
import { InvoiceHistoryClient } from '@/components/InvoiceHistoryClient';
import { listInvoices } from '@/services/invoice.service';
import {
  DEMO_SESSION_COOKIE_NAME,
  resolveSsrCallerContext,
} from '@/utils/auth';

export const dynamic = 'force-dynamic';

export default async function InvoiceHistoryPage() {
  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
  const callerContext = resolveSsrCallerContext({
    host: headerStore.get('host'),
    headers: headerStore,
    sessionCookieValue: cookieStore.get(DEMO_SESSION_COOKIE_NAME)?.value,
  });

  let result: Awaited<ReturnType<typeof listInvoices>> | null = null;
  let errorMessage: string | null = null;

  try {
    result = await listInvoices({ page: 1, limit: 20 }, callerContext);
  } catch (error: unknown) {
    errorMessage =
      error instanceof Error
        ? error.message
        : 'Unable to fetch invoice records from the database.';
  }

  if (result) {
    return (
      <InvoiceHistoryClient
        initialItems={result.items}
        initialPagination={result.pagination}
      />
    );
  }

  return (
    <InvoiceHistoryClient
      initialItems={[]}
      initialPagination={{ page: 1, limit: 20, totalItems: 0, totalPages: 1 }}
      initialError={errorMessage}
    />
  );
}
