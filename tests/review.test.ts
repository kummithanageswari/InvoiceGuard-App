import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DELETE as deleteInvoiceRoute } from '@/app/api/invoices/[id]/route';
import { PATCH as reviewPatchRoute } from '@/app/api/invoices/[id]/review/route';
import { POST as extractPostRoute } from '@/app/api/invoices/extract/route';
import { GET as workspaceListRoute } from '@/app/api/workspace/invoices/route';
import {
  DELETE as workspaceDeleteRoute,
  GET as workspaceGetRoute,
} from '@/app/api/workspace/invoices/[id]/route';
import { POST as workspaceExtractRoute } from '@/app/api/workspace/invoices/extract/route';
import { PATCH as workspaceReviewRoute } from '@/app/api/workspace/invoices/[id]/review/route';
import { proxy } from '@/proxy';
import {
  DEMO_SESSION_COOKIE_NAME,
  createSignedDemoSessionCookieValue,
  isLocalDevAuthBypassActive,
  isPublicDemoModeEnabled,
  resolveSsrCallerContext,
} from '@/utils/auth';
import * as mongodbModule from '@/lib/mongodb';
import { InvoiceModel } from '@/models/Invoice';
import * as duplicateService from '@/services/duplicate.service';
import * as extractionService from '@/services/extraction.service';
import { determineInvoiceStatus } from '@/services/invoice.service';
import { validateInvoiceData } from '@/services/validation.service';
import { resetRateLimitStore } from '@/utils/rate-limit';
import {
  FIXTURE_CLEAN_INVOICE,
  FIXTURE_CREDIT_NOTE,
  FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES,
  FIXTURE_UNSUPPORTED_MIXED_STRUCTURE,
  FIXTURE_WRONG_TOTAL_MESSY_SCAN,
  buildMinimalPdfBuffer,
} from './fixtures/synthetic-invoices';

