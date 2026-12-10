import mongoose from 'mongoose';
import { getPublicDemoBaselineIds } from '@/lib/env';
import { connectToDatabase } from '@/lib/mongodb';
import { InvoiceModel, type InvoiceDocument } from '@/models/Invoice';
import { extractedInvoiceSchema } from '@/schemas/invoice.schema';
import type { ReviewRequestInput } from '@/schemas/review.schema';
import {
  DUPLICATE_SCOPE_NOTE,
  detectDuplicates,
} from '@/services/duplicate.service';
import { extractInvoiceWithGemini } from '@/services/extraction.service';
import { validateInvoiceData } from '@/services/validation.service';
import type {
  DiscrepancyClassification,
  DuplicateCheckResult,
  InvoiceData,
  InvoiceStatus,
  SupportedMimeType,
  ValidationSummary,
} from '@/types/invoice.types';
import { AppError } from '@/utils/api-response';
import type { PublicDemoCallerContext } from '@/utils/auth';
import { computeSha256 } from '@/utils/file-hash';
import {
  normalizeInvoiceNumber,
  normalizeVendorName,
  normalizeVendorTaxId,
} from '@/utils/normalize';

export interface InvoiceDto {
  id: string;
  originalFilename: string;
  fileMimeType: SupportedMimeType;
  fileHash: string;
  extractedData: InvoiceData;
  correctedData: InvoiceData | null;
  effectiveData: InvoiceData;
  normalizedVendorName: string | null;
  normalizedVendorTaxId: string | null;
  normalizedInvoiceNumber: string | null;
  validation: ValidationSummary;
  duplicateCheck: {
    hasDuplicates: boolean;
    hasReviewedDuplicate: boolean;
    matches: InvoiceDocument['duplicateMatches'];
    scopeNote: string;
  };
  status: InvoiceStatus;
  discrepancyClassification: DiscrepancyClassification | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function determineInvoiceStatus(
  validation: ValidationSummary,
  duplicates: DuplicateCheckResult
): InvoiceStatus {
  if (validation.hasBlockingErrors || duplicates.hasReviewedDuplicate) {
    return 'BLOCKED';
  }
  if (duplicates.hasDuplicates) {
    return 'POSSIBLE_DUPLICATE';
  }
  if (validation.warningCount > 0 || validation.overallState !== 'passed') {
    return 'NEEDS_REVIEW';
  }
  return 'READY_FOR_REVIEW';
}

type SerializableInvoice = {
  _id: unknown;
  originalFilename: string;
  fileMimeType: SupportedMimeType;
  fileHash: string;
  extractedData: InvoiceData;
  correctedData?: InvoiceData | null;
  normalizedVendorName?: string | null;
  normalizedVendorTaxId?: string | null;
  normalizedInvoiceNumber?: string | null;
  validation: ValidationSummary;
  duplicateMatches?: InvoiceDocument['duplicateMatches'];
  status: InvoiceStatus;
  discrepancyClassification?: DiscrepancyClassification | null;
  reviewNotes?: string | null;
  reviewedAt?: Date | null;
  demoSessionHash?: string | null;
  isPublicBaselineSample?: boolean;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
};

function getBaselineAllowlistSet(): Set<string> {
  return new Set(getPublicDemoBaselineIds());
}

export function isInvoiceVisibleToCaller(
  doc: {
    _id: unknown;
    demoSessionHash?: string | null;
    isPublicBaselineSample?: boolean;
  },
  callerContext?: PublicDemoCallerContext
): boolean {
  if (!callerContext?.isPublicDemoVisitor) {
    return true;
  }

  if (doc.isPublicBaselineSample === true) {
    return true;
  }

  if (getBaselineAllowlistSet().has(String(doc._id))) {
    return true;
  }

  return Boolean(
    callerContext.demoSessionHash &&
      doc.demoSessionHash &&
      doc.demoSessionHash === callerContext.demoSessionHash
  );
}

export function isInvoiceOwnedByCallerSession(
  doc: { demoSessionHash?: string | null },
  callerContext?: PublicDemoCallerContext
): boolean {
  if (!callerContext?.isPublicDemoVisitor) {
    return true;
  }
  return Boolean(
    callerContext.demoSessionHash &&
      doc.demoSessionHash &&
      doc.demoSessionHash === callerContext.demoSessionHash
  );
}

export function buildPublicDemoVisibilityFilter(
  callerContext?: PublicDemoCallerContext
): Record<string, unknown> {
  if (!callerContext?.isPublicDemoVisitor) {
    return {};
  }

  const orClauses: Record<string, unknown>[] = [{ isPublicBaselineSample: true }];
  const baselineObjectIds = getPublicDemoBaselineIds()
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (baselineObjectIds.length > 0) {
    orClauses.push({ _id: { $in: baselineObjectIds } });
  }

  if (callerContext.demoSessionHash) {
    orClauses.push({ demoSessionHash: callerContext.demoSessionHash });
  }

  return { $or: orClauses };
}

function serializeInvoice(doc: InvoiceDocument | SerializableInvoice): InvoiceDto {
  const plain: SerializableInvoice =
    'toObject' in doc && typeof doc.toObject === 'function'
      ? (doc.toObject() as SerializableInvoice)
      : (doc as SerializableInvoice);

  const extractedData = plain.extractedData;
  const correctedData = plain.correctedData ?? null;
  const duplicateMatches = plain.duplicateMatches ?? [];

  return {
    id: String(plain._id),
    originalFilename: String(plain.originalFilename),
    fileMimeType: plain.fileMimeType,
    fileHash: String(plain.fileHash),
    extractedData,
    correctedData,
    effectiveData: correctedData ?? extractedData,
    normalizedVendorName: plain.normalizedVendorName ?? null,
    normalizedVendorTaxId: plain.normalizedVendorTaxId ?? null,
    normalizedInvoiceNumber: plain.normalizedInvoiceNumber ?? null,
    validation: plain.validation,
    duplicateCheck: {
      hasDuplicates: duplicateMatches.length > 0,
      hasReviewedDuplicate: duplicateMatches.some(
        (match) => match.matchedStatus === 'REVIEWED'
      ),
      matches: duplicateMatches,
      scopeNote: DUPLICATE_SCOPE_NOTE,
    },
    status: plain.status,
    discrepancyClassification: plain.discrepancyClassification ?? null,
    reviewNotes: plain.reviewNotes ?? null,
    reviewedAt: plain.reviewedAt ? new Date(plain.reviewedAt).toISOString() : null,
    version: Number(plain.version ?? 1),
    createdAt: new Date(plain.createdAt).toISOString(),
    updatedAt: new Date(plain.updatedAt).toISOString(),
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mergeCorrectedData(
  base: InvoiceData,
  patch?: ReviewRequestInput['correctedData']
): InvoiceData | null {
  if (!patch) {
    return null;
  }

  const pick = <K extends keyof InvoiceData>(key: K): InvoiceData[K] =>
    patch[key] !== undefined ? (patch[key] as InvoiceData[K]) : base[key];

  const merged: InvoiceData = {
    vendorName: pick('vendorName'),
    vendorAddress: pick('vendorAddress'),
    vendorTaxId: pick('vendorTaxId'),
    invoiceNumber: pick('invoiceNumber'),
    invoiceDate: pick('invoiceDate'),
    dueDate: pick('dueDate'),
    purchaseOrderNumber: pick('purchaseOrderNumber'),
    currency: pick('currency'),
    documentType: pick('documentType'),
    lineItems: pick('lineItems'),
    subtotal: pick('subtotal'),
    taxAmount: pick('taxAmount'),
    taxBreakdown: pick('taxBreakdown'),
    discounts: pick('discounts'),
    additionalCharges: pick('additionalCharges'),
    shippingCharges: pick('shippingCharges'),
    adjustments: pick('adjustments'),
    roundingAdjustment: pick('roundingAdjustment'),
    totalAmount: pick('totalAmount'),
    amountPaid: pick('amountPaid'),
    outstandingAmount: pick('outstandingAmount'),
    taxStructure: pick('taxStructure'),
    missingFields: pick('missingFields'),
    uncertainFields: pick('uncertainFields'),
    informationalObservations: pick('informationalObservations'),
    extractionWarnings: pick('extractionWarnings'),
    sourceEvidence: pick('sourceEvidence'),
    mixedCurrencies: pick('mixedCurrencies'),
  };

  return extractedInvoiceSchema.parse(merged);
}

export async function processUploadedInvoice(params: {
  filename: string;
  mimeType: SupportedMimeType;
  buffer: Buffer;
  demoSessionHash?: string | null;
  callerContext?: PublicDemoCallerContext;
}): Promise<InvoiceDto> {
  const fileHash = computeSha256(params.buffer);
  const extraction = await extractInvoiceWithGemini({
    filename: params.filename,
    mimeType: params.mimeType,
    buffer: params.buffer,
  });

  const normalizedVendorName = normalizeVendorName(extraction.data.vendorName);
  const normalizedVendorTaxId = normalizeVendorTaxId(extraction.data.vendorTaxId);
  const normalizedInvoiceNumber = normalizeInvoiceNumber(extraction.data.invoiceNumber);
  const validation = validateInvoiceData(extraction.data);

  await connectToDatabase();
  const duplicates = await detectDuplicates(
    {
      fileHash,
      normalizedVendorName,
      normalizedVendorTaxId,
      normalizedInvoiceNumber,
    },
    params.callerContext ??
      (params.demoSessionHash
        ? { isPublicDemoVisitor: true, demoSessionHash: params.demoSessionHash }
        : undefined)
  );

  const status = determineInvoiceStatus(validation, duplicates);

  const created = await InvoiceModel.create({
    originalFilename: params.filename,
    fileMimeType: params.mimeType,
    fileHash,
    extractedData: extraction.data,
    correctedData: null,
    normalizedVendorName,
    normalizedVendorTaxId,
    normalizedInvoiceNumber,
    validation,
    duplicateMatches: duplicates.matches,
    status,
    reviewNotes: null,
    reviewedAt: null,
    demoSessionHash: params.demoSessionHash ?? null,
    isPublicBaselineSample: false,
    version: 1,
  });

  return serializeInvoice(created);
}

export async function listInvoices(
  params: {
    q?: string;
    status?: InvoiceStatus;
    page: number;
    limit: number;
  },
  callerContext?: PublicDemoCallerContext
): Promise<{
  items: InvoiceDto[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}> {
  await connectToDatabase();

  const andClauses: Record<string, unknown>[] = [];
  const visibilityFilter = buildPublicDemoVisibilityFilter(callerContext);
  if (Object.keys(visibilityFilter).length > 0) {
    andClauses.push(visibilityFilter);
  }

  if (params.status) {
    andClauses.push({ status: params.status });
  }

  if (params.q && params.q.trim().length > 0) {
    const safePattern = new RegExp(escapeRegex(params.q.trim()), 'i');
    andClauses.push({
      $or: [
        { originalFilename: safePattern },
        { 'extractedData.vendorName': safePattern },
        { 'extractedData.vendorTaxId': safePattern },
        { 'extractedData.invoiceNumber': safePattern },
        { 'correctedData.vendorName': safePattern },
        { 'correctedData.vendorTaxId': safePattern },
        { 'correctedData.invoiceNumber': safePattern },
      ],
    });
  }

  const filter: Record<string, unknown> =
    andClauses.length === 0
      ? {}
      : andClauses.length === 1
        ? andClauses[0]!
        : { $and: andClauses };

  const skip = (params.page - 1) * params.limit;
  const [docs, totalItems] = await Promise.all([
    InvoiceModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .lean(),
    InvoiceModel.countDocuments(filter),
  ]);

  return {
    items: docs.map((doc) => serializeInvoice(doc as SerializableInvoice)),
    pagination: {
      page: params.page,
      limit: params.limit,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / params.limit)),
    },
  };
}

export async function getInvoiceById(
  id: string,
  callerContext?: PublicDemoCallerContext
): Promise<InvoiceDto> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(
      'INVALID_ID',
      'The provided invoice ID is not a valid MongoDB ObjectId.',
      400
    );
  }

