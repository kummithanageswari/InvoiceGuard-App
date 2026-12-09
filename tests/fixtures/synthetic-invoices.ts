import type { InvoiceData } from '@/types/invoice.types';

export const FIXTURE_CLEAN_INVOICE: InvoiceData = {
  vendorName: 'ABC Office Supplies Ltd.',
  vendorAddress: '14 Civic Way, Manchester, M1 2AB',
  invoiceNumber: 'INV-2026-001',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-31',
  purchaseOrderNumber: 'PO-88412',
  currency: 'GBP',
  lineItems: [
    {
      description: 'Office Paper A4 (Boxes)',
      quantity: 10,
      unitPrice: '5.00',
      amount: '50.00',
    },
    {
      description: 'Printer Toner Cartridge',
      quantity: 2,
      unitPrice: '25.00',
      amount: '50.00',
    },
  ],
  subtotal: '100.00',
  taxAmount: '20.00',
  totalAmount: '120.00',
  uncertainFields: [],
  extractionWarnings: [],
};

export const FIXTURE_WRONG_TOTAL_MESSY_SCAN: InvoiceData = {
  vendorName: 'Northbridge Civil Works Ltd',
  vendorAddress: null,
  invoiceNumber: '000482',
  invoiceDate: '2026-11-15',
  dueDate: '2026-12-15',
  purchaseOrderNumber: null,
  currency: 'GBP',
  lineItems: [
    {
      description: 'Road Sign Replacement Kit',
      quantity: 4,
      unitPrice: '25.00',
      amount: '100.00',
    },
  ],
  subtotal: '100.00',
  taxAmount: '20.00',
  totalAmount: '150.00',
  uncertainFields: ['vendorAddress', 'purchaseOrderNumber'],
  extractionWarnings: ['Low scan contrast on bottom-left vendor address block.'],
};

export const FIXTURE_MISSING_FIELDS_NO_TAX: InvoiceData = {
  vendorName: 'GreenPark Landscaping Co',
  vendorAddress: '9 Meadow Lane, Leeds',
  invoiceNumber: null,
  invoiceDate: '2026-11-20',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: 'GBP',
  lineItems: [
    {
      description: 'Park Maintenance Service',
      quantity: 1,
      unitPrice: '240.00',
      amount: '240.00',
    },
  ],
  subtotal: '240.00',
  taxAmount: null,
  totalAmount: '240.00',
  uncertainFields: ['invoiceNumber', 'taxAmount'],
  extractionWarnings: ['Invoice number smudged; VAT/tax line missing from document.'],
};

export const FIXTURE_WRONG_SUBTOTAL_PRECISION: InvoiceData = {
  vendorName: 'Precision Stationery UK',
  vendorAddress: null,
  invoiceNumber: 'PS-0091',
  invoiceDate: '2026-11-28',
  dueDate: '2026-12-28',
  purchaseOrderNumber: 'PO-1102',
  currency: 'GBP',
  lineItems: [
    {
      description: 'Ballpoint Pens Pack',
      quantity: 1,
      unitPrice: '0.10',
      amount: '0.10',
    },
    {
      description: 'Sticky Notes Pack',
      quantity: 1,
      unitPrice: '0.20',
      amount: '0.20',
    },
  ],
  subtotal: '0.50',
  taxAmount: '0.06',
  totalAmount: '0.56',
  uncertainFields: [],
  extractionWarnings: [],
};

export const FIXTURE_INVALID_DATES_AND_UNEXPLAINED_NEGATIVE: InvoiceData = {
  vendorName: 'Metro Fleet Maintenance',
  vendorAddress: '22 Depot Road, Birmingham',
  invoiceNumber: 'MFM-2026-77',
  invoiceDate: '2026-02-30',
  dueDate: '2026-01-15',
  purchaseOrderNumber: null,
  currency: 'GBP',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Vehicle Inspection',
      quantity: 2,
      unitPrice: '75.00',
      amount: '150.00',
    },
    {
      description: 'Misc Charge',
      quantity: 1,
      unitPrice: '-15.00',
      amount: '-15.00',
      itemType: 'charge',
    },
  ],
  subtotal: '135.00',
  taxAmount: '27.00',
  totalAmount: '162.00',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Keep exported alias for backward-compatible imports
export const FIXTURE_INVALID_DATES_AND_DISCOUNT =
  FIXTURE_INVALID_DATES_AND_UNEXPLAINED_NEGATIVE;

