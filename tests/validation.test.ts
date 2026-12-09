import { describe, expect, it } from 'vitest';
import { validateInvoiceData } from '@/services/validation.service';
import { SUPPORTED_CURRENCIES } from '@/types/invoice.types';
import { formatCurrencyAmount } from '@/utils/currency';
import {
  FIXTURE_AED_MULTIPLE_TAX_RATES,
  FIXTURE_AMBIGUOUS_CURRENCY_DATE,
  FIXTURE_CAD_SHIPPING_CHARGES,
  FIXTURE_CLEAN_INVOICE,
  FIXTURE_CREDIT_NOTE,
  FIXTURE_EUR_DISCOUNT,
  FIXTURE_FEE_REVERSAL_CLEAN,
  FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES,
  FIXTURE_INR_TAX_INCLUSIVE_CLEAN,
  FIXTURE_INVALID_DATES_AND_UNEXPLAINED_NEGATIVE,
  FIXTURE_JPY_ROUNDING_ADJUSTMENT,
  FIXTURE_MISSING_FIELDS_NO_TAX,
  FIXTURE_MISSING_OPTIONAL_DUE_DATE,
  FIXTURE_NON_INVOICE_PROMPT_INJECTION,
  FIXTURE_SGD_BLURRY_ROTATED,
  FIXTURE_UNSUPPORTED_MIXED_STRUCTURE,
  FIXTURE_USD_MULTIPAGE,
  FIXTURE_USD_SERVICE_NO_QTY,
  FIXTURE_WRONG_SUBTOTAL_PRECISION,
  FIXTURE_WRONG_TOTAL_MESSY_SCAN,
} from './fixtures/synthetic-invoices';

