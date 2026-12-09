import { describe, expect, it } from 'vitest';
import {
  evaluateDuplicateCandidates,
  type DuplicateCandidateRecord,
} from '@/services/duplicate.service';
import { computeSha256 } from '@/utils/file-hash';
import {
  normalizeInvoiceNumber,
  normalizeVendorName,
  normalizeVendorTaxId,
} from '@/utils/normalize';
import { buildMinimalPdfBuffer } from './fixtures/synthetic-invoices';

describe('Normalization and SHA-256 hashing', () => {
  it('normalizes vendor names, tax IDs and invoice numbers while preserving leading zeros', () => {
    expect(normalizeVendorName('  ABC   Office  Supplies Ltd. ')).toBe(
      'abc office supplies ltd.'
    );
    expect(normalizeVendorTaxId(' GB 123-456-789 ')).toBe('gb123456789');
    expect(normalizeInvoiceNumber('  INV-0042  ')).toBe('inv-0042');
    expect(normalizeInvoiceNumber('0042')).toBe('0042');
    expect(normalizeInvoiceNumber('42')).toBe('42');
    expect(normalizeInvoiceNumber('0042')).not.toBe(normalizeInvoiceNumber('42'));
  });

  it('produces identical SHA-256 hashes for identical file contents regardless of filename', () => {
    const bytesA = buildMinimalPdfBuffer('Invoice INV-2026-001 Total 120.00');
    const bytesB = Buffer.from(bytesA);
    expect(computeSha256(bytesA)).toBe(computeSha256(bytesB));
  });
});

describe('Two-level duplicate detection', () => {
  const existingRecord: DuplicateCandidateRecord = {
    id: '675400000000000000000001',
    fileHash: computeSha256(buildMinimalPdfBuffer('Invoice A')),
    normalizedVendorName: normalizeVendorName('ABC Office Supplies Ltd.'),
    normalizedInvoiceNumber: normalizeInvoiceNumber('INV-0042'),
    status: 'READY_FOR_REVIEW',
    vendorName: 'ABC Office Supplies Ltd.',
    invoiceNumber: 'INV-0042',
    originalFilename: 'abc-jan.pdf',
  };

  it('Level 1: detects identical file duplicates even when filename differs', () => {
    const result = evaluateDuplicateCandidates(
      {
        fileHash: existingRecord.fileHash,
        normalizedVendorName: 'different vendor',
        normalizedInvoiceNumber: 'other-999',
      },
      [existingRecord]
    );

    expect(result.hasDuplicates).toBe(true);
    expect(result.hasExactFileDuplicate).toBe(true);
    expect(result.matches[0]?.matchedInvoiceId).toBe(existingRecord.id);
    expect(result.matches[0]?.level).toBe('EXACT_FILE');
  });

  it('Level 2: detects rescanned business duplicates with different file hashes', () => {
    const rescannedHash = computeSha256(buildMinimalPdfBuffer('Rescanned Invoice A'));
    const result = evaluateDuplicateCandidates(
      {
        fileHash: rescannedHash,
        normalizedVendorName: normalizeVendorName('  abc   office supplies ltd. '),
        normalizedInvoiceNumber: normalizeInvoiceNumber(' inv-0042 '),
      },
      [existingRecord]
    );

    expect(result.hasDuplicates).toBe(true);
    expect(result.hasExactFileDuplicate).toBe(false);
    expect(result.hasBusinessDuplicate).toBe(true);
    expect(result.matches[0]?.matchedInvoiceId).toBe(existingRecord.id);
    expect(result.matches[0]?.level).toBe('BUSINESS_IDENTIFIER');
  });

  it('does NOT flag same invoice number from different vendors as duplicate', () => {
    const result = evaluateDuplicateCandidates(
      {
        fileHash: computeSha256(buildMinimalPdfBuffer('Different Vendor Invoice')),
        normalizedVendorName: normalizeVendorName('XYZ Facilities Ltd.'),
        normalizedInvoiceNumber: normalizeInvoiceNumber('INV-0042'),
      },
      [existingRecord]
    );

    expect(result.hasDuplicates).toBe(false);
    expect(result.matches).toHaveLength(0);
  });

  it('excludes the current invoice ID from its own duplicate check', () => {
    const result = evaluateDuplicateCandidates(
      {
        fileHash: existingRecord.fileHash,
        normalizedVendorName: existingRecord.normalizedVendorName,
        normalizedInvoiceNumber: existingRecord.normalizedInvoiceNumber,
        excludeInvoiceId: existingRecord.id,
      },
      [existingRecord]
    );

    expect(result.hasDuplicates).toBe(false);
    expect(result.matches).toHaveLength(0);
  });

  it('detects possible business duplicate via supplier tax ID + invoice number even if supplier name varies', () => {
    const withTaxId: DuplicateCandidateRecord = {
      ...existingRecord,
      normalizedVendorTaxId: normalizeVendorTaxId('GB-998877665'),
      vendorTaxId: 'GB-998877665',
      status: 'BLOCKED',
    };

    const result = evaluateDuplicateCandidates(
      {
        fileHash: computeSha256(buildMinimalPdfBuffer('Different Scan Hash')),
        normalizedVendorName: normalizeVendorName('ABC Supplies Trading As'),
        normalizedVendorTaxId: normalizeVendorTaxId('GB 998877665'),
        normalizedInvoiceNumber: normalizeInvoiceNumber('INV-0042'),
      },
      [withTaxId]
    );

    expect(result.hasDuplicates).toBe(true);
    expect(result.hasBusinessDuplicate).toBe(true);
    expect(result.hasReviewedDuplicate).toBe(false);
    expect(result.matches[0]?.duplicateCategory).toBe('POSSIBLE_BUSINESS_DUPLICATE');
    expect(result.matches[0]?.matchedStatus).toBe('BLOCKED');
  });
});
