# InvoiceGuard — Full-Stack AI Invoice Verification System

Full-stack accounts payable verification application for **The Invoice That Almost Got Paid** (SmartDocs hiring challenge), built with Next.js App Router, React, TypeScript (strict mode), Tailwind CSS v4 (Google Stitch design), `@google/genai`, MongoDB Atlas / Mongoose, Zod, `Decimal.js`, and Vitest.

---

## The problem, in my words

A city council processes supplier invoices arriving as digital PDFs, scanned documents, multi-page statements, and mobile photos. When clerks manually re-key totals, dates, and invoice numbers into payment systems, three expensive failures happen repeatedly:

1. **AI or manual transcription mistakes** on blurry, rotated, or multi-page documents.
2. **Silent payment of genuine supplier arithmetic errors** (miscalculated line items, wrong subtotals/grand totals, missing tax assumed to be zero, unexplained negative adjustments, or ambiguous mixed tax bases).
3. **Duplicate payments** when the same invoice is re-uploaded under another filename or rescanned with a different file hash.

InvoiceGuard solves this as a full-stack pre-payment verification gate: Google Gemini transcribes visible document fields without guessing missing numbers or inventing confidence scores, a deterministic `Decimal.js` validation engine verifies financial math across currencies and tax structures, two-level duplicate detection checks stored records before confirmation, and human clerks inspect discrepancies side-by-side against the document to either fix **AI extraction mistakes** or hold **genuine supplier invoice errors**. It never auto-approves or initiates payments.

---

## Questions I asked (and the answers), and questions I'd still ask

*(No separate responses were received from the city council beyond the written challenge specification.)* See [`docs/QUESTIONS_AND_ASSUMPTIONS.md`](docs/QUESTIONS_AND_ASSUMPTIONS.md) for the complete separation of specification-answered items vs. open questions.

- **Answered by the written challenge specification:**
  1. Never auto-approve (`REVIEWED` requires explicit human verification; the system never initiates payments).
  2. Support PDF, JPEG, and PNG uploads up to 4 MB without storing raw uploaded document binaries permanently in the database.
  3. Never assume missing tax is zero (`null` remains unassumed).
- **Unanswered questions I'd still ask the council before production rollout:**
  1. Which ERP/finance ledger holds historical paid invoices so duplicate checks can extend beyond InvoiceGuard's MongoDB collection?
  2. How should tax registration numbers (`vendorTaxId`), zero-rated supplies, exempt items, and reverse-charge rules be validated against external registries?
  3. Is 2-way or 3-way PO/GRN matching required before `REVIEWED` confirmation?
  4. Should valid credit notes, retentions, and progress billings route to a dedicated accounts-payable adjustment queue?
  5. What document retention policy (encrypted WORM storage), SSO/RBAC segregation, dual-control thresholds, and soft-delete audit tombstones apply under municipal audit rules?

---

## Assumptions I made

