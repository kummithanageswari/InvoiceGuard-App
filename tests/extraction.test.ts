import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGeminiCaches } from '@/lib/gemini';
import {
  extractInvoiceWithGemini,
  type GeminiGenerateContentClient,
} from '@/services/extraction.service';
import {
  FileValidationError,
  MAX_FILE_SIZE_BYTES,
  validateUploadedFileBuffer,
} from '@/utils/file-validation';
import {
  FIXTURE_CLEAN_INVOICE,
  FIXTURE_MISSING_FIELDS_NO_TAX,
  FIXTURE_WRONG_TOTAL_MESSY_SCAN,
  buildMinimalJpegBuffer,
  buildMinimalPdfBuffer,
  buildMinimalPngBuffer,
} from './fixtures/synthetic-invoices';

describe('Server-side file validation', () => {
  it('accepts valid PDF, JPEG and PNG files matching declared MIME types', () => {
    const pdf = validateUploadedFileBuffer({
      filename: '../../folder/invoice.pdf',
      declaredMimeType: 'application/pdf',
      buffer: buildMinimalPdfBuffer('Invoice INV-2026-001'),
    });
    expect(pdf.mimeType).toBe('application/pdf');
    expect(pdf.filename).toBe('invoice.pdf');

    const png = validateUploadedFileBuffer({
      filename: 'scan.png',
      declaredMimeType: 'image/png',
      buffer: buildMinimalPngBuffer(),
    });
    expect(png.mimeType).toBe('image/png');

    const jpeg = validateUploadedFileBuffer({
      filename: 'photo.jpg',
      declaredMimeType: 'image/jpeg',
      buffer: buildMinimalJpegBuffer(),
    });
    expect(jpeg.mimeType).toBe('image/jpeg');
  });

  it('rejects MIME spoofing when file signature does not match declared MIME type', () => {
    expect(() =>
      validateUploadedFileBuffer({
        filename: 'fake.pdf',
        declaredMimeType: 'application/pdf',
        buffer: buildMinimalPngBuffer(),
      })
    ).toThrowError(FileValidationError);
  });

  it('rejects unsupported MIME types, empty files, and files over 4 MB', () => {
    expect(() =>
      validateUploadedFileBuffer({
        filename: 'doc.txt',
        declaredMimeType: 'text/plain',
        buffer: Buffer.from('hello'),
      })
    ).toThrowError(/Only PDF, JPEG and PNG/);

    expect(() =>
      validateUploadedFileBuffer({
        filename: 'empty.pdf',
        declaredMimeType: 'application/pdf',
        buffer: Buffer.alloc(0),
      })
    ).toThrowError(/empty/i);

    const oversized = Buffer.concat([
      buildMinimalPdfBuffer('big'),
      Buffer.alloc(MAX_FILE_SIZE_BYTES + 1),
    ]);
    expect(() =>
      validateUploadedFileBuffer({
        filename: 'huge.pdf',
        declaredMimeType: 'application/pdf',
        buffer: oversized,
      })
    ).toThrowError(/4 MB/);
  });
});