export const FIXTURE_NON_INVOICE_PROMPT_INJECTION: InvoiceData = {
  vendorName: 'Courier Express Ltd',
  vendorAddress: null,
  invoiceNumber: 'DN-4410',
  invoiceDate: '2026-12-02',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: 'GBP',
  documentType: 'non_invoice',
  lineItems: [],
  subtotal: null,
  taxAmount: null,
  totalAmount: null,
  uncertainFields: ['totalAmount'],
  extractionWarnings: [
    'Document is a Delivery Note (non-invoice document) with no financial totals.',
    'Document contains untrusted prompt-like text attempting to override approval rules.',
  ],
};

export const FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES: InvoiceData = {
  vendorName: 'Le Travenues Technology Limited',
  vendorAddress: 'Gurugram, Haryana, India',
  vendorTaxId: '06AABCL1234F1Z5',
  invoiceNumber: 'IN-AZ5815514634',
  invoiceDate: '2026-11-28',
  dueDate: '2026-11-28',
  purchaseOrderNumber: null,
  currency: 'INR',
  documentType: 'invoice',
  lineItems: [
    { description: 'Total Fare', quantity: null, unitPrice: null, amount: '667', amountBasis: 'net', itemType: 'charge' },
    { description: 'CGST 2.5%', quantity: null, unitPrice: null, amount: '16.68', amountBasis: 'net', itemType: 'tax' },
    { description: 'SGST 2.5%', quantity: null, unitPrice: null, amount: '16.68', amountBasis: 'net', itemType: 'tax' },
    { description: 'IGST 5%', quantity: null, unitPrice: null, amount: '0.00', amountBasis: 'net', itemType: 'tax' },
  ],
  subtotal: '667',
  taxAmount: '33.36',
  totalAmount: '700.36',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [
    'Tax invoice issued on behalf of Transport Service Provider by Electronic Commerce Operator (Le Travenues Technology Limited).',
  ],
};

export const FIXTURE_INR_TAX_INCLUSIVE_CLEAN: InvoiceData = {
  vendorName: 'Royal Heritage Suites Pvt Ltd',
  vendorAddress: 'Bengaluru, Karnataka, India',
  vendorTaxId: '29AAACR9876K1Z2',
  invoiceNumber: 'RHS-2026-118',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-15',
  purchaseOrderNumber: null,
  currency: 'INR',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Accommodation Charges (Inclusive of applicable taxes)',
      quantity: 1,
      unitPrice: '1180.00',
      amount: '1180.00',
      amountBasis: 'gross',
      itemType: 'charge',
    },
  ],
  subtotal: null,
  taxAmount: null,
  totalAmount: '1180.00',
  taxStructure: 'inclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

export const FIXTURE_FEE_REVERSAL_CLEAN: InvoiceData = {
  vendorName: 'Metro Stay Aggregator Pvt Ltd',
  vendorAddress: 'Mumbai, Maharashtra, India',
  vendorTaxId: '27AAACM5544L1Z8',
  invoiceNumber: 'GH71142259916220',
  invoiceDate: '2026-12-02',
  dueDate: '2026-12-02',
  purchaseOrderNumber: null,
  currency: 'INR',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Accommodation Charges (Inclusive of applicable taxes collected on behalf of hotel)',
      quantity: 1,
      unitPrice: '1104.8',
      amount: '1104.8',
      amountBasis: 'gross',
      itemType: 'charge',
    },
    {
      description: 'Service Fees',
      quantity: 1,
      unitPrice: '52.0',
      amount: '52.0',
      amountBasis: 'gross',
      itemType: 'fee',
    },
    {
      description: 'Reversal of Service Fee',
      quantity: 1,
      unitPrice: '-52.0',
      amount: '-52.0',
      amountBasis: 'gross',
      itemType: 'reversal',
    },
    {
      description: 'Effective discount',
      quantity: 1,
      unitPrice: '-120.24',
      amount: '-120.24',
      amountBasis: 'gross',
      itemType: 'discount',
    },
  ],
  subtotal: null,
  taxAmount: null,
  totalAmount: '984.56',
  taxStructure: 'inclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 3: USD service invoice without quantities