describe('Generalized deterministic financial validation engine', () => {
  it('1. passes standard GBP invoice with accurate line items, subtotal, tax and total', () => {
    const result = validateInvoiceData(FIXTURE_CLEAN_INVOICE);

    expect(result.overallState).toBe('passed');
    expect(result.classification).toBe('PASSED');
    expect(result.hasBlockingErrors).toBe(false);
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.calculatedTotal).toBe('120.00');
    expect(result.reconciliationFormula).toContain('Subtotal + Tax');
    expect(result.issues).toHaveLength(0);
  });

  it('2. validates INR tax-exclusive GST invoices without double-counting tax rows or penalizing e-commerce notes', () => {
    const result = validateInvoiceData(FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.overallState).toBe('passed');
    expect(
      result.issues.some(
        (i) => i.code === 'EXTRACTION_OBSERVATION' && i.severity === 'info'
      )
    ).toBe(true);
    expect(result.issues.some((i) => i.code === 'SUBTOTAL_MISMATCH')).toBe(false);
    expect(result.calculatedTotal).toBe('700.36');
  });

  it('3. validates USD service invoice without quantities or unit prices (line check Not Checked)', () => {
    const result = validateInvoiceData(FIXTURE_USD_SERVICE_NO_QTY);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.overallState).toBe('passed');
    expect(result.calculatedTotal).toBe('1620.00');
    const lineCheck = result.checks.find(
      (c) => c.name === 'line_item_calculations'
    );
    expect(lineCheck?.state).toBe('not-checked');
    expect(lineCheck?.classification).toBe('NOT_CHECKED');
  });

  it('4. validates EUR invoice with legitimate discount without double-counting summary and line discounts', () => {
    const result = validateInvoiceData(FIXTURE_EUR_DISCOUNT);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.overallState).toBe('passed');
    expect(result.calculatedTotal).toBe('535.50');
    expect(
      result.issues.some(
        (i) => i.code === 'LEGITIMATE_NEGATIVE_LINE' && i.severity === 'info'
      )
    ).toBe(true);
    expect(result.issues.some((i) => i.code === 'NEGATIVE_AMOUNT')).toBe(false);
  });

  it('5 & 6. validates tax-inclusive accommodation invoices including legitimate fee reversals and discounts', () => {
    const cleanInclusive = validateInvoiceData(FIXTURE_INR_TAX_INCLUSIVE_CLEAN);
    expect(cleanInclusive.hasBlockingErrors).toBe(false);
    expect(cleanInclusive.overallState).toBe('warning');
    expect(
      cleanInclusive.issues.some(
        (i) => i.code === 'TAX_INCLUSIVE_BREAKDOWN_UNVERIFIED'
      )
    ).toBe(true);

    const inclusiveWithTaxPrinted = validateInvoiceData({
      ...FIXTURE_INR_TAX_INCLUSIVE_CLEAN,
      taxAmount: '180.00',
    });
    expect(inclusiveWithTaxPrinted.hasBlockingErrors).toBe(false);
    expect(inclusiveWithTaxPrinted.calculatedTotal).toBe('1180.00');
    expect(
      inclusiveWithTaxPrinted.issues.some((i) => i.code === 'TOTAL_MISMATCH')
    ).toBe(false);

    // Scenario 6: Tax-inclusive accommodation + Service Fee + Reversal (-52.0) + Effective Discount (-120.24)
    const reversalResult = validateInvoiceData(FIXTURE_FEE_REVERSAL_CLEAN);
    expect(reversalResult.hasBlockingErrors).toBe(false);
    expect(reversalResult.overallState).toBe('passed');
    expect(reversalResult.calculatedTotal).toBe('984.56');
    expect(reversalResult.issues.some((i) => i.code === 'NEGATIVE_AMOUNT')).toBe(
      false
    );
    expect(reversalResult.reconciliationFormula).toContain('tax-inclusive');
  });

  it('7. reconciles CAD invoice containing shipping charges without double-counting', () => {
    const result = validateInvoiceData(FIXTURE_CAD_SHIPPING_CHARGES);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.overallState).toBe('passed');
    expect(result.calculatedTotal).toBe('480.25');
    expect(result.reconciliationFormula).toContain('Shipping');
  });

  it('8. verifies AED invoice with multiple tax rates against printed tax total', () => {
    const result = validateInvoiceData(FIXTURE_AED_MULTIPLE_TAX_RATES);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.overallState).toBe('passed');
    expect(result.calculatedTotal).toBe('1120.00');
    expect(
      result.issues.some((i) => i.code === 'MULTI_RATE_TAX_VERIFIED')
    ).toBe(true);

    const brokenTaxBreakdown = validateInvoiceData({
      ...FIXTURE_AED_MULTIPLE_TAX_RATES,
      taxAmount: '99.00',
    });
    expect(brokenTaxBreakdown.hasBlockingErrors).toBe(true);
    expect(
      brokenTaxBreakdown.issues.some((i) => i.code === 'TAX_BREAKDOWN_MISMATCH')
    ).toBe(true);
  });

  it('9. supports JPY 0-decimal rounding adjustment and flags unusually large rounding', () => {
    const result = validateInvoiceData(FIXTURE_JPY_ROUNDING_ADJUSTMENT);

    expect(result.hasBlockingErrors).toBe(false);
    expect(result.overallState).toBe('passed');
    expect(result.calculatedTotal).toBe('13198');
    expect(formatCurrencyAmount('13198', 'JPY')).toBe('¥13,198');

    const badRounding = validateInvoiceData({
      ...FIXTURE_JPY_ROUNDING_ADJUSTMENT,
      roundingAdjustment: '-25',
      totalAmount: '13175',
    });
    expect(
      badRounding.issues.some((i) => i.code === 'LARGE_ROUNDING_ADJUSTMENT')
    ).toBe(true);
  });

  it('10. detects incorrect grand total and subtotal precision mismatches with Decimal.js', () => {
    const wrongTotal = validateInvoiceData(FIXTURE_WRONG_TOTAL_MESSY_SCAN);
    expect(wrongTotal.overallState).toBe('failed');
    expect(wrongTotal.hasBlockingErrors).toBe(true);
    const totalIssue = wrongTotal.issues.find((i) => i.code === 'TOTAL_MISMATCH');
    expect(totalIssue?.expected).toBe('120.00');
    expect(totalIssue?.actual).toBe('150.00');
    expect(totalIssue?.message).toBe(
      'Expected £120.00 but the invoice states £150.00.'
    );

    const wrongSubtotal = validateInvoiceData(FIXTURE_WRONG_SUBTOTAL_PRECISION);
    expect(wrongSubtotal.hasBlockingErrors).toBe(true);
    const subtotalIssue = wrongSubtotal.issues.find(
      (i) => i.code === 'SUBTOTAL_MISMATCH'
    );
    expect(subtotalIssue?.expected).toBe('0.30');
    expect(subtotalIssue?.actual).toBe('0.50');

    // INR error uses ₹ symbol and never falls back to GBP
    const badInr = validateInvoiceData({
      ...FIXTURE_INR_TAX_EXCLUSIVE_GST_LINES,
      totalAmount: '750.00',
    });
    const inrTotalIssue = badInr.issues.find((i) => i.code === 'TOTAL_MISMATCH');
    expect(inrTotalIssue?.message).toContain('₹700.36');
    expect(inrTotalIssue?.message).not.toContain('£');
  });

  it('11 & 12. blocks missing mandatory invoice number while allowing optional missing due date on zero-rated invoice', () => {
    const missingReq = validateInvoiceData(FIXTURE_MISSING_FIELDS_NO_TAX);
    expect(missingReq.hasBlockingErrors).toBe(true);
    expect(
      missingReq.issues.some(
        (i) => i.code === 'MISSING_REQUIRED_FIELD' && i.field === 'invoiceNumber'
      )
    ).toBe(true);
    expect(
      missingReq.issues.some(
        (i) => i.code === 'MISSING_TAX_AMOUNT' && i.field === 'taxAmount'
      )
    ).toBe(true);

    const optionalMissing = validateInvoiceData(FIXTURE_MISSING_OPTIONAL_DUE_DATE);
    expect(optionalMissing.hasBlockingErrors).toBe(false);
    expect(optionalMissing.overallState).toBe('passed');
    expect(
      optionalMissing.checks.find((c) => c.name === 'due_date_valid')?.state
    ).toBe('not-checked');
  });

  it('13 & 14. handles blurry SGD scan warnings and multi-page USD invoices cleanly', () => {
    const blurry = validateInvoiceData(FIXTURE_SGD_BLURRY_ROTATED);
    expect(blurry.hasBlockingErrors).toBe(false);
    expect(blurry.overallState).toBe('warning');
    expect(blurry.calculatedTotal).toBe('218.00');
    expect(blurry.issues.some((i) => i.code === 'UNCERTAIN_FIELD')).toBe(true);

    const multipage = validateInvoiceData(FIXTURE_USD_MULTIPAGE);
    expect(multipage.hasBlockingErrors).toBe(false);
    expect(multipage.overallState).toBe('passed');
    expect(multipage.calculatedTotal).toBe('950.40');
  });

  it('17, 18, 19 & 20. handles unsupported mixed structure, non-invoice doc, credit note, and ambiguous currency/date', () => {
    // 17. Unsupported structure -> grand total NOT_CHECKED & flagged for review
    const mixedStruct = validateInvoiceData(FIXTURE_UNSUPPORTED_MIXED_STRUCTURE);
    expect(
      mixedStruct.issues.some(
        (i) => i.code === 'UNSUPPORTED_FINANCIAL_STRUCTURE'
      )
    ).toBe(true);
    const totalCheck = mixedStruct.checks.find(
      (c) => c.name === 'subtotal_plus_tax_equals_total'
    );
    expect(totalCheck?.state).toBe('not-checked');
    expect(totalCheck?.classification).toBe('NOT_CHECKED');

    // 18. Non-invoice document -> blocking ERROR
    const nonInvoice = validateInvoiceData(FIXTURE_NON_INVOICE_PROMPT_INJECTION);
    expect(nonInvoice.hasBlockingErrors).toBe(true);
    expect(
      nonInvoice.issues.some((i) => i.code === 'NON_INVOICE_DOCUMENT')
    ).toBe(true);

    // 19. Credit note -> distinct blocking ERROR (cannot approve as ordinary payable invoice)
    const creditNote = validateInvoiceData(FIXTURE_CREDIT_NOTE);
    expect(creditNote.hasBlockingErrors).toBe(true);
    expect(
      creditNote.issues.some((i) => i.code === 'NON_PAYABLE_CREDIT_NOTE')
    ).toBe(true);

    // 20. Ambiguous "$" currency and non-ISO date -> flagged and never silently assumed USD
    const ambiguous = validateInvoiceData(FIXTURE_AMBIGUOUS_CURRENCY_DATE);
    expect(ambiguous.hasBlockingErrors).toBe(true);
    expect(
      ambiguous.issues.some((i) => i.code === 'AMBIGUOUS_CURRENCY')
    ).toBe(true);
    expect(
      ambiguous.issues.some((i) => i.code === 'INVALID_INVOICE_DATE')
    ).toBe(true);
  });

  it('rejects unexplained negative charges, contradictory signs, invalid dates, and mixed currencies', () => {
    const invalidDateNeg = validateInvoiceData(
      FIXTURE_INVALID_DATES_AND_UNEXPLAINED_NEGATIVE
    );
    expect(
      invalidDateNeg.issues.some((i) => i.code === 'INVALID_INVOICE_DATE')
    ).toBe(true);
    expect(
      invalidDateNeg.issues.some((i) => i.code === 'NEGATIVE_AMOUNT')
    ).toBe(true);

    const contradictory = validateInvoiceData({
      ...FIXTURE_CLEAN_INVOICE,
      lineItems: [
        {
          description: 'Early Discount',
          quantity: -1,
          unitPrice: '-20.00',
          amount: '20.00',
          itemType: 'discount',
        },
      ],
    });
    expect(
      contradictory.issues.some((i) => i.code === 'CONTRADICTORY_SIGN')
    ).toBe(true);

    const mixedCurrency = validateInvoiceData({
      ...FIXTURE_CLEAN_INVOICE,
      mixedCurrencies: ['GBP', 'EUR'],
    });
    expect(
      mixedCurrency.issues.some((i) => i.code === 'MIXED_CURRENCY_INVOICE')
    ).toBe(true);
  });

  it('supports all 9 ISO 4217 currencies and rejects unsupported currency codes', () => {
    expect(SUPPORTED_CURRENCIES).toEqual([
      'INR',
      'GBP',
      'USD',
      'EUR',
      'AED',
      'CAD',
      'AUD',
      'JPY',
      'SGD',
    ]);

    for (const currency of SUPPORTED_CURRENCIES) {
      const result = validateInvoiceData({
        ...FIXTURE_CLEAN_INVOICE,
        ...(currency === 'JPY'
          ? {
              lineItems: [
                {
                  description: 'Unit',
                  quantity: 2,
                  unitPrice: '50',
                  amount: '100',
                },
              ],
              subtotal: '100',
              taxAmount: '20',
              totalAmount: '120',
            }
          : {}),
        currency,
      });
      expect(result.hasBlockingErrors).toBe(false);
    }

    const unsupported = validateInvoiceData({
      ...FIXTURE_CLEAN_INVOICE,
      currency: 'CHF',
    });
    expect(
      unsupported.issues.some((i) => i.code === 'UNSUPPORTED_CURRENCY')
    ).toBe(true);
  });
});
