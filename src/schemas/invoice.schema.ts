import { z } from 'zod';
import {
  AMOUNT_BASES,
  DOCUMENT_TYPES,
  INVOICE_STATUSES,
  LINE_ITEM_TYPES,
  SUPPORTED_CURRENCIES,
  TAX_STRUCTURES,
} from '@/types/invoice.types';

export const supportedCurrencySchema = z.enum(SUPPORTED_CURRENCIES);
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export const taxStructureSchema = z.enum(TAX_STRUCTURES);
export const amountBasisSchema = z.enum(AMOUNT_BASES);
export const lineItemTypeSchema = z.enum(LINE_ITEM_TYPES);

export const taxBreakdownEntrySchema = z
  .object({
    label: z.string().nullable(),
    ratePercent: z.string().nullable(),
    taxableAmount: z.string().nullable(),
    taxAmount: z.string().nullable(),
  })
  .strict();

export const sourceEvidenceItemSchema = z
  .object({
    field: z.string(),
    excerpt: z.string(),
  })
  .strict();

export const geminiLineItemSchema = z
  .object({
    description: z.string().nullable(),
    quantity: z.number().finite().nullable(),
    unitPrice: z.string().nullable(),
    amount: z.string().nullable(),
    netAmount: z.string().nullable(),
    taxAmount: z.string().nullable(),
    grossAmount: z.string().nullable(),
    printedAmount: z.string().nullable(),
    amountBasis: amountBasisSchema.nullable(),
    itemType: lineItemTypeSchema.nullable(),
  })
  .strict();

export const lineItemSchema = z
  .object({
    description: z.string().nullable(),
    quantity: z.number().finite().nullable(),
    unitPrice: z.string().nullable(),
    amount: z.string().nullable(),
    netAmount: z.string().nullable().optional(),
    taxAmount: z.string().nullable().optional(),
    grossAmount: z.string().nullable().optional(),
    printedAmount: z.string().nullable().optional(),
    amountBasis: amountBasisSchema.nullable().optional(),
    itemType: lineItemTypeSchema.nullable().optional(),
  })
  .strict();

export const geminiExtractedInvoiceSchema = z
  .object({
    vendorName: z.string().nullable(),
    vendorAddress: z.string().nullable(),
    vendorTaxId: z.string().nullable(),
    invoiceNumber: z.string().nullable(),
    invoiceDate: z.string().nullable(),
    dueDate: z.string().nullable(),
    purchaseOrderNumber: z.string().nullable(),
    currency: z.string().nullable(),
    documentType: documentTypeSchema.nullable(),
    lineItems: z.array(geminiLineItemSchema),
    subtotal: z.string().nullable(),
    taxAmount: z.string().nullable(),
    taxBreakdown: z.array(taxBreakdownEntrySchema),
    discounts: z.string().nullable(),
    additionalCharges: z.string().nullable(),
    shippingCharges: z.string().nullable(),
    adjustments: z.string().nullable(),
    roundingAdjustment: z.string().nullable(),
    totalAmount: z.string().nullable(),
    amountPaid: z.string().nullable(),
    outstandingAmount: z.string().nullable(),
    taxStructure: taxStructureSchema.nullable(),
    missingFields: z.array(z.string()),
    uncertainFields: z.array(z.string()),
    informationalObservations: z.array(z.string()),
    extractionWarnings: z.array(z.string()),
    sourceEvidence: z.array(sourceEvidenceItemSchema),
    mixedCurrencies: z.array(z.string()),
  })
  .strict();

export const extractedInvoiceSchema = z
  .object({
    vendorName: z.string().nullable(),
    vendorAddress: z.string().nullable(),
    vendorTaxId: z.string().nullable().optional(),
    invoiceNumber: z.string().nullable(),
    invoiceDate: z.string().nullable(),
    dueDate: z.string().nullable(),
    purchaseOrderNumber: z.string().nullable(),
    currency: z.string().nullable(),
    documentType: documentTypeSchema.nullable().optional(),
    lineItems: z.array(lineItemSchema),
    subtotal: z.string().nullable(),
    taxAmount: z.string().nullable(),
    taxBreakdown: z.array(taxBreakdownEntrySchema).optional(),
    discounts: z.string().nullable().optional(),
    additionalCharges: z.string().nullable().optional(),
    shippingCharges: z.string().nullable().optional(),
    adjustments: z.string().nullable().optional(),
    roundingAdjustment: z.string().nullable().optional(),
    totalAmount: z.string().nullable(),
    amountPaid: z.string().nullable().optional(),
    outstandingAmount: z.string().nullable().optional(),
    taxStructure: taxStructureSchema.nullable().optional(),
    missingFields: z.array(z.string()).optional(),
    uncertainFields: z.array(z.string()),
    informationalObservations: z.array(z.string()).optional(),
    extractionWarnings: z.array(z.string()),
    sourceEvidence: z.array(sourceEvidenceItemSchema).optional(),
    mixedCurrencies: z.array(z.string()).optional(),
  })
  .strict();

export const invoiceCorrectionPatchSchema = z
  .object({
    vendorName: z.string().nullable().optional(),
    vendorAddress: z.string().nullable().optional(),
    vendorTaxId: z.string().nullable().optional(),
    invoiceNumber: z.string().nullable().optional(),
    invoiceDate: z.string().nullable().optional(),
    dueDate: z.string().nullable().optional(),
    purchaseOrderNumber: z.string().nullable().optional(),
    currency: z.string().nullable().optional(),
    documentType: documentTypeSchema.nullable().optional(),
    lineItems: z.array(lineItemSchema).optional(),
    subtotal: z.string().nullable().optional(),
    taxAmount: z.string().nullable().optional(),
    taxBreakdown: z.array(taxBreakdownEntrySchema).optional(),
    discounts: z.string().nullable().optional(),
    additionalCharges: z.string().nullable().optional(),
    shippingCharges: z.string().nullable().optional(),
    adjustments: z.string().nullable().optional(),
    roundingAdjustment: z.string().nullable().optional(),
    totalAmount: z.string().nullable().optional(),
    amountPaid: z.string().nullable().optional(),
    outstandingAmount: z.string().nullable().optional(),
    taxStructure: taxStructureSchema.nullable().optional(),
    missingFields: z.array(z.string()).optional(),
    uncertainFields: z.array(z.string()).optional(),
    informationalObservations: z.array(z.string()).optional(),
    extractionWarnings: z.array(z.string()).optional(),
    sourceEvidence: z.array(sourceEvidenceItemSchema).optional(),
    mixedCurrencies: z.array(z.string()).optional(),
  })
  .strict();

export const invoiceListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const invoiceExtractionJsonSchema = z.toJSONSchema(
  geminiExtractedInvoiceSchema
);