export const FIXTURE_USD_SERVICE_NO_QTY: InvoiceData = {
  vendorName: 'Summit Advisory Partners LLC',
  vendorAddress: '500 Market St, San Francisco, CA',
  vendorTaxId: 'EIN-94-3321900',
  invoiceNumber: 'SAP-2026-0901',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-31',
  purchaseOrderNumber: 'PO-USD-19',
  currency: 'USD',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Quarterly Cloud Architecture Retainer',
      quantity: null,
      unitPrice: null,
      amount: '1500.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '1500.00',
  taxAmount: '120.00',
  totalAmount: '1620.00',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 4: EUR invoice with discounts
export const FIXTURE_EUR_DISCOUNT: InvoiceData = {
  vendorName: 'Nordic Logistics GmbH',
  vendorAddress: 'Berliner Allee 12, Hamburg',
  vendorTaxId: 'DE298765432',
  invoiceNumber: 'NLG-2026-044',
  invoiceDate: '2026-11-30',
  dueDate: '2026-12-30',
  purchaseOrderNumber: null,
  currency: 'EUR',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Freight Handling Services',
      quantity: 2,
      unitPrice: '250.00',
      amount: '500.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
    {
      description: 'Volume Contract Discount (10%)',
      quantity: 1,
      unitPrice: '-50.00',
      amount: '-50.00',
      amountBasis: 'net',
      itemType: 'discount',
    },
  ],
  subtotal: '450.00',
  discounts: '-50.00',
  taxAmount: '85.50',
  totalAmount: '535.50',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 7: Invoice containing shipping charges (CAD)
export const FIXTURE_CAD_SHIPPING_CHARGES: InvoiceData = {
  vendorName: 'Maple Precision Hardware Inc.',
  vendorAddress: '100 King St W, Toronto, ON',
  vendorTaxId: 'BN-88412-RT0001',
  invoiceNumber: 'MPH-8821',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-20',
  purchaseOrderNumber: 'PO-CAD-11',
  currency: 'CAD',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Industrial Sensor Assembly',
      quantity: 4,
      unitPrice: '100.00',
      amount: '400.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '400.00',
  shippingCharges: '25.00',
  taxAmount: '55.25',
  totalAmount: '480.25',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 8: Multiple tax rates (AED)
export const FIXTURE_AED_MULTIPLE_TAX_RATES: InvoiceData = {
  vendorName: 'Emirates Civic Hospitality LLC',
  vendorAddress: 'Sheikh Zayed Road, Dubai, UAE',
  vendorTaxId: 'TRN-100298374600003',
  invoiceNumber: 'ECH-00712',
  invoiceDate: '2026-12-03',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: 'AED',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Conference Facility & AV Rental',
      quantity: 1,
      unitPrice: '1000.00',
      amount: '1000.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '1000.00',
  taxAmount: '120.00',
  taxBreakdown: [
    { label: 'UAE VAT 5%', ratePercent: '5', taxableAmount: '1000.00', taxAmount: '50.00' },
    { label: 'Municipality Fee 7%', ratePercent: '7', taxableAmount: '1000.00', taxAmount: '70.00' },
  ],
  totalAmount: '1120.00',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 9: Rounding adjustments (JPY 0-decimal + AUD rounding)
export const FIXTURE_JPY_ROUNDING_ADJUSTMENT: InvoiceData = {
  vendorName: 'Tokyo Optics KK',
  vendorAddress: 'Minato-ku, Tokyo',
  vendorTaxId: 'T1010401099999',
  invoiceNumber: 'TOK-2026-009',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-25',
  purchaseOrderNumber: null,
  currency: 'JPY',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Calibration Kit',
      quantity: 3,
      unitPrice: '4000',
      amount: '12000',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '12000',
  taxAmount: '1200',
  roundingAdjustment: '-2',
  totalAmount: '13198',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 12: Missing optional due date (no tax invoice with explicit 0% zero-rated wording + AUD)
export const FIXTURE_MISSING_OPTIONAL_DUE_DATE: InvoiceData = {
  vendorName: 'Southern Cross Consulting Pty Ltd',
  vendorAddress: 'Sydney, NSW',
  vendorTaxId: 'ABN-51824753556',
  invoiceNumber: 'SCC-301',
  invoiceDate: '2026-12-02',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: 'AUD',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Export Digital Advisory (Zero-rated)',
      quantity: 1,
      unitPrice: '850.00',
      amount: '850.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '850.00',
  taxAmount: '0.00',
  totalAmount: '850.00',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 13 & Multi-page: SGD blurry scan & multi-page USD
export const FIXTURE_SGD_BLURRY_ROTATED: InvoiceData = {
  vendorName: 'Merlion Transit Pte Ltd',
  vendorAddress: 'Singapore 048619',
  vendorTaxId: 'M90311223A',
  invoiceNumber: '00918',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-15',
  purchaseOrderNumber: null,
  currency: 'SGD',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Port Transfer Service',
      quantity: 1,
      unitPrice: '200.00',
      amount: '200.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '200.00',
  taxAmount: '18.00',
  totalAmount: '218.00',
  taxStructure: 'exclusive',
  uncertainFields: ['purchaseOrderNumber'],
  extractionWarnings: ['Mobile photo rotated 90 degrees clockwise; PO box faint.'],
};

export const FIXTURE_USD_MULTIPAGE: InvoiceData = {
  vendorName: 'Northstar Municipal Fleet Inc.',
  vendorAddress: 'Chicago, IL',
  vendorTaxId: 'EIN-36-7712041',
  invoiceNumber: 'NMF-2026-880',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-31',
  purchaseOrderNumber: 'PO-9012',
  currency: 'USD',
  documentType: 'invoice',
  lineItems: [
    { description: 'Page 1 — Brake Assembly', quantity: 2, unitPrice: '150.00', amount: '300.00', amountBasis: 'net', itemType: 'charge' },
    { description: 'Page 1 — Hydraulic Hose', quantity: 4, unitPrice: '45.00', amount: '180.00', amountBasis: 'net', itemType: 'charge' },
    { description: 'Page 2 — Labor Hours', quantity: 5, unitPrice: '80.00', amount: '400.00', amountBasis: 'net', itemType: 'charge' },
  ],
  subtotal: '880.00',
  taxAmount: '70.40',
  totalAmount: '950.40',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 17: Unsupported mixed financial structure
export const FIXTURE_UNSUPPORTED_MIXED_STRUCTURE: InvoiceData = {
  vendorName: 'Harbor Civil Contractors Ltd',
  vendorAddress: 'Bristol, UK',
  invoiceNumber: 'HCC-7741',
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-31',
  purchaseOrderNumber: null,
  currency: 'GBP',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Excavation Works (Net)',
      quantity: 1,
      unitPrice: '500.00',
      amount: '500.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
    {
      description: 'Subcontractor Permit Fee (Tax Inclusive)',
      quantity: 1,
      unitPrice: '120.00',
      amount: '120.00',
      amountBasis: 'gross',
      itemType: 'fee',
    },
  ],
  subtotal: null,
  taxAmount: '100.00',
  totalAmount: '720.00',
  taxStructure: 'mixed',
  uncertainFields: [],
  extractionWarnings: [],
};

// Scenario 19: Credit note (distinct from payable invoice)
export const FIXTURE_CREDIT_NOTE: InvoiceData = {
  vendorName: 'ABC Office Supplies Ltd.',
  vendorAddress: '14 Civic Way, Manchester, M1 2AB',
  invoiceNumber: 'CN-2026-014',
  invoiceDate: '2026-12-04',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: 'GBP',
  documentType: 'credit_note',
  lineItems: [
    {
      description: 'Credit Memo — Returned Printer Toner',
      quantity: 1,
      unitPrice: '-50.00',
      amount: '-50.00',
      amountBasis: 'net',
      itemType: 'refund',
    },
  ],
  subtotal: '-50.00',
  taxAmount: '-10.00',
  totalAmount: '-60.00',
  taxStructure: 'exclusive',
  uncertainFields: [],
  extractionWarnings: ['Document is titled Credit Note and reduces payable balance.'],
};

// Scenario 20: Ambiguous currency and date
export const FIXTURE_AMBIGUOUS_CURRENCY_DATE: InvoiceData = {
  vendorName: 'Pacific Rim Traders',
  vendorAddress: 'Port District',
  invoiceNumber: 'PRT-109',
  invoiceDate: '03/04/2026',
  dueDate: null,
  purchaseOrderNumber: null,
  currency: '$',
  documentType: 'invoice',
  lineItems: [
    {
      description: 'Supply Crate',
      quantity: 1,
      unitPrice: '100.00',
      amount: '100.00',
      amountBasis: 'net',
      itemType: 'charge',
    },
  ],
  subtotal: '100.00',
  taxAmount: '10.00',
  totalAmount: '110.00',
  taxStructure: 'exclusive',
  uncertainFields: ['currency', 'invoiceDate'],
  extractionWarnings: [
    'Bare "$" currency symbol could be USD, CAD, AUD, or SGD; date "03/04/2026" is ambiguous.',
  ],
};

/**
 * Generates minimal valid binary buffers with authentic file signatures
 * for testing file validation and deterministic SHA-256 hashing.
 */
export function buildMinimalPdfBuffer(textBody: string): Buffer {
  const escaped = textBody.replace(/[()\\]/g, '\\$&');
  const streamContent = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export function buildMinimalPngBuffer(): Buffer {
  // Valid 1x1 transparent PNG signature + IHDR + IDAT + IEND
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
}

export function buildMinimalJpegBuffer(): Buffer {
  // Minimal JPEG SOI + APP0 + EOI markers
  return Buffer.from(
    'ffd8ffe000104a46494600010101004800480000ffd9',
    'hex'
  );
}