  await connectToDatabase();
  const doc = await InvoiceModel.findById(id).lean();
  if (!doc || !isInvoiceVisibleToCaller(doc as SerializableInvoice, callerContext)) {
    throw new AppError('INVOICE_NOT_FOUND', `Invoice "${id}" was not found.`, 404);
  }

  return serializeInvoice(doc as SerializableInvoice);
}

export async function deleteInvoiceById(
  id: string,
  callerContext?: PublicDemoCallerContext
): Promise<{ deletedId: string }> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(
      'INVALID_ID',
      'The provided invoice ID is not a valid MongoDB ObjectId.',
      400
    );
  }

  await connectToDatabase();
  const existing = await InvoiceModel.findById(id)
    .select({ _id: 1, status: 1, demoSessionHash: 1, isPublicBaselineSample: 1 })
    .lean();

  if (!existing || !isInvoiceVisibleToCaller(existing, callerContext)) {
    throw new AppError('INVOICE_NOT_FOUND', `Invoice "${id}" was not found.`, 404);
  }

  if (existing.status === 'REVIEWED') {
    throw new AppError(
      'REVIEWED_INVOICE_PROTECTED',
      'Confirmed REVIEWED invoices cannot be deleted to preserve duplicate detection and audit history.',
      409
    );
  }

  if (callerContext?.isPublicDemoVisitor && !isInvoiceOwnedByCallerSession(existing, callerContext)) {
    throw new AppError(
      'RECORD_PROTECTED_IN_PUBLIC_DEMO',
      'Baseline and protected invoice records cannot be deleted in public demo mode. Only unconfirmed invoices uploaded in your current browser session may be deleted.',
      403
    );
  }

  // Atomic filter prevents deleting an invoice that concurrently transitioned to REVIEWED
  // or deleting a record owned outside the public demo caller's session.
  const deleteFilter: Record<string, unknown> = {
    _id: existing._id,
    status: { $ne: 'REVIEWED' },
  };
  if (callerContext?.isPublicDemoVisitor && callerContext.demoSessionHash) {
    deleteFilter.demoSessionHash = callerContext.demoSessionHash;
  }

  const deleted = await InvoiceModel.findOneAndDelete(deleteFilter).lean();

  if (!deleted) {
    const latest = await InvoiceModel.findById(id).select({ status: 1 }).lean();
    if (latest?.status === 'REVIEWED') {
      throw new AppError(
        'REVIEWED_INVOICE_PROTECTED',
        'Confirmed REVIEWED invoices cannot be deleted to preserve duplicate detection and audit history.',
        409
      );
    }
    throw new AppError('INVOICE_NOT_FOUND', `Invoice "${id}" was not found.`, 404);
  }

  return { deletedId: String(deleted._id) };
}

