import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { AlertCircleIcon, ArrowLeftIcon } from '@/components/Icons';
import { InvoiceReviewClient } from '@/components/InvoiceReviewClient';
import { getInvoiceById } from '@/services/invoice.service';
import { AppError } from '@/utils/api-response';
import {
  DEMO_SESSION_COOKIE_NAME,
  resolveSsrCallerContext,
} from '@/utils/auth';

export const dynamic = 'force-dynamic';

export default async function InvoiceReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, headerStore, cookieStore] = await Promise.all([
    params,
    headers(),
    cookies(),
  ]);
  const callerContext = resolveSsrCallerContext({
    host: headerStore.get('host'),
    headers: headerStore,
    sessionCookieValue: cookieStore.get(DEMO_SESSION_COOKIE_NAME)?.value,
  });

  let invoice = null;
  let errorMessage = 'Unable to load the requested invoice record.';

  try {
    invoice = await getInvoiceById(id, callerContext);
  } catch (error: unknown) {
    if (error instanceof AppError) {
      if (error.statusCode === 404) {
        notFound();
      }
      errorMessage = error.message;
    }
  }

  if (invoice) {
    return <InvoiceReviewClient initialInvoice={invoice} />;
  }

  return (
    <AppShell
      activeNav="history"
      breadcrumbs={[
        { label: 'InvoiceGuard', href: '/' },
        { label: 'Invoice History', href: '/invoices' },
        { label: 'Unavailable' },
      ]}
      title="Review Invoice"
      subtitle="Compare the original invoice with extracted information before confirming the record."
    >
      <main className="flex-1 p-md lg:p-lg max-w-4xl w-full mx-auto">
        <section
          role="alert"
          className="bg-surface border border-outline rounded p-xl flex flex-col items-center text-center gap-md"
        >
          <div className="w-12 h-12 rounded bg-error-container text-error flex items-center justify-center">
            <AlertCircleIcon className="w-6 h-6" />
          </div>
          <div className="flex flex-col gap-xs max-w-md">
            <h2 className="font-title text-title-md text-on-surface">
              Invoice Record Unavailable
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {errorMessage}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-sm">
            <Link
              href="/invoices"
              className="inline-flex items-center gap-xs px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container font-label text-label-lg"
            >
              <ArrowLeftIcon className="w-4 h-4" />
              <span>Back to Invoice History</span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-xs px-md py-sm rounded bg-primary text-on-primary hover:bg-on-primary-container font-label text-label-lg"
            >
              <span>Upload Invoice</span>
            </Link>
          </div>
        </section>
      </main>
    </AppShell>
  );
}
