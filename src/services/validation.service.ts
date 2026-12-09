import Decimal from 'decimal.js';
import {
  SUPPORTED_CURRENCIES,
  type InvoiceData,
  type InvoiceLineItem,
  type TaxStructure,
  type ValidationCheckResult,
  type ValidationClassification,
  type ValidationIssue,
  type ValidationSeverity,
  type ValidationState,
  type ValidationSummary,
} from '@/types/invoice.types';
import {
  formatCurrencyAmount,
  getCurrencyDecimals,
  getDefaultCurrencyTolerance,
  isAmbiguousCurrencyToken,
  isSupportedCurrency,
  normalizeCurrencyCode,
} from '@/utils/currency';

export interface ValidationOptions {
  toleranceAmount?: string;
  toleranceGbp?: string;
  supportedCurrencies?: readonly string[];
  mandatoryFields?: ReadonlyArray<keyof InvoiceData>;
  allowMixedCurrency?: boolean;
}

export const DEFAULT_MANDATORY_FIELDS: ReadonlyArray<{
  key: keyof InvoiceData;
  label: string;
}> = [
  { key: 'vendorName', label: 'Supplier name' },
  { key: 'invoiceNumber', label: 'Invoice number' },
  { key: 'invoiceDate', label: 'Invoice date' },
  { key: 'currency', label: 'Currency' },
  { key: 'totalAmount', label: 'Grand total' },
];

const STRICT_ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const STRICT_DECIMAL_REGEX = /^-?\d+(?:\.\d+)?$/;

const NON_INVOICE_DOC_KEYWORDS = [
  'non-invoice',
  'not an invoice',
  'not a supplier invoice',
  'purchase order',
  'delivery note',
  'bank statement',
  'proforma',
  'quotation',
];

const CREDIT_NOTE_DOC_KEYWORDS = [
  'credit note',
  'credit memo',
  'refund note',
  'refund voucher',
];

const UNSUPPORTED_STRUCTURE_KEYWORDS = [
  'retention',
  'withholding',
  'escrow',
  'progress billing',
  'mixed tax structure',
  'unsupported financial structure',
  'ambiguous financial structure',
  'unexplained adjustment',
  'barter',
];

const TAX_LINE_REGEX =
  /^(?:(?:central|state|integrated|union\s+territory|total)\s+)?(?:c?gst|s?gst|i?gst|utgst|vat|sales\s+tax|service\s+tax|tax(?:\s+amount)?)\b(?:\s*\([^)]*\))?(?:\s*@?\s*\d+(?:\.\d+)?%?)?$/i;

const TAX_INCLUSIVE_HINT_REGEX =
  /\b(inclusive of(?: applicable| all)? tax(?:es)?|incl\.?\s*(?:of\s*)?(?:vat|gst|tax(?:es)?)|tax[- ]inclusive|vat included|gst included|prices include (?:vat|gst|tax))\b/i;

const NO_TAX_HINT_REGEX =
  /\b(no tax|tax[- ]exempt|zero[- ]rated|0%\s*(?:vat|gst|tax)|exempt supply|non-gst|out of scope of (?:vat|tax))\b/i;

const INFORMATIONAL_OBSERVATION_REGEX =
  /\b(electronic commerce operator|e-?commerce operator|issued on behalf of|on behalf of|transport service provider|tax invoice issued|gstin|trn|vat reg|sac|hsn|inclusive of applicable tax|tax-inclusive|reverse charge|place of supply)\b/i;

const ACTUAL_EXTRACTION_PROBLEM_REGEX =
  /\b(error|unreadable|illegible|blurry|smudged|cut[- ]off|missing|cannot|could not|mismatch|does not match|does not equal|uncertain|ambiguous|skew|failed|contradict|mixed currenc|non-invoice|credit note|refund|prompt[- ]like|untrusted)\b/i;

const DISCOUNT_REGEX = /\b(discount|rebate|promo(?:tional)?|coupon|voucher)\b/i;
const REVERSAL_REGEX = /\b(reversal|reversed|fee reversal|waiver)\b/i;
const REFUND_REGEX = /\b(refund|credit adjustment|cashback)\b/i;
const SHIPPING_REGEX = /\b(shipping|freight|delivery|postage|courier)\b/i;
const ADJUSTMENT_REGEX = /\b(adjustment|deduction|allowance|rounding)\b/i;
const FEE_REGEX = /\b(service fee|service charge|convenience fee|platform fee|handling fee|surcharge|fee)\b/i;

export function isValidCalendarDate(value: string): boolean {
  const match = STRICT_ISO_DATE_REGEX.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() + 1 === month &&
    utcDate.getUTCDate() === day
  );
}

function parseStrictDecimal(value: string | null | undefined): Decimal | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || !STRICT_DECIMAL_REGEX.test(trimmed)) {
    return null;
  }
  try {
    const decimal = new Decimal(trimmed);
    return decimal.isFinite() ? decimal : null;
  } catch {
    return null;
  }
}

function formatForCurrency(decimal: Decimal, currency: string | null | undefined): string {
  return decimal.toFixed(getCurrencyDecimals(currency));
}

function containsKeyword(text: string, keywords: readonly string[]): string | null {
  const lower = text.toLowerCase();
  for (const keyword of keywords) {
    if (lower.includes(keyword)) {
      return keyword;
    }
  }
  return null;
}

export function classifyValidationState(
  state: ValidationState,
  severity?: ValidationSeverity
): ValidationClassification {
  if (state === 'not-checked') return 'NOT_CHECKED';
  if (state === 'failed' || severity === 'error') return 'ERROR';
  if (state === 'warning' || severity === 'warning') return 'WARNING';
  if (severity === 'info') return 'INFO';
  return 'PASSED';
}

export function isTaxBreakdownLine(line: InvoiceLineItem): boolean {
  if (line.itemType === 'tax') return true;
  const desc = line.description?.trim() ?? '';
  if (!desc) return false;
  if (TAX_INCLUSIVE_HINT_REGEX.test(desc)) return false;
  return TAX_LINE_REGEX.test(desc);
}

export function isTaxInclusiveInvoice(invoice: InvoiceData): boolean {
  if (invoice.taxStructure === 'inclusive') return true;
  if (invoice.taxStructure === 'exclusive' || invoice.taxStructure === 'mixed') {
    return false;
  }
  const texts = [
    ...invoice.lineItems.map((line) => line.description ?? ''),
    ...invoice.extractionWarnings,
    ...(invoice.informationalObservations ?? []),
    ...(invoice.sourceEvidence ?? []).map((ev) => ev.excerpt),
  ];
  return (
    invoice.lineItems.some((line) => line.amountBasis === 'gross') ||
    texts.some((t) => TAX_INCLUSIVE_HINT_REGEX.test(t))
  );
}

export function isInformationalObservation(warningText: string): boolean {
  return (
    INFORMATIONAL_OBSERVATION_REGEX.test(warningText) &&
    !ACTUAL_EXTRACTION_PROBLEM_REGEX.test(warningText)
  );
}

type ResolvedLineRole =
  | 'tax'
  | 'discount'
  | 'reversal'
  | 'refund'
  | 'other_adjustment'
  | 'shipping'
  | 'fee'
  | 'charge';

