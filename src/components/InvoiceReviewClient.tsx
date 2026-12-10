'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { DocumentPreviewPanel } from '@/components/DocumentPreviewPanel';
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  CopyIcon,
  ExternalLinkIcon,
  InfoIcon,
  Loader2Icon,
  MinusCircleIcon,
  PauseCircleIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  XCircleIcon,
} from '@/components/Icons';
import { StatusBadge, formatStatusLabel } from '@/components/StatusBadge';
import { loadEphemeralPreviewFile } from '@/lib/client-preview-cache';
import {
  computeLiveFinancialComparison,
  formatIsoDateDisplay,
  formatMoney,
  getCurrencySymbol,
  isLineItemValid,
} from '@/lib/formatters';
import type { InvoiceDto } from '@/services/invoice.service';
import {
  AMOUNT_BASES,
  DOCUMENT_TYPES,
  InvoiceData,
  InvoiceLineItem,
  LINE_ITEM_TYPES,
  SUPPORTED_CURRENCIES,
  TAX_STRUCTURES,
  ValidationState,
} from '@/types/invoice.types';

interface InvoiceReviewClientProps {
  initialInvoice: InvoiceDto;
}

type DiscrepancyClassification = 'extraction_mistake' | 'supplier_error';

function cloneInvoiceData(data: InvoiceData): InvoiceData {
  return {
    ...data,
    lineItems: data.lineItems.map((item) => ({ ...item })),
    taxBreakdown: data.taxBreakdown ? data.taxBreakdown.map((t) => ({ ...t })) : undefined,
    sourceEvidence: data.sourceEvidence
      ? data.sourceEvidence.map((s) => ({ ...s }))
      : undefined,
    mixedCurrencies: data.mixedCurrencies ? [...data.mixedCurrencies] : undefined,
    missingFields: data.missingFields ? [...data.missingFields] : undefined,
    informationalObservations: data.informationalObservations
      ? [...data.informationalObservations]
      : undefined,
    uncertainFields: [...data.uncertainFields],
    extractionWarnings: [...data.extractionWarnings],
  };
}

function formatLineMetaLabel(line: InvoiceLineItem): string | null {
  const parts: string[] = [];
  if (line.itemType && line.itemType !== 'charge') {
    parts.push(line.itemType.replace(/_/g, ' '));
  }
  if (line.amountBasis && line.amountBasis !== 'unknown') {
    parts.push(`${line.amountBasis} basis`);
  }
  return parts.length > 0 ? parts.join(' • ') : null;
}

