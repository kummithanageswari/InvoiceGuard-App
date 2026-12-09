import { InvoiceHistoryClient } from '@/components/InvoiceHistoryClient';
import { listInvoices } from '@/services/invoice.service';

export const dynamic = 'force-dynamic';

export default async function InvoiceHistoryPage() {
  let result: Awaited<ReturnType<typeof listInvoices>> | null = null;
  let errorMessage: string | null = null;

  try {
    result = await listInvoices({ page: 1, limit: 20 });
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