function resolveLineRole(line: InvoiceLineItem): ResolvedLineRole {
  if (line.itemType === 'tax' || isTaxBreakdownLine(line)) return 'tax';
  const desc = line.description ?? '';
  if (line.itemType === 'discount' || DISCOUNT_REGEX.test(desc)) return 'discount';
  if (line.itemType === 'reversal' || REVERSAL_REGEX.test(desc)) return 'reversal';
  if (line.itemType === 'refund' || REFUND_REGEX.test(desc)) return 'refund';
  if (line.itemType === 'other_adjustment' || ADJUSTMENT_REGEX.test(desc)) {
    return 'other_adjustment';
  }
  if (SHIPPING_REGEX.test(desc)) return 'shipping';
  if (line.itemType === 'fee' || FEE_REGEX.test(desc)) return 'fee';
  return 'charge';
}

function isLegitimateDeductionRole(role: ResolvedLineRole): boolean {
  return (
    role === 'discount' ||
    role === 'reversal' ||
    role === 'refund' ||
    role === 'other_adjustment'
  );
}

function detectTaxStructure(invoice: InvoiceData): TaxStructure {
  if (invoice.taxStructure && invoice.taxStructure !== 'unknown') {
    return invoice.taxStructure;
  }

  const nonTaxLines = invoice.lineItems.filter((line) => !isTaxBreakdownLine(line));
  const hasGrossBasis = nonTaxLines.some((line) => line.amountBasis === 'gross');
  const hasNetBasis = nonTaxLines.some((line) => line.amountBasis === 'net');

  if (hasGrossBasis && hasNetBasis) {
    return 'mixed';
  }

  if (isTaxInclusiveInvoice(invoice)) {
    return 'inclusive';
  }

  const taxDec = parseStrictDecimal(invoice.taxAmount);
  const hasSeparatedTaxRows = invoice.lineItems.some((line) =>
    isTaxBreakdownLine(line)
  );
  const hasTaxBreakdown = (invoice.taxBreakdown?.length ?? 0) > 0;
  const hasNoTaxEvidence = [
    ...invoice.extractionWarnings,
    ...(invoice.informationalObservations ?? []),
    ...(invoice.sourceEvidence ?? []).map((s) => s.excerpt),
  ].some((t) => NO_TAX_HINT_REGEX.test(t));

  if (
    hasNetBasis ||
    hasSeparatedTaxRows ||
    hasTaxBreakdown ||
    taxDec !== null ||
    hasNoTaxEvidence
  ) {
    return 'exclusive';
  }

  return 'unknown';
}