1. **Missing tax never assumed zero:** When `taxAmount` is `null` without explicit tax-inclusive or zero-tax/tax-exempt wording, grand-total reconciliation is classified `NOT_CHECKED` and `MISSING_TAX_AMOUNT` (`ERROR`) blocks confirmation.
2. **AI Extraction Mistake vs. Genuine Supplier Invoice Error:** Clerks explicitly classify discrepancies via `discrepancyClassification`. Only AI transcription mistakes are corrected to match the paper invoice and revalidated; genuine supplier errors (`supplier_error`) are locked `ON_HOLD` and blocked from confirmation (`422 GENUINE_SUPPLIER_ERROR`) until a corrected replacement invoice is supplied.
3. **Strict Duplicate Confirmation Blocking:** Both Level 1 (`EXACT_DUPLICATE_FILE` SHA-256) and Level 2 (`RESCANNED_DUPLICATE` normalized vendor + invoice number; `POSSIBLE_BUSINESS_DUPLICATE` normalized vendor tax ID + invoice number, preserving leading zeros) block `action: "confirm"` (`409 DUPLICATE_INVOICE_CONFLICT`) regardless of `reviewNotes` or whether the matched record is `REVIEWED`, `BLOCKED`, `ON_HOLD`, or `POSSIBLE_DUPLICATE`. MongoDB partial unique indexes (`unique_reviewed_file_hash`, `unique_reviewed_vendor_invoice_number`) prevent concurrent `REVIEWED` duplicates atomically.
4. **Protected Deletion & Immutability for Audit Integrity:** Eligible unconfirmed records (`status !== "REVIEWED"`) can be deleted from Invoice History (`/invoices`) or `DELETE /api/invoices/[id]`, while confirmed `REVIEWED` invoices remain protected against modification or deletion (`409 REVIEWED_INVOICE_PROTECTED`) on both frontend and backend.
5. **Security Boundary (`PUBLIC_DEMO_MODE`, Local Dev, and Protected Mode):** Built as a workspace without extra login screens. `DEMO_ACCESS_TOKEN`, `GEMINI_API_KEY`, and `MONGODB_URI` stay strictly server-side.
   - **`PUBLIC_DEMO_MODE=false` (default):** Direct unauthenticated UI/workspace access is permitted **only** when `NODE_ENV=development`, `ALLOW_LOCAL_DEV_BYPASS=true`, `VERCEL` is unset, and host is `localhost`; deployed/non-local requests enforce HTTP Basic, Bearer, or `x-demo-token` authorization (`401`) via `src/proxy.ts` and `workspace-proxy.ts`.
   - **`PUBLIC_DEMO_MODE=true` (optional public synthetic demo):** Allows visitors to open `/`, `/invoices`, `/invoices/[id]`, and `/api/workspace/*` without a browser login prompt while maintaining strict session isolation and anti-caching headers (`Cache-Control: private, no-store...`, `Vary: Cookie, Authorization`): visitors only see invoices uploaded in their own signed `HttpOnly` session (`ig_demo_session`) plus explicitly allowlisted synthetic baseline samples (`isPublicBaselineSample: true` or `PUBLIC_DEMO_BASELINE_IDS` — unowned non-allowlisted records are hidden with `404`), requests for another session's private invoice return `404 INVOICE_NOT_FOUND`, cross-session duplicate matches preserve duplicate blocking while redacting `matchedInvoiceId`, filenames, and vendor details, direct `/api/invoices/*` calls still require `DEMO_ACCESS_TOKEN`, public uploads enforce strict rate limits (`PUBLIC_UPLOAD_RATE_LIMIT_MAX=10` per `PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS=600000` ms), and baseline records remain protected (`403 RECORD_PROTECTED_IN_PUBLIC_DEMO`).

---

## What I built and how to run it

### Full-Stack Architecture & Key Modules
- **Frontend — 3 Stitch UI Pages (`src/app/`, `src/components/`):**
  - **Upload Invoice (`/`):** Single-file drag-and-drop PDF/JPG/PNG intake (`4 MB` client & server magic-byte checks), live file preview, error preservation (`keepFile` on extraction failure), and ephemeral client-side preview blob caching.
  - **Invoice History (`/invoices`):** Searchable, filterable, paginated table (`7` columns: Invoice number, Vendor name, Invoice date, Total amount, Review status, Uploaded date, Action) with horizontal scrolling, dynamic multi-currency display, `View Invoice`, and a red **Delete** button (disabled for `REVIEWED` rows) opening a `document.body` React Portal confirmation modal (`max-w-[440px]`).
  - **Invoice Review (`/invoices/[id]`):** Split-screen document preview beside editable `effectiveData` (with immutable `extractedData` diff provenance), multi-currency formatting (`Intl.NumberFormat`), backend `reconciliationFormula`, printed vs. independently calculated totals, `Not Provided` / `Not Checked` clarity, duplicate match links, `PASSED`/`INFO`/`WARNING`/`ERROR`/`NOT_CHECKED` classifications, and **AI Extraction Mistake** vs. **Genuine Supplier Invoice Error** confirmation controls.
