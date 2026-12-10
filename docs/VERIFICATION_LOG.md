# Verification Log

Last updated: 2026-12-10

---

## 0. Public-Access Security Audit & Cross-Session Read Isolation Remediation (`2026-12-09` -> `2026-12-10`)

### Pre-Patch Live Production Audit (`2026-12-09`, `https://invoiceguard-app.vercel.app/`)
Conducted against the earlier live Vercel production deployment (`PUBLIC_DEMO_MODE=true`) and MongoDB Atlas cluster on `2026-12-09` using non-destructive read probes, two independent isolated HTTP cookie-jar sessions (`Session A` and `Session B`), direct REST API calls, malformed/oversized file upload checks, and live synthetic upload + duplicate + cleanup checks (zero pre-existing records modified or deleted).

> **Post-Patch Live Production Verification (`2026-12-10` on `https://invoiceguard-app.vercel.app/` after `1cb2cfa`):**
> Live non-destructive two-session HTTP API & SSR verification passed after Vercel deployment (`PUBLIC_DEMO_MODE=true`):
> - **Health & Active Model:** `GET /api/health?checkGemini=true` -> `200 OK` (`database: up`, `gemini.model: "gemini-3.5-flash-lite"`, `supportsDocumentInput: true`, `supportsStructuredOutput: true`).
> - **History, Search, Filters & Caching Headers:** `GET /api/workspace/invoices` -> `200 OK` (`7` baseline samples visible during run — `1` unreviewed baseline sample had already been deleted in public demo mode; `?q=Thames&status=REVIEWED` -> `filteredCount: 1`; `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0`; `Vary: Cookie, Authorization`). Baseline `PATCH` returned `403 RECORD_PROTECTED_IN_PUBLIC_DEMO`; `REVIEWED` `DELETE` returned `409 REVIEWED_INVOICE_PROTECTED`.
> - **Live Synthetic Extractions, Validation & Confirmation:**
>   - Clean synthetic PDF (`fin-clean-*.pdf`, GBP `100.00 + 20.00 = 120.00`) -> `201 Created`, `calculatedTotal: "120.00"`, `overallState: "passed"`, `READY_FOR_REVIEW`, issued `HttpOnly` `ig_demo_session` cookie -> confirmed `REVIEWED` (`200 OK`) -> subsequent `DELETE` returned `409 REVIEWED_INVOICE_PROTECTED`. *(This single synthetic test record `6b1a37ffdbd6185dc73f1f9c` remains private to Session A's cookie.)*
>   - Wrong total PDF (`fin-wrong-*.pdf`, `100 + 20` vs `155.00`) -> `201 Created`, `BLOCKED` (`EXTRACTION_WARNING`, `TOTAL_MISMATCH`), cleaned up via `DELETE` (`200`).
>   - Missing invoice number PDF (`fin-missing-*.pdf`) -> `201 Created`, `invoiceNumber: null`, `BLOCKED` (`MISSING_REQUIRED_FIELD`), cleaned up via `DELETE` (`200`).
> - **Two-Session Cross-Session Privacy & Duplicate Redaction (`Session A` vs. `Session B`):**
>   - Session B received `404 INVOICE_NOT_FOUND` on `GET /api/workspace/invoices/<sessionA_id>`, `PATCH`, and `DELETE`, and `<sessionA_id>` was omitted from Session B's history list. On SSR `GET /invoices/<sessionA_id>`, Next.js streaming (`loading.tsx`) returned HTTP `200` wrapping the 404 Not Found boundary (`containsNotFound: true`, zero private vendor/invoice fields leaked).
>   - Session B uploading exact duplicate bytes (`fin-copy-*.pdf`) triggered `BLOCKED` with `hasDuplicates: true`, `hasReviewedDuplicate: true`, `isRedacted: true`, `matchedInvoiceId: "redacted"`, `matchedVendorName: null`, and `matchedFilename: "Protected record (redacted)"`, then cleaned up via `DELETE` (`200`).
>   - Session A uploading a rescanned PDF (`fin-rescan-*.pdf`, different bytes, same supplier & invoice number) triggered `BUSINESS_IDENTIFIER` / `RESCANNED_DUPLICATE` with `isRedacted: false` linking to its own `<sessionA_id>`, then cleaned up via `DELETE` (`200`).
> - **Repository Secret Scan & UI Gap:** All tracked files and all Git commits were scanned with `0` real credentials or `.env` files found (`tests/*.test.ts` use fake `cluster.example.net` test strings). Live interactive Chromium click-through (`webview_browser` awaiting origin approval, canceled) for client-side PDF preview, Delete modal interaction, and desktop/mobile viewport responsiveness was **NOT TESTED** in a live browser (SSR HTML markers verified via `fetch`). `https://github.com/kummithanageswari/InvoiceGuard-App` now returns HTTP `200` publicly.
> - **Post-Remediation MongoDB Least-Privilege & Live Read/Write Verification (`2026-12-10`):** After the manual Atlas database user update, direct MongoDB `connectionStatus` confirmed `invoiceguard_user@admin` holds only `readWrite` on `invoiceguard` (`hasAtlasAdmin: false`, `hasReadWriteInvoiceguard: true`). End-to-end live database read/write operations on `https://invoiceguard-app.vercel.app/` were verified with a unique synthetic PDF (`db-rw-792303.pdf`, `Invoice Number: DB-RW-792303`, `60.00 GBP`): following one initial transient `503` on `/api/workspace/invoices/extract`, retry returned `201` (`READY_FOR_REVIEW`, calculated total `60.00`), `GET /api/workspace/invoices/[id]` returned `200`, and cleanup `DELETE /api/workspace/invoices/[id]` returned `200`, leaving all `7` existing visible baseline records untouched.

### Audit Summary Matrix

| # | Security Check | Status | Observed Evidence |
|---|---|---|---|
| **1** | Public visitor access without sign-in prompt | **PASS** | `GET /`, `GET /invoices`, `GET /api/health`, and `GET /api/workspace/invoices` returned `200 OK` with no `WWW-Authenticate` challenge. |
| **2** | Existing MongoDB records are non-confidential synthetic data | **PASS** | Audited all `7` records in `invoiceguard.invoices`: all use synthetic vendors (`Thames Valley Civil Supplies Ltd.`, `Cotswold Water Infrastructure Ltd.`, `Sample Oak Office Supplies`, `Sample Cedar Print Services`, `Sample Lotus Stationery`, `Sample Fern Maintenance`), `vendorTaxId: null`, and sample addresses. |
| **3** | Prevent unauthorized modify/delete & confidential data exposure | **PARTIAL (Pre-patch: PASS write/delete, FAIL read isolation) — Remediated locally `2026-12-10` (pending Vercel redeploy)** | On the pre-patch `2026-12-09` deployment, Session B attempting `PATCH`/`DELETE` received `403 RECORD_PROTECTED_IN_PUBLIC_DEMO` and `REVIEWED` deletion returned `409`, while `GET /invoices` and `GET /api/workspace/invoices/[id]` exposed all collection records (`200 OK`). **Local Remediation (`2026-12-10`):** Enforced session-hash read isolation across `listInvoices`, `getInvoiceById`, `/invoices`, `/invoices/[id]`, `/api/workspace/*`, and `/api/invoices*` (`404 INVOICE_NOT_FOUND` / `notFound()` for private records), restricted baseline exposure strictly to explicitly allowlisted synthetic samples (`isPublicBaselineSample: true` / `PUBLIC_DEMO_BASELINE_IDS`), redacted cross-session `duplicateMatches`, and added `Cache-Control: private, no-store...` + `Vary: Cookie, Authorization`. |
| **4** | Two-session isolation & direct API auth (`Session A` vs `Session B`) | **PASS (write/delete & API auth)** | Session A uploaded synthetic PDF (`201`, minted `HttpOnly` `ig_demo_session` cookie, modified own upload to `ON_HOLD` `200`, deleted only its 2 synthetic test records `200`, final live count restored to `7`). Session B failed `PATCH` (`403`) & `DELETE` (`403`) on Session A's record. Cross-origin (`Origin: https://evil.example.com`) `POST`/`PATCH`/`DELETE` returned `403 FORBIDDEN_ORIGIN`. Direct `/api/invoices*` without token returned `401 UNAUTHORIZED` across `GET`, `POST`, `PATCH`, `DELETE`. *(Tested via two isolated HTTP cookie-jar sessions + SSR HTML checks; headless Chromium UI clicks were not executed.)* |
| **5** | Credentials, API keys & tokens never exposed | **PASS** | Inspected live HTML (`/`, `/invoices`, `/invoices/[id]`) and JSON (`/api/health`, `/api/workspace/invoices`, `/api/workspace/invoices/[id]`): zero occurrences of `MONGODB_URI`, `GEMINI_API_KEY`, `DEMO_ACCESS_TOKEN`, `mongodb+srv://`, `AIzaSy`, or internal `demoSessionHash`. |
| **6** | Upload rate limiting, file type & file size validation | **PASS (live validation + headers; `429` unit-tested)** | Live `POST /api/workspace/invoices/extract` rejected `.txt` (`400 INVALID_FILE`), spoofed non-PDF magic bytes (`400 INVALID_FILE_SIGNATURE`), and `>4 MB` PDF (`413 FILE_TOO_LARGE`) before calling Gemini. Valid upload headers confirmed `X-RateLimit-Limit: 10`, decrementing `X-RateLimit-Remaining: 6 -> 5`. `429 RATE_LIMITED` cutoff was verified in `tests/review.test.ts` (live 11th request was intentionally not forced to conserve Gemini quota). |
| **7** | Duplicate detection & deterministic validation | **PASS** | Live upload 1 (`audit-*.pdf`) parsed clean GBP total (`calculatedTotal: "120.00"`, `validation.overallState: "passed"`, `READY_FOR_REVIEW`). Re-uploading identical bytes detected Level 1 `EXACT_DUPLICATE_FILE` matching Session A's first upload (`status: "POSSIBLE_DUPLICATE"`). |
| **8** | Protected mode (`PUBLIC_DEMO_MODE=false`) | **PASS (unit tests & live `/api/invoices*`)** | Live Vercel deployment had `PUBLIC_DEMO_MODE=true` active so Vercel live Basic Auth UI prompt was not toggled mid-audit (`NOT TESTED` on live Vercel UI without redeploy). Direct `/api/invoices*` enforced `401` live, and `tests/review.test.ts` verified `PUBLIC_DEMO_MODE=false` returns `401` Basic Auth on `proxy` & `/api/workspace/*`. |
| **9** | MongoDB permissions & network access review | **PASS (Least-Privilege Role Confirmed)** | Post-remediation `connectionStatus` confirmed `invoiceguard_user@admin` holds only `readWrite` on `invoiceguard` (`hasAtlasAdmin: false`, `hasReadWriteInvoiceguard: true`), and live Vercel `201` write / `200` read / `200` cleanup delete succeeded with `DB-RW-792303`. Atlas Network Access retains `0.0.0.0/0` as a standard serverless constraint for Vercel dynamic egress IPs. |

### Key Security Recommendations & Remaining Limitations
1. **MongoDB Network Access Serverless Constraint (`0.0.0.0/0`):** `invoiceguard_user@admin` is confirmed scoped to `readWrite@invoiceguard` (`atlasAdmin` removed). Because Vercel serverless functions use dynamic outbound IP addresses without paid static egress, MongoDB Atlas Network Access remains set to `0.0.0.0/0` unless deployed behind static egress IPs or VPC peering.
2. **GitHub Repository Accessibility (`200 OK`):** Verified `https://github.com/kummithanageswari/InvoiceGuard-App` now returns HTTP `200` without authentication.
3. **Public Unreviewed Baseline Deletion Limitation (`PUBLIC_DEMO_MODE=true`):** By design in commit `1cb2cfa`, anonymous visitors can delete visible unconfirmed (`status !== "REVIEWED"`, e.g. `BLOCKED`) records via the Invoice History Delete button, including unreviewed baseline samples (`baselineVisibleCount` was `7` on `2026-12-10` vs `8` seeded earlier), until re-seeded or protected via `PUBLIC_DEMO_MODE=false`. Confirmed `REVIEWED` records remain protected (`409 REVIEWED_INVOICE_PROTECTED`) and baseline `PATCH` edits remain blocked (`403 RECORD_PROTECTED_IN_PUBLIC_DEMO`).
4. **Serverless Rate-Limit Persistence:** [`src/utils/rate-limit.ts`](../src/utils/rate-limit.ts) uses an in-memory `globalThis` map per serverless instance; replace with Redis / Upstash rate limiting for shared enforcement across concurrent Vercel instances.
5. **Cross-Session Duplicate Signal Caveat:** Even with `matchedInvoiceId`, vendor details, and filenames redacted, `hasDuplicates: true` / `EXACT_DUPLICATE_FILE` still informs an uploader that a matching hash or normalized business identifier exists elsewhere in the database; set `PUBLIC_DEMO_MODE=false` whenever strict multi-tenant secrecy is required.

---

## 1. Latest Verified Automated Results (Current Submission State)

Observed after all code changes (through commit `1cb2cfa`, covering cross-session `PUBLIC_DEMO_MODE` read isolation, explicit baseline allowlisting, duplicate match redaction, conditional Upload preview, visible unconfirmed record deletion, `REVIEWED` immutability, `Cache-Control: private, no-store` headers, and the React Portal Delete modal):

| Check | Command | Result | Scope & Notes |
|---|---|---|---|
| **ESLint** | `npm run lint` (`eslint .`) | **PASSED** (`0` errors, `0` warnings) | `eslint-config-next/core-web-vitals` + `eslint-config-next/typescript`. |
| **TypeScript Strict Check** | `npm run typecheck` (`tsc --noEmit`) | **PASSED** (`exit 0`) | Full `src/` and `tests/` verified with `strict: true`, `noUncheckedIndexedAccess: true`. |
| **Automated Test Suite** | `npm run test` (`vitest run`) | **PASSED** (`4` files, **`43/43` tests**) | Mocked unit & route-handler tests: `tests/validation.test.ts` (`14`), `tests/duplicates.test.ts` (`8`, covering cross-session/unowned duplicate detail redaction), `tests/extraction.test.ts` (`9`), `tests/review.test.ts` (`12`, covering independent/missing/forged session `404` isolation across `GET`/`PATCH`/`DELETE` & SSR context, allowlisted baseline `200` read + `403` `PATCH` protection + visible unconfirmed `DELETE` `200`, `REVIEWED` `409` delete/modify protection, history filter `$and` scoping, `429` upload rate limits, `no-store`/`Vary` headers, and protected `PUBLIC_DEMO_MODE=false` mode). |
| **Production Build** | `npm run build` (`next build --webpack`) | **PASSED** (`exit 0`) | Built `/`, `/invoices`, `/invoices/[id]`, `Proxy (Middleware)`, `/api/health`, `/api/invoices*`, `/api/workspace/invoices*`. |

### Note on Windows Turbopack Build
Running `next build` with default Turbopack on Windows without Developer Mode failed with `os error 5 (Access is denied)` when creating a `.next/node_modules/mongoose-*` junction point for `serverExternalPackages`. Configuring `"build": "next build --webpack"` resolved the build cleanly.

### Incomplete Verification Disclosure (Interactive Browser UI Testing)
- An earlier automated browser subagent session stalled and was canceled before completing interactive end-to-end click-through across `/`, `/invoices`, and `/invoices/[id]`.
- After adding the Invoice History Delete confirmation modal (`createPortal(..., document.body)`, `w-full max-w-[440px]`), automated browser clicking was intentionally skipped per instruction, so **interactive browser UI execution of the modal and end-to-end upload/edit flows was not verified by an automated browser run** (backend routes, TypeScript/CSS compilation, and SSR HTTP responses were verified directly).

---

## 2. Historical Live Gemini API & MongoDB Atlas Verification (Phase 1 Baseline — Historical Snapshot)

*(Historical baseline recorded earlier during initial backend verification using `GEMINI_MODEL=gemini-3.5-flash` and synthetic fixtures under `tests/fixtures/`.)*

### Historical Health & Connectivity
- `GET /api/health?checkGemini=true` -> **`200 OK`**
  - `database`: `{ status: "up", latencyMs: 28 }`
  - `gemini`: `{ status: "up", model: "gemini-3.5-flash", supportsDocumentInput: true, supportsStructuredOutput: true }`

### Historical Live Synthetic Document Extraction Matrix (Expected vs. Actual)

| Scenario & Synthetic Fixture | Historical Record ID | Expected Values | Actual Gemini Extracted Values | Extraction Mistakes / Observations | Historical Validation & Duplicate Outcome |
|---|---|---|---|---|---|
| **1. Clean invoice (no existing duplicates)**<br>`tests/fixtures/verify-07-clean-no-dup.pdf` | `6b17aa97e90530590f8fa78f` | Vendor: `Cotswold Water Infrastructure Ltd.`<br>Inv#: `CWI-2026-9904`<br>Dates: `2026-12-05` / `2027-01-04`<br>Subtotal: `400.00`, Tax: `80.00`, Total: `480.00` | Exact match on vendor, address, `CWI-2026-9904`, dates, `PO-66190`, `GBP`, 2 line items (`240.00`, `160.00`), `400.00`, `80.00`, `480.00`. | None. | `validation.overallState`: `passed` (11/11 checks)<br>`duplicateCheck.hasDuplicates`: `false`<br>Initial status: `READY_FOR_REVIEW` |
| **2. Incorrect total invoice**<br>`tests/fixtures/verify-02-wrong-total.pdf` | `6b17a9644c86c6098bb5f90c` | Vendor: `Midlands Fleet Workshop Ltd.`<br>Inv#: `MFW-00319`<br>Subtotal: `250.00`, Tax: `50.00`, Printed Total: `340.00` (expected `300.00`) | Exact match: preserved `MFW-00319` and printed `totalAmount: "340.00"`, `subtotal: "250.00"`, `taxAmount: "50.00"`, 2 line items (`180.00`, `70.00`). | None; Gemini added an `extractionWarnings` note about the mismatch without altering `340.00`. | `TOTAL_MISMATCH` (`expected: "300.00"`, `actual: "340.00"`), `errorCount: 1`<br>Initial status: `BLOCKED` |
| **3. Missing invoice number**<br>`tests/fixtures/verify-03-missing-invoice-number.pdf` | `6b17aaf6e90530590f8fa791` | Vendor: `Oakwood Grounds Care Ltd.`<br>Inv#: `null`<br>Subtotal: `300.00`, Tax: `60.00`, Total: `360.00` | Exact match: `invoiceNumber: null`, `vendorName: "Oakwood Grounds Care Ltd."`, `300.00`, `60.00`, `360.00`. | None; `uncertainFields` left `[]` rather than flagging missing `invoiceNumber`, caught deterministically by validation. | `MISSING_REQUIRED_FIELD` (`field: "invoiceNumber"`), `errorCount: 1`<br>Initial status: `BLOCKED` |
| **4. Realistic blurry & rotated scan (`-3.5°` PNG)**<br>`tests/fixtures/verify-04-blurry-rotated-scan.png` | `6b17a99d4c86c6098bb5f90d` | Vendor: `Severn Valley Printing Services`<br>Inv#: `SVP-00075`<br>Dates: `2026-12-01` / `2026-12-31`<br>Line: `1000 × 0.15 = 150.00`<br>Tax: `30.00`, Total: `180.00` | Exact match on all fields including `SVP-00075`, faint address, `1000 × 0.15 = 150.00`, `30.00`, `180.00`. | None on text; Gemini did not mark the faded address in `uncertainFields`. | `validation.overallState`: `passed`<br>`duplicateCheck.hasDuplicates`: `false`<br>Initial status: `READY_FOR_REVIEW` |
| **5. Rescanned duplicate (`+2.2°` PNG)**<br>`tests/fixtures/verify-05-rescanned-duplicate.png` | `6b17ab27e90530590f8fa792` | Same business identifiers as previously `REVIEWED` synthetic record (`Thames Valley Civil Supplies Ltd.`, `TVCS-2026-8801`), different SHA-256 hash | Exact match on `Thames Valley Civil Supplies Ltd.`, `TVCS-2026-8801`, `450.00`, `90.00`, `540.00`; PNG hash differed from PDF hash. | None. | Level 2 `BUSINESS_IDENTIFIER` match against `REVIEWED` record<br>`EXACT_FILE` not triggered<br>Initial status: `BLOCKED` |
| **6. Multi-page PDF (2 pages)**<br>`tests/fixtures/verify-06-multipage.pdf` | `6b17a9c44c86c6098bb5f90e` | Vendor: `Albion IT Infrastructure Ltd`<br>Inv#: `ALB-2026-410`<br>3 line items across pages 1 & 2 (`700.00`, `450.00`, `300.00`)<br>Subtotal: `1450.00`, Tax: `290.00`, Total: `1740.00` | Exact match across both pages: all 3 line items, `ALB-2026-410`, `PO-77500`, `1450.00`, `290.00`, `1740.00`. | None. | `validation.overallState`: `passed`<br>`duplicateCheck.hasDuplicates`: `false`<br>Initial status: `READY_FOR_REVIEW` |
| **7. Exact-file duplicate (renamed PDF)**<br>`cotswold-exact-copy.pdf` (same bytes as `verify-07-clean-no-dup.pdf`) | `6b17aacae90530590f8fa790` | Same SHA-256 as `REVIEWED` invoice `6b17aa97e90530590f8fa78f` | Exact match on all fields and `fileHash`. | None. | Level 1 `EXACT_FILE` + Level 2 `BUSINESS_IDENTIFIER` match against `REVIEWED` record<br>Initial status: `BLOCKED` |

### Historical Issues Discovered & Fixes Applied
1. **Model Retirement Handling (`gemini-2.5-flash`):** `models.get` succeeded for `gemini-2.5-flash`, while `generateContent` returned `404 NOT_FOUND` (`"no longer available to new users"`). Updated [`src/services/extraction.service.ts`](../src/services/extraction.service.ts) to classify `NOT_FOUND` / `"no longer available"` as `GeminiConfigurationError` (`502`).
2. **Gemini Timeout Margin & Active Model Configuration:** Under `GEMINI_TIMEOUT_MS=30000`, three requests during the initial batch hit `504 AI_EXTRACTION_TIMEOUT`. Later testing with `gemini-3.5-flash` also timed out at `60000 ms`, whereas `gemini-3.5-flash-lite` responded in ~`1.8–6.3 s` and is active on the live Vercel deployment (`GET /api/health?checkGemini=true`). Updated default `GEMINI_TIMEOUT_MS` to `55000` (configurable up to `120000` locally in `.env`), with single-shot `generateContent` (no retry loops).
3. **Mongoose Subdocument POJO Bug:** Live `PATCH /api/invoices/[id]/review` with partial `correctedData` initially threw `400 VALIDATION_ERROR` (`Unrecognized keys: "__parentArray", "$__"` on `lineItems`). Fixed via `existing.toObject()` in [`src/services/invoice.service.ts`](../src/services/invoice.service.ts).
4. **Delete Modal Width Collapse in Tailwind v4 (`max-w-md` Bug):** Defining `--spacing-md: 16px` in [`src/app/globals.css`](../src/app/globals.css) caused `.max-w-md` to compile to `max-width: 16px`, squashing the confirmation modal into a narrow strip. Fixed by mounting via React `createPortal(..., document.body)` with explicit `w-full max-w-[440px]`.

### Historical Human Verification, Review API & Persistence Snapshot (Phase 1)
*(Historical checks conducted during Phase 1 before adding strict non-`REVIEWED` duplicate blocking, `GENUINE_SUPPLIER_ERROR` locking, and `DELETE /api/invoices/[id]`.)*
- Verified `CONFIRM` clean record (`200 OK` -> `REVIEWED`), `CONFIRM` with `TOTAL_MISMATCH` (`422 VALIDATION_BLOCKED`), `HOLD` (`200 OK` -> `ON_HOLD`), stale `expectedVersion` (`409 STALE_INVOICE_DATA`), `CONFIRM` exact-file/rescanned `REVIEWED` duplicates (`409 DUPLICATE_INVOICE_CONFLICT`), and MongoDB Atlas persistence via `GET /api/invoices/[id]`.
- Note on Historical Revalidation Behavior: During Phase 1 API verification, a test record (`6b17a9644c86c6098bb5f90c`) was revalidated by patching `totalAmount` while testing `correctedData` persistence. Under current rules, genuine supplier math errors must remain `ON_HOLD` (locked as `discrepancyClassification: "supplier_error"`), and `correctedData` editing is restricted strictly to AI extraction/transcription mistakes matching the supplier's printed document.

---

## 3. Generalized Extraction & Validation Upgrade Verification (Historical Snapshot — Anonymized)

- **Root Cause Fixed (Phase 2 — Anonymized Real-World Samples):**
  - On an anonymized Indian transport tax invoice sample, Gemini extracted separated GST breakdown rows (`CGST 2.5%`, `SGST 2.5%`, `IGST 5%`) into `lineItems` alongside the net fare (`667.00`), while also printing `subtotal: "667.00"`, `taxAmount: "33.36"`, and `totalAmount: "700.36"`. Summing all `lineItems` double-counted tax (`700.36` vs net `667.00`). Fixed by classifying tax breakdown rows separately from net charge rows in [`src/services/validation.service.ts`](../src/services/validation.service.ts).
  - On an anonymized tax-inclusive accommodation invoice sample containing an explicit service fee, matching fee reversal, and effective discount, the generalized engine reconciles gross tax-inclusive lines + signed reversals/discounts deterministically without assuming missing tax or counting embedded tax twice.
  - Historical Phase 2 `32/32` Vitest run preceded the generalized upgrade (`38/38`), workspace proxy hardening (`39/39`), `DELETE` modal tests (`40/40`), initial `PUBLIC_DEMO_MODE` (`41/41`), and current Section 1 suite (`43/43`).

### Live Gemini Generalized Subset & MongoDB Compatibility (`GEMINI_MODEL=gemini-3.5-flash-lite`)
- **Live Extraction 1 (`tests/fixtures/verify-01-clean-unique.pdf`):** Succeeded in `6330 ms` — extracted `Thames Valley Civil Supplies Ltd.`, `TVCS-2026-8801`, `GBP`, `documentType: "invoice"`, `taxStructure: "exclusive"`, `subtotal: "450.00"`, `taxAmount: "90.00"`, `totalAmount: "540.00"`; validated `passed` with formula `"Subtotal + Tax"`.
- **Live Extraction 2 (`tests/fixtures/verify-04-blurry-rotated-scan.png`):** Initial request encountered transient Gemini `503 UNAVAILABLE` (`3286 ms`, prompting explicit `503 AI_SERVICE_UNAVAILABLE` handling); retry succeeded in `4473 ms` — extracted `Severn Valley Printing Services`, `SVP-00075`, `GBP`, `documentType: "invoice"`, `taxStructure: "exclusive"`, `totalAmount: "180.00"`; validated `passed`.
- **MongoDB Atlas Compatibility:** Loaded 10 persisted records cleanly under the generalized schema with zero schema errors across both `GBP` and anonymized `INR` records.

---

## 4. Known Unsupported Structures & Remaining Limitations

- Invoices mixing net and tax-inclusive items without separated per-line breakdowns (`taxStructure: "mixed"`) are marked `NOT_CHECKED` and blocked (`422 UNSUPPORTED_STRUCTURE_BLOCKED`) for manual review.
- Retentions, progress/milestone withholdings, escrow holdbacks, and automatic cross-currency conversions remain unsupported and require manual hold/review.
- Duplicate detection checks records stored in InvoiceGuard's MongoDB database only and cannot detect payments made externally in an ERP/accounting system.
- Automated interactive browser UI testing (end-to-end click-through in a live browser) remains incomplete (Section 1).
