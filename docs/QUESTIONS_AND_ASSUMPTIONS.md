# Questions and Assumptions

This document separates the original SmartDocs challenge requirements, unanswered questions still open for the city council, and our own implementation decisions and assumptions. *(No external correspondence, clarifications, or verbal answers were received from the city council beyond the written challenge specification.)*

---

## 1. Original Company Requirements (SmartDocs Hiring Challenge)

1. Process supplier invoices across digital PDFs, scanned documents, and photos (including blurry, rotated, and multi-page documents) using AI-assisted structured extraction.
2. Never auto-approve invoices for payment (`REVIEWED` requires explicit human verification; the system never initiates payments).
3. Independently verify invoice arithmetic and flag discrepancies rather than trusting LLM-extracted totals blindly.
4. Detect exact-file duplicates and rescanned/re-uploaded business-level duplicates across stored invoices.
5. Do not fabricate or invent missing fields.
6. Provide a clear human review workflow to compare extracted fields against the uploaded document, fix AI extraction mistakes, and prevent genuine supplier invoice errors from being approved.
7. Keep credentials server-side and maintain a practical scope for the Associate Developer hiring challenge.

---

## 2. Unanswered Questions for the City Council (Open Before Production Rollout)

*(Nothing beyond the high-level challenge requirements above was answered by the council; the technical limits and policies in Section 3 are our own implementation decisions pending council confirmation.)*

1. **ERP / Payment Ledger Integration:** Which external ERP or finance ledger (e.g., SAP, Oracle, Civica, Agresso) is the authoritative record of historical paid invoices so duplicate checks can extend beyond InvoiceGuard's MongoDB collection?
2. **Document Retention & Binary Storage Policy:** Should original uploaded PDF and image binaries be archived in encrypted WORM object storage for statutory municipal retention periods, rather than kept ephemeral during processing?
3. **Upload Format & Size Policy:** Should production intake accept formats beyond PDF/JPEG/PNG (such as multi-page TIFF or ZIP batches) or invoices larger than `4 MB`?
4. **Missing Tax, Zero-Rated & Tax Registry Rules:** Should missing tax fields ever apply category defaults, and should `vendorTaxId` (UK VAT, India GSTIN, UAE TRN, etc.) be validated against government tax registries (HMRC/GSTN)?
5. **Purchase Order (PO) & Goods Receipt Matching:** Is automated 2-way or 3-way PO/GRN matching required before `REVIEWED` confirmation?
6. **Credit Notes & Supplier Error Routing:** Should verified credit notes, refund memos, retentions, and progress billings route to a dedicated accounts-payable adjustment queue?
7. **Identity, Segregation of Duties & Deletion Governance:** Which enterprise SSO/IdP (e.g., Microsoft Entra ID) governs clerks vs. approvers, should dual-control approval apply above monetary thresholds, and must unconfirmed drafts use soft-delete audit tombstones instead of hard deletion?

---

## 3. Implementation Decisions and Assumptions

The file limits, formats, binary handling, tax rules, deterministic validation tolerances, duplicate locks, and demo access controls below are **implementation decisions made by us** (not explicit council answers):

