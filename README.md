# The Invoice That Almost Got Paid: Kummitha Venkata Nageswari

**InvoiceGuard** is a full-stack AI accounts payable invoice verification system built for the **SmartDocs Associate Developer — Early Careers** hiring challenge, using Next.js App Router, React, TypeScript (strict mode), Tailwind CSS v4 (Google Stitch design), `@google/genai`, MongoDB Atlas / Mongoose, Zod, `Decimal.js`, and Vitest.

- **GitHub Repository:** https://github.com/kummithanageswari/InvoiceGuard-App
- **Live Application:** https://invoiceguard-app.vercel.app/

---

## The problem, in my words

A city council accounts payable team receives supplier invoices across digital PDFs, rotated or blurry scans, multi-page statements, and mobile camera photos. When clerks rely solely on manual entry or unverified OCR, three expensive failures occur repeatedly:

1. **Silent AI or manual transcription mistakes** on degraded scans, skewed tables, or multi-page documents.
2. **Payment of genuine supplier invoice errors** (bad line-item or grand-total arithmetic, missing tax silently treated as zero, unexplained negative adjustments, or ambiguous mixed tax structures).
3. **Duplicate invoice payments** when the same document is uploaded again under another filename or rescanned with a different file hash.

InvoiceGuard solves this as a pre-payment verification gate rather than an auto-approval engine: Google Gemini extracts only visible structured fields without guessing missing numbers or inventing confidence scores, a deterministic `Decimal.js` validation engine reconciles financial arithmetic across currencies and tax bases, two-level SHA-256 and business-identifier duplicate detection checks stored records, and human clerks inspect discrepancies side-by-side against the document to correct **AI extraction mistakes** or hold **genuine supplier invoice errors**. It never auto-approves or initiates payments.

---

## Questions I asked (and the answers), and questions I'd still ask

*(No separate responses or answers were received from the city council beyond the written challenge scenario.)* See [`docs/QUESTIONS_AND_ASSUMPTIONS.md`](docs/QUESTIONS_AND_ASSUMPTIONS.md) for the strict separation of written challenge requirements, unanswered questions, and our own implementation decisions.

- **Unanswered questions I'd still ask the council before production rollout:**
  1. **ERP & Historical Paid Invoices:** Which external ERP/ledger system holds historical paid invoices so duplicate checks can extend beyond InvoiceGuard's MongoDB collection?
  2. **Document Retention & Binary Storage Policy:** Must raw uploaded PDF/image binaries be archived in encrypted WORM storage for statutory audit periods, rather than kept ephemeral during processing?
  3. **Upload Format & Size Policy:** Are additional file types (e.g., TIFF scans, multi-page ZIP bundles) or files larger than `4 MB` expected in production?
  4. **Missing Tax, Zero-Rated & Registry Rules:** Should missing tax fields ever follow default statutory rates per category, and should supplier tax IDs (`vendorTaxId`) be verified against external tax registries?
  5. **PO Matching, Credit Notes & Governance:** Is 2-way or 3-way PO/GRN matching required before `REVIEWED` confirmation, how should credit notes/retentions be routed, and what SSO/RBAC, dual-control thresholds, and soft-delete audit rules apply?

---

## Assumptions I made

All technical thresholds and validation rules below are **implementation decisions** designed for safety and practicality:

