import Decimal from 'decimal.js';
import {
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '@/types/invoice.types';

const CURRENCY_LOCALES: Record<SupportedCurrency, string> = {
  INR: 'en-IN',
  GBP: 'en-GB',
  USD: 'en-US',
  EUR: 'en-IE',
  AED: 'en-US',
  CAD: 'en-US',
  AUD: 'en-US',
  JPY: 'en-US',
  SGD: 'en-US',
};

const CURRENCY_DECIMALS: Record<SupportedCurrency, number> = {
  INR: 2,
  GBP: 2,
  USD: 2,
  EUR: 2,
  AED: 2,
  CAD: 2,
  AUD: 2,
  JPY: 0,
  SGD: 2,
};

const CURRENCY_SYMBOLS: Record<SupportedCurrency, string> = {
  INR: '₹',
  GBP: '£',
  USD: '$',
  EUR: '€',
  AED: 'AED',
  CAD: 'CA$',
  AUD: 'A$',
  JPY: '¥',
  SGD: 'SGD',
};

const AMBIGUOUS_CURRENCY_TOKENS = new Set(['$', '¥']);

export function isAmbiguousCurrencyToken(
  currency: string | null | undefined
): boolean {
  if (!currency) return false;
  return AMBIGUOUS_CURRENCY_TOKENS.has(currency.trim());
}

export function normalizeCurrencyCode(
  currency: string | null | undefined
): string | null {
  if (!currency) return null;
  const trimmed = currency.trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed === '£') return 'GBP';
  if (trimmed === '₹' || trimmed === 'RS' || trimmed === 'RS.' || trimmed === 'INR') {
    return 'INR';
  }
  if (trimmed === 'US$' || trimmed === 'USD') return 'USD';
  if (trimmed === '€' || trimmed === 'EUR') return 'EUR';
  if (trimmed === 'AED' || trimmed === 'د.إ' || trimmed === 'DHS' || trimmed === 'DH') {
    return 'AED';
  }
  if (trimmed === 'CA$' || trimmed === 'C$' || trimmed === 'CAD') return 'CAD';
  if (trimmed === 'A$' || trimmed === 'AU$' || trimmed === 'AUD') return 'AUD';
  if (trimmed === 'JP¥' || trimmed === 'JPY') return 'JPY';
  if (trimmed === 'S$' || trimmed === 'SG$' || trimmed === 'SGD') return 'SGD';
  // Leave bare "$" or "¥" as-is rather than guessing USD vs CAD/AUD/SGD or JPY vs CNY.
  return trimmed;
}

export function isSupportedCurrency(
  currency: string | null | undefined
): currency is SupportedCurrency {
  const normalized = normalizeCurrencyCode(currency);
  return (
    normalized !== null &&
    (SUPPORTED_CURRENCIES as readonly string[]).includes(normalized)
  );
}

export function getCurrencyDecimals(currency: string | null | undefined): number {
  const normalized = normalizeCurrencyCode(currency);
  if (normalized && normalized in CURRENCY_DECIMALS) {
    return CURRENCY_DECIMALS[normalized as SupportedCurrency];
  }
  return 2;
}

export function getDefaultCurrencyTolerance(
  currency: string | null | undefined,
  overrideTolerance?: string
): Decimal {
  if (overrideTolerance && /^-?\d+(?:\.\d+)?$/.test(overrideTolerance.trim())) {
    const parsed = new Decimal(overrideTolerance.trim());
    if (parsed.isFinite() && !parsed.isNegative()) {
      return parsed;
    }
  }
  const decimals = getCurrencyDecimals(currency);
  return decimals === 0 ? new Decimal('1') : new Decimal('0.01');
}

export function getCurrencySymbol(currency: string | null | undefined): string {
  const normalized = normalizeCurrencyCode(currency);
  if (normalized && normalized in CURRENCY_SYMBOLS) {
    return CURRENCY_SYMBOLS[normalized as SupportedCurrency];
  }
  return normalized ?? '';
}

export function formatCurrencyAmount(
  amount: string | number | Decimal | null | undefined,
  currency: string | null | undefined
): string {
  if (amount === null || amount === undefined) {
    return '—';
  }
  const decimals = getCurrencyDecimals(currency);
  const raw =
    amount instanceof Decimal ? amount.toFixed(decimals) : String(amount).trim();
  if (!raw) {
    return '—';
  }

  let numeric: Decimal;
  try {
    numeric = amount instanceof Decimal ? amount : new Decimal(raw);
    if (!numeric.isFinite()) return raw;
  } catch {
    return raw;
  }

  const fixed = numeric.toFixed(decimals);
  const numVal = Number(fixed);
  const normalized = normalizeCurrencyCode(currency);

  if (normalized && normalized in CURRENCY_LOCALES && Number.isFinite(numVal)) {
    return new Intl.NumberFormat(
      CURRENCY_LOCALES[normalized as SupportedCurrency],
      {
        style: 'currency',
        currency: normalized,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }
    ).format(numVal);
  }

  // Never fall back to any assumed currency when currency is missing or ambiguous.
  return normalized ? `${normalized} ${fixed}` : fixed;
}