export async function reviewInvoice(
  id: string,
  input: ReviewRequestInput,
  callerContext?: PublicDemoCallerContext
): Promise<InvoiceDto> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(
      'INVALID_ID',
      'The provided invoice ID is not a valid MongoDB ObjectId.',
      400
    );
  }

  await connectToDatabase();
  const existing = await InvoiceModel.findById(id);
  if (!existing || !isInvoiceVisibleToCaller(existing, callerContext)) {
    throw new AppError('INVOICE_NOT_FOUND', `Invoice "${id}" was not found.`, 404);
  }

  if (callerContext?.isPublicDemoVisitor && !isInvoiceOwnedByCallerSession(existing, callerContext)) {
    throw new AppError(
      'RECORD_PROTECTED_IN_PUBLIC_DEMO',
      'Baseline and protected invoice records cannot be modified in public demo mode. Upload a new synthetic invoice to test corrections, revalidation, hold, or confirmation.',
      403
    );
  }

  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new AppError(
      'STALE_INVOICE_DATA',
      'Invoice was modified concurrently. Refresh and retry with the latest version.',
      409,
      { currentVersion: existing.version, currentUpdatedAt: existing.updatedAt.toISOString() }
    );
  }

  if (
    input.expectedUpdatedAt !== undefined &&
    existing.updatedAt.toISOString() !== input.expectedUpdatedAt
  ) {
    throw new AppError(
      'STALE_INVOICE_DATA',
      'Invoice was modified since it was last loaded. Refresh and retry.',
      409,
      { currentVersion: existing.version, currentUpdatedAt: existing.updatedAt.toISOString() }
    );
  }

  if (existing.status === 'REVIEWED') {
    if (input.action === 'confirm') {
      throw new AppError(
        'ALREADY_REVIEWED',
        'This invoice has already been confirmed as REVIEWED.',
        409
      );
    }
    throw new AppError(
      'REVIEWED_INVOICE_PROTECTED',
      'Confirmed REVIEWED invoices cannot be modified to preserve audit history.',
      409
    );
  }

  const plainExisting =
    typeof existing.toObject === 'function'
      ? (existing.toObject() as SerializableInvoice)
      : (existing as unknown as SerializableInvoice);
  const baseData = plainExisting.correctedData ?? plainExisting.extractedData;
  const nextCorrectedData = input.correctedData
    ? mergeCorrectedData(baseData, input.correctedData)
    : plainExisting.correctedData ?? null;
  const effectiveData = nextCorrectedData ?? plainExisting.extractedData;

  const normalizedVendorName = normalizeVendorName(effectiveData.vendorName);
  const normalizedVendorTaxId = normalizeVendorTaxId(effectiveData.vendorTaxId);
  const normalizedInvoiceNumber = normalizeInvoiceNumber(effectiveData.invoiceNumber);
  const validation = validateInvoiceData(effectiveData);
  const duplicates = await detectDuplicates(
    {
      fileHash: existing.fileHash,
      normalizedVendorName,
      normalizedVendorTaxId,
      normalizedInvoiceNumber,
      excludeInvoiceId: id,
    },
    callerContext
  );

  const SUPPLIER_ERROR_NOTE_REGEX =
    /\bgenuine\s+supplier(?:\s+invoice)?\s+error\b/i;

  const nextReviewNotes =
    input.reviewNotes !== undefined ? input.reviewNotes : existing.reviewNotes;

  const isLockedSupplierError =
    existing.discrepancyClassification === 'supplier_error' ||
    input.discrepancyClassification === 'supplier_error' ||
    SUPPLIER_ERROR_NOTE_REGEX.test(nextReviewNotes ?? '') ||
    SUPPLIER_ERROR_NOTE_REGEX.test(existing.reviewNotes ?? '');

  const nextDiscrepancyClassification: DiscrepancyClassification | null =
    isLockedSupplierError
      ? 'supplier_error'
      : input.discrepancyClassification !== undefined
        ? input.discrepancyClassification
        : existing.discrepancyClassification ?? null;

  let nextStatus: InvoiceStatus;
  let nextReviewedAt: Date | null = existing.reviewedAt;

  if (input.action === 'hold' || isLockedSupplierError) {
    if (input.action === 'confirm') {
      throw new AppError(
        'GENUINE_SUPPLIER_ERROR',
        'Invoice confirmation blocked: invoices marked with a genuine supplier invoice error must remain On Hold until a corrected supplier invoice document is supplied.',
        422
      );
    }
    nextStatus = isLockedSupplierError ? 'ON_HOLD' : determineInvoiceStatus(validation, duplicates);
    if (input.action === 'hold') {
      nextStatus = 'ON_HOLD';
    }
    nextReviewedAt = null;
  } else if (input.action === 'revalidate') {
    nextStatus = determineInvoiceStatus(validation, duplicates);
    nextReviewedAt = null;
  } else {
    // action === 'confirm'
    if (validation.hasBlockingErrors) {
      throw new AppError(
        'VALIDATION_BLOCKED',
        'Invoice confirmation blocked because critical validation errors remain unresolved.',
        422,
        { issues: validation.issues.filter((issue) => issue.severity === 'error') }
      );
    }

    const unsupportedIssues = validation.issues.filter(
      (issue) =>
        issue.code === 'UNSUPPORTED_FINANCIAL_STRUCTURE' ||
        issue.code === 'AMBIGUOUS_FINANCIAL_STRUCTURE' ||
        issue.code === 'MIXED_CURRENCY_INVOICE'
    );
    if (unsupportedIssues.length > 0) {
      throw new AppError(
        'UNSUPPORTED_STRUCTURE_BLOCKED',
        'Invoice confirmation blocked because the financial or currency structure is unsupported or ambiguous. Place on hold or resolve the structure first.',
        422,
        { issues: unsupportedIssues }
      );
    }

    if (duplicates.hasDuplicates) {
      throw new AppError(
        'DUPLICATE_INVOICE_CONFLICT',
        duplicates.hasReviewedDuplicate
          ? 'Invoice confirmation blocked because a matching invoice has already been marked REVIEWED.'
          : 'Invoice confirmation blocked because unresolved duplicate risks exist. Duplicate matches cannot be bypassed through review notes.',
        409,
        { matches: duplicates.matches }
      );
    }

    if (
      validation.warningCount > 0 &&
      (!nextReviewNotes || nextReviewNotes.trim().length < 5)
    ) {
      throw new AppError(
        'RESOLUTION_NOTES_REQUIRED',
        'Explicit review notes (at least 5 characters) are required to resolve outstanding warnings before confirmation.',
        422
      );
    }

    nextStatus = 'REVIEWED';
    nextReviewedAt = new Date();
  }

  const atomicFilter: Record<string, unknown> = {
    _id: existing._id,
    version: existing.version,
  };
  if (input.action === 'confirm') {
    atomicFilter.status = { $ne: 'REVIEWED' };
  }

  const updated = await InvoiceModel.findOneAndUpdate(
    atomicFilter,
    {
      $set: {
        correctedData: nextCorrectedData,
        normalizedVendorName,
        normalizedVendorTaxId,
        normalizedInvoiceNumber,
        validation,
        duplicateMatches: duplicates.matches,
        status: nextStatus,
        discrepancyClassification: nextDiscrepancyClassification,
        reviewNotes: nextReviewNotes,
        reviewedAt: nextReviewedAt,
      },
      $inc: { version: 1 },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new AppError(
      'STALE_INVOICE_DATA',
      'Concurrent modification detected while updating invoice. Please refresh and retry.',
      409
    );
  }

  return serializeInvoice(updated);
}
