/**
 * Normalizes a vendor name for duplicate detection by collapsing whitespace and lowercasing.
 */
export function normalizeVendorName(
  vendorName: string | null | undefined
): string | null {
  if (!vendorName) {
    return null;
  }
  const normalized = vendorName.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Normalizes a supplier tax identifier (VAT, GSTIN, TRN, ABN, EIN) by removing spaces and punctuation.
 */
export function normalizeVendorTaxId(
  vendorTaxId: string | null | undefined
): string | null {
  if (!vendorTaxId) {
    return null;
  }
  const normalized = vendorTaxId
    .normalize('NFKC')
    .trim()
    .replace(/[\s\-./]+/g, '')
    .toLowerCase();
  return normalized.length >= 4 ? normalized : null;
}

/**
 * Normalizes an invoice number for duplicate detection by normalizing case and whitespace
 * while preserving meaningful characters (hyphens, slashes, etc.) and leading zeros.
 */
export function normalizeInvoiceNumber(
  invoiceNumber: string | null | undefined
): string | null {
  if (!invoiceNumber) {
    return null;
  }
  const normalized = invoiceNumber
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return normalized.length > 0 ? normalized : null;
}