- **Validation, Extraction & Duplicate Engine (`src/services/`, `src/utils/`):**
  - `extraction.service.ts` — Prompt-injection-resistant Gemini multimodal extraction (`geminiExtractedInvoiceSchema` -> `responseJsonSchema`, `documentType`, `taxStructure`, line `amountBasis`/`itemType`, `taxBreakdown`, discounts/fees/shipping/adjustments/rounding, `sourceEvidence`, `AbortController` timeout, separate `429` / `503` / `504` errors, no automatic retry loops).
  - `validation.service.ts` — Deterministic `Decimal.js` reconciliation across `INR`, `GBP`, `USD`, `EUR`, `AED`, `CAD`, `AUD`, `JPY` (0 decimals), and `SGD` without auto-conversion or currency symbol hardcoding; prevents double-counting taxes/discounts/fees; permits documented negative discounts/fee reversals while rejecting unexplained negatives, contradictory signs, credit notes, non-invoices, and ambiguous `$`/`¥` symbols.
  - `duplicate.service.ts` & `invoice.service.ts` — SHA-256 + normalized supplier/tax-ID matching, optimistic concurrency (`version`/`updatedAt`), supplier-error and duplicate confirmation locks, and atomic guarded deletion (`deleteInvoiceById`).
- **API & Workspace Proxy Routes (`src/app/api/`, `src/proxy.ts`):**
  - Public diagnostics: `GET /api/health`
  - Token-authenticated REST API: `POST /api/invoices/extract`, `GET /api/invoices`, `GET /api/invoices/[id]`, `DELETE /api/invoices/[id]`, `PATCH /api/invoices/[id]/review`
  - Workspace BFF proxies: `/api/workspace/invoices*`

### Setup & Run Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Set MONGODB_URI, GEMINI_API_KEY, GEMINI_MODEL, DEMO_ACCESS_TOKEN
# Keep PUBLIC_DEMO_MODE=false for protected Basic Auth mode, or set PUBLIC_DEMO_MODE=true
# for open synthetic demo access (with session-scoped record protection and public upload rate limits).
# (Optional local-only convenience: ALLOW_LOCAL_DEV_BYPASS=true; keep false in deployments)

# 3. Start local development server
npm run dev

