'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppShell } from '@/components/AppShell';
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  InboxIcon,
  InfoIcon,
  Loader2Icon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
  XCircleIcon,
} from '@/components/Icons';
import { StatusBadge } from '@/components/StatusBadge';
import { formatIsoDateDisplay, formatMoney } from '@/lib/formatters';
import type { InvoiceDto } from '@/services/invoice.service';
import { INVOICE_STATUSES, type InvoiceStatus } from '@/types/invoice.types';

interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

interface InvoiceHistoryClientProps {
  initialItems: InvoiceDto[];
  initialPagination: PaginationMeta;
  initialError?: string | null;
}

const STATUS_OPTION_LABELS: Record<InvoiceStatus, string> = {
  READY_FOR_REVIEW: 'Ready for Review',
  NEEDS_REVIEW: 'Needs Review',
  POSSIBLE_DUPLICATE: 'Possible Duplicate',
  BLOCKED: 'Blocked',
  REVIEWED: 'Reviewed',
  ON_HOLD: 'On Hold',
};

export function InvoiceHistoryClient({
  initialItems,
  initialPagination,
  initialError = null,
}: InvoiceHistoryClientProps) {
  const [items, setItems] = useState<InvoiceDto[]>(initialItems);
  const [pagination, setPagination] = useState<PaginationMeta>(initialPagination);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState<number>(initialPagination.page);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InvoiceDto | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const isFirstRender = useRef(true);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!deleteTarget) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) {
        setDeleteTarget(null);
        lastTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteTarget, isDeleting]);

  const fetchInvoices = useCallback(
    async (params: { q: string; status: string; page: number }) => {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const search = new URLSearchParams();
        if (params.q.trim()) search.set('q', params.q.trim());
        if (params.status) search.set('status', params.status);
        search.set('page', String(params.page));
        search.set('limit', String(pagination.limit || 20));

        const res = await fetch(`/api/workspace/invoices?${search.toString()}`);
        const payload = (await res.json()) as {
          success: boolean;
          data?: { items: InvoiceDto[]; pagination: PaginationMeta };
          error?: { message?: string };
        };

        if (!res.ok || !payload.success || !payload.data) {
          setErrorMessage(
            payload.error?.message ??
              'The server could not fetch invoice history from the database.'
          );
          return;
        }

        setItems(payload.data.items);
        setPagination(payload.data.pagination);
      } catch {
        setErrorMessage(
          'Unable to reach the server. Check your connection and try again.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [pagination.limit]
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const timer = setTimeout(() => {
      void fetchInvoices({ q: searchQuery, status: statusFilter, page });
    }, 220);

    return () => clearTimeout(timer);
  }, [searchQuery, statusFilter, page, fetchInvoices]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('');
    setPage(1);
  };

  const openDeleteDialog = (
    item: InvoiceDto,
    triggerEl: HTMLButtonElement | null
  ) => {
    if (item.status === 'REVIEWED' || isDeleting) return;
    setActionFeedback(null);
    lastTriggerRef.current = triggerEl;
    setDeleteTarget(item);
  };

  const closeDeleteDialog = () => {
    if (isDeleting) return;
    setDeleteTarget(null);
    lastTriggerRef.current?.focus();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setActionFeedback(null);

    const targetNumber =
      deleteTarget.effectiveData.invoiceNumber ?? deleteTarget.originalFilename;

    try {
      const res = await fetch(`/api/workspace/invoices/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const payload = (await res.json()) as {
        success: boolean;
        message?: string;
        error?: { message?: string };
      };

      if (!res.ok || !payload.success) {
        setActionFeedback({
          type: 'error',
          message:
            payload.error?.message ?? 'Unable to delete the selected invoice.',
        });
        setIsDeleting(false);
        setDeleteTarget(null);
        return;
      }

      setDeleteTarget(null);
      setIsDeleting(false);

      setActionFeedback({
        type: 'success',
        message: `Invoice "${targetNumber}" was deleted successfully.`,
      });

      const nextPage = items.length === 1 && page > 1 ? page - 1 : page;
      if (nextPage !== page) {
        setPage(nextPage);
      } else {
        await fetchInvoices({ q: searchQuery, status: statusFilter, page: nextPage });
      }
    } catch {
      setIsDeleting(false);
      setDeleteTarget(null);
      setActionFeedback({
        type: 'error',
        message:
          'Network error while deleting invoice. Check your connection and try again.',
      });
    }
  };

  const startIndex =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(
    pagination.totalItems,
    (pagination.page - 1) * pagination.limit + items.length
  );

  return (
    <AppShell
      activeNav="history"
      breadcrumbs={[
        { label: 'InvoiceGuard', href: '/' },
        { label: 'Invoice History' },
      ]}
      title="Invoice History"
      subtitle="View previously processed invoices and their verification status."
      headerActions={
        <Link
          href="/"
          className="inline-flex items-center gap-sm px-md py-sm rounded bg-primary text-on-primary hover:bg-on-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors duration-state-change ease-state-change"
        >
          <UploadIcon className="w-4 h-4" />
          <span className="font-label text-label-lg">Upload Invoice</span>
        </Link>
      }
    >
      <main className="flex-1 min-w-0 p-md lg:p-lg max-w-7xl w-full mx-auto flex flex-col gap-lg">
        {/* Synthetic-Only Public Demo Notice */}
        <div
          role="note"
          className="flex items-start gap-sm p-md rounded bg-primary-container border border-outline text-on-primary-container"
        >
          <InfoIcon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <span className="font-body text-body-sm">
            Public Demo Notice: Upload synthetic invoices only. Do not upload
            real, personal, or confidential financial documents. Only verified
            baseline samples and invoices uploaded in your current browser session
            are shown.
          </span>
        </div>

        {/* Search & Filters Bar */}
        <search>
          <section
            aria-label="Search and filter invoices"
            className="bg-surface border border-outline rounded p-md flex flex-col md:flex-row items-stretch md:items-end gap-md"
          >
            <label className="flex-1 flex flex-col gap-xs">
              <span className="font-label text-label-md text-on-surface">
                Search invoices
              </span>
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="absolute left-sm text-on-surface-variant pointer-events-none"
                >
                  <SearchIcon className="w-4 h-4" />
                </span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search by vendor name or invoice number"
                  className="w-full pl-xl pr-sm py-sm rounded border border-outline-strong bg-surface text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
                />
              </div>
            </label>

            <label className="w-full md:w-56 flex flex-col gap-xs">
              <span className="font-label text-label-md text-on-surface">
                Review status
              </span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full px-sm py-sm rounded border border-outline-strong bg-surface text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
              >
                <option value="">All</option>
                {INVOICE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_OPTION_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center justify-center gap-xs px-md py-sm rounded bg-transparent text-primary hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="font-label text-label-lg">Clear Filters</span>
            </button>
          </section>
        </search>

        {/* Action Feedback Banner */}
        {actionFeedback && (
          <div
            role="alert"
            className={`p-md rounded border flex items-start justify-between gap-md ${
              actionFeedback.type === 'success'
                ? 'bg-success-container border-success text-on-success-container'
                : 'bg-error-container border-error text-on-error-container'
            }`}
          >
            <div className="flex items-start gap-sm">
              {actionFeedback.type === 'success' ? (
                <CheckCircle2Icon className="w-4 h-4 text-success shrink-0 mt-0.5" />
              ) : (
                <XCircleIcon className="w-4 h-4 text-error shrink-0 mt-0.5" />
              )}
              <span className="font-body text-body-md">{actionFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="font-label text-label-md hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Error State */}
        {errorMessage && !isLoading && (
          <section
            role="alert"
            className="bg-surface border border-outline rounded p-xl flex flex-col items-center justify-center text-center gap-md"
          >
            <div
              className="w-12 h-12 rounded bg-error-container text-error flex items-center justify-center"
              aria-hidden="true"
            >
              <AlertCircleIcon className="w-6 h-6" />
            </div>
            <div className="flex flex-col gap-xs max-w-md">
              <h2 className="font-title text-title-md text-on-surface">
                Unable to load invoice records
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {errorMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void fetchInvoices({ q: searchQuery, status: statusFilter, page })
              }
              className="inline-flex items-center gap-xs px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RefreshCwIcon className="w-4 h-4" />
              <span className="font-label text-label-lg">Retry</span>
            </button>
          </section>
        )}

        {/* Loading State */}
        {isLoading && (
          <section
            aria-label="Loading invoice records"
            className="bg-surface border border-outline rounded overflow-hidden"
          >
            <div
              role="status"
              aria-live="polite"
              className="p-md border-b border-outline bg-surface-container flex items-center gap-sm text-on-surface"
            >
              <Loader2Icon className="w-4 h-4 text-primary animate-spin shrink-0" />
              <span className="font-body text-body-sm">
                Loading invoice records from backend...
              </span>
            </div>
            <div className="divide-y divide-outline">
              {[0, 1, 2].map((row) => (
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
        )}

        {/* Empty State */}
        {!isLoading && !errorMessage && items.length === 0 && (
          <section className="bg-surface border border-outline rounded p-2xl flex flex-col items-center justify-center text-center gap-md">
            <div
              className="w-12 h-12 rounded bg-surface-container text-on-surface-variant flex items-center justify-center"
              aria-hidden="true"
            >
              <InboxIcon className="w-6 h-6" />
            </div>
            <div className="flex flex-col gap-xs max-w-sm">
              <h2 className="font-title text-title-md text-on-surface">
                No invoices found.
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {searchQuery || statusFilter
                  ? 'No stored invoices match the active search or status filter.'
                  : 'Upload an invoice to begin verification.'}
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-sm px-md py-sm rounded bg-primary text-on-primary hover:bg-on-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <UploadIcon className="w-4 h-4" />
              <span className="font-label text-label-lg">Upload Invoice</span>
            </Link>
          </section>
        )}

        {/* Invoice History Table + Pagination */}
        {!isLoading && !errorMessage && items.length > 0 && (
          <section className="flex flex-col gap-md">
            <div
              tabIndex={0}
              role="region"
              aria-label="Invoice history records"
              className="w-full overflow-x-auto bg-surface border border-outline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <table className="w-full text-left border-collapse min-w-[1060px]">
                <thead className="bg-surface-container border-b border-outline">
                  <tr>
                    <th scope="col" className="px-md py-sm text-on-surface whitespace-nowrap">
                      <span className="font-label text-label-md">Invoice number</span>
                    </th>
                    <th scope="col" className="px-md py-sm text-on-surface whitespace-nowrap">
                      <span className="font-label text-label-md">Vendor name</span>
                    </th>
                    <th scope="col" className="px-md py-sm text-on-surface whitespace-nowrap">
                      <span className="font-label text-label-md">Invoice date</span>
                    </th>
                    <th
                      scope="col"
                      className="px-md py-sm text-on-surface text-right whitespace-nowrap"
                    >
                      <span className="font-label text-label-md">Total amount</span>
                    </th>
                    <th scope="col" className="px-md py-sm text-on-surface whitespace-nowrap">
                      <span className="font-label text-label-md">Review status</span>
                    </th>
                    <th scope="col" className="px-md py-sm text-on-surface whitespace-nowrap">
                      <span className="font-label text-label-md">Uploaded date</span>
                    </th>
                    <th
                      scope="col"
                      className="px-md py-sm text-on-surface text-right whitespace-nowrap min-w-[164px]"
                    >
                      <span className="font-label text-label-md">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline bg-surface">
                  {items.map((item) => {
                    const data = item.effectiveData;
                    const isReviewed = item.status === 'REVIEWED';
                    const displayNumber = data.invoiceNumber ?? 'Not Provided';
                    const displayVendor = data.vendorName ?? item.originalFilename;
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-background transition-colors duration-state-change"
                      >
                        <td className="px-md py-sm tabular-nums whitespace-nowrap">
                          <span className="font-label text-label-lg text-on-surface">
                            {displayNumber}
                          </span>
                        </td>
                        <td className="px-md py-sm">
                          <span className="font-body text-body-md text-on-surface">
                            {displayVendor}
                          </span>
                        </td>
                        <td className="px-md py-sm tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-on-surface-variant">
                            {formatIsoDateDisplay(data.invoiceDate, 'short')}
                          </span>
                        </td>
                        <td className="px-md py-sm text-right tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-on-surface">
                            {formatMoney(data.totalAmount, data.currency)}
                          </span>
                        </td>
                        <td className="px-md py-sm whitespace-nowrap">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-md py-sm tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-on-surface-variant">
                            {formatIsoDateDisplay(item.createdAt, 'short')}
                          </span>
                        </td>
                        <td className="px-md py-sm text-right whitespace-nowrap min-w-[164px]">
                          <div className="inline-flex items-center justify-end gap-sm">
                            <Link
                              href={`/invoices/${item.id}`}
                              className="font-label text-label-lg text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                            >
                              View Invoice
                            </Link>
                            <button
                              type="button"
                              disabled={isReviewed || isDeleting}
                              title={
                                isReviewed
                                  ? 'Confirmed REVIEWED invoices cannot be deleted'
                                  : `Delete invoice ${displayNumber}`
                              }
                              aria-label={
                                isReviewed
                                  ? `Delete disabled for confirmed invoice ${displayNumber}`
                                  : `Delete invoice ${displayNumber}`
                              }
                              onClick={(e) => openDeleteDialog(item, e.currentTarget)}
                              className={`inline-flex items-center justify-center w-8 h-8 rounded border transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error ${
                                isReviewed
                                  ? 'border-outline bg-background text-on-surface-variant opacity-40 cursor-not-allowed'
                                  : 'border-outline text-error hover:bg-error-container hover:border-error'
                              }`}
                            >
                              <Trash2Icon className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <nav
              aria-label="Invoice history pagination"
              className="flex flex-wrap items-center justify-between gap-md bg-surface border border-outline rounded px-md py-sm"
            >
              <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                Showing {startIndex}–{endIndex} of {pagination.totalItems} invoice
                {pagination.totalItems === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-xs">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={`px-sm py-xs rounded border border-outline text-label-md font-label ${
                    pagination.page <= 1
                      ? 'bg-background text-on-surface-variant cursor-not-allowed'
                      : 'bg-surface text-on-surface hover:bg-surface-container'
                  }`}
                >
                  Previous
                </button>
                <span className="px-sm py-xs rounded border border-outline bg-primary-container text-on-primary-container text-label-md font-label tabular-nums">
                  {pagination.page} / {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() =>
                    setPage((p) => Math.min(pagination.totalPages, p + 1))
                  }
                  className={`px-sm py-xs rounded border border-outline text-label-md font-label ${
                    pagination.page >= pagination.totalPages
                      ? 'bg-background text-on-surface-variant cursor-not-allowed'
                      : 'bg-surface text-on-surface hover:bg-surface-container'
                  }`}
                >
                  Next
                </button>
              </div>
            </nav>
          </section>
        )}
      </main>

      {/* Portal-mounted Delete Confirmation Modal */}
      {deleteTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                closeDeleteDialog();
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-md bg-on-background/50 overflow-y-auto"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-invoice-dialog-title"
              className="w-full max-w-[440px] rounded border border-outline bg-surface p-lg text-on-surface shadow-lg"
            >
              <div className="flex flex-col gap-md">
                <div className="flex items-start gap-sm">
                  <div
                    className="w-10 h-10 rounded bg-error-container text-error flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <Trash2Icon className="w-5 h-5" />
                  </div>
                  <div className="flex flex-col gap-xs min-w-0 flex-1">
                    <h2
                      id="delete-invoice-dialog-title"
                      className="font-headline text-headline-md text-on-surface"
                    >
                      Delete Invoice Record?
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      This permanently removes the invoice record from InvoiceGuard.
                      This action cannot be undone.
                    </p>
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-xs rounded border border-outline bg-background p-sm">
                  <div className="flex items-start justify-between gap-md">
                    <dt className="font-label text-label-md text-on-surface-variant shrink-0">
                      Invoice number
                    </dt>
                    <dd className="font-label text-label-lg text-on-surface tabular-nums text-right break-words">
                      {deleteTarget.effectiveData.invoiceNumber ?? 'Not Provided'}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-md">
                    <dt className="font-label text-label-md text-on-surface-variant shrink-0">
                      Vendor name
                    </dt>
                    <dd className="font-body text-body-sm text-on-surface text-right break-words">
                      {deleteTarget.effectiveData.vendorName ??
                        deleteTarget.originalFilename}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-end gap-sm pt-xs">
                  <button
                    type="button"
                    autoFocus
                    disabled={isDeleting}
                    onClick={closeDeleteDialog}
                    className="px-md py-sm rounded border border-outline-strong bg-surface text-on-surface hover:bg-surface-container font-label text-label-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleConfirmDelete()}
                    className="inline-flex items-center gap-xs px-md py-sm rounded bg-error text-on-error hover:opacity-90 font-label text-label-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2Icon className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2Icon className="w-4 h-4" />
                    )}
                    <span>{isDeleting ? 'Deleting...' : 'Delete Invoice'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </AppShell>
  );
}
