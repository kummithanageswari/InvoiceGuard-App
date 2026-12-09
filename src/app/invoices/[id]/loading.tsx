import { AppShell } from '@/components/AppShell';
import { Loader2Icon } from '@/components/Icons';

export default function InvoiceReviewLoading() {
  return (
    <AppShell
      activeNav="history"
      breadcrumbs={[
        { label: 'InvoiceGuard', href: '/' },
        { label: 'Invoice History', href: '/invoices' },
        { label: 'Loading...' },
      ]}
      title="Review Invoice"
      subtitle="Compare the original invoice with extracted information before confirming the record."
    >
      <main className="flex-1 p-md lg:p-lg flex flex-col gap-lg">
        <div
          role="status"
          aria-live="polite"
          className="bg-surface border border-outline rounded p-md flex items-center gap-sm text-on-surface"
        >
          <Loader2Icon className="w-4 h-4 text-primary animate-spin shrink-0" />
          <span className="font-body text-body-md">
            Loading invoice details and validation checks from backend...
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-lg items-start">
          <div className="bg-surface border border-outline rounded p-lg min-h-[480px] animate-pulse flex flex-col gap-md">
            <div className="h-5 w-40 bg-surface-container rounded" />
            <div className="flex-1 bg-background rounded border border-outline" />
          </div>

          <div className="flex flex-col gap-lg">
            {[0, 1, 2].map((card) => (
              <div
                key={card}
                className="bg-surface border border-outline rounded p-lg animate-pulse flex flex-col gap-md"
              >
                <div className="h-5 w-48 bg-surface-container rounded" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
                  <div className="h-10 bg-surface-container rounded" />
                  <div className="h-10 bg-surface-container rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