function classifyBadgeText(state: ValidationState, severity?: string): string {
  if (state === 'not-checked') return 'NOT CHECKED';
  if (state === 'failed' || severity === 'error') return 'ERROR';
  if (state === 'warning' || severity === 'warning') return 'WARNING';
  if (severity === 'info') return 'INFO';
  return 'PASSED';
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function checkStateStyles(state: ValidationState): {
  bg: string;
  text: string;
} {
  switch (state) {
    case 'passed':
      return { bg: 'bg-surface', text: 'text-on-surface' };
    case 'warning':
      return { bg: 'bg-warning-container', text: 'text-on-warning-container' };
    case 'failed':
      return { bg: 'bg-error-container', text: 'text-on-error-container' };
    case 'not-checked':
      return { bg: 'bg-surface', text: 'text-on-surface' };
  }
}

export function InvoiceReviewClient({ initialInvoice }: InvoiceReviewClientProps) {
  const [invoice, setInvoice] = useState<InvoiceDto>(initialInvoice);
  const [formData, setFormData] = useState<InvoiceData>(() =>
    cloneInvoiceData(initialInvoice.effectiveData)
  );
  const [reviewNotes, setReviewNotes] = useState<string>(
    initialInvoice.reviewNotes ?? ''
  );
  const [verifyChecked, setVerifyChecked] = useState<boolean>(
    initialInvoice.status === 'REVIEWED'
  );
  const isLockedSupplierError =
    invoice.discrepancyClassification === 'supplier_error';

  const [discrepancyMode, setDiscrepancyMode] =
    useState<DiscrepancyClassification>(() =>
      initialInvoice.discrepancyClassification === 'supplier_error' ||
      initialInvoice.status === 'ON_HOLD'
        ? 'supplier_error'
        : 'extraction_mistake'
    );

  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(
    initialInvoice.fileMimeType
  );
  const [previewFilename, setPreviewFilename] = useState<string>(
    initialInvoice.originalFilename
  );

  const [activeAction, setActiveAction] = useState<
    'revalidate' | 'confirm' | 'hold' | 'refresh' | null
  >(null);
  const isSubmitting = activeAction !== null;
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
    isStale?: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void loadEphemeralPreviewFile(invoice.fileHash).then((cached) => {
      if (!active || !cached) return;
      setPreviewBlob(cached.blob);
      setPreviewMime(cached.mimeType || invoice.fileMimeType);
      setPreviewFilename(cached.filename || invoice.originalFilename);
    });
    return () => {
      active = false;
    };
  }, [invoice.fileHash, invoice.fileMimeType, invoice.originalFilename]);

  const fieldIssueMap = useMemo(() => {
    const map = new Map<string, { severity: 'error' | 'warning'; message: string }>();
    for (const issue of invoice.validation.issues) {
      const existing = map.get(issue.field);
      if (!existing || issue.severity === 'error') {
        map.set(issue.field, {
          severity: issue.severity === 'error' ? 'error' : 'warning',
          message: issue.message,
        });
      }
    }
    return map;
  }, [invoice.validation.issues]);

  const liveComparison = useMemo(
    () =>
      computeLiveFinancialComparison({
        subtotal: formData.subtotal,
        taxAmount: formData.taxAmount,
        totalAmount: formData.totalAmount,
        currency: formData.currency,
        taxStructure: formData.taxStructure,
        discounts: formData.discounts,
        additionalCharges: formData.additionalCharges,
        shippingCharges: formData.shippingCharges,
        adjustments: formData.adjustments,
        roundingAdjustment: formData.roundingAdjustment,
        lineItems: formData.lineItems,
        extractionWarnings: formData.extractionWarnings,
        informationalObservations: formData.informationalObservations,
      }),
    [
      formData.subtotal,
      formData.taxAmount,
      formData.totalAmount,
      formData.currency,
      formData.taxStructure,
      formData.discounts,
      formData.additionalCharges,
      formData.shippingCharges,
      formData.adjustments,
      formData.roundingAdjustment,
      formData.lineItems,
      formData.extractionWarnings,
      formData.informationalObservations,
    ]
  );

  const hasUnsavedFormEdits = useMemo(() => {
    return JSON.stringify(formData) !== JSON.stringify(invoice.effectiveData);
  }, [formData, invoice.effectiveData]);

  const hasDiscrepanciesOrHold =
    invoice.validation.hasBlockingErrors ||
    invoice.validation.warningCount > 0 ||
    invoice.status === 'BLOCKED' ||
    invoice.status === 'NEEDS_REVIEW' ||
    invoice.status === 'ON_HOLD';

  const hasUnsupportedStructure = invoice.validation.issues.some(
    (issue) =>
      issue.code === 'UNSUPPORTED_FINANCIAL_STRUCTURE' ||
      issue.code === 'AMBIGUOUS_FINANCIAL_STRUCTURE' ||
      issue.code === 'MIXED_CURRENCY_INVOICE'
  );

  const needsResolutionNotes = invoice.validation.warningCount > 0;

  const isAlreadyReviewed = invoice.status === 'REVIEWED';

  const confirmBlockReasons = useMemo(() => {
    const reasons: string[] = [];
    if (isAlreadyReviewed) {
      reasons.push('this invoice has already been confirmed as Reviewed');
    }
    if (isLockedSupplierError || (discrepancyMode === 'supplier_error' && hasDiscrepanciesOrHold)) {
      reasons.push(
        'genuine supplier invoice errors must remain On Hold until a corrected invoice is supplied'
      );
    }
    if (invoice.validation.hasBlockingErrors) {
      reasons.push('resolve all critical validation errors and click Revalidate');
    } else if (hasUnsupportedStructure) {
      reasons.push(
        'unsupported or mixed financial structures cannot be confirmed as standard invoices'
      );
    } else if (hasUnsavedFormEdits) {
      reasons.push('click Revalidate after editing fields');
    }
    if (invoice.duplicateCheck.hasDuplicates) {
      reasons.push(
        invoice.duplicateCheck.hasReviewedDuplicate
          ? 'a matching invoice has already been marked Reviewed'
          : 'unresolved duplicate match exists (cannot be bypassed with review notes)'
      );
    }
    if (needsResolutionNotes && reviewNotes.trim().length < 5 && !isAlreadyReviewed) {
      reasons.push('enter resolution review notes (min 5 characters) for warnings');
    }
    if (!verifyChecked && !isAlreadyReviewed) {
      reasons.push('check the human verification confirmation box');
    }
    return reasons;
  }, [
    isAlreadyReviewed,
    isLockedSupplierError,
    discrepancyMode,
    hasDiscrepanciesOrHold,
    hasUnsupportedStructure,
    invoice.validation.hasBlockingErrors,
    invoice.duplicateCheck.hasDuplicates,
    invoice.duplicateCheck.hasReviewedDuplicate,
    needsResolutionNotes,
    reviewNotes,
    hasUnsavedFormEdits,
    verifyChecked,
  ]);

  const canConfirm = confirmBlockReasons.length === 0 && !isSubmitting;

  const updateScalarField = <K extends keyof InvoiceData>(
    key: K,
    value: InvoiceData[K]
  ) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const updateLineItem = (
    index: number,
    patch: Partial<InvoiceLineItem>
  ) => {
    setFormData((prev) => {
      const next = prev.lineItems.map((row, idx) =>
        idx === index ? { ...row, ...patch } : row
      );
      return { ...prev, lineItems: next };
    });
  };

  const addLineItem = () => {
    setFormData((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        { description: '', quantity: 1, unitPrice: '0.00', amount: '0.00' },
      ],
    }));
  };

  const removeLineItem = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      lineItems: prev.lineItems.filter((_, idx) => idx !== index),
    }));
  };

  const refreshLatestInvoice = async () => {
    setActiveAction('refresh');
    try {
      const res = await fetch(`/api/workspace/invoices/${invoice.id}`);
      const payload = (await res.json()) as {
        success: boolean;
        data?: InvoiceDto;
        error?: { message?: string };
      };
      if (res.ok && payload.success && payload.data) {
        setInvoice(payload.data);
        setFormData(cloneInvoiceData(payload.data.effectiveData));
        setReviewNotes(payload.data.reviewNotes ?? '');
        setVerifyChecked(payload.data.status === 'REVIEWED');
        setFeedback({
          type: 'info',
          message: `Refreshed latest invoice record (version ${payload.data.version}).`,
        });
      }
    } finally {
      setActiveAction(null);
    }
  };

  const submitReviewAction = async (
    action: 'revalidate' | 'confirm' | 'hold'
  ) => {
    if (isSubmitting) return;

    if (
      action === 'hold' &&
      discrepancyMode === 'supplier_error' &&
      reviewNotes.trim().length === 0
    ) {
      setFeedback({
        type: 'error',
        message:
          'Please enter a review note describing the genuine supplier invoice error before placing on hold.',
      });
      return;
    }

    setFeedback(null);
    setActiveAction(action);

    const sanitizedPayload: InvoiceData = {
      ...formData,
      vendorName: emptyToNull(formData.vendorName ?? ''),
      vendorAddress: emptyToNull(formData.vendorAddress ?? ''),
      vendorTaxId:
        formData.vendorTaxId !== undefined
          ? emptyToNull(formData.vendorTaxId ?? '')
          : undefined,
      invoiceNumber: emptyToNull(formData.invoiceNumber ?? ''),
      invoiceDate: emptyToNull(formData.invoiceDate ?? ''),
      dueDate: emptyToNull(formData.dueDate ?? ''),
      purchaseOrderNumber: emptyToNull(formData.purchaseOrderNumber ?? ''),
      currency: emptyToNull(formData.currency ?? ''),
      subtotal: emptyToNull(formData.subtotal ?? ''),
      taxAmount: emptyToNull(formData.taxAmount ?? ''),
      discounts:
        formData.discounts !== undefined
          ? emptyToNull(formData.discounts ?? '')
          : undefined,
      additionalCharges:
        formData.additionalCharges !== undefined
          ? emptyToNull(formData.additionalCharges ?? '')
          : undefined,
      shippingCharges:
        formData.shippingCharges !== undefined
          ? emptyToNull(formData.shippingCharges ?? '')
          : undefined,
      adjustments:
        formData.adjustments !== undefined
          ? emptyToNull(formData.adjustments ?? '')
          : undefined,
      roundingAdjustment:
        formData.roundingAdjustment !== undefined
          ? emptyToNull(formData.roundingAdjustment ?? '')
          : undefined,
      totalAmount: emptyToNull(formData.totalAmount ?? ''),
      amountPaid:
        formData.amountPaid !== undefined
          ? emptyToNull(formData.amountPaid ?? '')
          : undefined,
      outstandingAmount:
        formData.outstandingAmount !== undefined
          ? emptyToNull(formData.outstandingAmount ?? '')
          : undefined,
      lineItems: formData.lineItems.map((row) => {
        const printedAmt = emptyToNull(row.amount ?? '');
        return {
          ...row,
          description: emptyToNull(row.description ?? ''),
          quantity: row.quantity,
          unitPrice: emptyToNull(row.unitPrice ?? ''),
          amount: printedAmt,
          ...(row.printedAmount !== undefined ? { printedAmount: printedAmt } : {}),
        };
      }),
    };

    const effectiveNotes =
      action === 'hold' &&
      discrepancyMode === 'supplier_error' &&
      !reviewNotes.toLowerCase().includes('supplier')
        ? `Genuine supplier invoice error — hold until corrected invoice supplied: ${reviewNotes.trim()}`
        : reviewNotes.trim() || null;

    const body: Record<string, unknown> = {
      action,
      discrepancyClassification: discrepancyMode,
      correctedData: sanitizedPayload,
      reviewNotes: effectiveNotes,
      expectedVersion: invoice.version,
    };

    if (action === 'confirm') {
      body.confirmVerification = true;
      body.expectedUpdatedAt = invoice.updatedAt;
    }

    try {
      const response = await fetch(`/api/workspace/invoices/${invoice.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const payload = (await response.json()) as {
        success: boolean;
        message?: string;
        data?: InvoiceDto;
        error?: { code?: string; message?: string };
      };

      if (!response.ok || !payload.success || !payload.data) {
        const isStale = payload.error?.code === 'STALE_INVOICE_DATA';
        setFeedback({
          type: 'error',
          message:
            payload.error?.message ?? 'Failed to update invoice verification state.',
          isStale,
        });
        setActiveAction(null);
        return;
      }

      setInvoice(payload.data);
      setFormData(cloneInvoiceData(payload.data.effectiveData));
      setReviewNotes(payload.data.reviewNotes ?? '');
      if (payload.data.status === 'REVIEWED') {
        setVerifyChecked(true);
      } else if (payload.data.status === 'ON_HOLD') {
        setVerifyChecked(false);
      }

      setFeedback({
        type: 'success',
        message: payload.message ?? 'Invoice updated successfully.',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Network error while submitting review update. Please try again.',
      });
    } finally {
      setActiveAction(null);
    }
  };

  const fieldInputStyle = (fieldName: string) => {
    const issue = fieldIssueMap.get(fieldName);
    if (issue?.severity === 'error') {
      return 'w-full px-sm py-sm rounded border-2 border-error bg-error-container text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-error';
    }
    if (issue?.severity === 'warning' || formData.uncertainFields.includes(fieldName)) {
      return 'w-full px-sm py-sm rounded border-2 border-warning bg-warning-container text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-warning';
    }
    return 'w-full px-sm py-sm rounded border border-outline-strong bg-surface text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary';
  };

  const currencySymbol = getCurrencySymbol(formData.currency);
  const currencyCode = (formData.currency ?? '').trim().toUpperCase();
  const isCustomUnsupportedCurrency =
    currencyCode.length > 0 &&
    !(SUPPORTED_CURRENCIES as readonly string[]).includes(currencyCode);
  const actionRequiredCount =
    invoice.validation.errorCount + invoice.validation.warningCount;
  const displayRef =
    invoice.effectiveData.invoiceNumber ?? invoice.originalFilename;

  return (
    <AppShell
      activeNav="history"
      breadcrumbs={[
        { label: 'InvoiceGuard', href: '/' },
        { label: 'Invoice History', href: '/invoices' },
        { label: displayRef },
      ]}
      title="Review Invoice"
      subtitle="Compare the original invoice with extracted information before confirming the record."
      titleBadge={<StatusBadge status={invoice.status} />}
      headerActions={
        <>
          <div className="px-sm py-xs rounded bg-surface-container border border-outline flex items-center gap-xs tabular-nums">
            <span className="font-label text-label-md text-on-surface">Ref:</span>
            <span className="font-label text-label-lg text-on-surface">
              {displayRef}
            </span>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-xs px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeftIcon className="w-4 h-4" />
            <span className="font-label text-label-lg">Back to Upload</span>
          </Link>
        </>
      }
    >
      {/* Main Split-Screen Layout: 40% Original Invoice | 60% Extracted Details */}
      <main className="flex-1 p-md lg:p-lg grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-lg items-start">
        {/* LEFT PANEL (40%): Original Invoice */}
        <DocumentPreviewPanel
          mode="review"
          filename={previewFilename}
          mimeType={previewMime}
          blob={previewBlob}
          expectedFileHash={invoice.fileHash}
          stickyOnDesktop
          onReselectFile={(file) => {
            setPreviewBlob(file);
            setPreviewMime(file.type || invoice.fileMimeType);
            setPreviewFilename(file.name);
          }}
        />

        {/* RIGHT PANEL (60%): Extracted Invoice Details */}
        <div className="flex flex-col gap-lg min-w-0">
          {/* Action Feedback Alert */}
          {feedback && (
            <div
              role="alert"
              className={`p-md rounded border flex flex-wrap items-center justify-between gap-md ${
                feedback.type === 'success'
                  ? 'bg-success-container border-success text-on-success-container'
                  : feedback.type === 'error'
                    ? 'bg-error-container border-error text-on-error-container'
                    : 'bg-primary-container border-outline text-on-primary-container'
              }`}
            >
              <div className="flex items-start gap-sm">
                {feedback.type === 'success' ? (
                  <CheckCircle2Icon className="w-4 h-4 text-success shrink-0 mt-0.5" />
                ) : feedback.type === 'error' ? (
                  <XCircleIcon className="w-4 h-4 text-error shrink-0 mt-0.5" />
                ) : (
                  <InfoIcon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                )}
                <span className="font-body text-body-md">{feedback.message}</span>
              </div>
              {feedback.isStale && (
                <button
                  type="button"
                  onClick={() => void refreshLatestInvoice()}
                  className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container font-label text-label-md"
                >
                  <RefreshCwIcon className="w-3.5 h-3.5" />
                  <span>Refresh Record</span>
                </button>
              )}
            </div>
          )}

          {/* Section F: Duplicate Detection Warning */}
          {invoice.duplicateCheck.hasDuplicates && (() => {
            const firstVisibleMatch = invoice.duplicateCheck.matches.find(
              (m) => !m.isRedacted && m.matchedInvoiceId !== 'redacted'
            );
            const hasOnlyRedactedMatches = !firstVisibleMatch;

            return (
              <section
                role="alert"
                aria-labelledby="duplicate-heading"
                className={`rounded p-md flex flex-col gap-md border ${
                  invoice.duplicateCheck.hasReviewedDuplicate
                    ? 'bg-error-container border-error text-on-error-container'
                    : 'bg-warning-container border-warning text-on-warning-container'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-md">
                  <div className="flex items-start gap-sm">
                    <CopyIcon
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        invoice.duplicateCheck.hasReviewedDuplicate
                          ? 'text-error'
                          : 'text-warning'
                      }`}
                    />
                    <div className="flex flex-col gap-xs">
                      <h2 id="duplicate-heading" className="font-title text-title-md">
                        {invoice.duplicateCheck.hasReviewedDuplicate
                          ? 'Confirmed Duplicate Invoice Detected'
                          : 'Possible Duplicate Invoice Detected'}
                      </h2>
                      <p className="font-body text-body-sm">
                        {invoice.duplicateCheck.hasReviewedDuplicate
                          ? hasOnlyRedactedMatches
                            ? 'A matching invoice has already been confirmed as Reviewed in another session. Its identifying details are restricted for privacy, and confirmation of this record is blocked.'
                            : 'A matching invoice has already been confirmed as Reviewed. Confirmation of this record is blocked.'
                          : hasOnlyRedactedMatches
                            ? 'A potential duplicate exists against a protected record from another session, but its details are restricted for privacy.'
                            : 'Matching file hash or supplier invoice identifier found in stored records.'}
                      </p>
                    </div>
                  </div>

                  {firstVisibleMatch && (
                    <Link
                      href={`/invoices/${firstVisibleMatch.matchedInvoiceId}`}
                      className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                    >
                      <span className="font-label text-label-md">
                        View Existing Invoice
                      </span>
                      <ExternalLinkIcon className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>

                <div className="flex flex-col gap-sm">
                  {invoice.duplicateCheck.matches.map((match, idx) => {
                    const isPrivateRedacted =
                      Boolean(match.isRedacted) || match.matchedInvoiceId === 'redacted';
                    const matchTypeLabel =
                      match.duplicateCategory === 'EXACT_DUPLICATE_FILE' ||
                      match.level === 'EXACT_FILE'
                        ? 'Exact Duplicate File (SHA-256)'
                        : match.duplicateCategory === 'POSSIBLE_BUSINESS_DUPLICATE'
                          ? 'Possible Business Duplicate (Tax ID + Invoice No.)'
                          : 'Rescanned Duplicate (Vendor + Invoice No.)';

                    if (isPrivateRedacted) {
                      return (
                        <div
                          key={`redacted-${match.level}-${idx}`}
                          className="bg-surface border border-outline rounded p-sm text-on-surface flex flex-col gap-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-sm">
                            <span className="font-label text-label-md text-on-surface">
                              {matchTypeLabel}
                            </span>
                            <span className="font-label text-label-md text-on-surface-variant">
                              {formatStatusLabel(match.matchedStatus)} · Details Restricted
                            </span>
                          </div>
                          <p className="font-body text-body-sm text-on-surface-variant">
                            A potential duplicate exists in another browser session, but its original invoice reference, supplier details, and file information are restricted for privacy.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`${match.matchedInvoiceId}-${match.level}-${idx}`}
                        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-sm bg-surface border border-outline rounded p-sm text-on-surface"
                      >
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-on-surface-variant">
                            Match type
                          </span>
                          <span className="font-body text-body-sm">{matchTypeLabel}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-on-surface-variant">
                            Matching supplier
                          </span>
                          <span className="font-body text-body-sm">
                            {match.matchedVendorName ?? 'Not Provided'}
                            {match.matchedVendorTaxId ? ` (${match.matchedVendorTaxId})` : ''}
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-on-surface-variant">
                            Original reference
                          </span>
                          <Link
                            href={`/invoices/${match.matchedInvoiceId}`}
                            className="font-body text-body-sm text-primary hover:underline tabular-nums break-all"
                          >
                            {match.matchedInvoiceNumber
                              ? `${match.matchedInvoiceNumber} (${match.matchedFilename})`
                              : match.matchedFilename}
                          </Link>
                        </div>
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-on-surface-variant">
                            Existing status
                          </span>
                          <Link
                            href={`/invoices/${match.matchedInvoiceId}`}
                            className="font-label text-label-md text-primary hover:underline"
                          >
                            {formatStatusLabel(match.matchedStatus)}
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="font-body text-body-sm">
                  {invoice.duplicateCheck.scopeNote}
                </p>
              </section>
            );
          })()}

          {/* Section A: Supplier Details */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              Supplier Details
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Vendor name
                </span>
                <input
                  type="text"
                  value={formData.vendorName ?? ''}
                  disabled={isAlreadyReviewed}
                  onChange={(e) => updateScalarField('vendorName', e.target.value)}
                  aria-invalid={fieldIssueMap.get('vendorName')?.severity === 'error'}
                  className={fieldInputStyle('vendorName')}
                />
                {invoice.extractedData.vendorName !== formData.vendorName && (
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Original AI extraction:{' '}
                    {invoice.extractedData.vendorName ?? 'null'}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Vendor address
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.vendorAddress ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) =>
                    updateScalarField('vendorAddress', e.target.value)
                  }
                  className={fieldInputStyle('vendorAddress')}
                />
                {invoice.extractedData.vendorAddress !== formData.vendorAddress && (
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Original AI extraction:{' '}
                    {invoice.extractedData.vendorAddress ?? 'Not Provided'}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs md:col-span-2">
                <span className="font-label text-label-md text-on-surface">
                  Supplier tax registration ID (VAT / GSTIN / TRN)
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.vendorTaxId ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) =>
                    updateScalarField('vendorTaxId', e.target.value)
                  }
                  className={`${fieldInputStyle('vendorTaxId')} tabular-nums`}
                />
              </label>
            </div>
          </section>

          {/* Section B: Invoice Information */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              Invoice Information
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Invoice number
                </span>
                <input
                  type="text"
                  value={formData.invoiceNumber ?? ''}
                  disabled={isAlreadyReviewed}
                  placeholder="Not Provided — enter printed number"
                  onChange={(e) =>
                    updateScalarField('invoiceNumber', e.target.value)
                  }
                  aria-invalid={
                    fieldIssueMap.get('invoiceNumber')?.severity === 'error'
                  }
                  className={`${fieldInputStyle('invoiceNumber')} tabular-nums`}
                />
                {invoice.extractedData.invoiceNumber !== formData.invoiceNumber && (
                  <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                    AI extracted: {invoice.extractedData.invoiceNumber ?? 'Not Provided'}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Invoice date (YYYY-MM-DD)
                </span>
                <input
                  type="text"
                  value={formData.invoiceDate ?? ''}
                  disabled={isAlreadyReviewed}
                  placeholder="Not Provided (YYYY-MM-DD)"
                  onChange={(e) => updateScalarField('invoiceDate', e.target.value)}
                  aria-invalid={
                    fieldIssueMap.get('invoiceDate')?.severity === 'error'
                  }
                  className={`${fieldInputStyle('invoiceDate')} tabular-nums`}
                />
                {formData.invoiceDate && (
                  <span className="font-body text-body-sm text-on-surface-variant">
                    {formatIsoDateDisplay(formData.invoiceDate, 'long')}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Due date (YYYY-MM-DD)
                </span>
                <input
                  type="text"
                  value={formData.dueDate ?? ''}
                  disabled={isAlreadyReviewed}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('dueDate', e.target.value)}
                  aria-invalid={fieldIssueMap.get('dueDate')?.severity === 'error'}
                  className={`${fieldInputStyle('dueDate')} tabular-nums`}
                />
                {formData.dueDate && (
                  <span className="font-body text-body-sm text-on-surface-variant">
                    {formatIsoDateDisplay(formData.dueDate, 'long')}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Purchase order number
                </span>
                <input
                  type="text"
                  value={formData.purchaseOrderNumber ?? ''}
                  disabled={isAlreadyReviewed}
                  placeholder="Not Provided"
                  onChange={(e) =>
                    updateScalarField('purchaseOrderNumber', e.target.value)
                  }
                  className={`${fieldInputStyle('purchaseOrderNumber')} tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Currency
                </span>
                <select
                  value={currencyCode}
                  disabled={isAlreadyReviewed}
                  onChange={(e) =>
                    updateScalarField(
                      'currency',
                      e.target.value === '' ? null : e.target.value
                    )
                  }
                  aria-invalid={
                    fieldIssueMap.get('currency')?.severity === 'error'
                  }
                  className={fieldInputStyle('currency')}
                >
                  <option value="">Not Provided</option>
                  {SUPPORTED_CURRENCIES.map((code) => {
                    const sym = getCurrencySymbol(code);
                    return (
                      <option key={code} value={code}>
                        {code} {sym && sym !== code ? `(${sym})` : ''}
                      </option>
                    );
                  })}
                  {isCustomUnsupportedCurrency && (
                    <option value={currencyCode}>
                      {currencyCode} (Ambiguous / Unsupported)
                    </option>
                  )}
                </select>
                {formData.currency === null && (
                  <span className="font-body text-body-sm text-error">
                    Not Provided — select the printed currency
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Document type &amp; tax basis
                </span>
                <div className="grid grid-cols-2 gap-xs">
                  <select
                    aria-label="Document type"
                    value={formData.documentType ?? 'invoice'}
                    disabled={isAlreadyReviewed}
                    onChange={(e) =>
                      updateScalarField(
                        'documentType',
                        e.target.value as InvoiceData['documentType']
                      )
                    }
                    className={fieldInputStyle('documentType')}
                  >
                    {DOCUMENT_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Tax structure"
                    value={formData.taxStructure ?? 'unknown'}
                    disabled={isAlreadyReviewed}
                    onChange={(e) =>
                      updateScalarField(
                        'taxStructure',
                        e.target.value as InvoiceData['taxStructure']
                      )
                    }
                    className={fieldInputStyle('taxStructure')}
                  >
                    {TAX_STRUCTURES.map((ts) => (
                      <option key={ts} value={ts}>
                        Tax: {ts}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            </div>
          </section>

          {/* Section C: Line Items */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h2 className="font-headline text-headline-md text-on-surface">
                Line Items
              </h2>
              {!isAlreadyReviewed && (
                <button
                  type="button"
                  onClick={addLineItem}
                  className="inline-flex items-center gap-xs px-sm py-xs rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <PlusIcon className="w-4 h-4" />
                  <span className="font-label text-label-md">Add Line Item</span>
                </button>
              )}
            </div>

            <div className="w-full overflow-x-auto border border-outline rounded">
              <table className="w-full text-left border-collapse min-w-[620px]">
                <thead className="bg-surface-container border-b border-outline">
                  <tr>
                    <th scope="col" className="px-sm py-sm text-on-surface">
                      <span className="font-label text-label-md">Description</span>
                    </th>
                    <th scope="col" className="px-sm py-sm text-on-surface w-20">
                      <span className="font-label text-label-md">Quantity</span>
                    </th>
                    <th scope="col" className="px-sm py-sm text-on-surface w-28">
                      <span className="font-label text-label-md">Unit price</span>
                    </th>
                    <th scope="col" className="px-sm py-sm text-on-surface w-28">
                      <span className="font-label text-label-md">Amount</span>
                    </th>
                    <th scope="col" className="px-sm py-sm text-on-surface w-28">
                      <span className="font-label text-label-md">Validation</span>
                    </th>
                    <th
                      scope="col"
                      className="px-sm py-sm text-on-surface text-right w-16"
                    >
                      <span className="font-label text-label-md">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline bg-surface">
                  {formData.lineItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-md py-md text-center font-body text-body-sm text-on-surface-variant"
                      >
                        No line items extracted from this document.
                      </td>
                    </tr>
                  ) : (
                    formData.lineItems.map((line, index) => {
                      const rowStatus = isLineItemValid(line, formData.currency);
                      const metaLabel = formatLineMetaLabel(line);
                      return (
                        <tr key={`line-${index}`}>
                          <td className="px-sm py-sm">
                            <input
                              type="text"
                              disabled={isAlreadyReviewed}
                              value={line.description ?? ''}
                              aria-label={`Line item ${index + 1} description`}
                              onChange={(e) =>
                                updateLineItem(index, {
                                  description: e.target.value,
                                })
                              }
                              className="w-full px-sm py-xs rounded border border-outline-strong bg-surface text-body-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                            {(!isAlreadyReviewed || metaLabel) && (
                              <div className="mt-xs flex flex-wrap items-center gap-xs">
                                <select
                                  aria-label={`Line item ${index + 1} type`}
                                  disabled={isAlreadyReviewed}
                                  value={line.itemType ?? 'charge'}
                                  onChange={(e) =>
                                    updateLineItem(index, {
                                      itemType: e.target.value as InvoiceLineItem['itemType'],
                                    })
                                  }
                                  className="px-xs py-0.5 rounded border border-outline bg-background text-body-sm text-on-surface-variant"
                                >
                                  {LINE_ITEM_TYPES.map((t) => (
                                    <option key={t} value={t}>
                                      {t.replace(/_/g, ' ')}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label={`Line item ${index + 1} amount basis`}
                                  disabled={isAlreadyReviewed}
                                  value={line.amountBasis ?? 'unknown'}
                                  onChange={(e) =>
                                    updateLineItem(index, {
                                      amountBasis: e.target.value as InvoiceLineItem['amountBasis'],
                                    })
                                  }
                                  className="px-xs py-0.5 rounded border border-outline bg-background text-body-sm text-on-surface-variant"
                                >
                                  {AMOUNT_BASES.map((b) => (
                                    <option key={b} value={b}>
                                      basis: {b}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </td>
                          <td className="px-sm py-sm">
                            <input
                              type="number"
                              step="any"
                              disabled={isAlreadyReviewed}
                              value={line.quantity ?? ''}
                              aria-label={`Line item ${index + 1} quantity`}
                              onChange={(e) => {
                                const raw = e.target.value;
                                updateLineItem(index, {
                                  quantity: raw === '' ? null : Number(raw),
                                });
                              }}
                              className="w-full px-sm py-xs rounded border border-outline-strong bg-surface text-body-sm text-on-surface text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                          </td>
                          <td className="px-sm py-sm">
                            <input
                              type="text"
                              disabled={isAlreadyReviewed}
                              value={line.unitPrice ?? ''}
                              aria-label={`Line item ${index + 1} unit price`}
                              onChange={(e) =>
                                updateLineItem(index, { unitPrice: e.target.value })
                              }
                              className="w-full px-sm py-xs rounded border border-outline-strong bg-surface text-body-sm text-on-surface text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                          </td>
                          <td className="px-sm py-sm">
                            <input
                              type="text"
                              disabled={isAlreadyReviewed}
                              value={line.amount ?? ''}
                              aria-label={`Line item ${index + 1} amount`}
                              onChange={(e) =>
                                updateLineItem(index, { amount: e.target.value })
                              }
                              className={`w-full px-sm py-xs rounded text-body-sm text-on-surface text-right tabular-nums focus:outline-none ${
                                rowStatus === 'invalid'
                                  ? 'border-2 border-error bg-error-container focus:ring-2 focus:ring-error'
                                  : 'border border-outline-strong bg-surface focus:ring-2 focus:ring-primary'
                              }`}
                            />
                          </td>
                          <td className="px-sm py-sm">
                            {rowStatus === 'valid' ? (
                              <span className="inline-flex items-center gap-xs text-label-md font-label text-success">
                                <CheckCircle2Icon className="w-3.5 h-3.5" />
                                <span>Valid</span>
                              </span>
                            ) : rowStatus === 'invalid' ? (
                              <span className="inline-flex items-center gap-xs text-label-md font-label text-error">
                                <XCircleIcon className="w-3.5 h-3.5" />
                                <span>Mismatch</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-xs text-label-md font-label text-on-surface-variant">
                                <MinusCircleIcon className="w-3.5 h-3.5" />
                                <span>Not Checked</span>
                              </span>
                            )}
                          </td>
                          <td className="px-sm py-sm text-right">
                            <button
                              type="button"
                              disabled={isAlreadyReviewed}
                              aria-label={`Remove line item ${index + 1}`}
                              onClick={() => removeLineItem(index)}
                              className="inline-flex items-center justify-center w-8 h-8 rounded border border-outline text-on-surface-variant hover:text-error hover:bg-error-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error disabled:opacity-40"
                            >
                              <Trash2Icon className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section D: Financial Summary */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h2 className="font-headline text-headline-md text-on-surface">
                Financial Summary
              </h2>
              <span className="font-label text-label-md text-on-surface-variant">
                Tax structure:{' '}
                {invoice.validation.taxStructureDetected ??
                  formData.taxStructure ??
                  'unknown'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Subtotal {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.subtotal ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('subtotal', e.target.value)}
                  aria-invalid={
                    fieldIssueMap.get('subtotal')?.severity === 'error'
                  }
                  className={`${fieldInputStyle('subtotal')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Tax amount {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.taxAmount ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('taxAmount', e.target.value)}
                  aria-invalid={
                    fieldIssueMap.get('taxAmount')?.severity === 'error'
                  }
                  className={`${fieldInputStyle('taxAmount')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span
                  className={`font-label text-label-md ${
                    fieldIssueMap.get('totalAmount')?.severity === 'error' ||
                    liveComparison.hasMismatch
                      ? 'text-error'
                      : 'text-on-surface'
                  }`}
                >
                  Printed grand total {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.totalAmount ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('totalAmount', e.target.value)}
                  aria-invalid={
                    fieldIssueMap.get('totalAmount')?.severity === 'error' ||
                    liveComparison.hasMismatch
                  }
                  className={`${
                    fieldIssueMap.get('totalAmount')?.severity === 'error' ||
                    liveComparison.hasMismatch
                      ? 'w-full px-sm py-sm rounded border-2 border-error bg-error-container text-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-error'
                      : fieldInputStyle('totalAmount')
                  } text-right tabular-nums`}
                />
                {invoice.extractedData.totalAmount !== formData.totalAmount && (
                  <span className="font-body text-body-sm text-on-surface-variant text-right tabular-nums">
                    AI extracted:{' '}
                    {formatMoney(invoice.extractedData.totalAmount, formData.currency)}
                  </span>
                )}
              </label>
            </div>

            {/* Discounts, Charges, Adjustments & Payments */}
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-sm pt-xs border-t border-outline">
              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface-variant">
                  Discounts {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.discounts ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('discounts', e.target.value)}
                  className={`${fieldInputStyle('discounts')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface-variant">
                  Shipping {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.shippingCharges ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('shippingCharges', e.target.value)}
                  className={`${fieldInputStyle('shippingCharges')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface-variant">
                  Additional fees {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.additionalCharges ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('additionalCharges', e.target.value)}
                  className={`${fieldInputStyle('additionalCharges')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface-variant">
                  Adjustments {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.adjustments ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('adjustments', e.target.value)}
                  className={`${fieldInputStyle('adjustments')} text-right tabular-nums`}
                />
              </label>

              <label className="flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface-variant">
                  Rounding {currencySymbol ? `(${currencySymbol})` : ''}
                </span>
                <input
                  type="text"
                  disabled={isAlreadyReviewed}
                  value={formData.roundingAdjustment ?? ''}
                  placeholder="Not Provided"
                  onChange={(e) => updateScalarField('roundingAdjustment', e.target.value)}
                  className={`${fieldInputStyle('roundingAdjustment')} text-right tabular-nums`}
                />
              </label>
            </div>

            {(formData.amountPaid || formData.outstandingAmount) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label-md text-on-surface-variant">
                    Amount paid
                  </span>
                  <input
                    type="text"
                    disabled={isAlreadyReviewed}
                    value={formData.amountPaid ?? ''}
                    placeholder="Not Provided"
                    onChange={(e) => updateScalarField('amountPaid', e.target.value)}
                    className={`${fieldInputStyle('amountPaid')} text-right tabular-nums`}
                  />
                </label>
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label-md text-on-surface-variant">
                    Outstanding amount
                  </span>
                  <input
                    type="text"
                    disabled={isAlreadyReviewed}
                    value={formData.outstandingAmount ?? ''}
                    placeholder="Not Provided"
                    onChange={(e) => updateScalarField('outstandingAmount', e.target.value)}
                    className={`${fieldInputStyle('outstandingAmount')} text-right tabular-nums`}
                  />
                </label>
              </div>
            )}

            {/* Separate Printed vs Independently Calculated Total & Formula Panel */}
            <div className="p-md rounded bg-background border border-outline flex flex-col gap-sm tabular-nums">
              <div className="text-body-sm text-on-surface-variant">
                <span className="font-label text-label-md text-on-surface">
                  Reconciliation formula:{' '}
                </span>
                <span>
                  {hasUnsavedFormEdits
                    ? liveComparison.formulaLabel
                    : (invoice.validation.reconciliationFormula ??
                      liveComparison.formulaLabel)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-on-surface-variant">
                    Original printed total
                  </span>
                  <span className="font-headline text-headline-md text-on-surface">
                    {formData.totalAmount
                      ? formatMoney(formData.totalAmount, formData.currency)
                      : 'Not Provided'}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-on-surface-variant">
                    Independently calculated total
                  </span>
                  <span className="font-headline text-headline-md text-on-surface">
                    {hasUnsavedFormEdits
                      ? liveComparison.calculatedTotal !== null
                        ? formatMoney(liveComparison.calculatedTotal, formData.currency)
                        : 'Not Checked'
                      : (invoice.validation.calculatedTotal ?? liveComparison.calculatedTotal) !== null
                        ? formatMoney(
                            invoice.validation.calculatedTotal ?? liveComparison.calculatedTotal,
                            formData.currency
                          )
                        : 'Not Checked'}
                  </span>
                </div>
                <div className="flex flex-col sm:text-right">
                  <span className="font-label text-label-md text-on-surface-variant">
                    Difference (Printed vs. Calculated)
                  </span>
                  <span
                    className={`font-headline text-headline-md ${
                      liveComparison.hasMismatch ? 'text-error' : 'text-success'
                    }`}
                  >
                    {liveComparison.differenceLabel}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Section E: Validation Results */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h2 className="font-headline text-headline-md text-on-surface">
                Validation Results
              </h2>
              <span
                className={`font-label text-label-md tabular-nums ${
                  invoice.validation.errorCount > 0
                    ? 'text-error'
                    : invoice.validation.warningCount > 0
                      ? 'text-warning'
                      : 'text-success'
                }`}
              >
                {actionRequiredCount === 0
                  ? 'All checks passed'
                  : `${actionRequiredCount} issue${
                      actionRequiredCount === 1 ? '' : 's'
                    } require attention`}
              </span>
            </div>

            {invoice.validation.issues.length > 0 && (
              <ul className="divide-y divide-outline border border-outline rounded">
                {invoice.validation.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${issue.field}-${idx}`}
                    className={`p-sm flex items-start gap-sm ${
                      issue.severity === 'error'
                        ? 'bg-error-container text-on-error-container'
                        : issue.severity === 'warning'
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-primary-container text-on-primary-container'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <XCircleIcon className="w-4 h-4 text-error shrink-0 mt-0.5" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangleIcon className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                    ) : (
                      <InfoIcon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    )}
                    <div className="flex flex-col">
                      <span className="font-label text-label-lg">
                        [{classifyBadgeText(issue.state, issue.severity)}]{' '}
                        {issue.severity === 'info'
                          ? `Informational Observation (${issue.field})`
                          : `${issue.code} (${issue.field})`}
                      </span>
                      <span className="font-body text-body-sm">{issue.message}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {invoice.validation.checks.length > 0 && (
              <ul className="divide-y divide-outline border border-outline rounded">
                {invoice.validation.checks.map((check) => {
                  const styles = checkStateStyles(check.state);
                  return (
                    <li
                      key={check.name}
                      className={`p-sm flex items-start gap-sm ${styles.bg} ${styles.text}`}
                    >
                      {check.state === 'passed' ? (
                        <CheckCircle2Icon className="w-4 h-4 text-success shrink-0 mt-0.5" />
                      ) : check.state === 'failed' ? (
                        <XCircleIcon className="w-4 h-4 text-error shrink-0 mt-0.5" />
                      ) : check.state === 'warning' ? (
                        <AlertTriangleIcon className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                      ) : (
                        <MinusCircleIcon className="w-4 h-4 text-on-surface-variant shrink-0 mt-0.5" />
                      )}
                      <div className="flex flex-col">
                        <span className="font-label text-label-lg">
                          [{classifyBadgeText(check.state)}]{' '}
                          {check.name.replace(/_/g, ' ')}
                        </span>
                        <span className="font-body text-body-sm opacity-90">
                          {check.message}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {(invoice.effectiveData.sourceEvidence?.length ?? 0) > 0 && (
              <div className="p-sm rounded border border-outline bg-background flex flex-col gap-xs">
                <span className="font-label text-label-md text-on-surface">
                  Source Evidence
                </span>
                <ul className="flex flex-col gap-xs">
                  {invoice.effectiveData.sourceEvidence?.map((ev, idx) => (
                    <li
                      key={`${ev.field}-${idx}`}
                      className="font-body text-body-sm text-on-surface-variant"
                    >
                      <span className="font-label text-on-surface">{ev.field}:</span>{' '}
                      &ldquo;{ev.excerpt}&rdquo;
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Section G: Human Verification & ReviewActions */}
          <section className="bg-surface border border-outline rounded p-lg flex flex-col gap-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h2 className="font-headline text-headline-md text-on-surface">
                Human Verification
              </h2>
              <span className="font-label text-label-md text-on-surface-variant tabular-nums">
                Version {invoice.version}
              </span>
            </div>

            {/* Discrepancy Classification: Extraction Mistake vs. Genuine Supplier Error */}
            {hasDiscrepanciesOrHold && !isAlreadyReviewed && (
              <fieldset className="border border-outline rounded p-md bg-background flex flex-col gap-sm">
                <legend className="px-xs font-label text-label-md text-on-surface">
                  Discrepancy Classification
                </legend>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Distinguish whether an issue is an AI transcription mistake (fixable
                  above to match the paper invoice) or a genuine error on the
                  supplier&apos;s invoice.
                </p>

                <label className="flex items-start gap-sm cursor-pointer p-sm rounded border border-outline bg-surface">
                  <input
                    type="radio"
                    name="discrepancyClassification"
                    value="extraction_mistake"
                    checked={discrepancyMode === 'extraction_mistake'}
                    onChange={() => setDiscrepancyMode('extraction_mistake')}
                    className="mt-0.5 w-4 h-4"
                  />
                  <div className="flex flex-col">
                    <span className="font-label text-label-lg text-on-surface">
                      AI Extraction Mistake
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant">
                      The supplier&apos;s document is accurate; correct the extracted
                      fields above to match the document and click Revalidate.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-sm cursor-pointer p-sm rounded border border-outline bg-surface">
                  <input
                    type="radio"
                    name="discrepancyClassification"
                    value="supplier_error"
                    checked={discrepancyMode === 'supplier_error'}
                    onChange={() => setDiscrepancyMode('supplier_error')}
                    className="mt-0.5 w-4 h-4"
                  />
                  <div className="flex flex-col">
                    <span className="font-label text-label-lg text-on-surface">
                      Genuine Supplier Invoice Error
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant">
                      The supplier&apos;s invoice itself contains invalid math,
                      missing identifiers, or unsupported adjustments. Keep On Hold
                      until a corrected invoice is supplied.
                    </span>
                  </div>
                </label>
              </fieldset>
            )}

            <label className="flex items-start gap-sm cursor-pointer">
              <input
                type="checkbox"
                checked={verifyChecked}
                disabled={isAlreadyReviewed}
                onChange={(e) => setVerifyChecked(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded-sm border-outline-strong text-primary focus:ring-primary"
              />
              <span className="font-body text-body-md text-on-surface">
                I have compared the extracted information with the original invoice.
              </span>
            </label>

            <label className="flex flex-col gap-xs">
              <span className="font-label text-label-md text-on-surface">
                Review note{' '}
                {discrepancyMode === 'supplier_error' && hasDiscrepanciesOrHold
                  ? '(required for genuine supplier error hold)'
                  : needsResolutionNotes
                    ? '(required to resolve warnings or duplicate risks)'
                    : '(optional)'}
              </span>
              <textarea
                rows={2}
                disabled={isAlreadyReviewed}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Add verification notes or reason for placing on hold..."
                className="w-full px-sm py-sm rounded border border-outline-strong bg-surface text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>

            {confirmBlockReasons.length > 0 && (
              <p className="font-body text-body-sm text-error">
                Confirmation is disabled: {confirmBlockReasons.join('; ')}.
              </p>
            )}

            {isSubmitting && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-sm p-sm rounded bg-primary-container border border-outline text-on-primary-container"
              >
                <Loader2Icon className="w-4 h-4 text-primary animate-spin shrink-0" />
                <span className="font-body text-body-sm">
                  {activeAction === 'confirm'
                    ? 'Confirming reviewed invoice with backend...'
                    : activeAction === 'hold'
                      ? 'Updating invoice status to On Hold...'
                      : activeAction === 'refresh'
                        ? 'Refreshing latest invoice record...'
                        : 'Revalidating invoice details with backend...'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-sm pt-sm border-t border-outline">
              <button
                type="button"
                disabled={isSubmitting || isAlreadyReviewed}
                onClick={() => void submitReviewAction('revalidate')}
                className="inline-flex items-center gap-xs px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              >
                {activeAction === 'revalidate' ? (
                  <Loader2Icon className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCwIcon className="w-4 h-4" />
                )}
                <span className="font-label text-label-lg">
                  {activeAction === 'revalidate' ? 'Revalidating...' : 'Revalidate'}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-sm">
                <button
                  type="button"
                  disabled={isSubmitting || isAlreadyReviewed}
                  onClick={() => void submitReviewAction('hold')}
                  className="inline-flex items-center gap-xs px-md py-sm rounded bg-surface text-on-surface border border-outline-strong hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                >
                  {activeAction === 'hold' ? (
                    <Loader2Icon className="w-4 h-4 animate-spin" />
                  ) : (
                    <PauseCircleIcon className="w-4 h-4" />
                  )}
                  <span className="font-label text-label-lg">
                    {activeAction === 'hold' ? 'Putting on Hold...' : 'Put on Hold'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void submitReviewAction('confirm')}
                  className={`inline-flex items-center gap-xs px-md py-sm rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                    canConfirm
                      ? 'bg-primary text-on-primary hover:bg-on-primary-container'
                      : 'bg-background text-on-surface-variant border border-outline cursor-not-allowed'
                  }`}
                >
                  {activeAction === 'confirm' ? (
                    <Loader2Icon className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2Icon className="w-4 h-4" />
                  )}
                  <span className="font-label text-label-lg">
                    {activeAction === 'confirm'
                      ? 'Confirming...'
                      : 'Confirm Reviewed Invoice'}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