1. **Upload Constraints & Non-Persistent Binary Handling (`4 MB`, `PDF`/`JPEG`/`PNG`):** Single uploads are capped at `4 MB` (aligned with Vercel's `4.5 MB` serverless payload limit) and validated client- and server-side by MIME type and binary magic bytes (`PDF`, `JPEG`, `PNG`). Raw binaries are hashed via SHA-256 in memory and kept in an ephemeral browser preview cache rather than stored permanently in MongoDB.
2. **Missing Tax Never Assumed Zero (`Decimal.js` Rules):** Without explicit council tax-default rules, when `taxAmount` is `null` and the invoice is neither explicitly tax-inclusive nor zero-tax/exempt, grand-total calculation is marked `NOT_CHECKED` and `MISSING_TAX_AMOUNT` (`ERROR`) blocks confirmation.
3. **Deterministic Validation & Multi-Currency Precision:** All arithmetic is checked outside Gemini using `Decimal.js` across `INR`, `GBP`, `USD`, `EUR`, `AED`, `CAD`, `AUD`, `JPY` (0 decimals), and `SGD` with currency-specific rounding tolerances (`0.01`, or `1` for `JPY`, configurable), zero auto-conversion, fail-closed `AMBIGUOUS_CURRENCY` for bare `$`/`¥`, and double-counting protection on separated tax lines.
4. **AI Extraction Mistake vs. Genuine Supplier Invoice Error:** Clerks classify discrepancies via `discrepancyClassification`. Only AI transcription mistakes matching the original printed invoice may be corrected and revalidated (preserving `extractedData` separately from `correctedData`); genuine supplier errors (`supplier_error`) are locked `ON_HOLD` and blocked from confirmation (`422 GENUINE_SUPPLIER_ERROR`).
5. **Strict Duplicate Confirmation Blocking:** Both Level 1 (`EXACT_DUPLICATE_FILE` SHA-256) and Level 2 (`RESCANNED_DUPLICATE` normalized supplier name + invoice number; `POSSIBLE_BUSINESS_DUPLICATE` normalized supplier tax ID + invoice number, preserving leading zeros) block `action: "confirm"` (`409 DUPLICATE_INVOICE_CONFLICT`) regardless of `reviewNotes`. MongoDB partial unique indexes (`unique_reviewed_file_hash`, `unique_reviewed_vendor_invoice_number`) prevent concurrent `REVIEWED` duplicates atomically.
6. **Public Demo Isolation, Immutability & Known Baseline Deletion Limitation:** Secrets stay server-side (`0` `NEXT_PUBLIC_*` variables). When `PUBLIC_DEMO_MODE=false` (default), non-local access enforces HTTP Basic, Bearer, or `x-demo-token` auth (`401`). When `PUBLIC_DEMO_MODE=true`:
   - Visitors use `/`, `/invoices`, `/invoices/[id]`, and `/api/workspace/*` without a sign-in prompt while `Cache-Control: private, no-store` and `Vary: Cookie, Authorization` headers prevent shared CDN caching.
   - Read visibility is restricted to the caller's HMAC-signed `HttpOnly` session (`ig_demo_session`) plus explicitly allowlisted synthetic baseline samples (`isPublicBaselineSample: true` or `PUBLIC_DEMO_BASELINE_IDS` — `8` verified synthetic/non-confidential records). Private cross-session requests return `404 INVOICE_NOT_FOUND` (SSR `notFound()`), and cross-session duplicate matches redact IDs, vendor details, and filenames.
   - `REVIEWED` records remain immutable (`409`) against both modification and deletion, and baseline `PATCH` edits remain blocked (`403`). **Known limitations:**
     1. **Unreviewed baseline deletion:** Because the History Delete action allows any visitor to delete visible unconfirmed (`status !== "REVIEWED"`) records (`1cb2cfa`), anonymous visitors in `PUBLIC_DEMO_MODE=true` can delete unreviewed (`BLOCKED`) baseline sample records unless protected mode (`PUBLIC_DEMO_MODE=false`) is enabled.
     2. **Cross-session duplicate existence signal:** Redacted duplicate matches hide `matchedInvoiceId`, filenames, and vendor details, while `hasDuplicates: true` / `EXACT_DUPLICATE_FILE` still signals that a matching file hash or business identifier exists elsewhere in the database; switch `PUBLIC_DEMO_MODE=false` whenever strict multi-tenant secrecy is required.

---

## What I built and how to run it

### Full-Stack Architecture & Key Modules

- **Frontend — 3 Google Stitch Pages (`src/app/`, `src/components/`):**
  - **Upload Invoice (`/`):** Initially shows only the upload dropzone, supported file formats (`PDF`, `JPG`, `JPEG`, `PNG`, max `4 MB`), instructions, and synthetic-only public demo notice. After a valid file passes browser size, MIME, and magic-byte validation, conditionally renders **Document Preview** and **Extract Invoice Data** (restoring the initial layout on **Remove file** and preserving file selection on AI failures via `keepFile`).
  - **Invoice History (`/invoices`):** Displays the synthetic-only public demo notice, search bar, status filter, pagination, horizontally scrollable `7`-column table with `Intl.NumberFormat` multi-currency totals, **View Invoice**, and a red **Delete** icon (disabled for `REVIEWED` rows) backed by a `document.body` React Portal confirmation modal (`w-full max-w-[440px]`).
  - **Invoice Review (`/invoices/[id]`):** Split-screen document preview beside editable `effectiveData` (preserving original `extractedData` separately), `Intl.NumberFormat` display, backend `reconciliationFormula`, printed vs. calculated totals, `Not Provided` / `Not Checked` clarity, duplicate alerts (linking to visible baseline/own references or displaying a generic privacy warning for redacted cross-session matches), validation badges (`PASSED`, `INFO`, `WARNING`, `ERROR`, `NOT_CHECKED`), and **AI Extraction Mistake** vs. **Genuine Supplier Invoice Error** confirmation controls (**Revalidate**, **Put on Hold**, **Confirm Reviewed Invoice**).
- **Backend Extraction, Validation & Duplicate Engine (`src/services/`, `src/utils/`):**
  - `extraction.service.ts` — Prompt-injection-resistant Gemini multimodal extraction (`geminiExtractedInvoiceSchema` -> `responseJsonSchema`, `documentType`, `taxStructure`, line `amountBasis`/`itemType`, `taxBreakdown`, discounts/fees/shipping/adjustments/rounding, `sourceEvidence`, `AbortController` timeout, separate `429`/`502`/`503`/`504` errors, single-shot requests).
  - `validation.service.ts` — Deterministic `Decimal.js` reconciliation engine across `9` currencies, independent of Gemini.
  - `duplicate.service.ts` & `invoice.service.ts` — Global Level 1/Level 2 duplicate detection with cross-session redaction, `isInvoiceVisibleToCaller` filtering, optimistic concurrency (`version`/`updatedAt`), supplier-error and duplicate confirmation locks, and atomic `deleteInvoiceById`.
- **API & Security Layers (`src/app/api/`, `src/proxy.ts`):**
  - Diagnostics: `GET /api/health`
  - Token-authenticated REST API (`/api/invoices/*`): `POST /api/invoices/extract`, `GET /api/invoices`, `GET /api/invoices/[id]`, `DELETE /api/invoices/[id]`, `PATCH /api/invoices/[id]/review`
  - Workspace BFF proxies (`/api/workspace/invoices*`) with same-origin CSRF checks, `ig_demo_session` cookies, and `src/proxy.ts`.

### Prerequisites & Local Setup

- **Node.js:** `v24.19.0` verified (Next.js `16.5.1` requires Node.js `>= 20.9`)
- **npm:** `11.17.0` verified

Copy `.env.example` to `.env` and set required secrets locally (never commit `.env`):

| Variable | Required | Default / Example | Purpose |
|---|---|---|---|
| `MONGODB_URI` | Yes | `mongodb+srv://...` | MongoDB Atlas connection string |
| `MONGODB_DB_NAME` | No | `invoiceguard` | Optional target database name override |
| `GEMINI_API_KEY` | Yes | Server secret | Google Gemini API key (server-side only) |
| `GEMINI_MODEL` | Yes | `gemini-3.5-flash-lite` | Active Gemini model used in deployment |
| `GEMINI_TIMEOUT_MS` | No | `55000` (`<= 120000`) | Extraction timeout in ms (`55000` fits Vercel `maxDuration = 60`) |
| `DEMO_ACCESS_TOKEN` | Yes | Min 8 chars secret | Protects `/api/invoices/*`, Basic/Bearer auth, and signs `ig_demo_session` |
| `ALLOW_LOCAL_DEV_BYPASS` | No | `false` | Set `true` only for local dev convenience on `localhost` |
| `PUBLIC_DEMO_MODE` | No | `false` | `false` enforces Basic/Bearer auth; `true` enables public synthetic demo |
| `PUBLIC_DEMO_BASELINE_IDS` | No | `""` | Optional comma-separated 24-hex baseline invoice IDs |
| `FINANCIAL_TOLERANCE_GBP` | No | `0.01` | Rounding tolerance (`FINANCIAL_TOLERANCE_AMOUNT` also checked) |
| `RATE_LIMIT_MAX_REQUESTS` | No | `60` | Standard per-IP request limit per window |
| `RATE_LIMIT_WINDOW_MS` | No | `60000` | Standard rate-limit window (ms) |
| `PUBLIC_UPLOAD_RATE_LIMIT_MAX` | No | `10` | Public demo max uploads per IP per window |
| `PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS` | No | `600000` | Public demo upload window (10 min in ms) |

```bash
# 1. Clone repository and enter project directory
git clone https://github.com/kummithanageswari/InvoiceGuard-App.git
cd InvoiceGuard-App

# 2. Install dependencies
npm install

# 3. Configure environment variables (update MONGODB_URI, GEMINI_API_KEY, DEMO_ACCESS_TOKEN)
cp .env.example .env

# 4. Start local development server (http://localhost:3000)
npm run dev

# 5. Run verification checks
npm run lint
npm run typecheck
npm run test
npm run build
```

See [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) and [`docs/InvoiceGuard.postman_collection.json`](docs/InvoiceGuard.postman_collection.json) for request/response contracts.

---

## How I checked it works

- **Mocked Automated Verification (`npm run lint`, `typecheck`, `test`, `build`):**
  - `npm run lint` (`eslint .`): Passed (`0` errors, `0` warnings).
  - `npm run typecheck` (`tsc --noEmit`): Passed (`exit 0`).
  - `npm run test` (`vitest run`): Passed **4 files, 43/43 tests** using mocked Gemini responses and mocked Mongoose models (`tests/validation.test.ts`: `14`; `tests/duplicates.test.ts`: `8`; `tests/extraction.test.ts`: `9`; `tests/review.test.ts`: `12` covering `PUBLIC_DEMO_MODE` `404` session isolation, baseline `403` `PATCH` protection, visible unconfirmed `DELETE` `200` + `REVIEWED` `409` protection, duplicate/supplier-error locks, `429` upload rate limits, `Cache-Control: private, no-store` headers, and protected `PUBLIC_DEMO_MODE=false` mode).
  - `npm run build` (`next build --webpack`): Passed (`exit 0`).
- **Live Production, Gemini & MongoDB Verification (`2026-12-10`):**
  - Ran live synthetic production verification on `https://invoiceguard-app.vercel.app/` after deployment of `1cb2cfa` (`PUBLIC_DEMO_MODE=true`): verified `GET /api/health?checkGemini=true` (`200 OK`, `gemini-3.5-flash-lite`), baseline history/search/filter (`7` visible baseline samples, `Cache-Control: private, no-store...`, `Vary: Cookie, Authorization`, `403` baseline `PATCH` guard, `409` `REVIEWED` delete guard), live clean invoice extraction (`120.00 GBP`, `READY_FOR_REVIEW` -> confirmed `REVIEWED` -> `409` delete guard), incorrect total detection (`TOTAL_MISMATCH` `BLOCKED`), missing invoice number (`MISSING_REQUIRED_FIELD` `BLOCKED`), independent two-session cross-session privacy (Session B received `404` on `/api/workspace/invoices/[id]`, `PATCH`, and `DELETE`, zero Session A records listed, exact-file duplicate redacted `matchedInvoiceId: "redacted"` / `matchedVendorName: null` / `matchedFilename: "Protected record (redacted)"`), and own-session rescanned `BUSINESS_IDENTIFIER` duplicate (`RESCANNED_DUPLICATE`).
  - **Post-Remediation MongoDB Least-Privilege & Live Read/Write Verification (`2026-12-10`):** Confirmed via MongoDB `connectionStatus` that `invoiceguard_user@admin` holds only `readWrite` on `invoiceguard` and no longer holds `atlasAdmin` privileges (`hasAtlasAdmin: false`). Verified live Vercel production database read/write operations using a unique synthetic invoice (`DB-RW-792303`, `60.00 GBP`): `POST /api/workspace/invoices/extract` returned `201` (`READY_FOR_REVIEW`, following one transient `503` on the initial attempt), `GET /api/workspace/invoices/[id]` returned `200`, and cleanup `DELETE /api/workspace/invoices/[id]` returned `200`, leaving all `7` existing visible baseline samples intact.
  - Historical Phase 1 (`7` fixtures) and Phase 2 (`INR` GST & tax-inclusive) Gemini runs plus full details are recorded in [`docs/VERIFICATION_LOG.md`](docs/VERIFICATION_LOG.md).
  - Repository & DB security scan (`2026-12-10`): confirmed `0` real credentials or `.env` files in tracked files or Git commit history, `.gitignore` ignores `.env*`, and `render.yaml` remains untracked.
- **Unverified Functionality & Remaining Submission Blockers:**
  - **Interactive Browser UI / Mobile & Desktop Responsiveness (`NOT TESTED` live):** Interactive client-side PDF preview rendering, Delete modal click-through, and CSS viewport responsiveness were not verified in a live browser (`webview_browser` awaited interactive origin permission and was canceled; server-rendered HTML checks confirmed initial Upload preview hiding, synthetic notices, and `disabled` `REVIEWED` buttons). Also note that SSR `GET /invoices/[id]` for another session's private invoice streams the `loading.tsx` shell with HTTP `200` status wrapping the 404 Not Found UI (zero private fields leaked), while `/api/workspace/invoices/[id]` returns HTTP `404`.
  - **GitHub Repository Accessibility (`200` Public):** Verified `https://github.com/kummithanageswari/InvoiceGuard-App` returns HTTP `200` to unauthenticated visitors.
  - **Demo Video Link Placeholder:** Walkthrough video recording URL is still pending.

---

## How I used AI tools

- **ChatGPT:** Requirement analysis, architecture planning, extraction prompt design, and synthetic invoice preparation.
- **Google Stitch:** Frontend UI/UX screen design, visual tokens, and layout hierarchy.
- **Google Antigravity:** Full-stack TypeScript coding, MongoDB/Gemini API integration, debugging (Tailwind v4 `--spacing-md` modal width collapse, Mongoose subdocument `toObject()` fix, cross-session read isolation), test authoring, and documentation verification.
- **Google Gemini (`@google/genai`):** Runtime multimodal invoice extraction only (deterministic `Decimal.js` arithmetic and human verification control all validation and confirmation decisions).

---

## What I'd do next with more time

1. **Automated Browser E2E Suite (Playwright):** Cover conditional upload preview, review edits, holds, history filtering, and Delete modal flows across viewports.
2. **Baseline Reset Guard & Distributed Rate Limiting:** Protect baseline samples from public deletion via reset/seed controls, and replace in-memory rate limits with Redis/Upstash.
3. **ERP Ledger Sync & 3-Way PO Matching:** Integrate external paid-invoice ledgers and automated PO/GRN matching.
4. **Enterprise Auth & WORM Archival:** Replace shared `DEMO_ACCESS_TOKEN` with SSO/RBAC (`Entra ID`), dual-control approval rules, soft-delete tombstones, and encrypted document storage.

---

## Demo

- **Live Deployed Application:** https://invoiceguard-app.vercel.app/
- **GitHub Repository:** https://github.com/kummithanageswari/InvoiceGuard-App
- **3–5 Minute Walkthrough Video:** `[PLACEHOLDER: Add 3–5 minute Loom/YouTube/Drive demo video link here once recorded]`

### Website Workflow Walkthrough

1. **Upload Invoice (`/`):** Initially shows only the dropzone, supported file rules (`PDF`, `JPG`, `JPEG`, `PNG`, max `4 MB`), and synthetic-only public demo notice. Selecting a valid synthetic invoice renders **Document Preview** and **Extract Invoice Data** (**Remove file** restores the initial view).
2. **Review Clean Invoice (`/invoices/[id]`):** Compare the preview with `effectiveData`, inspect `reconciliationFormula`, printed vs. calculated totals, and validation badges (`PASSED`), check confirmation, and click **Confirm Reviewed Invoice** (`REVIEWED`).
3. **Hold Genuine Errors vs. Fix Extraction Mistakes (`/invoices/[id]`):** Upload an invoice with wrong math or missing required identifiers. Use **AI Extraction Mistake** only to fix AI OCR misreads matching the paper document and click **Revalidate**; use **Genuine Supplier Invoice Error** with review notes and click **Put on Hold** (`ON_HOLD`) to keep invalid supplier bills blocked.
4. **Duplicate Detection (`/invoices/[id]`):** Upload a file matching a stored SHA-256 hash (`EXACT_DUPLICATE_FILE`) or normalized business identifier (`RESCANNED_DUPLICATE` / `POSSIBLE_BUSINESS_DUPLICATE`). Baseline/own duplicates link to the original record while blocking confirmation (`409 DUPLICATE_INVOICE_CONFLICT`); cross-session private duplicates show a generic privacy-restricted warning.
5. **Invoice History (`/invoices`):** Search, filter by status, paginate across allowlisted baseline samples and current-session uploads, open **View Invoice**, or delete eligible unconfirmed (`non-REVIEWED`) rows (`REVIEWED` rows keep Delete disabled).