# 4. Run typecheck, tests, lint, and production build
npm run typecheck
npm run test
npm run lint
npm run build
```

See [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) for full request/response contracts and [`docs/InvoiceGuard.postman_collection.json`](docs/InvoiceGuard.postman_collection.json) for API testing.

---

## How I checked it works

- **TypeScript (`npm run typecheck`):** Passed with `0` errors.
- **Automated Tests (`npm run test`):** Passed **4 files, 43/43 tests** (`vitest run`): `tests/validation.test.ts` (`14`), `tests/duplicates.test.ts` (`8`, including cross-session/unowned duplicate detail redaction), `tests/extraction.test.ts` (`9`), and `tests/review.test.ts` (`12`, covering `DELETE /api/invoices/[id]`, `409 REVIEWED_INVOICE_PROTECTED`, duplicate/`GENUINE_SUPPLIER_ERROR` confirm blocking, `src/proxy.ts` + workspace proxy auth checks, `Cache-Control: private, no-store` / `Vary: Cookie` headers, and `PUBLIC_DEMO_MODE=true` session-scoped `404` read/write isolation, baseline allowlist `403` protection, and upload rate limiting).
- **ESLint (`npm run lint`):** Passed with `0` errors and `0` warnings.
- **Production Build (`npm run build`):** `next build --webpack` compiled cleanly (`exit 0`).
- **Live Backend & Persistence Probes:** Confirmed MongoDB Atlas persistence, live `gemini-3.5-flash-lite` extraction subset, `GET /invoices` `200 OK`, and `DELETE` protection returning `409 REVIEWED_INVOICE_PROTECTED` against a `REVIEWED` record.
- **Gap Disclosure:** Automated interactive end-to-end browser UI testing (clicking through upload, review edits, and the Delete modal inside a browser) was not completed after an earlier browser subagent stalled; all details and historical baseline snapshots are recorded in [`docs/VERIFICATION_LOG.md`](docs/VERIFICATION_LOG.md).

---

## How I used AI tools

- **ChatGPT:** Requirement analysis, architecture planning, prompt design, and synthetic invoice preparation.
- **Google Stitch:** Frontend UI/UX screen design, visual tokens, and layout hierarchy.
- **Google Antigravity:** Full-stack TypeScript coding, MongoDB/Gemini API integration, debugging (e.g., Tailwind v4 `--spacing-md` modal width collapse, Mongoose subdocument POJO fix), test authoring, and verification.
- **Google Gemini (`@google/genai`):** Runtime multimodal invoice data extraction only (never used to perform final payment calculations or approval decisions).

---

## What I'd do next with more time

1. **Automated Browser E2E Suite (Playwright):** Cover interactive upload -> review -> correction -> hold -> history search -> delete modal click flows end-to-end across desktop and mobile viewports.
2. **ERP Ledger Sync & 3-Way PO Matching:** Cross-check supplier master records, PO/receipt balances, and historical externally paid invoices.
3. **Enterprise Auth & WORM Archival:** Replace `DEMO_ACCESS_TOKEN` with SSO/RBAC (`Entra ID`), Redis-backed distributed rate limiting, soft-delete audit tombstones, and encrypted document archival.
4. **Complex Adjustment Workflows:** Support dedicated credit-note offsetting, retention/escrow schedules, and mixed net/gross invoice workflows.

---

## Demo

- **Deployed Application URL:** `[PLACEHOLDER: Add deployed Vercel/production URL here]`
- **3–5 Minute Walkthrough Video:** `[PLACEHOLDER: Add 3–5 minute Loom/YouTube/Drive demo video link here]`

### Actual Website Workflow

1. **Upload Invoice (`/`):** Drag and drop (or select) a clean synthetic invoice PDF/PNG (e.g., `tests/fixtures/verify-01-clean-unique.pdf`). Review the client-side file preview, then click **Extract & Verify Invoice**. Wait for Gemini extraction and deterministic server validation, then open the redirected `/invoices/[id]` page.
2. **Review Clean Invoice (`/invoices/[id]`):** Compare the document preview on the left with `effectiveData` on the right, inspect the backend `reconciliationFormula`, printed vs. independently calculated totals, validation checks (`PASSED`), confirm the verification checkbox, and click **Confirm Reviewed Invoice** to mark it `REVIEWED`.
3. **Inspect Errors, Ambiguities & Holds (`/invoices/[id]`):** Upload an invoice with a supplier math mismatch (e.g., `tests/fixtures/verify-02-wrong-total.pdf`) or missing mandatory invoice number (`tests/fixtures/verify-03-missing-invoice-number.pdf`). Observe `TOTAL_MISMATCH` / `MISSING_REQUIRED_FIELD` (`BLOCKED`) with confirmation disabled. Classify genuine document defects under **Genuine Supplier Invoice Error**, enter review notes explaining why the supplier bill is invalid, and click **Put on Hold** (`ON_HOLD`) so the invoice stays blocked until the supplier issues a corrected invoice (only genuine **AI Extraction Mistakes** should be corrected to match the printed PDF and revalidated).
4. **Verify Duplicate Blocking (`/invoices/[id]`):** Re-upload the same file under a new filename (`EXACT_DUPLICATE_FILE`) or a rescanned image of a stored invoice (`RESCANNED_DUPLICATE` / `POSSIBLE_BUSINESS_DUPLICATE`). Observe the Duplicate Detection alert card linking to the existing record and confirm that **Confirm Reviewed Invoice** remains blocked (`409 DUPLICATE_INVOICE_CONFLICT`).
5. **Search, Filter & Delete Eligible Drafts (`/invoices`):** Open Invoice History, filter by review status or search by vendor/invoice number, inspect multi-currency totals, click **View Invoice** to inspect any record, or click the red trash icon on an unconfirmed (`non-REVIEWED`) invoice to confirm deletion in the centered confirmation modal (`REVIEWED` rows keep Delete disabled to preserve audit and duplicate history).
