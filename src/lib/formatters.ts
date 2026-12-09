import Decimal from 'decimal.js';
import type { InvoiceLineItem, TaxStructure } from '@/types/invoice.types';
import {
  formatCurrencyAmount,
  getCurrencyDecimals,
  getCurrencySymbol as getDynamicCurrencySymbol,
  getDefaultCurrencyTolerance,
} from '@/utils/currency';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const TAX_INCLUSIVE_HINT_REGEX =
  /\b(inclusive of(?: applicable)? tax(?:es)?|incl\.?\s*(?:of\s*)?(?:vat|gst|tax(?:es)?)|tax[- ]inclusive|vat included|gst included)\b/i;

export function getCurrencySymbol(currency: string | null | undefined): string {
  return getDynamicCurrencySymbol(currency);
}

export function formatMoney(
  value: string | null | undefined,
  currency: string | null | undefined
): string {
  return formatCurrencyAmount(value, currency);
}

export function formatIsoDateDisplay(
  value: string | null | undefined,
  variant: 'short' | 'long' = 'short'
): string {
  if (!value) return '—';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!isoMatch) {
    return value;
  }
  const year = Number(isoMatch[1]);
  const monthIdx = Number(isoMatch[2]) - 1;
  const day = String(Number(isoMatch[3])).padStart(2, '0');
  const months = variant === 'long' ? MONTHS_LONG : MONTHS_SHORT;
  const monthName = months[monthIdx];
  if (!monthName) return value;
  return `${day} ${monthName} ${year}`;
}