describe('Human verification and review workflow', () => {
  const originalEnv = { ...process.env };
  const invoiceId = '675400000000000000000099';
  const baseUpdatedAt = new Date('2026-12-08T09:00:00.000Z');

  beforeEach(() => {
    resetRateLimitStore();
    process.env.MONGODB_URI = 'mongodb+srv://user:pass@cluster.example.net/test';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    process.env.DEMO_ACCESS_TOKEN = 'demo-secret-token-1234';

    vi.spyOn(mongodbModule, 'connectToDatabase').mockResolvedValue(
      {} as Awaited<ReturnType<typeof mongodbModule.connectToDatabase>>
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('never automatically marks clean extracted invoices as REVIEWED', async () => {
    const cleanValidation = validateInvoiceData(FIXTURE_CLEAN_INVOICE);
    expect(
      determineInvoiceStatus(cleanValidation, {
        hasDuplicates: false,
        hasExactFileDuplicate: false,
        hasBusinessDuplicate: false,
        hasReviewedDuplicate: false,
        matches: [],
        scopeNote: 'local',
      })
    ).toBe('READY_FOR_REVIEW');

    vi.spyOn(extractionService, 'extractInvoiceWithGemini').mockResolvedValue({
      data: FIXTURE_CLEAN_INVOICE,
      model: 'gemini-2.5-flash',
      durationMs: 120,
    });
    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });
    vi.spyOn(InvoiceModel, 'create').mockImplementation(
      async (doc: Record<string, unknown>) =>
        ({
          ...doc,
          _id: invoiceId,
          createdAt: baseUpdatedAt,
          updatedAt: baseUpdatedAt,
        }) as unknown as Awaited<ReturnType<typeof InvoiceModel.create>>
    );

    const formData = new FormData();
    const pdfBytes = new Uint8Array(buildMinimalPdfBuffer('INV-2026-001'));
    formData.append(
      'file',
      new File([pdfBytes], 'clean.pdf', { type: 'application/pdf' })
    );

    const req = new NextRequest('http://localhost:3000/api/invoices/extract', {
      method: 'POST',
      headers: { authorization: 'Bearer demo-secret-token-1234' },
      body: formData,
    });

    const res = await extractPostRoute(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.status).toBe('READY_FOR_REVIEW');
    expect(json.data.reviewedAt).toBeNull();
  });

  it('blocks confirmation when unresolved financial validation errors exist', async () => {
    const badValidation = validateInvoiceData(FIXTURE_WRONG_TOTAL_MESSY_SCAN);
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'messy.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'a'.repeat(64),
      extractedData: FIXTURE_WRONG_TOTAL_MESSY_SCAN,
      correctedData: null,
      normalizedVendorName: 'northbridge civil works ltd',
      normalizedInvoiceNumber: '000482',
      validation: badValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    const req = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
        }),
      }
    );

    const res = await reviewPatchRoute(req, {
      params: Promise.resolve({ id: invoiceId }),
    });
    const json = await res.json();

    expect(res.status).toBe(422);
    expect(json.success).toBe(false);
    expect(json.error.code).toBe('VALIDATION_BLOCKED');
  });

  it('blocks confirmation when a matching invoice is already REVIEWED', async () => {
    const cleanValidation = validateInvoiceData(FIXTURE_CLEAN_INVOICE);
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'rescan.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'b'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: cleanValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: true,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: true,
      hasReviewedDuplicate: true,
      matches: [
        {
          matchedInvoiceId: '675400000000000000000001',
          level: 'BUSINESS_IDENTIFIER',
          reason: 'Already reviewed duplicate',
          matchedStatus: 'REVIEWED',
          matchedVendorName: 'ABC Office Supplies Ltd.',
          matchedInvoiceNumber: 'INV-2026-001',
          matchedFilename: 'original.pdf',
        },
      ],
      scopeNote: 'local',
    });

    const req = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedUpdatedAt: baseUpdatedAt.toISOString(),
        }),
      }
    );

    const res = await reviewPatchRoute(req, {
      params: Promise.resolve({ id: invoiceId }),
    });
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.code).toBe('DUPLICATE_INVOICE_CONFLICT');
  });

  it('rejects stale version confirmation and succeeds when clerk corrects error and confirms', async () => {
    const badValidation = validateInvoiceData(FIXTURE_WRONG_TOTAL_MESSY_SCAN);
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'messy.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'c'.repeat(64),
      extractedData: FIXTURE_WRONG_TOTAL_MESSY_SCAN,
      correctedData: null,
      normalizedVendorName: 'northbridge civil works ltd',
      normalizedInvoiceNumber: '000482',
      validation: badValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 2,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    // Stale version fails
    const staleReq = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
          correctedData: { totalAmount: '120.00' },
        }),
      }
    );

    const staleRes = await reviewPatchRoute(staleReq, {
      params: Promise.resolve({ id: invoiceId }),
    });
    expect(staleRes.status).toBe(409);

    // Current version succeeds and preserves original extractedData
    vi.spyOn(InvoiceModel, 'findOneAndUpdate').mockImplementation((async (
      _filter: unknown,
      update: { $set: Record<string, unknown> }
    ) => {
      const setFields = update.$set;
      return {
        _id: invoiceId,
        originalFilename: 'messy.pdf',
        fileMimeType: 'application/pdf',
        fileHash: 'c'.repeat(64),
        extractedData: FIXTURE_WRONG_TOTAL_MESSY_SCAN,
        correctedData: setFields.correctedData,
        normalizedVendorName: setFields.normalizedVendorName,
        normalizedInvoiceNumber: setFields.normalizedInvoiceNumber,
        validation: setFields.validation,
        duplicateMatches: setFields.duplicateMatches,
        status: setFields.status,
        reviewNotes: setFields.reviewNotes,
        reviewedAt: setFields.reviewedAt,
        version: 3,
        createdAt: baseUpdatedAt,
        updatedAt: new Date('2026-12-08T09:05:00.000Z'),
      };
    }) as unknown as typeof InvoiceModel.findOneAndUpdate);

    const confirmReq = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 2,
          correctedData: {
            totalAmount: '120.00',
            uncertainFields: [],
            extractionWarnings: [],
          },
          reviewNotes: 'Verified grand total against supplier credit memo.',
        }),
      }
    );

    const confirmRes = await reviewPatchRoute(confirmReq, {
      params: Promise.resolve({ id: invoiceId }),
    });
    const confirmJson = await confirmRes.json();

    expect(confirmRes.status).toBe(200);
    expect(confirmJson.data.status).toBe('REVIEWED');
    expect(confirmJson.data.extractedData.totalAmount).toBe('150.00');
    expect(confirmJson.data.correctedData.totalAmount).toBe('120.00');
    expect(confirmJson.data.version).toBe(3);
  });

  it('handles Mongoose hydrated subdocuments cleanly during partial correctedData revalidation', async () => {
    const badValidation = validateInvoiceData(FIXTURE_WRONG_TOTAL_MESSY_SCAN);
    const hydratedDoc = new InvoiceModel({
      _id: invoiceId,
      originalFilename: 'messy.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'd'.repeat(64),
      extractedData: FIXTURE_WRONG_TOTAL_MESSY_SCAN,
      correctedData: null,
      normalizedVendorName: 'northbridge civil works ltd',
      normalizedInvoiceNumber: '000482',
      validation: badValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    });

    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue(
      hydratedDoc as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>
    );
    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });
    vi.spyOn(InvoiceModel, 'findOneAndUpdate').mockImplementation((async (
      _filter: unknown,
      update: { $set: Record<string, unknown> }
    ) => ({
      ...hydratedDoc.toObject(),
      ...update.$set,
      version: 2,
      updatedAt: new Date('2026-12-08T09:10:00.000Z'),
    })) as unknown as typeof InvoiceModel.findOneAndUpdate);

    const revalidateReq = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'revalidate',
          correctedData: {
            totalAmount: '120.00',
            uncertainFields: [],
            extractionWarnings: [],
          },
        }),
      }
    );

    const res = await reviewPatchRoute(revalidateReq, {
      params: Promise.resolve({ id: invoiceId }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.status).toBe('READY_FOR_REVIEW');
    expect(json.data.extractedData.totalAmount).toBe('150.00');
    expect(json.data.correctedData.totalAmount).toBe('120.00');
  });

  it('blocks confirmation for INR invoice with genuine financial total mismatch', async () => {
    const badInrData = {
      ...FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES,
      totalAmount: '750.00',
    };
    const badValidation = validateInvoiceData(badInrData);

    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'inr-mismatch.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'e'.repeat(64),
      extractedData: badInrData,
      correctedData: null,
      normalizedVendorName: 'le travenues technology limited',
      normalizedInvoiceNumber: 'in-az5815514634',
      validation: badValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    const req = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
        }),
      }
    );

    const res = await reviewPatchRoute(req, {
      params: Promise.resolve({ id: invoiceId }),
    });
    const json = await res.json();

    expect(res.status).toBe(422);
    expect(json.error.code).toBe('VALIDATION_BLOCKED');
    expect(json.error.details.issues[0].message).toContain('₹700.36');
  });

  it('enforces demo access token and rejects invalid MongoDB ObjectId', async () => {
    const unauthReq = new NextRequest(
      `http://localhost:3000/api/invoices/${invoiceId}/review`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'hold' }),
      }
    );
    const unauthRes = await reviewPatchRoute(unauthReq, {
      params: Promise.resolve({ id: invoiceId }),
    });
    expect(unauthRes.status).toBe(401);

    const badIdReq = new NextRequest(
      'http://localhost:3000/api/invoices/not-an-object-id/review',
      {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ action: 'hold' }),
      }
    );
    const badIdRes = await reviewPatchRoute(badIdReq, {
      params: Promise.resolve({ id: 'not-an-object-id' }),
    });
    expect(badIdRes.status).toBe(400);
  });

  it('blocks confirmation of unsupported mixed structures, credit notes, and un-noted warnings', async () => {
    const unsupportedValidation = validateInvoiceData(
      FIXTURE_UNSUPPORTED_MIXED_STRUCTURE
    );
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'mixed.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'f'.repeat(64),
      extractedData: FIXTURE_UNSUPPORTED_MIXED_STRUCTURE,
      correctedData: null,
      normalizedVendorName: 'harbor civil contractors ltd',
      normalizedInvoiceNumber: 'hcc-7741',
      validation: unsupportedValidation,
      duplicateMatches: [],
      status: 'NEEDS_REVIEW',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    const unsupportedRes = await reviewPatchRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
          reviewNotes: 'Trying to force confirm.',
        }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const unsupportedJson = await unsupportedRes.json();
    expect(unsupportedRes.status).toBe(422);
    expect(unsupportedJson.error.code).toBe('UNSUPPORTED_STRUCTURE_BLOCKED');

    // Credit note cannot be confirmed as ordinary payable invoice
    const creditValidation = validateInvoiceData(FIXTURE_CREDIT_NOTE);
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'credit.pdf',
      fileMimeType: 'application/pdf',
      fileHash: '9'.repeat(64),
      extractedData: FIXTURE_CREDIT_NOTE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'cn-2026-014',
      validation: creditValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    const creditRes = await reviewPatchRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
        }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const creditJson = await creditRes.json();
    expect(creditRes.status).toBe(422);
    expect(creditJson.error.code).toBe('VALIDATION_BLOCKED');

    // Unresolved duplicate match (even against non-REVIEWED record) cannot be bypassed via reviewNotes
    const cleanVal = validateInvoiceData(FIXTURE_CLEAN_INVOICE);
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'clean.pdf',
      fileMimeType: 'application/pdf',
      fileHash: '7'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: cleanVal,
      duplicateMatches: [],
      status: 'POSSIBLE_DUPLICATE',
      discrepancyClassification: null,
      reviewNotes: null,
      reviewedAt: null,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: true,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: true,
      hasReviewedDuplicate: false,
      matches: [
        {
          matchedInvoiceId: '675400000000000000000001',
          level: 'BUSINESS_IDENTIFIER',
          duplicateCategory: 'RESCANNED_DUPLICATE',
          reason: 'Matched previous blocked record',
          matchedStatus: 'BLOCKED',
          matchedVendorName: 'ABC Office Supplies Ltd.',
          matchedInvoiceNumber: 'INV-2026-001',
          matchedFilename: 'old-blocked.pdf',
        },
      ],
      scopeNote: 'local',
    });

    const dupBypassRes = await reviewPatchRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 1,
          reviewNotes: 'Trying to override duplicate risk with review notes.',
        }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const dupBypassJson = await dupBypassRes.json();
    expect(dupBypassRes.status).toBe(409);
    expect(dupBypassJson.error.code).toBe('DUPLICATE_INVOICE_CONFLICT');

    // Genuine supplier error locked ON_HOLD cannot be confirmed even if correctedData & reviewNotes are sent directly
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      _id: invoiceId,
      originalFilename: 'supplier-error.pdf',
      fileMimeType: 'application/pdf',
      fileHash: '8'.repeat(64),
      extractedData: FIXTURE_WRONG_TOTAL_MESSY_SCAN,
      correctedData: null,
      normalizedVendorName: 'northbridge civil works ltd',
      normalizedInvoiceNumber: '000482',
      validation: validateInvoiceData(FIXTURE_WRONG_TOTAL_MESSY_SCAN),
      duplicateMatches: [],
      status: 'ON_HOLD',
      discrepancyClassification: 'supplier_error',
      reviewNotes: 'Genuine supplier invoice error: wrong printed total on PDF.',
      reviewedAt: null,
      version: 2,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    const supplierBypassRes = await reviewPatchRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer demo-secret-token-1234',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'confirm',
          confirmVerification: true,
          expectedVersion: 2,
          discrepancyClassification: 'extraction_mistake',
          correctedData: { totalAmount: '120.00', uncertainFields: [], extractionWarnings: [] },
          reviewNotes: 'Trying to bypass supplier error lock.',
        }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const supplierBypassJson = await supplierBypassRes.json();
    expect(supplierBypassRes.status).toBe(422);
    expect(supplierBypassJson.error.code).toBe('GENUINE_SUPPLIER_ERROR');
  });

  it('enforces authorization in public deployments while allowing explicit local development mode only on localhost', async () => {
    const spoofedHeaders = {
      origin: 'http://localhost:3000',
      host: 'localhost:3000',
    };

    // By default (test/production or without explicit local bypass), same-origin headers alone are rejected 401
    expect(isLocalDevAuthBypassActive('localhost:3000')).toBe(false);

    const unauthPage = proxy(
      new NextRequest('http://localhost:3000/', { headers: { host: 'localhost:3000' } })
    );
    expect(unauthPage.status).toBe(401);
    expect(unauthPage.headers.get('www-authenticate')).toContain('Basic');

    const unauthList = await workspaceListRoute(
      new NextRequest('http://localhost:3000/api/workspace/invoices', {
        method: 'GET',
        headers: spoofedHeaders,
      })
    );
    expect(unauthList.status).toBe(401);

    const unauthGet = await workspaceGetRoute(
      new NextRequest(`http://localhost:3000/api/workspace/invoices/${invoiceId}`, {
        method: 'GET',
        headers: spoofedHeaders,
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(unauthGet.status).toBe(401);

    const unauthExtract = await workspaceExtractRoute(
      new NextRequest('http://localhost:3000/api/workspace/invoices/extract', {
        method: 'POST',
        headers: spoofedHeaders,
      })
    );
    expect(unauthExtract.status).toBe(401);

    const unauthReview = await workspaceReviewRoute(
      new NextRequest(`http://localhost:3000/api/workspace/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: { ...spoofedHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'hold' }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(unauthReview.status).toBe(401);

    // Public HTTP Basic Auth succeeds cleanly in deployment mode without extra login pages
    const basicHeader = `Basic ${Buffer.from('clerk:demo-secret-token-1234').toString('base64')}`;
    const authedProxyPage = proxy(
      new NextRequest('https://invoiceguard.vercel.app/invoices', {
        headers: {
          host: 'invoiceguard.vercel.app',
          authorization: basicHeader,
        },
      })
    );
    expect(authedProxyPage.status).toBe(200);

    // Explicit local dev bypass works ONLY in NODE_ENV=development + ALLOW_LOCAL_DEV_BYPASS=true + localhost + non-Vercel
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_LOCAL_DEV_BYPASS', 'true');
    expect(isLocalDevAuthBypassActive('localhost:3000')).toBe(true);
    expect(isLocalDevAuthBypassActive('invoiceguard.vercel.app')).toBe(false);

    vi.stubEnv('VERCEL', '1');
    expect(isLocalDevAuthBypassActive('localhost:3000')).toBe(false);
    vi.stubEnv('VERCEL', '');

    // Cross-origin mutation still fails 403 even in explicit local dev bypass mode
    const crossOriginReview = await workspaceReviewRoute(
      new NextRequest(`http://localhost:3000/api/workspace/invoices/${invoiceId}/review`, {
        method: 'PATCH',
        headers: {
          origin: 'https://evil.example.com',
          host: 'localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ action: 'hold' }),
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(crossOriginReview.status).toBe(403);
  });

  it('deletes non-REVIEWED invoices atomically while protecting REVIEWED audit history and enforcing DELETE auth', async () => {
    // 1. Unauthenticated DELETE rejected 401
    const unauthBackendDelete = await deleteInvoiceRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(unauthBackendDelete.status).toBe(401);

    const unauthWorkspaceDelete = await workspaceDeleteRoute(
      new NextRequest(`http://localhost:3000/api/workspace/invoices/${invoiceId}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(unauthWorkspaceDelete.status).toBe(401);

    // 2. Invalid ObjectId rejected 400
    const badIdDelete = await deleteInvoiceRoute(
      new NextRequest('http://localhost:3000/api/invoices/invalid-id', {
        method: 'DELETE',
        headers: { authorization: 'Bearer demo-secret-token-1234' },
      }),
      { params: Promise.resolve({ id: 'invalid-id' }) }
    );
    expect(badIdDelete.status).toBe(400);

    // 3. REVIEWED invoice cannot be deleted (409 REVIEWED_INVOICE_PROTECTED)
    vi.spyOn(InvoiceModel, 'findById').mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: invoiceId, status: 'REVIEWED' }),
      }),
    } as unknown as ReturnType<typeof InvoiceModel.findById>);

    const findOneAndDeleteSpy = vi.spyOn(InvoiceModel, 'findOneAndDelete');

    const protectedRes = await deleteInvoiceRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}`, {
        method: 'DELETE',
        headers: { authorization: 'Bearer demo-secret-token-1234' },
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const protectedJson = await protectedRes.json();
    expect(protectedRes.status).toBe(409);
    expect(protectedJson.error.code).toBe('REVIEWED_INVOICE_PROTECTED');
    expect(findOneAndDeleteSpy).not.toHaveBeenCalled();

    // 4. Eligible non-REVIEWED invoice deletes cleanly with atomic status guard
    vi.spyOn(InvoiceModel, 'findById').mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: invoiceId, status: 'BLOCKED' }),
      }),
    } as unknown as ReturnType<typeof InvoiceModel.findById>);

    findOneAndDeleteSpy.mockReturnValue({
      lean: vi.fn().mockResolvedValue({ _id: invoiceId, status: 'BLOCKED' }),
    } as unknown as ReturnType<typeof InvoiceModel.findOneAndDelete>);

    const okDeleteRes = await deleteInvoiceRoute(
      new NextRequest(`http://localhost:3000/api/invoices/${invoiceId}`, {
        method: 'DELETE',
        headers: { authorization: 'Bearer demo-secret-token-1234' },
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const okDeleteJson = await okDeleteRes.json();
    expect(okDeleteRes.status).toBe(200);
    expect(okDeleteJson.success).toBe(true);
    expect(okDeleteJson.data.deletedId).toBe(invoiceId);
    expect(findOneAndDeleteSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: { $ne: 'REVIEWED' } })
    );

    // 5. Cross-origin DELETE through workspace proxy is rejected 403 even in local dev mode
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_LOCAL_DEV_BYPASS', 'true');
    const crossOriginDelete = await workspaceDeleteRoute(
      new NextRequest(`http://localhost:3000/api/workspace/invoices/${invoiceId}`, {
        method: 'DELETE',
        headers: { origin: 'https://evil.example.com', host: 'localhost:3000' },
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(crossOriginDelete.status).toBe(403);
  });

  it('supports PUBLIC_DEMO_MODE=true without browser auth while protecting existing records and enforcing upload rate limits', async () => {
    const publicHeaders = {
      origin: 'https://invoiceguard-demo.vercel.app',
      host: 'invoiceguard-demo.vercel.app',
    };

    // 1. Defaults to false when unset
    delete process.env.PUBLIC_DEMO_MODE;
    expect(isPublicDemoModeEnabled()).toBe(false);

    // 2. Enable PUBLIC_DEMO_MODE=true
    vi.stubEnv('PUBLIC_DEMO_MODE', 'true');
    vi.stubEnv('PUBLIC_UPLOAD_RATE_LIMIT_MAX', '2');
    vi.stubEnv('PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS', '600000');
    expect(isPublicDemoModeEnabled()).toBe(true);

    // UI pages and workspace reads pass proxy without Basic Auth and prevent shared CDN caching
    const publicRootRes = proxy(
      new NextRequest('https://invoiceguard-demo.vercel.app/', {
        headers: { host: 'invoiceguard-demo.vercel.app' },
      })
    );
    expect(publicRootRes.status).toBe(200);
    expect(publicRootRes.headers.get('cache-control')).toContain('no-store');
    expect(publicRootRes.headers.get('vary')).toContain('Cookie');

    const publicHistoryPageRes = proxy(
      new NextRequest('https://invoiceguard-demo.vercel.app/invoices', {
        headers: { host: 'invoiceguard-demo.vercel.app' },
      })
    );
    expect(publicHistoryPageRes.status).toBe(200);

    const findSpy = vi.spyOn(InvoiceModel, 'find').mockReturnValue({
      sort: vi.fn().mockReturnValue({
        skip: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    } as unknown as ReturnType<typeof InvoiceModel.find>);
    vi.spyOn(InvoiceModel, 'countDocuments').mockResolvedValue(0);

    // Anonymous / missing cookie history query restricts to explicit baseline allowlist only (never { demoSessionHash: null })
    const publicWorkspaceList = await workspaceListRoute(
      new NextRequest(
        'https://invoiceguard-demo.vercel.app/api/workspace/invoices?q=Sample&status=BLOCKED',
        {
          method: 'GET',
          headers: { host: 'invoiceguard-demo.vercel.app' },
        }
      )
    );
    expect(publicWorkspaceList.status).toBe(200);
    expect(publicWorkspaceList.headers.get('cache-control')).toContain('no-store');
    expect(publicWorkspaceList.headers.get('vary')).toContain('Cookie');
    expect(findSpy).toHaveBeenCalledWith({
      $and: [
        { $or: [{ isPublicBaselineSample: true }] },
        { status: 'BLOCKED' },
        { $or: expect.any(Array) },
      ],
    });

    // 3. Direct REST API endpoints still enforce token auth even in PUBLIC_DEMO_MODE=true
    const directUnauthDelete = await deleteInvoiceRoute(
      new NextRequest(`https://invoiceguard-demo.vercel.app/api/invoices/${invoiceId}`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(directUnauthDelete.status).toBe(401);

    // 4A. Explicitly allowlisted baseline record is readable (200) but protected against PATCH/DELETE (403)
    const baselineValidation = validateInvoiceData(FIXTURE_CLEAN_INVOICE);
    vi.spyOn(InvoiceModel, 'findById').mockImplementation((() => ({
      _id: invoiceId,
      originalFilename: 'baseline.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'a'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: baselineValidation,
      duplicateMatches: [],
      status: 'BLOCKED',
      reviewNotes: null,
      reviewedAt: null,
      demoSessionHash: null,
      isPublicBaselineSample: true,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: invoiceId,
          status: 'BLOCKED',
          demoSessionHash: null,
          isPublicBaselineSample: true,
        }),
      }),
      lean: vi.fn().mockResolvedValue({
        _id: invoiceId,
        originalFilename: 'baseline.pdf',
        fileMimeType: 'application/pdf',
        fileHash: 'a'.repeat(64),
        extractedData: FIXTURE_CLEAN_INVOICE,
        correctedData: null,
        normalizedVendorName: 'abc office supplies ltd.',
        normalizedInvoiceNumber: 'inv-2026-001',
        validation: baselineValidation,
        duplicateMatches: [],
        status: 'BLOCKED',
        reviewNotes: null,
        reviewedAt: null,
        demoSessionHash: null,
        isPublicBaselineSample: true,
        version: 1,
        createdAt: baseUpdatedAt,
        updatedAt: baseUpdatedAt,
      }),
    })) as unknown as typeof InvoiceModel.findById);

    const baselineGetRes = await workspaceGetRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
        {
          method: 'GET',
          headers: publicHeaders,
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(baselineGetRes.status).toBe(200);

    const baselinePatchRes = await workspaceReviewRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}/review`,
        {
          method: 'PATCH',
          headers: { ...publicHeaders, 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'hold', reviewNotes: 'Attempt edit' }),
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const baselinePatchJson = await baselinePatchRes.json();
    expect(baselinePatchRes.status).toBe(403);
    expect(baselinePatchJson.error.code).toBe('RECORD_PROTECTED_IN_PUBLIC_DEMO');

    vi.spyOn(InvoiceModel, 'findOneAndDelete').mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        _id: invoiceId,
        status: 'BLOCKED',
        demoSessionHash: null,
        isPublicBaselineSample: true,
      }),
    } as unknown as ReturnType<typeof InvoiceModel.findOneAndDelete>);

    const baselineDeleteRes = await workspaceDeleteRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
        {
          method: 'DELETE',
          headers: publicHeaders,
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    const baselineDeleteJson = await baselineDeleteRes.json();
    expect(baselineDeleteRes.status).toBe(200);
    expect(baselineDeleteJson.success).toBe(true);
    expect(baselineDeleteJson.data.deletedId).toBe(invoiceId);

    // 4B. Unowned non-allowlisted record (demoSessionHash: null, isPublicBaselineSample: false) returns 404
    const unownedDoc = {
      _id: invoiceId,
      originalFilename: 'private-api-upload.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'b'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: baselineValidation,
      duplicateMatches: [],
      status: 'READY_FOR_REVIEW',
      reviewNotes: null,
      reviewedAt: null,
      demoSessionHash: null,
      isPublicBaselineSample: false,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    };
    vi.spyOn(InvoiceModel, 'findById').mockImplementation((() => ({
      ...unownedDoc,
      select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(unownedDoc) }),
      lean: vi.fn().mockResolvedValue(unownedDoc),
    })) as unknown as typeof InvoiceModel.findById);

    const unownedGetRes = await workspaceGetRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
        { method: 'GET', headers: publicHeaders }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(unownedGetRes.status).toBe(404);

    // 5. Public upload mints signed HttpOnly session cookie, scopes newly created upload, and rate-limits excess uploads
    vi.spyOn(extractionService, 'extractInvoiceWithGemini').mockResolvedValue({
      data: FIXTURE_CLEAN_INVOICE,
      model: 'gemini-2.5-flash',
      durationMs: 42,
    });
    vi.spyOn(duplicateService, 'detectDuplicates').mockResolvedValue({
      hasDuplicates: false,
      hasExactFileDuplicate: false,
      hasBusinessDuplicate: false,
      hasReviewedDuplicate: false,
      matches: [],
      scopeNote: 'local',
    });

    let storedSessionHash: string | null = null;
    vi.spyOn(InvoiceModel, 'create').mockImplementation(
      async (doc: Record<string, unknown>) => {
        storedSessionHash = (doc.demoSessionHash as string | null) ?? null;
        return {
          ...doc,
          _id: invoiceId,
          createdAt: baseUpdatedAt,
          updatedAt: baseUpdatedAt,
        } as unknown as Awaited<ReturnType<typeof InvoiceModel.create>>;
      }
    );

    const makeUploadReq = (cookieHeader?: string) => {
      const fd = new FormData();
      fd.append(
        'file',
        new File([new Uint8Array(buildMinimalPdfBuffer('INV-DEMO-1'))], 'demo.pdf', {
          type: 'application/pdf',
        })
      );
      return new NextRequest('https://invoiceguard-demo.vercel.app/api/workspace/invoices/extract', {
        method: 'POST',
        headers: {
          ...publicHeaders,
          ...(cookieHeader ? { cookie: cookieHeader } : {}),
        },
        body: fd,
      });
    };

    const upload1Res = await workspaceExtractRoute(makeUploadReq());
    const upload1Json = await upload1Res.json();
    expect(upload1Res.status).toBe(201);
    expect(upload1Json.data.demoSessionHash).toBeUndefined();
    expect(storedSessionHash).toMatch(/^[a-f0-9]{64}$/);

    const issuedCookie = upload1Res.cookies.get(DEMO_SESSION_COOKIE_NAME);
    expect(issuedCookie?.value).toBeTruthy();
    expect(issuedCookie?.httpOnly).toBe(true);

    // Owner with signed cookie can confirm/review their session's own upload
    const sessionOwnedDoc = {
      _id: invoiceId,
      originalFilename: 'demo.pdf',
      fileMimeType: 'application/pdf',
      fileHash: '9'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: baselineValidation,
      duplicateMatches: [],
      status: 'READY_FOR_REVIEW',
      reviewNotes: null,
      reviewedAt: null,
      demoSessionHash: storedSessionHash,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    };
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue(
      sessionOwnedDoc as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>
    );
    vi.spyOn(InvoiceModel, 'findOneAndUpdate').mockResolvedValue({
      ...sessionOwnedDoc,
      status: 'REVIEWED',
      reviewedAt: new Date('2026-12-08T10:00:00.000Z'),
      version: 2,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findOneAndUpdate>>);

    const ownConfirmRes = await workspaceReviewRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}/review`,
        {
          method: 'PATCH',
          headers: {
            ...publicHeaders,
            'content-type': 'application/json',
            cookie: `${DEMO_SESSION_COOKIE_NAME}=${issuedCookie!.value}`,
          },
          body: JSON.stringify({
            action: 'confirm',
            confirmVerification: true,
            expectedVersion: 1,
          }),
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(ownConfirmRes.status).toBe(200);

    // Confirmed REVIEWED records cannot be downgraded back to ON_HOLD
    vi.spyOn(InvoiceModel, 'findById').mockResolvedValue({
      ...sessionOwnedDoc,
      status: 'REVIEWED',
      version: 2,
    } as unknown as Awaited<ReturnType<typeof InvoiceModel.findById>>);

    const downgradeRes = await workspaceReviewRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}/review`,
        {
          method: 'PATCH',
          headers: {
            ...publicHeaders,
            'content-type': 'application/json',
            cookie: `${DEMO_SESSION_COOKIE_NAME}=${issuedCookie!.value}`,
          },
          body: JSON.stringify({ action: 'hold', expectedVersion: 2 }),
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(downgradeRes.status).toBe(409);

    // Public upload rate limiting blocks 3rd upload when PUBLIC_UPLOAD_RATE_LIMIT_MAX=2
    const upload2Res = await workspaceExtractRoute(
      makeUploadReq(`${DEMO_SESSION_COOKIE_NAME}=${issuedCookie!.value}`)
    );
    expect(upload2Res.status).toBe(201);

    const upload3Res = await workspaceExtractRoute(
      makeUploadReq(`${DEMO_SESSION_COOKIE_NAME}=${issuedCookie!.value}`)
    );
    const upload3Json = await upload3Res.json();
    expect(upload3Res.status).toBe(429);
    expect(upload3Json.error.code).toBe('RATE_LIMITED');
  });

  it('enforces strict cross-session read/write/delete 404 isolation for independent, missing, and forged cookies and SSR context', async () => {
    vi.stubEnv('PUBLIC_DEMO_MODE', 'true');
    const publicHeaders = {
      origin: 'https://invoiceguard-demo.vercel.app',
      host: 'invoiceguard-demo.vercel.app',
    };

    const sessionA = createSignedDemoSessionCookieValue();
    const sessionB = createSignedDemoSessionCookieValue();
    const privateDocA = {
      _id: invoiceId,
      originalFilename: 'session-a-secret.pdf',
      fileMimeType: 'application/pdf',
      fileHash: 'f'.repeat(64),
      extractedData: FIXTURE_CLEAN_INVOICE,
      correctedData: null,
      normalizedVendorName: 'abc office supplies ltd.',
      normalizedInvoiceNumber: 'inv-2026-001',
      validation: validateInvoiceData(FIXTURE_CLEAN_INVOICE),
      duplicateMatches: [],
      status: 'READY_FOR_REVIEW',
      reviewNotes: null,
      reviewedAt: null,
      demoSessionHash: sessionA.sessionHash,
      isPublicBaselineSample: false,
      version: 1,
      createdAt: baseUpdatedAt,
      updatedAt: baseUpdatedAt,
    };

    vi.spyOn(InvoiceModel, 'findById').mockImplementation((() => ({
      ...privateDocA,
      select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(privateDocA) }),
      lean: vi.fn().mockResolvedValue(privateDocA),
    })) as unknown as typeof InvoiceModel.findById);

    // Owner Session A can read directly
    const aGet = await workspaceGetRoute(
      new NextRequest(
        `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
        {
          method: 'GET',
          headers: {
            ...publicHeaders,
            cookie: `${DEMO_SESSION_COOKIE_NAME}=${sessionA.cookieValue}`,
          },
        }
      ),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(aGet.status).toBe(200);

    // Independent Session B, missing cookie, and forged cookie all receive 404 on GET/PATCH/DELETE
    const unauthorizedCookies = [
      undefined,
      `${DEMO_SESSION_COOKIE_NAME}=forged-id.invalid-signature`,
      `${DEMO_SESSION_COOKIE_NAME}=${sessionB.cookieValue}`,
    ];
    for (const cookieHeader of unauthorizedCookies) {
      const headersWithCookie = {
        ...publicHeaders,
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
      };

      const resGet = await workspaceGetRoute(
        new NextRequest(
          `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
          { method: 'GET', headers: headersWithCookie }
        ),
        { params: Promise.resolve({ id: invoiceId }) }
      );
      expect(resGet.status).toBe(404);

      const resPatch = await workspaceReviewRoute(
        new NextRequest(
          `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}/review`,
          {
            method: 'PATCH',
            headers: { ...headersWithCookie, 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'hold', expectedVersion: 1 }),
          }
        ),
        { params: Promise.resolve({ id: invoiceId }) }
      );
      expect(resPatch.status).toBe(404);

      const resDelete = await workspaceDeleteRoute(
        new NextRequest(
          `https://invoiceguard-demo.vercel.app/api/workspace/invoices/${invoiceId}`,
          { method: 'DELETE', headers: headersWithCookie }
        ),
        { params: Promise.resolve({ id: invoiceId }) }
      );
      expect(resDelete.status).toBe(404);
    }

    // History query for Session B scopes strictly to allowlisted baselines OR Session B hash (never Session A hash)
    const findSpy = vi.spyOn(InvoiceModel, 'find').mockReturnValue({
      sort: vi.fn().mockReturnValue({
        skip: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    } as unknown as ReturnType<typeof InvoiceModel.find>);
    vi.spyOn(InvoiceModel, 'countDocuments').mockResolvedValue(0);

    await workspaceListRoute(
      new NextRequest('https://invoiceguard-demo.vercel.app/api/workspace/invoices', {
        method: 'GET',
        headers: {
          ...publicHeaders,
          cookie: `${DEMO_SESSION_COOKIE_NAME}=${sessionB.cookieValue}`,
        },
      })
    );
    expect(findSpy).toHaveBeenCalledWith({
      $or: [
        { isPublicBaselineSample: true },
        { demoSessionHash: sessionB.sessionHash },
      ],
    });

    // SSR caller context resolves signed session cookie, ignores forged cookies, and honors Basic auth in protected mode
    expect(
      resolveSsrCallerContext({
        host: 'invoiceguard-demo.vercel.app',
        headers: new Headers(),
        sessionCookieValue: sessionA.cookieValue,
      })
    ).toEqual({
      isPublicDemoVisitor: true,
      demoSessionHash: sessionA.sessionHash,
    });

    expect(
      resolveSsrCallerContext({
        host: 'invoiceguard-demo.vercel.app',
        headers: new Headers(),
        sessionCookieValue: 'tampered.sig',
      })
    ).toEqual({
      isPublicDemoVisitor: true,
      demoSessionHash: null,
    });

    vi.stubEnv('PUBLIC_DEMO_MODE', 'false');
    expect(
      resolveSsrCallerContext({
        host: 'invoiceguard-demo.vercel.app',
        headers: new Headers({
          authorization: `Basic ${Buffer.from('reviewer:demo-secret-token-1234').toString('base64')}`,
        }),
        sessionCookieValue: undefined,
      })
    ).toEqual({
      isPublicDemoVisitor: false,
      demoSessionHash: null,
    });
  });
});
