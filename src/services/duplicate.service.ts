import mongoose from 'mongoose';
import { getPublicDemoBaselineIds } from '@/lib/env';
import { InvoiceModel } from '@/models/Invoice';
import type {
  DuplicateCheckResult,
  DuplicateMatch,
  InvoiceStatus,
} from '@/types/invoice.types';
import type { PublicDemoCallerContext } from '@/utils/auth';

export const DUPLICATE_SCOPE_NOTE =
  'Duplicate detection is limited to invoice records stored inside InvoiceGuard; payments made outside InvoiceGuard cannot be detected.';

export interface DuplicateCandidateRecord {
  id: string;
  fileHash: string;
  normalizedVendorName: string | null;
  normalizedVendorTaxId?: string | null;
  normalizedInvoiceNumber: string | null;
  status: InvoiceStatus;
  vendorName: string | null;
  vendorTaxId?: string | null;
  invoiceNumber: string | null;
  originalFilename: string;
  demoSessionHash?: string | null;
  isPublicBaselineSample?: boolean;
}

export interface DuplicateCheckInput {
  fileHash: string;
  normalizedVendorName: string | null;
  normalizedVendorTaxId?: string | null;
  normalizedInvoiceNumber: string | null;
  excludeInvoiceId?: string;
}

function describeCandidateStatus(status: InvoiceStatus): string {
  switch (status) {
    case 'REVIEWED':
      return 'previously reviewed (REVIEWED)';
    case 'BLOCKED':
      return 'previously blocked (BLOCKED)';
    case 'ON_HOLD':
      return 'on hold (ON_HOLD)';
    default:
      return `status: ${status}`;
  }
}

function isCandidateVisibleToCaller(
  candidate: DuplicateCandidateRecord,
  callerContext?: PublicDemoCallerContext,
  allowlistedBaselineIds: ReadonlySet<string> = new Set()
): boolean {
  if (!callerContext?.isPublicDemoVisitor) {
    return true;
  }
  if (candidate.isPublicBaselineSample === true || allowlistedBaselineIds.has(candidate.id)) {
    return true;
  }
  return Boolean(
    callerContext.demoSessionHash &&
      candidate.demoSessionHash &&
      candidate.demoSessionHash === callerContext.demoSessionHash
  );
}

export function evaluateDuplicateCandidates(
  input: DuplicateCheckInput,
  candidates: DuplicateCandidateRecord[],
  callerContext?: PublicDemoCallerContext,
  allowlistedBaselineIds: ReadonlySet<string> = new Set()
): DuplicateCheckResult {
  const matches: DuplicateMatch[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of candidates) {
    if (input.excludeInvoiceId && candidate.id === input.excludeInvoiceId) {
      continue;
    }

    const canRevealCandidate = isCandidateVisibleToCaller(
      candidate,
      callerContext,
      allowlistedBaselineIds
    );
    const statusDesc = describeCandidateStatus(candidate.status);

    // Level 1: Exact file SHA-256 duplicate
    if (candidate.fileHash === input.fileHash) {
      const dedupeKey = `${candidate.id}:EXACT_FILE`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        if (canRevealCandidate) {
          matches.push({
            matchedInvoiceId: candidate.id,
            level: 'EXACT_FILE',
            duplicateCategory: 'EXACT_DUPLICATE_FILE',
            reason: `Exact SHA-256 file hash match with ${statusDesc} record ${candidate.id} (file: ${candidate.originalFilename}).`,
            matchedStatus: candidate.status,
            matchedVendorName: candidate.vendorName,
            matchedVendorTaxId: candidate.vendorTaxId ?? null,
            matchedInvoiceNumber: candidate.invoiceNumber,
            matchedFilename: candidate.originalFilename,
            isRedacted: false,
          });
        } else {
          matches.push({
            matchedInvoiceId: 'redacted',
            level: 'EXACT_FILE',
            duplicateCategory: 'EXACT_DUPLICATE_FILE',
            reason:
              'Exact SHA-256 file hash match detected against a protected record from another session (identifying details redacted).',
            matchedStatus: candidate.status === 'REVIEWED' ? 'REVIEWED' : 'BLOCKED',
            matchedVendorName: null,
            matchedVendorTaxId: null,
            matchedInvoiceNumber: null,
            matchedFilename: 'Protected record (redacted)',
            isRedacted: true,
          });
        }
      }
    }

    // Level 2A: Same normalized supplier name + invoice number (rescanned duplicate when fileHash differs)
    const nameMatch =
      input.normalizedVendorName !== null &&
      input.normalizedInvoiceNumber !== null &&
      candidate.normalizedVendorName === input.normalizedVendorName &&
      candidate.normalizedInvoiceNumber === input.normalizedInvoiceNumber;

    // Level 2B: Same normalized supplier tax ID + invoice number (catches DBA / OCR supplier name variants)
    const taxIdMatch =
      Boolean(input.normalizedVendorTaxId) &&
      input.normalizedInvoiceNumber !== null &&
      candidate.normalizedVendorTaxId === input.normalizedVendorTaxId &&
      candidate.normalizedInvoiceNumber === input.normalizedInvoiceNumber;

    if (nameMatch || taxIdMatch) {
      const dedupeKey = `${candidate.id}:BUSINESS_IDENTIFIER`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        const sameFileHash = candidate.fileHash === input.fileHash;
        const category = nameMatch
          ? sameFileHash
            ? 'RESCANNED_DUPLICATE'
            : 'RESCANNED_DUPLICATE'
          : 'POSSIBLE_BUSINESS_DUPLICATE';

        const viaText =
          nameMatch && taxIdMatch
            ? 'supplier name, tax ID, and invoice number'
            : nameMatch
              ? 'normalized supplier name and invoice number'
              : 'supplier tax registration ID and invoice number';

        if (canRevealCandidate) {
          matches.push({
            matchedInvoiceId: candidate.id,
            level: 'BUSINESS_IDENTIFIER',
            duplicateCategory: category,
            reason: `${sameFileHash ? 'Exact' : 'Rescanned / re-uploaded'} match via ${viaText} with ${statusDesc} record ${candidate.id}.`,
            matchedStatus: candidate.status,
            matchedVendorName: candidate.vendorName,
            matchedVendorTaxId: candidate.vendorTaxId ?? null,
            matchedInvoiceNumber: candidate.invoiceNumber,
            matchedFilename: candidate.originalFilename,
            isRedacted: false,
          });
        } else {
          matches.push({
            matchedInvoiceId: 'redacted',
            level: 'BUSINESS_IDENTIFIER',
            duplicateCategory: category,
            reason:
              'Business identifier duplicate match detected against a protected record from another session (identifying details redacted).',
            matchedStatus: candidate.status === 'REVIEWED' ? 'REVIEWED' : 'BLOCKED',
            matchedVendorName: null,
            matchedVendorTaxId: null,
            matchedInvoiceNumber: null,
            matchedFilename: 'Protected record (redacted)',
            isRedacted: true,
          });
        }
      }
    }
  }

  return {
    hasDuplicates: matches.length > 0,
    hasExactFileDuplicate: matches.some((m) => m.level === 'EXACT_FILE'),
    hasBusinessDuplicate: matches.some((m) => m.level === 'BUSINESS_IDENTIFIER'),
    hasReviewedDuplicate: matches.some((m) => m.matchedStatus === 'REVIEWED'),
    matches,
    scopeNote: DUPLICATE_SCOPE_NOTE,
  };
}

