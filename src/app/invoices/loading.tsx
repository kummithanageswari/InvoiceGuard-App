import { AppShell } from '@/components/AppShell';
import { Loader2Icon } from '@/components/Icons';

export default function InvoiceHistoryLoading() {
  return (
    <AppShell
      activeNav="history"
      breadcrumbs={[
        { label: 'InvoiceGuard', href: '/' },
        { label: 'Invoice History' },
      ]}
      title="Invoice History"
      subtitle="View previously processed invoices and their verification status."
    >
      <main className="flex-1 min-w-0 p-md lg:p-lg max-w-7xl w-full mx-auto flex flex-col gap-lg">
        <div
          role="status"
          aria-live="polite"
          className="bg-surface border border-outline rounded p-md flex items-center gap-sm text-on-surface"
        >
          <Loader2Icon className="w-4 h-4 text-primary animate-spin shrink-0" />
          <span className="font-body text-body-md">
            Loading invoice history from backend...
          </span>
        </div>

        <section
          aria-label="Loading invoice records"
          className="bg-surface border border-outline rounded overflow-hidden"
        >
          <div className="p-md border-b border-outline bg-surface-container">
            <div className="h-4 w-48 bg-outline rounded animate-pulse" />
          </div>
          <div className="divide-y divide-outline">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="p-md flex items-center justify-between gap-md animate-pulse"
              >
                <div className="h-4 w-28 bg-surface-container rounded" />
                <div className="h-4 w-48 bg-surface-container rounded" />
                <div className="h-4 w-24 bg-surface-container rounded" />
                <div className="h-4 w-20 bg-surface-container rounded" />
                <div className="h-6 w-28 bg-surface-container rounded" />
                <div className="h-4 w-24 bg-surface-container rounded" />
                <div className="h-4 w-20 bg-surface-container rounded" />
              </div>
            ))}
          </div>
        </section>
      </main>
    </AppShell>
  );
}
