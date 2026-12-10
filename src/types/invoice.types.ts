export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export type SupportedMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

export const SUPPORTED_CURRENCIES = [
  'INR',
  'GBP',
  'USD',
  'EUR',
  'AED',
  'CAD',
  'AUD',
  'JPY',
  'SGD',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const DOCUMENT_TYPES = [
  'invoice',
  'credit_note',
  'refund',
  'non_invoice',
  'unknown',
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const TAX_STRUCTURES = [
  'inclusive',
  'exclusive',
  'mixed',
  'unknown',
] as const;

export type TaxStructure = (typeof TAX_STRUCTURES)[number];

export const AMOUNT_BASES = ['net', 'gross', 'unknown'] as const;

export type AmountBasis = (typeof AMOUNT_BASES)[number];

export const LINE_ITEM_TYPES = [
  'charge',
  'discount',
  'fee',
  'reversal',
  'refund',
  'tax',
  'other_adjustment',
] as const;

export type LineItemType = (typeof LINE_ITEM_TYPES)[number];

export const VALIDATION_CLASSIFICATIONS = [
  'PASSED',
  'INFO',
  'WARNING',
  'ERROR',
  'NOT_CHECKED',
] as const;

export type ValidationClassification =
  (typeof VALIDATION_CLASSIFICATIONS)[number];

export const INVOICE_STATUSES = [
  'READY_FOR_REVIEW',
  'NEEDS_REVIEW',
  'POSSIBLE_DUPLICATE',
  'BLOCKED',
  'REVIEWED',
  'ON_HOLD',
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const VALIDATION_STATES = [
  'passed',
  'warning',
  'failed',
  'not-checked',
] as const;

export type ValidationState = (typeof VALIDATION_STATES)[number];

export const VALIDATION_SEVERITIES = ['error', 'warning', 'info'] as const;

export type ValidationSeverity = (typeof VALIDATION_SEVERITIES)[number];

export const REVIEW_ACTIONS = ['revalidate', 'confirm', 'hold'] as const;

export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const DISCREPANCY_CLASSIFICATIONS = [
  'extraction_mistake',
  'supplier_error',
] as const;

export type DiscrepancyClassification =
  (typeof DISCREPANCY_CLASSIFICATIONS)[number];

export interface InvoiceLineItem {
  description: string | null;
  quantity: number | null;
  unitPrice: string | null;
  amount: string | null;
  netAmount?: string | null;
  taxAmount?: string | null;
  grossAmount?: string | null;
  printedAmount?: string | null;
  amountBasis?: AmountBasis | null;
  itemType?: LineItemType | null;
}

export interface TaxBreakdownEntry {
  label: string | null;
  ratePercent: string | null;
  taxableAmount: string | null;
  taxAmount: string | null;
}

export interface SourceEvidenceItem {
  field: string;
  excerpt: string;
}

export interface InvoiceData {
  vendorName: string | null;
  vendorAddress: string | null;
  vendorTaxId?: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  purchaseOrderNumber: string | null;
  currency: string | null;
  documentType?: DocumentType | null;
  lineItems: InvoiceLineItem[];
  subtotal: string | null;
  taxAmount: string | null;
  taxBreakdown?: TaxBreakdownEntry[];
  discounts?: string | null;
  additionalCharges?: string | null;
  shippingCharges?: string | null;
  adjustments?: string | null;
  roundingAdjustment?: string | null;
  totalAmount: string | null;
  amountPaid?: string | null;
  outstandingAmount?: string | null;
  taxStructure?: TaxStructure | null;
  missingFields?: string[];
  uncertainFields: string[];
  informationalObservations?: string[];
  extractionWarnings: string[];
  sourceEvidence?: SourceEvidenceItem[];
  mixedCurrencies?: string[];
}

export interface ValidationIssue {
  code: string;
  field: string;
  severity: ValidationSeverity;
  state: ValidationState;
  classification?: ValidationClassification;
  message: string;
  expected?: string;
  actual?: string;
}

export interface ValidationCheckResult {
  name: string;
  field: string;
  state: ValidationState;
  classification?: ValidationClassification;
  message: string;
}

export interface ValidationSummary {
  overallState: ValidationState;
  classification?: ValidationClassification;
  hasBlockingErrors: boolean;
  errorCount: number;
  warningCount: number;
  infoCount?: number;
  notCheckedCount?: number;
  reconciliationFormula?: string | null;
  taxStructureDetected?: TaxStructure;
  calculatedSubtotal?: string | null;
  calculatedTotal?: string | null;
  reconciliationDifference?: string | null;
  checks: ValidationCheckResult[];
  issues: ValidationIssue[];
}

export type DuplicateMatchLevel = 'EXACT_FILE' | 'BUSINESS_IDENTIFIER';

export type DuplicateCategory =
  | 'EXACT_DUPLICATE_FILE'
  | 'RESCANNED_DUPLICATE'
  | 'POSSIBLE_BUSINESS_DUPLICATE';

export interface DuplicateMatch {
  matchedInvoiceId: string;
  level: DuplicateMatchLevel;
  duplicateCategory?: DuplicateCategory;
  reason: string;
  matchedStatus: InvoiceStatus;
  matchedVendorName: string | null;
  matchedVendorTaxId?: string | null;
  matchedInvoiceNumber: string | null;
  matchedFilename: string;
  isRedacted?: boolean;
}

export interface DuplicateCheckResult {
  hasDuplicates: boolean;
  hasExactFileDuplicate: boolean;
  hasBusinessDuplicate: boolean;
  hasReviewedDuplicate: boolean;
  matches: DuplicateMatch[];
  scopeNote: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
