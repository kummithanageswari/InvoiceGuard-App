# Questions and Assumptions

This document clearly separates the original challenge specification, questions answered directly by the written challenge requirements, open questions still unanswered by the council, and our implementation assumptions and design decisions. (No external correspondence or verbal answers were received from the city council beyond the written challenge specification.)

---

## 1. Original Company Requirements (SmartDocs Hiring Challenge)

1. Process supplier invoices uploaded as PDF, JPEG, or PNG scans/photos (including blurry, rotated, and multi-page documents) with AI-assisted structured extraction.
2. Never auto-approve invoices for payment (`REVIEWED` must require explicit human review and confirmation; the system never initiates payments).
3. Independently verify all line-item, subtotal, tax, and grand-total calculations deterministically outside the LLM.
4. Detect exact-file duplicates and rescanned/re-uploaded business-level duplicates across stored records.
5. Never invent missing fields or silently assume missing tax is zero.
6. Provide a clear human review workflow where extracted values can be compared against the uploaded document, AI extraction mistakes can be corrected, and genuine supplier invoice errors cannot slip through as approved.
7. Keep credentials server-side, avoid persisting raw uploaded binaries on the server by default, and maintain a practical scope for the challenge.

---

## 2. Questions Answered by the Written Challenge Specification

1. **Can the system auto-approve clean invoices for payment?**
   - **Specification Answer:** No. Automated checks may mark an invoice `READY_FOR_REVIEW`, never `REVIEWED`. Explicit human confirmation (`confirmVerification: true`) is required, and no payment execution is performed.
2. **Which file formats and size limits apply?**
   - **Specification Answer:** PDF, JPEG, and PNG up to 4 MB, validated server-side via MIME type, byte length, and binary magic-number signatures (`application/pdf`, `image/jpeg`, `image/png`).
3. **Should original uploaded document binaries be stored permanently in the database?**
   - **Specification Answer:** No. Uploaded binaries are processed in memory and hashed with SHA-256 without storing raw files in MongoDB (in-browser session preview cache is ephemeral on the client only).
4. **What if tax is missing on an invoice?**
   - **Specification Answer:** Missing tax must never be assumed to be zero unless explicitly tax-inclusive or explicitly zero-tax/exempt.

---

## 3. Unanswered Questions for the City Council (Open Before Production Rollout)

These questions remain open and unconfirmed by the council:

1. **ERP / Payment Ledger Integration:** Which external ERP or finance system (e.g., SAP, Oracle, Civica, Agresso) is the authoritative ledger for historical paid invoices so duplicate checks can extend beyond InvoiceGuard's own MongoDB collection?
2. **Tax Regimes & Registration Validation:** Should tax registration identifiers (`vendorTaxId`: UK VAT, India GSTIN, UAE TRN, etc.) be validated against government registries (e.g., HMRC/GSTN), and how should reverse-charge or domestic construction (CIS) tax invoices be routed?
3. **Purchase Order (PO) Matching:** Is automated 2-way or 3-way matching against an approved PO/GRN register required prior to `REVIEWED` confirmation?
4. **Credit Notes & Supplier Error Workflows:** Should verified credit notes, refund memos, retentions, and progress billings enter a separate accounts-payable adjustment queue instead of remaining blocked or on hold?
5. **Document Retention & Statutory Audit Policy:** How long must extracted records and original PDFs be archived in encrypted WORM object storage for municipal audit compliance?
6. **Identity, Authentication & Segregation of Duties:** Which enterprise SSO/IdP (e.g., Microsoft Entra ID) governs clerks vs. approvers, and should dual-control ("four-eyes") approval apply above a configurable monetary threshold?
7. **Deletion & Retention Governance:** Under production audit rules, should unconfirmed drafts (`READY_FOR_REVIEW`, `BLOCKED`, `NEEDS_REVIEW`, `ON_HOLD`) be soft-deleted with an audit tombstone rather than hard-deleted from MongoDB?

---

## 4. Implementation Assumptions and Design Decisions