export async function detectDuplicates(
  input: DuplicateCheckInput,
  callerContext?: PublicDemoCallerContext
): Promise<DuplicateCheckResult> {
  const orConditions: Record<string, unknown>[] = [{ fileHash: input.fileHash }];

  if (
    input.normalizedVendorName !== null &&
    input.normalizedInvoiceNumber !== null
  ) {
    orConditions.push({
      normalizedVendorName: input.normalizedVendorName,
      normalizedInvoiceNumber: input.normalizedInvoiceNumber,
    });
  }

  if (
    input.normalizedVendorTaxId &&
    input.normalizedInvoiceNumber !== null
  ) {
    orConditions.push({
      normalizedVendorTaxId: input.normalizedVendorTaxId,
      normalizedInvoiceNumber: input.normalizedInvoiceNumber,
    });
  }

  const filter: Record<string, unknown> = { $or: orConditions };
  if (input.excludeInvoiceId && mongoose.Types.ObjectId.isValid(input.excludeInvoiceId)) {
    filter._id = { $ne: new mongoose.Types.ObjectId(input.excludeInvoiceId) };
  }

  const docs = await InvoiceModel.find(filter)
    .select({
      fileHash: 1,
      normalizedVendorName: 1,
      normalizedVendorTaxId: 1,
      normalizedInvoiceNumber: 1,
      status: 1,
      originalFilename: 1,
      'extractedData.vendorName': 1,
      'extractedData.vendorTaxId': 1,
      'extractedData.invoiceNumber': 1,
      'correctedData.vendorName': 1,
      'correctedData.vendorTaxId': 1,
      'correctedData.invoiceNumber': 1,
      demoSessionHash: 1,
      isPublicBaselineSample: 1,
    })
    .lean();

  const candidates: DuplicateCandidateRecord[] = docs.map((doc) => ({
    id: String(doc._id),
    fileHash: doc.fileHash,
    normalizedVendorName: doc.normalizedVendorName,
    normalizedVendorTaxId: doc.normalizedVendorTaxId ?? null,
    normalizedInvoiceNumber: doc.normalizedInvoiceNumber,
    status: doc.status,
    vendorName: doc.correctedData?.vendorName ?? doc.extractedData?.vendorName ?? null,
    vendorTaxId: doc.correctedData?.vendorTaxId ?? doc.extractedData?.vendorTaxId ?? null,
    invoiceNumber:
      doc.correctedData?.invoiceNumber ?? doc.extractedData?.invoiceNumber ?? null,
    originalFilename: doc.originalFilename,
    demoSessionHash: doc.demoSessionHash ?? null,
    isPublicBaselineSample: Boolean(doc.isPublicBaselineSample),
  }));

  const allowlistedIds = new Set(getPublicDemoBaselineIds());
  return evaluateDuplicateCandidates(input, candidates, callerContext, allowlistedIds);
}