export function validateInvoiceData(
  invoice: InvoiceData,
  options: ValidationOptions = {}
): ValidationSummary {
  const normalizedCurrency = normalizeCurrencyCode(invoice.currency);
  const tolerance = getDefaultCurrencyTolerance(
    normalizedCurrency,
    options.toleranceAmount ??
      options.toleranceGbp ??
      process.env.FINANCIAL_TOLERANCE_AMOUNT ??
      process.env.FINANCIAL_TOLERANCE_GBP
  );
  const decimals = getCurrencyDecimals(normalizedCurrency);
  const supportedCurrencies =
    options.supportedCurrencies ?? SUPPORTED_CURRENCIES;

  const issues: ValidationIssue[] = [];
  const seenIssueKeys = new Set<string>();
  const checks: ValidationCheckResult[] = [];
  const fmt = (val: Decimal | string) =>
    formatCurrencyAmount(val, normalizedCurrency ?? invoice.currency);

  const addIssue = (issue: Omit<ValidationIssue, 'classification'>) => {
    const key = `${issue.code}|${issue.field}|${issue.message}`;
    if (seenIssueKeys.has(key)) return;
    seenIssueKeys.add(key);
    issues.push({
      ...issue,
      classification: classifyValidationState(issue.state, issue.severity),
    });
  };

  const addCheck = (check: Omit<ValidationCheckResult, 'classification'>) => {
    checks.push({
      ...check,
      classification: classifyValidationState(check.state),
    });
  };

  // 1. Document type gate (identify non-invoices, credit notes, refunds before payable checks)
  const docType = invoice.documentType ?? 'invoice';
  const combinedWarningAndObs = [
    ...invoice.extractionWarnings,
    ...(invoice.informationalObservations ?? []),
  ];
  const hasCreditNoteKeyword = combinedWarningAndObs.some((w) =>
    containsKeyword(w, CREDIT_NOTE_DOC_KEYWORDS)
  );
  const hasNonInvoiceKeyword = invoice.extractionWarnings.some((w) =>
    containsKeyword(w, NON_INVOICE_DOC_KEYWORDS)
  );

  let isNonPayableDocument = false;
  if (docType === 'credit_note' || docType === 'refund' || hasCreditNoteKeyword) {
    isNonPayableDocument = true;
    addIssue({
      code: 'NON_PAYABLE_CREDIT_NOTE',
      field: 'documentType',
      severity: 'error',
      state: 'failed',
      message:
        'Document is a credit note or refund document and cannot be approved as an ordinary payable invoice.',
      actual: docType,
    });
    addCheck({
      name: 'document_type',
      field: 'documentType',
      state: 'failed',
      message: 'Credit note / refund document requires dedicated credit workflow.',
    });
  } else if (docType === 'non_invoice' || hasNonInvoiceKeyword) {
    isNonPayableDocument = true;
    addIssue({
      code: 'NON_INVOICE_DOCUMENT',
      field: 'documentType',
      severity: 'error',
      state: 'failed',
      message:
        'Document appears to be a non-invoice record (e.g., delivery note, purchase order, quotation, or statement).',
      actual: docType,
    });
    addCheck({
      name: 'document_type',
      field: 'documentType',
      state: 'failed',
      message: 'Non-invoice document cannot be confirmed as a payable invoice.',
    });
  } else if (docType === 'unknown') {
    addIssue({
      code: 'UNKNOWN_DOCUMENT_TYPE',
      field: 'documentType',
      severity: 'warning',
      state: 'warning',
      message: 'Document type could not be verified with certainty; human review required.',
    });
    addCheck({
      name: 'document_type',
      field: 'documentType',
      state: 'warning',
      message: 'Document type is unconfirmed.',
    });
  } else {
    addCheck({
      name: 'document_type',
      field: 'documentType',
      state: 'passed',
      message: 'Document classified as a supplier invoice.',
    });
  }

  // 2. Mandatory fields (configurable; optional fields like dueDate, PO, taxId never forced)
  const mandatoryList = options.mandatoryFields
    ? options.mandatoryFields.map((key) => ({ key, label: String(key) }))
    : DEFAULT_MANDATORY_FIELDS;

  const missingRequired: string[] = [];
  for (const { key, label } of mandatoryList) {
    const val = invoice[key];
    if (
      val === null ||
      val === undefined ||
      (typeof val === 'string' && val.trim().length === 0)
    ) {
      missingRequired.push(String(key));
      addIssue({
        code: 'MISSING_REQUIRED_FIELD',
        field: String(key),
        severity: 'error',
        state: 'failed',
        message: `${label} is required for verification.`,
      });
    }
  }

  addCheck({
    name: 'required_fields',
    field: 'invoice',
    state: missingRequired.length === 0 ? 'passed' : 'failed',
    message:
      missingRequired.length === 0
        ? 'All mandatory invoice identifiers are present.'
        : `Missing mandatory fields: ${missingRequired.join(', ')}.`,
  });

  // 3. Multi-currency check (INR, GBP, USD, EUR, AED, CAD, AUD, JPY, SGD; never guess ambiguous symbols)
  const mixedCurrencies = invoice.mixedCurrencies ?? [];
  if (mixedCurrencies.length > 1 && !options.allowMixedCurrency) {
    addIssue({
      code: 'MIXED_CURRENCY_INVOICE',
      field: 'currency',
      severity: 'warning',
      state: 'warning',
      message: `Multiple currencies detected (${mixedCurrencies.join(', ')}). Automatic conversion is disabled; manual review is required.`,
      actual: mixedCurrencies.join(', '),
    });
  }

  if (invoice.currency === null || invoice.currency.trim().length === 0) {
    addCheck({
      name: 'supported_currency',
      field: 'currency',
      state: 'not-checked',
      message: 'Currency was not checked because it is Not Provided.',
    });
  } else if (isAmbiguousCurrencyToken(invoice.currency)) {
    addIssue({
      code: 'AMBIGUOUS_CURRENCY',
      field: 'currency',
      severity: 'error',
      state: 'failed',
      message: `Currency symbol "${invoice.currency}" is ambiguous without an ISO 4217 code (e.g., USD, CAD, AUD, SGD, or JPY). Verify exact currency manually.`,
      expected: supportedCurrencies.join(', '),
      actual: invoice.currency,
    });
    addCheck({
      name: 'supported_currency',
      field: 'currency',
      state: 'failed',
      message: `Ambiguous currency symbol "${invoice.currency}" requires manual ISO code selection.`,
    });
  } else {
    const isSupported = options.supportedCurrencies
      ? normalizedCurrency !== null &&
        supportedCurrencies.includes(normalizedCurrency)
      : isSupportedCurrency(normalizedCurrency);
    if (!isSupported) {
      addIssue({
        code: 'UNSUPPORTED_CURRENCY',
        field: 'currency',
        severity: 'error',
        state: 'failed',
        message: `Currency "${invoice.currency}" is not supported. Supported ISO 4217 currencies: ${supportedCurrencies.join(', ')}.`,
        expected: supportedCurrencies.join(', '),
        actual: invoice.currency,
      });
    }
    addCheck({
      name: 'supported_currency',
      field: 'currency',
      state:
        !isSupported
          ? 'failed'
          : mixedCurrencies.length > 1 && !options.allowMixedCurrency
            ? 'warning'
            : 'passed',
      message: !isSupported
        ? `Unsupported currency: ${invoice.currency}.`
        : mixedCurrencies.length > 1 && !options.allowMixedCurrency
          ? `Primary currency ${normalizedCurrency} is supported, but mixed currencies (${mixedCurrencies.join(', ')}) require review.`
          : `Currency ${normalizedCurrency} is supported (${decimals} decimal places).`,
    });
  }

  // 4. Date validity & ordering
  const uncertainSet = new Set(invoice.uncertainFields);
  const invoiceDateValid =
    invoice.invoiceDate !== null && isValidCalendarDate(invoice.invoiceDate);

  if (invoice.invoiceDate === null || invoice.invoiceDate.trim() === '') {
    addCheck({
      name: 'invoice_date_valid',
      field: 'invoiceDate',
      state: 'not-checked',
      message: 'Invoice date not checked because it is Not Provided.',
    });
  } else if (!invoiceDateValid) {
    addIssue({
      code: 'INVALID_INVOICE_DATE',
      field: 'invoiceDate',
      severity: 'error',
      state: 'failed',
      message: `Invoice date "${invoice.invoiceDate}" is not an unambiguous valid YYYY-MM-DD calendar date.`,
      actual: invoice.invoiceDate,
    });
    addCheck({
      name: 'invoice_date_valid',
      field: 'invoiceDate',
      state: 'failed',
      message: `Invalid or ambiguous invoice date: ${invoice.invoiceDate}.`,
    });
  } else if (uncertainSet.has('invoiceDate')) {
    addCheck({
      name: 'invoice_date_valid',
      field: 'invoiceDate',
      state: 'warning',
      message: 'Invoice date format is ambiguous and flagged for human confirmation.',
    });
  } else {
    addCheck({
      name: 'invoice_date_valid',
      field: 'invoiceDate',
      state: 'passed',
      message: 'Invoice date is a valid calendar date.',
    });
  }

  const dueDatePresent =
    invoice.dueDate !== null && invoice.dueDate.trim().length > 0;
  const dueDateValid =
    dueDatePresent &&
    invoice.dueDate !== null &&
    isValidCalendarDate(invoice.dueDate);

  if (!dueDatePresent) {
    addCheck({
      name: 'due_date_valid',
      field: 'dueDate',
      state: 'not-checked',
      message: 'Due date was Not Provided on the invoice (optional).',
    });
    addCheck({
      name: 'due_date_order',
      field: 'dueDate',
      state: 'not-checked',
      message: 'Due date order Not Checked because due date was Not Provided.',
    });
  } else if (!dueDateValid) {
    addIssue({
      code: 'INVALID_DUE_DATE',
      field: 'dueDate',
      severity: 'error',
      state: 'failed',
      message: `Due date "${invoice.dueDate}" is not an unambiguous valid YYYY-MM-DD calendar date.`,
      actual: invoice.dueDate ?? undefined,
    });
    addCheck({
      name: 'due_date_valid',
      field: 'dueDate',
      state: 'failed',
      message: `Invalid or ambiguous due date: ${invoice.dueDate}.`,
    });
    addCheck({
      name: 'due_date_order',
      field: 'dueDate',
      state: 'not-checked',
      message: 'Due date order Not Checked due to invalid due date.',
    });
  } else {
    addCheck({
      name: 'due_date_valid',
      field: 'dueDate',
      state: uncertainSet.has('dueDate') ? 'warning' : 'passed',
      message: uncertainSet.has('dueDate')
        ? 'Due date was flagged as ambiguous during extraction.'
        : 'Due date is a valid calendar date.',
    });

    if (invoiceDateValid && invoice.invoiceDate && invoice.dueDate) {
      if (invoice.dueDate < invoice.invoiceDate) {
        addIssue({
          code: 'DUE_DATE_BEFORE_INVOICE_DATE',
          field: 'dueDate',
          severity: 'error',
          state: 'failed',
          message: `Due date (${invoice.dueDate}) cannot be earlier than invoice date (${invoice.invoiceDate}).`,
          expected: `>= ${invoice.invoiceDate}`,
          actual: invoice.dueDate,
        });
        addCheck({
          name: 'due_date_order',
          field: 'dueDate',
          state: 'failed',
          message: 'Due date is earlier than invoice date.',
        });
      } else {
        addCheck({
          name: 'due_date_order',
          field: 'dueDate',
          state: 'passed',
          message: 'Due date is on or after invoice date.',
        });
      }
    } else {
      addCheck({
        name: 'due_date_order',
        field: 'dueDate',
        state: 'not-checked',
        message: 'Due date order Not Checked because invoice date is missing or invalid.',
      });
    }
  }

  // 5. Financial summary scalars parsing & sign rules
  const subtotalDec = parseStrictDecimal(invoice.subtotal);
  const taxDec = parseStrictDecimal(invoice.taxAmount);
  const totalDec = parseStrictDecimal(invoice.totalAmount);
  const discountsDec = parseStrictDecimal(invoice.discounts);
  const additionalChargesDec = parseStrictDecimal(invoice.additionalCharges);
  const shippingChargesDec = parseStrictDecimal(invoice.shippingCharges);
  const adjustmentsDec = parseStrictDecimal(invoice.adjustments);
  const roundingDec = parseStrictDecimal(invoice.roundingAdjustment);
  const amountPaidDec = parseStrictDecimal(invoice.amountPaid);
  const outstandingDec = parseStrictDecimal(invoice.outstandingAmount);

  const scalarInputs: Array<{
    field: keyof InvoiceData;
    raw: string | null | undefined;
    parsed: Decimal | null;
    allowNegative: boolean;
  }> = [
    { field: 'subtotal', raw: invoice.subtotal, parsed: subtotalDec, allowNegative: false },
    { field: 'taxAmount', raw: invoice.taxAmount, parsed: taxDec, allowNegative: false },
    { field: 'totalAmount', raw: invoice.totalAmount, parsed: totalDec, allowNegative: false },
    { field: 'discounts', raw: invoice.discounts, parsed: discountsDec, allowNegative: true },
    { field: 'additionalCharges', raw: invoice.additionalCharges, parsed: additionalChargesDec, allowNegative: false },
    { field: 'shippingCharges', raw: invoice.shippingCharges, parsed: shippingChargesDec, allowNegative: false },
    { field: 'adjustments', raw: invoice.adjustments, parsed: adjustmentsDec, allowNegative: true },
    { field: 'roundingAdjustment', raw: invoice.roundingAdjustment, parsed: roundingDec, allowNegative: true },
    { field: 'amountPaid', raw: invoice.amountPaid, parsed: amountPaidDec, allowNegative: false },
    { field: 'outstandingAmount', raw: invoice.outstandingAmount, parsed: outstandingDec, allowNegative: false },
  ];

  let hasInvalidMonetaryOrSignError = false;
  for (const item of scalarInputs) {
    if (item.raw !== null && item.raw !== undefined && item.raw.trim() !== '') {
      if (item.parsed === null) {
        hasInvalidMonetaryOrSignError = true;
        addIssue({
          code: 'INVALID_MONETARY_AMOUNT',
          field: String(item.field),
          severity: 'error',
          state: 'failed',
          message: `${String(item.field)} value "${item.raw}" is not a valid decimal number.`,
          actual: item.raw,
        });
      } else if (
        item.parsed.isNegative() &&
        !item.allowNegative &&
        !isNonPayableDocument
      ) {
        hasInvalidMonetaryOrSignError = true;
        addIssue({
          code: 'NEGATIVE_AMOUNT',
          field: String(item.field),
          severity: 'error',
          state: 'failed',
          message: `${String(item.field)} cannot be negative (${fmt(item.parsed)}) on an ordinary invoice.`,
          actual: item.raw,
        });
      }
    }
  }

  // 6. Line item arithmetic, negative amount semantics, and bucket totals
  let allLineItemAmountsValid = invoice.lineItems.length > 0;
  let allLinesSum = new Decimal(0);
  let nonTaxNetLinesSum = new Decimal(0);
  let nonTaxGrossLinesSum = new Decimal(0);
  let taxLinesSum = new Decimal(0);
  let taxLinesCount = 0;

  let discountLinesSum = new Decimal(0);
  let shippingLinesSum = new Decimal(0);
  let feeLinesSum = new Decimal(0);
  let adjustmentLinesSum = new Decimal(0);
  let hasLegitimateNegativeLine = false;
  let lineMathFailed = false;
  let lineMathCheckedCount = 0;

  if (invoice.lineItems.length === 0) {
    addIssue({
      code: 'MISSING_LINE_ITEMS',
      field: 'lineItems',
      severity: 'warning',
      state: 'warning',
      message: 'No line items were extracted; line item arithmetic is Not Checked.',
    });
    addCheck({
      name: 'line_item_calculations',
      field: 'lineItems',
      state: 'not-checked',
      message: 'Line item calculations Not Checked because no line items were extracted.',
    });
  } else {
    invoice.lineItems.forEach((line, index) => {
      const role = resolveLineRole(line);
      const isTaxLine = role === 'tax';
      const isLegitDeduction = isLegitimateDeductionRole(role);

      const effectiveRaw = line.printedAmount ?? line.amount;
      const amountDec = parseStrictDecimal(effectiveRaw);
      const unitPriceDec = parseStrictDecimal(line.unitPrice);
      const netDec = parseStrictDecimal(line.netAmount);
      const lineTaxDec = parseStrictDecimal(line.taxAmount);
      const grossDec = parseStrictDecimal(line.grossAmount);

      if (line.unitPrice !== null && line.unitPrice.trim() !== '' && unitPriceDec === null) {
        hasInvalidMonetaryOrSignError = true;
        addIssue({
          code: 'INVALID_MONETARY_AMOUNT',
          field: `lineItems[${index}].unitPrice`,
          severity: 'error',
          state: 'failed',
          message: `Line item ${index + 1} unit price "${line.unitPrice}" is not a valid decimal number.`,
          actual: line.unitPrice,
        });
      }

      if (effectiveRaw !== null && effectiveRaw.trim() !== '' && amountDec === null) {
        hasInvalidMonetaryOrSignError = true;
        allLineItemAmountsValid = false;
        addIssue({
          code: 'INVALID_MONETARY_AMOUNT',
          field: `lineItems[${index}].amount`,
          severity: 'error',
          state: 'failed',
          message: `Line item ${index + 1} amount "${effectiveRaw}" is not a valid decimal number.`,
          actual: effectiveRaw,
        });
      }

      if (line.quantity !== null && line.quantity < 0) {
        hasInvalidMonetaryOrSignError = true;
        addIssue({
          code: 'NEGATIVE_QUANTITY',
          field: `lineItems[${index}].quantity`,
          severity: 'error',
          state: 'failed',
          message: `Line item ${index + 1} quantity (${line.quantity}) cannot be negative.`,
          actual: String(line.quantity),
        });
      }

      // Contradictory signs vs legitimate negative deductions
      const hasNegativeValue =
        (amountDec !== null && amountDec.isNegative()) ||
        (unitPriceDec !== null && unitPriceDec.isNegative());

      if (hasNegativeValue && !isNonPayableDocument) {
        const contradictoryDoubleNegative =
          line.quantity !== null &&
          line.quantity < 0 &&
          unitPriceDec !== null &&
          unitPriceDec.isNegative();
        const contradictorySignFlip =
          line.quantity !== null &&
          line.quantity > 0 &&
          unitPriceDec !== null &&
          unitPriceDec.isNegative() &&
          amountDec !== null &&
          amountDec.isPositive();

        if (!isLegitDeduction) {
          hasInvalidMonetaryOrSignError = true;
          addIssue({
            code: 'NEGATIVE_AMOUNT',
            field: `lineItems[${index}].amount`,
            severity: 'error',
            state: 'failed',
            message: `Line item ${index + 1} has an unexplained negative amount (${effectiveRaw ?? line.unitPrice ?? ''}). Negative amounts require an explicit discount, fee reversal, refund, or credit label.`,
            actual: effectiveRaw ?? line.unitPrice ?? undefined,
          });
        } else if (contradictoryDoubleNegative || contradictorySignFlip) {
          hasInvalidMonetaryOrSignError = true;
          addIssue({
            code: 'CONTRADICTORY_SIGN',
            field: `lineItems[${index}].amount`,
            severity: 'error',
            state: 'failed',
            message: `Line item ${index + 1} ("${line.description ?? role}") has contradictory arithmetic signs.`,
          });
        } else {
          hasLegitimateNegativeLine = true;
          addIssue({
            code: 'LEGITIMATE_NEGATIVE_LINE',
            field: `lineItems[${index}].amount`,
            severity: 'info',
            state: 'passed',
            message: `Verified documented negative ${role} line ("${line.description ?? role}"): ${fmt(amountDec ?? unitPriceDec ?? '0')}.`,
          });
        }
      }

      // Optional per-line net + tax = gross check when all three printed
      if (netDec !== null && lineTaxDec !== null && grossDec !== null) {
        if (netDec.plus(lineTaxDec).minus(grossDec).abs().gt(tolerance)) {
          lineMathFailed = true;
          addIssue({
            code: 'LINE_ITEM_AMOUNT_MISMATCH',
            field: `lineItems[${index}].grossAmount`,
            severity: 'error',
            state: 'failed',
            message: `Line item ${index + 1} net (${fmt(netDec)}) + tax (${fmt(lineTaxDec)}) does not equal gross (${fmt(grossDec)}).`,
            expected: formatForCurrency(netDec.plus(lineTaxDec), normalizedCurrency),
            actual: formatForCurrency(grossDec, normalizedCurrency),
          });
        }
      }

      if (amountDec !== null) {
        // Guard against positive numbers mistakenly placed on explicit discount/refund rows without negative sign
        const signedLineContribution =
          (role === 'discount' || role === 'reversal' || role === 'refund') &&
          amountDec.isPositive()
            ? amountDec.negated()
            : amountDec;

        allLinesSum = allLinesSum.plus(amountDec);

        if (isTaxLine) {
          taxLinesCount += 1;
          taxLinesSum = taxLinesSum.plus(amountDec);
        } else {
          const lineNetVal = netDec ?? signedLineContribution;
          const lineGrossVal = grossDec ?? signedLineContribution;
          nonTaxNetLinesSum = nonTaxNetLinesSum.plus(lineNetVal);
          nonTaxGrossLinesSum = nonTaxGrossLinesSum.plus(lineGrossVal);

          if (role === 'discount') {
            discountLinesSum = discountLinesSum.plus(signedLineContribution);
          } else if (role === 'shipping') {
            shippingLinesSum = shippingLinesSum.plus(amountDec);
          } else if (role === 'fee') {
            feeLinesSum = feeLinesSum.plus(amountDec);
          } else if (
            role === 'reversal' ||
            role === 'refund' ||
            role === 'other_adjustment'
          ) {
            adjustmentLinesSum = adjustmentLinesSum.plus(signedLineContribution);
          }
        }
      } else {
        allLineItemAmountsValid = false;
      }

      // Quantity * unitPrice arithmetic (only when itemized; service lines with null qty/price are Not Checked)
      if (
        line.quantity !== null &&
        Number.isFinite(line.quantity) &&
        unitPriceDec !== null &&
        amountDec !== null
      ) {
        lineMathCheckedCount += 1;
        const rawExpected = new Decimal(line.quantity).times(unitPriceDec);
        // Allow discount/reversal lines where unitPrice is unsigned positive while amount is explicitly signed negative
        const comparableExpected =
          isLegitDeduction &&
          unitPriceDec.isPositive() &&
          amountDec.isNegative()
            ? rawExpected.negated()
            : rawExpected;
        const targetAmount = netDec ?? amountDec;
        const diff = comparableExpected.minus(targetAmount).abs();
        if (diff.gt(tolerance)) {
          lineMathFailed = true;
          addIssue({
            code: 'LINE_ITEM_AMOUNT_MISMATCH',
            field: `lineItems[${index}].amount`,
            severity: 'error',
            state: 'failed',
            message: `Line item ${index + 1}: expected ${fmt(comparableExpected)} (${line.quantity} × ${fmt(unitPriceDec)}) but invoice states ${fmt(targetAmount)}.`,
            expected: formatForCurrency(comparableExpected, normalizedCurrency),
            actual: formatForCurrency(targetAmount, normalizedCurrency),
          });
        }
      }
    });

    const lineCheckState: ValidationState =
      lineMathCheckedCount === 0
        ? 'not-checked'
        : lineMathFailed
          ? 'failed'
          : 'passed';

    addCheck({
      name: 'line_item_calculations',
      field: 'lineItems',
      state: lineCheckState,
      message:
        lineCheckState === 'passed'
          ? 'All itemized line calculations match quantity × unit price.'
          : lineCheckState === 'failed'
            ? 'One or more line item calculations do not match quantity × unit price.'
            : 'Line item qty × unit price Not Checked (service/unitemized lines without quantities or unit prices).',
    });
  }

  addCheck({
    name: 'non_negative_amounts',
    field: 'amounts',
    state: hasInvalidMonetaryOrSignError ? 'failed' : 'passed',
    message: hasInvalidMonetaryOrSignError
      ? 'Invalid, negative, or contradictory monetary values detected.'
      : hasLegitimateNegativeLine
        ? 'All monetary values are valid; documented negative deductions are verified.'
        : 'All present monetary values are valid.',
  });

  // 7. Tax breakdown & structural classification
  const taxStructureDetected = detectTaxStructure(invoice);
  const taxBreakdownEntries = invoice.taxBreakdown ?? [];
  const hasMultipleTaxRates =
    taxBreakdownEntries.length > 1 || taxLinesCount > 1;

  if (taxBreakdownEntries.length > 0 && taxDec !== null) {
    let breakdownSum = new Decimal(0);
    let breakdownValid = true;
    for (const entry of taxBreakdownEntries) {
      const t = parseStrictDecimal(entry.taxAmount);
      if (t === null) {
        breakdownValid = false;
      } else {
        breakdownSum = breakdownSum.plus(t);
      }
    }
    if (breakdownValid && breakdownSum.minus(taxDec).abs().gt(tolerance)) {
      addIssue({
        code: 'TAX_BREAKDOWN_MISMATCH',
        field: 'taxBreakdown',
        severity: 'error',
        state: 'failed',
        message: `Tax breakdown entries sum to ${fmt(breakdownSum)}, differing from printed tax total ${fmt(taxDec)}.`,
        expected: formatForCurrency(breakdownSum, normalizedCurrency),
        actual: formatForCurrency(taxDec, normalizedCurrency),
      });
    } else if (breakdownValid && hasMultipleTaxRates) {
      addIssue({
        code: 'MULTI_RATE_TAX_VERIFIED',
        field: 'taxBreakdown',
        severity: 'info',
        state: 'passed',
        message: `Verified ${taxBreakdownEntries.length} tax rate components totaling ${fmt(breakdownSum)}.`,
      });
    }
  }

  if (taxLinesCount > 0 && taxDec !== null) {
    if (taxLinesSum.minus(taxDec).abs().gt(tolerance)) {
      addIssue({
        code: 'TAX_BREAKDOWN_MISMATCH',
        field: 'taxAmount',
        severity: 'error',
        state: 'failed',
        message: `Tax breakdown line items sum to ${fmt(taxLinesSum)}, differing from printed taxAmount ${fmt(taxDec)}.`,
        expected: formatForCurrency(taxLinesSum, normalizedCurrency),
        actual: formatForCurrency(taxDec, normalizedCurrency),
      });
    } else if (hasMultipleTaxRates) {
      addIssue({
        code: 'MULTI_RATE_TAX_VERIFIED',
        field: 'taxAmount',
        severity: 'info',
        state: 'passed',
        message: `Verified ${taxLinesCount} tax rate rows summing to ${fmt(taxLinesSum)}.`,
      });
    }
  }

  // Detect summary vs line-item duplication so discounts, shipping, and fees are never counted twice
  const summaryDiscountSigned =
    discountsDec !== null
      ? discountsDec.isPositive()
        ? discountsDec.negated()
        : discountsDec
      : null;

  const discountAlreadyInLines =
    summaryDiscountSigned !== null &&
    discountLinesSum.abs().gt(0) &&
    discountLinesSum.minus(summaryDiscountSigned).abs().lte(tolerance);

  const shippingAlreadyInLines =
    shippingChargesDec !== null &&
    shippingLinesSum.abs().gt(0) &&
    shippingLinesSum.minus(shippingChargesDec).abs().lte(tolerance);

  const feeAlreadyInLines =
    additionalChargesDec !== null &&
    feeLinesSum.abs().gt(0) &&
    feeLinesSum.minus(additionalChargesDec).abs().lte(tolerance);

  const adjustmentAlreadyInLines =
    adjustmentsDec !== null &&
    adjustmentLinesSum.abs().gt(0) &&
    adjustmentLinesSum.minus(adjustmentsDec).abs().lte(tolerance);

  const extraSummaryDiscount =
    summaryDiscountSigned !== null && !discountAlreadyInLines
      ? summaryDiscountSigned
      : new Decimal(0);
  const extraSummaryShipping =
    shippingChargesDec !== null && !shippingAlreadyInLines
      ? shippingChargesDec
      : new Decimal(0);
  const extraSummaryFees =
    additionalChargesDec !== null && !feeAlreadyInLines
      ? additionalChargesDec
      : new Decimal(0);
  const extraSummaryAdjustments =
    adjustmentsDec !== null && !adjustmentAlreadyInLines
      ? adjustmentsDec
      : new Decimal(0);
  const roundingValue = roundingDec ?? new Decimal(0);

  const maxReasonableRounding = decimals === 0 ? new Decimal('10') : new Decimal('1.00');
  if (roundingDec !== null && roundingDec.abs().gt(maxReasonableRounding)) {
    addIssue({
      code: 'LARGE_ROUNDING_ADJUSTMENT',
      field: 'roundingAdjustment',
      severity: 'warning',
      state: 'warning',
      message: `Rounding adjustment of ${fmt(roundingDec)} exceeds typical minor-unit rounding (${fmt(maxReasonableRounding)}); verify manually.`,
    });
  }

  // 8. Subtotal reconciliation (prevent counting tax or duplicated discounts twice)
  let calculatedSubtotalStr: string | null = null;
  if (allLineItemAmountsValid && subtotalDec !== null) {
    // If summary-only fees/discounts aren't inside lineItems, lines sum directly to printed subtotal.
    calculatedSubtotalStr = formatForCurrency(nonTaxNetLinesSum, normalizedCurrency);

    if (
      taxStructureDetected === 'inclusive' &&
      taxDec !== null &&
      totalDec !== null &&
      taxLinesCount === 0 &&
      nonTaxGrossLinesSum.minus(totalDec).abs().lte(tolerance) &&
      subtotalDec.plus(taxDec).minus(totalDec).abs().lte(tolerance)
    ) {
      addCheck({
        name: 'line_items_sum_equals_subtotal',
        field: 'subtotal',
        state: 'passed',
        message: `Tax-inclusive line items sum to gross total (${fmt(nonTaxGrossLinesSum)}), matching net subtotal (${fmt(subtotalDec)}) plus tax (${fmt(taxDec)}).`,
      });
    } else if (nonTaxNetLinesSum.minus(subtotalDec).abs().gt(tolerance)) {
      addIssue({
        code: 'SUBTOTAL_MISMATCH',
        field: 'subtotal',
        severity: 'error',
        state: 'failed',
        message:
          taxLinesCount > 0
            ? `Expected net subtotal ${fmt(nonTaxNetLinesSum)} from charge line items (excluding tax rows) but the invoice states ${fmt(subtotalDec)}.`
            : `Expected subtotal ${fmt(nonTaxNetLinesSum)} from line items but the invoice states ${fmt(subtotalDec)}.`,
        expected: formatForCurrency(nonTaxNetLinesSum, normalizedCurrency),
        actual: formatForCurrency(subtotalDec, normalizedCurrency),
      });
      addCheck({
        name: 'line_items_sum_equals_subtotal',
        field: 'subtotal',
        state: 'failed',
        message: 'Non-tax line items do not sum to printed subtotal.',
      });
    } else {
      addCheck({
        name: 'line_items_sum_equals_subtotal',
        field: 'subtotal',
        state: 'passed',
        message:
          taxLinesCount > 0
            ? `Charge line items (${fmt(nonTaxNetLinesSum)}) match printed subtotal (${fmt(subtotalDec)}); separated tax rows (${fmt(taxLinesSum)}) excluded from subtotal.`
            : 'Sum of line item amounts matches subtotal within tolerance.',
      });
    }
  } else {
    if (allLineItemAmountsValid) {
      calculatedSubtotalStr = formatForCurrency(nonTaxNetLinesSum, normalizedCurrency);
    }
    addCheck({
      name: 'line_items_sum_equals_subtotal',
      field: 'subtotal',
      state: 'not-checked',
      message:
        subtotalDec === null
          ? 'Subtotal reconciliation Not Checked because subtotal was Not Provided.'
          : 'Subtotal reconciliation Not Checked because line item amounts are incomplete or invalid.',
    });
  }

  // 9. Unsupported structures & extraction warnings classification
  let hasUnsupportedStructure = taxStructureDetected === 'mixed';
  let hasActualExtractionWarning = false;

  if (taxStructureDetected === 'mixed') {
    addIssue({
      code: 'UNSUPPORTED_FINANCIAL_STRUCTURE',
      field: 'taxStructure',
      severity: 'warning',
      state: 'warning',
      message:
        'Invoice combines mixed net and tax-inclusive bases without an unambiguous breakdown; calculation marked Not Checked for manual review.',
    });
  }

  for (const obsText of invoice.informationalObservations ?? []) {
    if (obsText.trim()) {
      addIssue({
        code: 'EXTRACTION_OBSERVATION',
        field: 'informationalObservations',
        severity: 'info',
        state: 'passed',
        message: obsText,
      });
    }
  }

  for (const warningText of invoice.extractionWarnings) {
    if (containsKeyword(warningText, NON_INVOICE_DOC_KEYWORDS)) {
      isNonPayableDocument = true;
      addIssue({
        code: 'NON_INVOICE_DOCUMENT',
        field: 'extractionWarnings',
        severity: 'error',
        state: 'failed',
        message: `Document flagged as non-invoice: ${warningText}`,
      });
      continue;
    }

    if (containsKeyword(warningText, CREDIT_NOTE_DOC_KEYWORDS)) {
      isNonPayableDocument = true;
      addIssue({
        code: 'NON_PAYABLE_CREDIT_NOTE',
        field: 'extractionWarnings',
        severity: 'error',
        state: 'failed',
        message: `Credit note / refund document detected: ${warningText}`,
      });
      continue;
    }

    if (containsKeyword(warningText, UNSUPPORTED_STRUCTURE_KEYWORDS)) {
      hasUnsupportedStructure = true;
      addIssue({
        code: 'UNSUPPORTED_FINANCIAL_STRUCTURE',
        field: 'extractionWarnings',
        severity: 'warning',
        state: 'warning',
        message: `Unsupported or complex financial structure detected: ${warningText}`,
      });
      continue;
    }

    if (isInformationalObservation(warningText)) {
      addIssue({
        code: 'EXTRACTION_OBSERVATION',
        field: 'extractionWarnings',
        severity: 'info',
        state: 'passed',
        message: warningText,
      });
      continue;
    }

    hasActualExtractionWarning = true;
    addIssue({
      code: 'EXTRACTION_WARNING',
      field: 'extractionWarnings',
      severity: 'warning',
      state: 'warning',
      message: warningText,
    });
  }

  // 10. Grand Total Reconciliation (deterministic structure-driven formula)
  let reconciliationFormula: string | null = null;
  let calculatedTotalStr: string | null = null;
  let reconciliationDiffStr: string | null = null;

  const hasExplicitNoTaxEvidence = [
    ...invoice.extractionWarnings,
    ...(invoice.informationalObservations ?? []),
    ...(invoice.sourceEvidence ?? []).map((e) => e.excerpt),
  ].some((t) => NO_TAX_HINT_REGEX.test(t));

  if (hasUnsupportedStructure) {
    reconciliationFormula =
      'Not Checked — unsupported or mixed financial structure requires manual review';
    addCheck({
      name: 'subtotal_plus_tax_equals_total',
      field: 'totalAmount',
      state: 'not-checked',
      message:
        'Grand total calculation Not Checked due to ambiguous/mixed financial structure.',
    });
  } else if (taxStructureDetected === 'inclusive') {
    reconciliationFormula =
      'SUM(tax-inclusive gross lines) + non-duplicated adjustments/fees/discounts + roundingAdjustment';

    // When gross lines exist, start from nonTaxGrossLinesSum; otherwise fallback to subtotalDec if printed as gross.
    const grossBase =
      allLineItemAmountsValid && invoice.lineItems.length > 0
        ? nonTaxGrossLinesSum
        : subtotalDec;

    if (grossBase !== null && totalDec !== null) {
      const calcTotal = grossBase
        .plus(extraSummaryDiscount)
        .plus(extraSummaryShipping)
        .plus(extraSummaryFees)
        .plus(extraSummaryAdjustments)
        .plus(roundingValue);

      calculatedTotalStr = formatForCurrency(calcTotal, normalizedCurrency);
      const diff = totalDec.minus(calcTotal);
      reconciliationDiffStr = formatForCurrency(diff, normalizedCurrency);

      if (taxDec !== null && taxDec.gt(totalDec)) {
        addIssue({
          code: 'TOTAL_MISMATCH',
          field: 'taxAmount',
          severity: 'error',
          state: 'failed',
          message: `Embedded tax amount (${fmt(taxDec)}) exceeds tax-inclusive grand total (${fmt(totalDec)}).`,
          expected: `<= ${formatForCurrency(totalDec, normalizedCurrency)}`,
          actual: formatForCurrency(taxDec, normalizedCurrency),
        });
        addCheck({
          name: 'subtotal_plus_tax_equals_total',
          field: 'totalAmount',
          state: 'failed',
          message: 'Embedded tax contradicts tax-inclusive grand total.',
        });
      } else if (diff.abs().gt(tolerance)) {
        addIssue({
          code: 'TOTAL_MISMATCH',
          field: 'totalAmount',
          severity: 'error',
          state: 'failed',
          message: `Expected ${fmt(calcTotal)} under tax-inclusive reconciliation but the invoice states ${fmt(totalDec)}.`,
          expected: formatForCurrency(calcTotal, normalizedCurrency),
          actual: formatForCurrency(totalDec, normalizedCurrency),
        });
        addCheck({
          name: 'subtotal_plus_tax_equals_total',
          field: 'totalAmount',
          state: 'failed',
          message: 'Tax-inclusive charges and adjustments do not reconcile to grand total.',
        });
      } else {
        if (taxDec === null && !hasLegitimateNegativeLine) {
          addIssue({
            code: 'TAX_INCLUSIVE_BREAKDOWN_UNVERIFIED',
            field: 'taxAmount',
            severity: 'warning',
            state: 'warning',
            message:
              'Invoice is marked tax-inclusive without a separated tax breakdown; confirm tax treatment manually.',
          });
        } else if (taxDec === null && hasLegitimateNegativeLine) {
          addIssue({
            code: 'TAX_INCLUSIVE_NO_SEPARATE_TAX',
            field: 'taxAmount',
            severity: 'info',
            state: 'passed',
            message: `Tax-inclusive lines, fees, reversals, and discounts reconcile cleanly to ${fmt(totalDec)} (tax is embedded in gross charges).`,
          });
        }

        addCheck({
          name: 'subtotal_plus_tax_equals_total',
          field: 'totalAmount',
          state: taxDec === null && !hasLegitimateNegativeLine ? 'warning' : 'passed',
          message:
            taxDec !== null
              ? `Tax-inclusive grand total (${fmt(totalDec)}) verified without double-counting embedded tax (${fmt(taxDec)}).`
              : `Tax-inclusive gross lines and adjustments reconcile to ${fmt(totalDec)}.`,
        });
      }
    } else {
      addCheck({
        name: 'subtotal_plus_tax_equals_total',
        field: 'totalAmount',
        state: 'not-checked',
        message:
          'Tax-inclusive reconciliation Not Checked because gross line amounts or total are missing.',
      });
    }
  } else if (
    invoice.taxAmount === null &&
    taxLinesCount === 0 &&
    taxBreakdownEntries.length === 0 &&
    !hasExplicitNoTaxEvidence
  ) {
    // Missing tax with NO explicit tax-inclusive or zero-tax evidence: never assume tax == 0!
    reconciliationFormula =
      'Not Checked — tax amount Not Provided (never assumed to be zero)';
    if (!isNonPayableDocument) {
      addIssue({
        code: 'MISSING_TAX_AMOUNT',
        field: 'taxAmount',
        severity: 'error',
        state: 'failed',
        message: `Tax amount is missing. Missing tax is never assumed to be ${fmt('0')} unless tax-inclusive or zero-tax is explicitly stated.`,
      });
    }
    addCheck({
      name: 'subtotal_plus_tax_equals_total',
      field: 'totalAmount',
      state: 'not-checked',
      message:
        'Grand total calculation Not Checked because taxAmount is missing (never assumed to be zero).',
    });
  } else {
    // Standard tax-exclusive or explicit zero-tax/tax-exempt structure
    const effectiveTax =
      taxDec ??
      (taxLinesCount > 0 ? taxLinesSum : null) ??
      (hasExplicitNoTaxEvidence ? new Decimal(0) : null);

    // Determine whether subtotalDec already incorporated line-level discounts/fees/shipping
    const subtotalIncludesLineDiscounts =
      subtotalDec === null ||
      discountLinesSum.eq(0) ||
      nonTaxNetLinesSum.minus(subtotalDec).abs().lte(tolerance);

    const netBase =
      subtotalDec !== null
        ? subtotalDec
        : allLineItemAmountsValid && invoice.lineItems.length > 0
          ? nonTaxNetLinesSum
          : null;

    // Avoid applying summary discount twice if subtotalDec already deducted the matching discount line
    const applicableDiscount =
      subtotalDec !== null && discountAlreadyInLines && subtotalIncludesLineDiscounts
        ? new Decimal(0)
        : extraSummaryDiscount;

    const applicableShipping =
      subtotalDec !== null && shippingAlreadyInLines && nonTaxNetLinesSum.minus(subtotalDec).abs().lte(tolerance)
        ? new Decimal(0)
        : extraSummaryShipping;

    const applicableFees =
      subtotalDec !== null && feeAlreadyInLines && nonTaxNetLinesSum.minus(subtotalDec).abs().lte(tolerance)
        ? new Decimal(0)
        : extraSummaryFees;

    const applicableAdjustments =
      subtotalDec !== null && adjustmentAlreadyInLines && nonTaxNetLinesSum.minus(subtotalDec).abs().lte(tolerance)
        ? new Decimal(0)
        : extraSummaryAdjustments;

    const formulaParts = [subtotalDec !== null ? 'Subtotal' : 'SUM(net lines)'];
    if (!applicableDiscount.eq(0)) formulaParts.push('Discounts');
    if (!applicableShipping.eq(0)) formulaParts.push('Shipping');
    if (!applicableFees.eq(0)) formulaParts.push('Additional Charges');
    if (!applicableAdjustments.eq(0)) formulaParts.push('Adjustments');
    if (effectiveTax !== null) formulaParts.push('Tax');
    if (!roundingValue.eq(0)) formulaParts.push('Rounding');
    reconciliationFormula = formulaParts.join(' + ');

    if (netBase !== null && effectiveTax !== null && totalDec !== null) {
      const calcTotal = netBase
        .plus(applicableDiscount)
        .plus(applicableShipping)
        .plus(applicableFees)
        .plus(applicableAdjustments)
        .plus(effectiveTax)
        .plus(roundingValue);

      calculatedTotalStr = formatForCurrency(calcTotal, normalizedCurrency);
      const diff = totalDec.minus(calcTotal);
      reconciliationDiffStr = formatForCurrency(diff, normalizedCurrency);

      if (diff.abs().gt(tolerance)) {
        addIssue({
          code: 'TOTAL_MISMATCH',
          field: 'totalAmount',
          severity: 'error',
          state: 'failed',
          message: `Expected ${fmt(calcTotal)} but the invoice states ${fmt(totalDec)}.`,
          expected: formatForCurrency(calcTotal, normalizedCurrency),
          actual: formatForCurrency(totalDec, normalizedCurrency),
        });
        addCheck({
          name: 'subtotal_plus_tax_equals_total',
          field: 'totalAmount',
          state: 'failed',
          message: `${reconciliationFormula} does not equal printed grand total.`,
        });
      } else {
        addCheck({
          name: 'subtotal_plus_tax_equals_total',
          field: 'totalAmount',
          state: 'passed',
          message: `${reconciliationFormula} equals grand total within tolerance (${fmt(tolerance)}).`,
        });
      }
    } else {
      addCheck({
        name: 'subtotal_plus_tax_equals_total',
        field: 'totalAmount',
        state: 'not-checked',
        message:
          'Grand total calculation Not Checked because base amount, tax, or total is missing or invalid.',
      });
    }
  }

  // 11. Amount paid vs outstanding balance consistency (when both printed)
  if (totalDec !== null && amountPaidDec !== null && outstandingDec !== null) {
    const expectedOutstanding = totalDec.minus(amountPaidDec);
    if (expectedOutstanding.minus(outstandingDec).abs().gt(tolerance)) {
      addIssue({
        code: 'OUTSTANDING_BALANCE_MISMATCH',
        field: 'outstandingAmount',
        severity: 'error',
        state: 'failed',
        message: `Expected outstanding balance ${fmt(expectedOutstanding)} (total ${fmt(totalDec)} - paid ${fmt(amountPaidDec)}) but invoice states ${fmt(outstandingDec)}.`,
        expected: formatForCurrency(expectedOutstanding, normalizedCurrency),
        actual: formatForCurrency(outstandingDec, normalizedCurrency),
      });
    }
  }

  // 12. Uncertain fields check
  if (invoice.uncertainFields.length > 0) {
    for (const field of invoice.uncertainFields) {
      addIssue({
        code: 'UNCERTAIN_FIELD',
        field,
        severity: 'warning',
        state: 'warning',
        message: `Field "${field}" was flagged as uncertain or difficult to read during extraction.`,
      });
    }
    addCheck({
      name: 'extraction_certainty',
      field: 'uncertainFields',
      state: 'warning',
      message: `Uncertain fields flagged for human verification: ${invoice.uncertainFields.join(', ')}.`,
    });
  } else {
    addCheck({
      name: 'extraction_certainty',
      field: 'uncertainFields',
      state: 'passed',
      message: 'No uncertain fields reported.',
    });
  }

  addCheck({
    name: 'unsupported_adjustments_and_document_type',
    field: 'extractionWarnings',
    state: isNonPayableDocument
      ? 'failed'
      : hasUnsupportedStructure || hasActualExtractionWarning
        ? 'warning'
        : 'passed',
    message: isNonPayableDocument
      ? 'Non-invoice, credit note, or refund document detected.'
      : hasUnsupportedStructure
        ? 'Unsupported or complex financial structure requires manual review.'
        : hasActualExtractionWarning
          ? 'Extraction warnings require human review.'
          : 'Document structure and warnings cleared.',
  });

  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  const infoCount = issues.filter((issue) => issue.severity === 'info').length;
  const notCheckedCount = checks.filter(
    (check) => check.state === 'not-checked'
  ).length;
  const hasBlockingErrors = errorCount > 0;

  let overallState: ValidationState = 'passed';
  if (errorCount > 0) {
    overallState = 'failed';
  } else if (warningCount > 0) {
    overallState = 'warning';
  } else if (checks.every((check) => check.state === 'not-checked')) {
    overallState = 'not-checked';
  }

  return {
    overallState,
    classification: classifyValidationState(overallState),
    hasBlockingErrors,
    errorCount,
    warningCount,
    infoCount,
    notCheckedCount,
    reconciliationFormula,
    taxStructureDetected,
    calculatedSubtotal: calculatedSubtotalStr,
    calculatedTotal: calculatedTotalStr,
    reconciliationDifference: reconciliationDiffStr,
    checks,
    issues,
  };
}