1. **Full-Stack Architecture & Access Control:** Built as a unified Next.js App Router full-stack app with three Stitch UI pages (`/`, `/invoices`, `/invoices/[id]`), server BFF proxies (`/api/workspace/*`), and `src/proxy.ts` keeping `GEMINI_API_KEY`, `MONGODB_URI`, and `DEMO_ACCESS_TOKEN` strictly server-side. Direct unauthenticated access to `/`, `/invoices`, `/invoices/[id]`, and `/api/workspace/*` is enabled **only** when explicitly configured for local development (`NODE_ENV=development`, `ALLOW_LOCAL_DEV_BYPASS=true`, non-Vercel, and `localhost` host); deployed/non-local requests enforce HTTP Basic, Bearer, or `x-demo-token` authorization (`401 UNAUTHORIZED`).
2. **Multi-Currency Precision Without Auto-Conversion:** Supports `INR`, `GBP`, `USD`, `EUR`, `AED`, `CAD`, `AUD`, `JPY` (0 decimals), and `SGD` via `Intl.NumberFormat` and `Decimal.js` using currency-specific precision (`1` tolerance for `JPY`, `0.01` for 2-decimal currencies; configurable via options/`FINANCIAL_TOLERANCE_AMOUNT`). No currency conversion is performed, bare ambiguous symbols (`$`, `¥`) fail closed as `AMBIGUOUS_CURRENCY`, and mixed-currency documents are flagged `MIXED_CURRENCY_INVOICE`.
3. **AI Extraction Mistake vs. Genuine Supplier Invoice Error (`discrepancyClassification`):**
   - When the supplier's printed document is valid and Gemini misread a field, clerks select **AI Extraction Mistake**, fix the field to match the original document, click **Revalidate**, and then **Confirm Reviewed Invoice** (while preserving `extractedData` separately from `correctedData`).
   - When the supplier's actual invoice contains bad math, missing mandatory identifiers, or invalid charges, clerks select **Genuine Supplier Invoice Error** and place it **On Hold** (`discrepancyClassification: "supplier_error"`). Once flagged `supplier_error`, the server permanently blocks `action: "confirm"` (`422 GENUINE_SUPPLIER_ERROR`) even if modified numbers or `reviewNotes` are submitted directly via API; a corrected replacement invoice from the supplier is required.
4. **Strict Duplicate Prevention (Current Behavior):**
   - Level 1 matches SHA-256 `fileHash` (`EXACT_DUPLICATE_FILE`); Level 2 matches normalized `(vendorName, invoiceNumber)` (`RESCANNED_DUPLICATE`) and normalized `(vendorTaxId, invoiceNumber)` (`POSSIBLE_BUSINESS_DUPLICATE`), preserving leading zeros in `invoiceNumber`.
   - `action: "confirm"` is strictly rejected (`409 DUPLICATE_INVOICE_CONFLICT`) whenever `duplicates.hasDuplicates` is `true` — regardless of whether the matched record is `REVIEWED`, `BLOCKED`, `ON_HOLD`, or `POSSIBLE_DUPLICATE` — and **cannot** be bypassed via `reviewNotes`. MongoDB partial unique indexes (`unique_reviewed_file_hash`, `unique_reviewed_vendor_invoice_number`) provide an atomic DB backstop against concurrent `REVIEWED` confirmations.
5. **Protected Deletion on Invoice History:** Only non-`REVIEWED` records can be deleted from `/invoices` or `DELETE /api/invoices/[id]`. Confirmed `REVIEWED` records are protected on both frontend (disabled button) and backend (atomic `status: { $ne: "REVIEWED" }` check returning `409 REVIEWED_INVOICE_PROTECTED`) to preserve duplicate detection and audit history.
6. **Validation Classifications & Mandatory Fields:** Every check and issue maps to `PASSED`, `INFO`, `WARNING`, `ERROR`, or `NOT_CHECKED`. Mandatory fields default to `vendorName`, `invoiceNumber`, `invoiceDate`, `currency`, and `totalAmount` (configurable); optional fields (`dueDate`, `purchaseOrderNumber`, `vendorTaxId`, itemized quantities/unit prices on service invoices) mark missing checks as `NOT_CHECKED` rather than errors. Mixed net/gross tax structures (`taxStructure: "mixed"`), `credit_note`/`refund` documents, and `non_invoice` documents cannot be confirmed as ordinary payable invoices.
7. **Concurrency & Rate Limiting:** `confirm` requires `confirmVerification: true` plus `expectedVersion` or `expectedUpdatedAt` (`409 STALE_INVOICE_DATA` on stale edits). Rate limiting uses an in-memory per-IP store suitable for demo/single-instance operation.