1. **File Formats, Size Cap (`4 MB`) & Non-Persistent Binary Handling:**
   - Upload intake accepts single `PDF`, `JPEG`, and `PNG` files up to `4 MB` (chosen to stay within Vercel's `4.5 MB` serverless payload limit and validated client- and server-side via MIME types and binary magic-number signatures before preview or extraction).
   - Uploaded binaries are processed in memory and hashed via SHA-256 without storing raw PDF/image blobs permanently in MongoDB (browser preview relies on an ephemeral in-memory/session cache keyed by `fileHash`).
2. **Missing Tax Never Assumed Zero (`Decimal.js` Financial Rules):**
   - Without council tax-default rules, when `taxAmount` is `null` and the document does not explicitly indicate tax-inclusive pricing or zero-tax/tax-exempt status, grand-total calculation stays `NOT_CHECKED` and `MISSING_TAX_AMOUNT` (`ERROR`) blocks confirmation.
   - All arithmetic checks run deterministically outside Gemini via `Decimal.js` across `INR`, `GBP`, `USD`, `EUR`, `AED`, `CAD`, `AUD`, `JPY` (0 decimals), and `SGD` with configurable currency rounding tolerance (`0.01`, or `1` for `JPY`, via `FINANCIAL_TOLERANCE_AMOUNT` / `FINANCIAL_TOLERANCE_GBP`), no cross-currency conversion, fail-closed `AMBIGUOUS_CURRENCY` for bare `$`/`¥`, separation of tax breakdown rows from net charges to prevent double-counting, and validation of explicitly documented negative discounts/fee reversals.
3. **Full-Stack Architecture & Access Modes (`PUBLIC_DEMO_MODE` vs. Protected Mode):**
   - Unified Next.js App Router full-stack app (`/` Upload, `/invoices` History, `/invoices/[id]` Review, `/api/workspace/*` BFF proxies, `/api/invoices/*` REST API, and `src/proxy.ts`), keeping `GEMINI_API_KEY`, `MONGODB_URI`, and `DEMO_ACCESS_TOKEN` strictly server-side (`0` `NEXT_PUBLIC_*` variables).
   - **Protected Mode (`PUBLIC_DEMO_MODE=false`, default):** Unauthenticated workspace access is permitted **only** when `NODE_ENV=development`, `ALLOW_LOCAL_DEV_BYPASS=true`, `VERCEL` is unset, and host is localhost (`localhost`, `127.0.0.1`, `[::1]`); deployed/non-local requests enforce HTTP Basic, Bearer, or `x-demo-token` auth (`401 UNAUTHORIZED`).
   - **Public Demo Mode (`PUBLIC_DEMO_MODE=true`):** Enables open evaluation without a browser sign-in prompt while maintaining privacy & abuse guards:
     - **Read Isolation:** Visitors see only uploads belonging to their HMAC-signed `HttpOnly` cookie (`ig_demo_session`) plus explicitly allowlisted baseline synthetic samples (`isPublicBaselineSample: true` or `PUBLIC_DEMO_BASELINE_IDS`). Unowned non-allowlisted records (`demoSessionHash: null, isPublicBaselineSample: false`) are never assumed public; requesting another session's private invoice returns `404 INVOICE_NOT_FOUND` (SSR `notFound()`).
     - **Direct API & Anti-Caching:** Direct `/api/invoices/*` routes still require `DEMO_ACCESS_TOKEN`; responses send `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0` and `Vary: Cookie, Authorization`.
4. **AI Extraction Mistake vs. Genuine Supplier Invoice Error (`discrepancyClassification`):**
   - Clerks select **AI Extraction Mistake** (`extraction_mistake`) only to correct transcription errors to match the printed document, preserving original `extractedData` separately from `correctedData`, then click **Revalidate** before confirming.
   - Clerks select **Genuine Supplier Invoice Error** (`supplier_error`) and click **Put on Hold**. Once marked `supplier_error`, confirmation is blocked server-side (`422 GENUINE_SUPPLIER_ERROR`) regardless of edits or `reviewNotes` until a replacement invoice is supplied. Baseline `PATCH` edits remain blocked (`403 RECORD_PROTECTED_IN_PUBLIC_DEMO`) in `PUBLIC_DEMO_MODE=true`.
5. **Privacy-Preserving Strict Duplicate Prevention:**
   - Level 1 checks SHA-256 `fileHash` (`EXACT_DUPLICATE_FILE`); Level 2 checks normalized `(vendorName, invoiceNumber)` (`RESCANNED_DUPLICATE`) and normalized `(vendorTaxId, invoiceNumber)` (`POSSIBLE_BUSINESS_DUPLICATE`), preserving leading zeros.
   - `action: "confirm"` is rejected (`409 DUPLICATE_INVOICE_CONFLICT`) whenever `duplicates.hasDuplicates` is `true` regardless of matched status or `reviewNotes`, backed by MongoDB partial unique indexes (`unique_reviewed_file_hash`, `unique_reviewed_vendor_invoice_number`).
   - In `PUBLIC_DEMO_MODE=true`, matches against another session's private invoice redact `matchedInvoiceId` (`"redacted"`), vendor identifiers, and filenames and render a generic privacy warning in the UI.
6. **`REVIEWED` Immutability & Known Public Baseline Deletion Limitation:**
   - Confirmed `REVIEWED` invoices remain immutable (`409 ALREADY_REVIEWED` / `409 REVIEWED_INVOICE_PROTECTED`) against modification and deletion on both frontend (disabled button) and backend (`status: { $ne: "REVIEWED" }`).
   - Visible unconfirmed (`status !== "REVIEWED"`) records can be deleted via the Invoice History Delete modal (`DELETE /api/workspace/invoices/[id]`), while hidden private records of other sessions return `404 INVOICE_NOT_FOUND`. **Known limitation:** In `PUBLIC_DEMO_MODE=true`, anonymous visitors can delete visible unreviewed (`BLOCKED`) baseline sample records (`1cb2cfa`), reducing baseline samples until re-seeded or switched to `PUBLIC_DEMO_MODE=false`.
7. **Concurrency, Mandatory Fields & Rate Limiting:** Mandatory fields default to `vendorName`, `invoiceNumber`, `invoiceDate`, `currency`, and `totalAmount` (missing optional fields report `NOT_CHECKED`); `confirm` requires `confirmVerification: true` plus `expectedVersion`/`expectedUpdatedAt` (`409 STALE_INVOICE_DATA`). Rate limits default to `60`/`60000` ms standard and `PUBLIC_UPLOAD_RATE_LIMIT_MAX=10` per `600000` ms for public demo uploads (in-memory per server instance).