export function formatFileSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function tryDecimal(val: string | null | undefined): Decimal | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  try {
    const d = new Decimal(trimmed);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

export function computeLiveFinancialComparison(params: {
  subtotal: string | null;
  taxAmount: string | null;
  totalAmount: string | null;
  currency: string | null;
  taxStructure?: TaxStructure | null;
  discounts?: string | null;
  additionalCharges?: string | null;
  shippingCharges?: string | null;
  adjustments?: string | null;
  roundingAdjustment?: string | null;
  lineItems?: InvoiceLineItem[];
  extractionWarnings?: string[];
  informationalObservations?: string[];
}): {
  calculatedTotal: string | null;
  differenceLabel: string;
  formulaLabel: string;
  hasMismatch: boolean;
  missingTax: boolean;
} {
  const {
    subtotal,
    taxAmount,
    totalAmount,
    currency,
    taxStructure,
    discounts,
    additionalCharges,
    shippingCharges,
    adjustments,
    roundingAdjustment,
    lineItems = [],
    extractionWarnings = [],
    informationalObservations = [],
  } = params;

  const decimals = getCurrencyDecimals(currency);
  const tolerance = getDefaultCurrencyTolerance(currency);

  const isTaxInclusive =
    taxStructure === 'inclusive' ||
    lineItems.some(
      (item) =>
        item.amountBasis === 'gross' ||
        TAX_INCLUSIVE_HINT_REGEX.test(item.description ?? '')
    ) ||
    [...extractionWarnings, ...informationalObservations].some((w) =>
      TAX_INCLUSIVE_HINT_REGEX.test(w)
    );

  if (taxStructure === 'mixed') {
    return {
      calculatedTotal: null,
      differenceLabel: 'Not Checked (Mixed tax structure requires manual review)',
      formulaLabel: 'Not Checked — mixed tax basis',
      hasMismatch: false,
      missingTax: false,
    };
  }

  const extraSum = [
    additionalCharges,
    shippingCharges,
    adjustments,
    roundingAdjustment,
  ].reduce((acc, v) => {
    const d = tryDecimal(v);
    return d ? acc.plus(d) : acc;
  }, new Decimal(0));
  const discDec = tryDecimal(discounts);
  const signedDiscount = discDec ? (discDec.isPositive() ? discDec.negated() : discDec) : new Decimal(0);

  if (taxAmount === null || taxAmount.trim() === '') {
    if (isTaxInclusive && lineItems.length > 0) {
      const nonTaxLines = lineItems.filter((item) => item.itemType !== 'tax');
      const lineSum = nonTaxLines.reduce((acc, item) => {
        const d = tryDecimal(item.printedAmount ?? item.grossAmount ?? item.amount);
        return d ? acc.plus(d) : acc;
      }, new Decimal(0));
      const calc = lineSum.plus(extraSum).plus(signedDiscount);
      const calcFixed = calc.toFixed(decimals);
      const printedDec = tryDecimal(totalAmount);
      if (printedDec) {
        const diff = printedDec.minus(calc);
        if (diff.abs().lte(tolerance)) {
          return {
            calculatedTotal: calcFixed,
            differenceLabel: `${formatCurrencyAmount('0', currency)} (Tax-inclusive lines match total)`,
            formulaLabel: 'SUM(gross lines) + signed adjustments',
            hasMismatch: false,
            missingTax: false,
          };
        }
        const sign = diff.isPositive() ? '+' : '-';
        return {
          calculatedTotal: calcFixed,
          differenceLabel: `${sign}${formatCurrencyAmount(diff.abs(), currency)} mismatch`,
          formulaLabel: 'SUM(gross lines) + signed adjustments',
          hasMismatch: true,
          missingTax: false,
        };
      }
    }

    return {
      calculatedTotal: null,
      differenceLabel: `Tax Not Provided (never assumed to be ${formatCurrencyAmount('0', currency)})`,
      formulaLabel: 'Not Checked — tax amount not provided',
      hasMismatch: true,
      missingTax: true,
    };
  }

  const subDec = tryDecimal(subtotal);
  const taxDec = tryDecimal(taxAmount);
  if (!subDec) {
    return {
      calculatedTotal: null,
      differenceLabel: 'Not Checked (Subtotal not provided)',
      formulaLabel: 'Not Checked — subtotal not provided',
      hasMismatch: false,
      missingTax: false,
    };
  }
  if (!taxDec) {
    return {
      calculatedTotal: null,
      differenceLabel: 'Invalid numeric tax amount',
      formulaLabel: 'Invalid tax number',
      hasMismatch: true,
      missingTax: false,
    };
  }

  // Note: for tax-inclusive invoices where subtotal already equals gross charges, do not add tax twice.
  const calc = isTaxInclusive
    ? subDec.plus(extraSum).plus(signedDiscount)
    : subDec.plus(taxDec).plus(extraSum).plus(signedDiscount);
  const calcFixed = calc.toFixed(decimals);
  const formulaLabel = isTaxInclusive
    ? 'Subtotal (tax-inclusive) + charges/adjustments + discounts'
    : 'Subtotal + Tax + charges/adjustments + discounts';

  const printedDec = tryDecimal(totalAmount);
  if (!printedDec) {
    return {
      calculatedTotal: calcFixed,
      differenceLabel: 'Printed total missing or invalid',
      formulaLabel,
      hasMismatch: true,
      missingTax: false,
    };
  }

  const diff = printedDec.minus(calc);
  const absDiff = diff.abs();
  if (absDiff.lte(tolerance)) {
    return {
      calculatedTotal: calcFixed,
      differenceLabel: `${formatCurrencyAmount('0', currency)} (Matched)`,
      formulaLabel,
      hasMismatch: false,
      missingTax: false,
    };
  }

  const sign = diff.isPositive() ? '+' : '-';
  return {
    calculatedTotal: calcFixed,
    differenceLabel: `${sign}${formatCurrencyAmount(absDiff, currency)} mismatch`,
    formulaLabel,
    hasMismatch: true,
    missingTax: false,
  };
}

export function isLineItemValid(
  line: InvoiceLineItem,
  currency?: string | null
): 'valid' | 'invalid' | 'not-checked' {
  const effectiveAmount = line.netAmount ?? line.printedAmount ?? line.amount;
  if (
    line.quantity === null ||
    !Number.isFinite(line.quantity) ||
    !line.unitPrice ||
    !effectiveAmount
  ) {
    return 'not-checked';
  }
  const qty = tryDecimal(String(line.quantity));
  const unit = tryDecimal(line.unitPrice);
  const amt = tryDecimal(effectiveAmount);
  if (!qty || !unit || !amt) {
    return 'invalid';
  }
  const tolerance = getDefaultCurrencyTolerance(currency);
  const isLegitimateDeduction =
    line.itemType === 'discount' ||
    line.itemType === 'reversal' ||
    line.itemType === 'refund' ||
    line.itemType === 'other_adjustment';
  if (!isLegitimateDeduction && (qty.isNegative() || unit.isNegative() || amt.isNegative())) {
    return 'invalid';
  }
  const diff = qty.times(unit).minus(amt).abs();
  return diff.lte(tolerance) ? 'valid' : 'invalid';
}