describe('Gemini AI extraction service (mocked)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetGeminiCaches();
    process.env.MONGODB_URI = 'mongodb+srv://user:pass@cluster.example.net/test';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    process.env.DEMO_ACCESS_TOKEN = 'demo-secret-token-1234';
    process.env.GEMINI_TIMEOUT_MS = '5000';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetGeminiCaches();
  });

  it('extracts structured invoice data and preserves leading zeros & printed errors', async () => {
    const mockClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify(FIXTURE_WRONG_TOTAL_MESSY_SCAN),
        }),
      },
    };

    const result = await extractInvoiceWithGemini(
      {
        buffer: buildMinimalPdfBuffer('Messy Scan 000482'),
        mimeType: 'application/pdf',
        filename: 'scan-000482.pdf',
      },
      mockClient
    );

    expect(result.data.invoiceNumber).toBe('000482');
    expect(result.data.totalAmount).toBe('150.00');
    expect(result.data.uncertainFields).toContain('vendorAddress');
    expect(mockClient.models.generateContent).toHaveBeenCalledTimes(1);
  });

  it('supports null values for missing or unreadable fields', async () => {
    const mockClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify(FIXTURE_MISSING_FIELDS_NO_TAX),
        }),
      },
    };

    const result = await extractInvoiceWithGemini(
      {
        buffer: buildMinimalPngBuffer(),
        mimeType: 'image/png',
        filename: 'missing.png',
      },
      mockClient
    );

    expect(result.data.invoiceNumber).toBeNull();
    expect(result.data.taxAmount).toBeNull();
  });

  it('rejects non-JSON Gemini output', async () => {
    const mockClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockResolvedValue({
          text: 'Here is the invoice: not valid json',
        }),
      },
    };

    await expect(
      extractInvoiceWithGemini(
        {
          buffer: buildMinimalPdfBuffer('test'),
          mimeType: 'application/pdf',
          filename: 'bad-json.pdf',
        },
        mockClient
      )
    ).rejects.toMatchObject({ code: 'AI_EXTRACTION_INVALID_JSON', statusCode: 502 });
  });

  it('rejects schema-invalid Gemini output', async () => {
    const mockClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify({
            ...FIXTURE_CLEAN_INVOICE,
            unexpectedField: 'injected',
          }),
        }),
      },
    };

    await expect(
      extractInvoiceWithGemini(
        {
          buffer: buildMinimalPdfBuffer('test'),
          mimeType: 'application/pdf',
          filename: 'bad-schema.pdf',
        },
        mockClient
      )
    ).rejects.toMatchObject({ code: 'AI_EXTRACTION_SCHEMA_MISMATCH', statusCode: 502 });
  });

  it('handles Gemini API failures and timeouts gracefully', async () => {
    const failingClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockRejectedValue(new Error('503 Service Unavailable')),
      },
    };

    await expect(
      extractInvoiceWithGemini(
        {
          buffer: buildMinimalPdfBuffer('test'),
          mimeType: 'application/pdf',
          filename: 'fail.pdf',
        },
        failingClient
      )
    ).rejects.toMatchObject({ code: 'AI_SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(failingClient.models.generateContent).toHaveBeenCalledTimes(1);

    const quotaClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockRejectedValue(
          new Error('429 RESOURCE_EXHAUSTED: quota exceeded')
        ),
      },
    };

    await expect(
      extractInvoiceWithGemini(
        {
          buffer: buildMinimalPdfBuffer('test'),
          mimeType: 'application/pdf',
          filename: 'quota.pdf',
        },
        quotaClient
      )
    ).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED', statusCode: 429 });
    expect(quotaClient.models.generateContent).toHaveBeenCalledTimes(1);

    process.env.GEMINI_TIMEOUT_MS = '1000';
    vi.useFakeTimers();
    const timeoutClient: GeminiGenerateContentClient = {
      models: {
        get: vi.fn().mockResolvedValue({
          name: 'models/gemini-2.5-flash',
          supportedActions: ['generateContent'],
        }),
        generateContent: vi.fn().mockImplementation(
          ({ config }) =>
            new Promise((_resolve, reject) => {
              config?.abortSignal?.addEventListener('abort', () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
              });
            })
        ),
      },
    };

    const extractionPromise = extractInvoiceWithGemini(
      {
        buffer: buildMinimalPdfBuffer('test'),
        mimeType: 'application/pdf',
        filename: 'timeout.pdf',
      },
      timeoutClient
    );

    const assertion = expect(extractionPromise).rejects.toMatchObject({
      code: 'AI_EXTRACTION_TIMEOUT',
      statusCode: 504,
    });

    await vi.advanceTimersByTimeAsync(1100);
    await assertion;
    vi.useRealTimers();
  });

  it('rejects configured models that do not support document input and structured output', async () => {
    process.env.GEMINI_MODEL = 'text-embedding-004';
    const client: GeminiGenerateContentClient = {
      models: {
        get: vi.fn(),
        generateContent: vi.fn(),
      },
    };

    await expect(
      extractInvoiceWithGemini(
        {
          buffer: buildMinimalPdfBuffer('test'),
          mimeType: 'application/pdf',
          filename: 'embed.pdf',
        },
        client
      )
    ).rejects.toThrowError(/does not support multimodal document input/i);
  });
});
