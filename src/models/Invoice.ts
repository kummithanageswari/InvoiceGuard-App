import mongoose, { Schema, type Document, type Model } from 'mongoose';
import {
  AMOUNT_BASES,
  DISCREPANCY_CLASSIFICATIONS,
  DOCUMENT_TYPES,
  INVOICE_STATUSES,
  LINE_ITEM_TYPES,
  SUPPORTED_MIME_TYPES,
  TAX_STRUCTURES,
  VALIDATION_CLASSIFICATIONS,
  VALIDATION_SEVERITIES,
  VALIDATION_STATES,
  type DiscrepancyClassification,
  type DuplicateMatch,
  type InvoiceData,
  type InvoiceStatus,
  type SupportedMimeType,
  type ValidationSummary,
} from '@/types/invoice.types';

export interface InvoiceDocument extends Document {
  originalFilename: string;
  fileMimeType: SupportedMimeType;
  fileHash: string;
  extractedData: InvoiceData;
  correctedData: InvoiceData | null;
  normalizedVendorName: string | null;
  normalizedVendorTaxId: string | null;
  normalizedInvoiceNumber: string | null;
  validation: ValidationSummary;
  duplicateMatches: DuplicateMatch[];
  status: InvoiceStatus;
  discrepancyClassification: DiscrepancyClassification | null;
  reviewNotes: string | null;
  reviewedAt: Date | null;
  demoSessionHash?: string | null;
  isPublicBaselineSample?: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const lineItemSchema = new Schema(
  {
    description: { type: String, default: null },
    quantity: { type: Number, default: null },
    unitPrice: { type: String, default: null },
    amount: { type: String, default: null },
    netAmount: { type: String, default: null },
    taxAmount: { type: String, default: null },
    grossAmount: { type: String, default: null },
    printedAmount: { type: String, default: null },
    amountBasis: { type: String, enum: AMOUNT_BASES, default: null },
    itemType: { type: String, enum: LINE_ITEM_TYPES, default: null },
  },
  { _id: false }
);

const taxBreakdownSchema = new Schema(
  {
    label: { type: String, default: null },
    ratePercent: { type: String, default: null },
    taxableAmount: { type: String, default: null },
    taxAmount: { type: String, default: null },
  },
  { _id: false }
);

const sourceEvidenceSchema = new Schema(
  {
    field: { type: String, required: true },
    excerpt: { type: String, required: true },
  },
  { _id: false }
);

const invoiceDataSchema = new Schema<InvoiceData>(
  {
    vendorName: { type: String, default: null },
    vendorAddress: { type: String, default: null },
    vendorTaxId: { type: String, default: null },
    invoiceNumber: { type: String, default: null },
    invoiceDate: { type: String, default: null },
    dueDate: { type: String, default: null },
    purchaseOrderNumber: { type: String, default: null },
    currency: { type: String, default: null },
    documentType: { type: String, enum: DOCUMENT_TYPES, default: null },
    lineItems: { type: [lineItemSchema], default: [] },
    subtotal: { type: String, default: null },
    taxAmount: { type: String, default: null },
    taxBreakdown: { type: [taxBreakdownSchema], default: [] },
    discounts: { type: String, default: null },
    additionalCharges: { type: String, default: null },
    shippingCharges: { type: String, default: null },
    adjustments: { type: String, default: null },
    roundingAdjustment: { type: String, default: null },
    totalAmount: { type: String, default: null },
    amountPaid: { type: String, default: null },
    outstandingAmount: { type: String, default: null },
    taxStructure: { type: String, enum: TAX_STRUCTURES, default: null },
    missingFields: { type: [String], default: [] },
    uncertainFields: { type: [String], default: [] },
    informationalObservations: { type: [String], default: [] },
    extractionWarnings: { type: [String], default: [] },
    sourceEvidence: { type: [sourceEvidenceSchema], default: [] },
    mixedCurrencies: { type: [String], default: [] },
  },
  { _id: false }
);

const validationIssueSchema = new Schema(
  {
    code: { type: String, required: true },
    field: { type: String, required: true },
    severity: { type: String, enum: VALIDATION_SEVERITIES, required: true },
    state: { type: String, enum: VALIDATION_STATES, required: true },
    classification: {
      type: String,
      enum: VALIDATION_CLASSIFICATIONS,
      required: false,
    },
    message: { type: String, required: true },
    expected: { type: String, required: false },
    actual: { type: String, required: false },
  },
  { _id: false }
);

const validationCheckSchema = new Schema(
  {
    name: { type: String, required: true },
    field: { type: String, required: true },
    state: { type: String, enum: VALIDATION_STATES, required: true },
    classification: {
      type: String,
      enum: VALIDATION_CLASSIFICATIONS,
      required: false,
    },
    message: { type: String, required: true },
  },
  { _id: false }
);

const validationSummarySchema = new Schema<ValidationSummary>(
  {
    overallState: { type: String, enum: VALIDATION_STATES, required: true },
    classification: {
      type: String,
      enum: VALIDATION_CLASSIFICATIONS,
      required: false,
    },
    hasBlockingErrors: { type: Boolean, required: true },
    errorCount: { type: Number, required: true },
    warningCount: { type: Number, required: true },
    infoCount: { type: Number, required: false },
    notCheckedCount: { type: Number, required: false },
    reconciliationFormula: { type: String, default: null },
    taxStructureDetected: { type: String, enum: TAX_STRUCTURES, required: false },
    calculatedSubtotal: { type: String, default: null },
    calculatedTotal: { type: String, default: null },
    reconciliationDifference: { type: String, default: null },
    checks: { type: [validationCheckSchema], default: [] },
    issues: { type: [validationIssueSchema], default: [] },
  },
  { _id: false }
);

const duplicateMatchSchema = new Schema<DuplicateMatch>(
  {
    matchedInvoiceId: { type: String, required: true },
    level: {
      type: String,
      enum: ['EXACT_FILE', 'BUSINESS_IDENTIFIER'],
      required: true,
    },
    duplicateCategory: {
      type: String,
      enum: [
        'EXACT_DUPLICATE_FILE',
        'RESCANNED_DUPLICATE',
        'POSSIBLE_BUSINESS_DUPLICATE',
      ],
      required: false,
    },
    reason: { type: String, required: true },
    matchedStatus: { type: String, enum: INVOICE_STATUSES, required: true },
    matchedVendorName: { type: String, default: null },
    matchedVendorTaxId: { type: String, default: null },
    matchedInvoiceNumber: { type: String, default: null },
    matchedFilename: { type: String, required: true },
    isRedacted: { type: Boolean, required: false },
  },
  { _id: false }
);

const invoiceSchema = new Schema<InvoiceDocument>(
  {
    originalFilename: { type: String, required: true, trim: true },
    fileMimeType: { type: String, enum: SUPPORTED_MIME_TYPES, required: true },
    fileHash: { type: String, required: true, index: true },
    extractedData: { type: invoiceDataSchema, required: true },
    correctedData: { type: invoiceDataSchema, default: null },
    normalizedVendorName: { type: String, default: null },
    normalizedVendorTaxId: { type: String, default: null },
    normalizedInvoiceNumber: { type: String, default: null },
    validation: { type: validationSummarySchema, required: true },
    duplicateMatches: { type: [duplicateMatchSchema], default: [] },
    status: {
      type: String,
      enum: INVOICE_STATUSES,
      required: true,
      index: true,
    },
    discrepancyClassification: {
      type: String,
      enum: DISCREPANCY_CLASSIFICATIONS,
      default: null,
    },
    reviewNotes: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    demoSessionHash: { type: String, default: null, index: true },
    isPublicBaselineSample: { type: Boolean, default: false, index: true },
    version: { type: Number, required: true, default: 1 },
  },
  {
    timestamps: true,
    collection: 'invoices',
  }
);

invoiceSchema.index({ normalizedVendorName: 1, normalizedInvoiceNumber: 1 });
invoiceSchema.index({ normalizedVendorTaxId: 1, normalizedInvoiceNumber: 1 });
invoiceSchema.index({ status: 1, createdAt: -1 });
invoiceSchema.index({ createdAt: -1 });

// Atomic database constraints preventing concurrent REVIEWED duplicate confirmations.
invoiceSchema.index(
  { fileHash: 1 },
  {
    name: 'unique_reviewed_file_hash',
    unique: true,
    partialFilterExpression: { status: 'REVIEWED' },
  }
);

invoiceSchema.index(
  { normalizedVendorName: 1, normalizedInvoiceNumber: 1 },
  {
    name: 'unique_reviewed_vendor_invoice_number',
    unique: true,
    partialFilterExpression: {
      status: 'REVIEWED',
      normalizedVendorName: { $type: 'string' },
      normalizedInvoiceNumber: { $type: 'string' },
    },
  }
);

export const InvoiceModel: Model<InvoiceDocument> =
  (mongoose.models.Invoice as Model<InvoiceDocument> | undefined) ??
  mongoose.model<InvoiceDocument>('Invoice', invoiceSchema);
