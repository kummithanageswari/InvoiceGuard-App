# InvoiceGuard API & Integration Documentation

- **Local Base URL:** `http://localhost:3000`
- **Live Production URL:** `https://invoiceguard-app.vercel.app/`

---

## Authentication & Security Model

### 1. Direct Backend REST API (`/api/invoices/*`)
All `/api/invoices/*` endpoints always enforce server-side demo token authentication (regardless of `PUBLIC_DEMO_MODE`) via one of:
- `Authorization: Bearer <DEMO_ACCESS_TOKEN>`
- `Authorization: Basic <base64(user:DEMO_ACCESS_TOKEN)>` (any non-empty username + `DEMO_ACCESS_TOKEN` password)
- `x-demo-token: <DEMO_ACCESS_TOKEN>`

### 2. UI Pages & Workspace BFF Proxy (`/`, `/invoices`, `/invoices/[id]`, `/api/workspace/invoices*`)
Protected by [`src/proxy.ts`](../src/proxy.ts) and [`src/utils/workspace-proxy.ts`](../src/utils/workspace-proxy.ts), keeping `MONGODB_URI`, `GEMINI_API_KEY`, and `DEMO_ACCESS_TOKEN` strictly server-side:

- **Protected Mode (`PUBLIC_DEMO_MODE=false`, default):**
  - Requires HTTP Basic, Bearer, or `x-demo-token` authorization (`401 UNAUTHORIZED` with `WWW-Authenticate: Basic`), except when explicitly configured for local development (`NODE_ENV=development`, `ALLOW_LOCAL_DEV_BYPASS=true`, `VERCEL` unset, host in `localhost | 127.0.0.1 | [::1]`).
  - Mutating workspace requests enforce same-origin CSRF checks (`Origin` / `Sec-Fetch-Site`).
- **Public Demo Mode (`PUBLIC_DEMO_MODE=true`):**
  - Allows visitors to access UI pages and `/api/workspace/*` without a sign-in prompt while maintaining privacy & abuse safeguards:
    - **Signed Session Scoping (`ig_demo_session`):** Uploading an invoice mints/reuses an HMAC-SHA256-signed `HttpOnly; SameSite=Lax` cookie (`ig_demo_session`). New uploads are stored with `demoSessionHash` and `isPublicBaselineSample: false`.
    - **Read Isolation:** Visitors see only records belonging to their `ig_demo_session` plus explicitly allowlisted synthetic baseline samples (`isPublicBaselineSample: true` or `PUBLIC_DEMO_BASELINE_IDS`). Unowned non-allowlisted records are hidden, and requests for another session's private invoice return `404 INVOICE_NOT_FOUND` (SSR `/invoices/[id]` calls `notFound()`).
    - **Mutation & Deletion Guards:** Baseline records cannot be modified via `PATCH` (`403 RECORD_PROTECTED_IN_PUBLIC_DEMO`). Confirmed `REVIEWED` records cannot be modified or deleted (`409 ALREADY_REVIEWED` / `409 REVIEWED_INVOICE_PROTECTED`). Visible unconfirmed (`status !== "REVIEWED"`) records—including unreviewed baseline samples—can be deleted by any visitor from Invoice History (known public demo limitation), while other sessions' private records return `404`.
    - **Stricter Upload Rate Limits:** Public uploads enforce `PUBLIC_UPLOAD_RATE_LIMIT_MAX` (`10`) per `PUBLIC_UPLOAD_RATE_LIMIT_WINDOW_MS` (`600000` ms = 10 min) per IP (standard routes use `RATE_LIMIT_MAX_REQUESTS=60` / `60000` ms).
    - **Anti-Caching Headers:** All proxy and API responses include `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0`, `Pragma: no-cache`, and `Vary: Cookie, Authorization`.

Rate limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`) are returned on API responses. Exceeding the window returns `429 RATE_LIMITED`.

---

## Response Envelope

### Success
```json
{
  "success": true,
  "message": "Invoice processed successfully",
  "data": {}
}
```

### Error
```json
{
  "success": false,
  "error": {
    "code": "INVALID_FILE",
    "message": "Only PDF, JPEG and PNG files are supported."
  }
}
```

---

## Endpoints

### 1. `GET /api/health`
Checks environment configuration, MongoDB Atlas connectivity (`MONGODB_URI`, optional `MONGODB_DB_NAME`), and optionally Gemini model capability verification (`?checkGemini=true`).

- **Auth:** Public (returns no secrets or invoice data).
- **Query Params:**
  - `checkGemini` (`"true"` optional): verifies `GEMINI_MODEL` via Gemini `models.get`.
- **Responses:**
  - `200 OK`: `{ success: true, message: "InvoiceGuard backend is healthy.", data: { status, timestamp, environment, database, gemini } }`
  - `503 Service Unavailable`: `{ success: false, error: { code: "CONFIGURATION_ERROR" | "HEALTH_CHECK_DEGRADED", ... } }`

---

### 2. `POST /api/invoices/extract` (and `/api/workspace/invoices/extract`)
Uploads a single invoice document (`PDF`, `JPEG`, or `PNG`, max `4 MB`), validates file size and magic-byte signatures, extracts structured fields via Gemini multimodal output, runs deterministic `Decimal.js` validation, checks Level 1 (`EXACT_DUPLICATE_FILE` SHA-256) and Level 2 (`RESCANNED_DUPLICATE` vendor name + invoice number; `POSSIBLE_BUSINESS_DUPLICATE` tax ID + invoice number) duplicates globally, and saves the invoice record without persisting the raw document binary.

- **Auth:** Required on `/api/invoices/extract`; open with same-origin CSRF check + `ig_demo_session` issuance on `/api/workspace/invoices/extract` when `PUBLIC_DEMO_MODE=true`.
- **Content-Type:** `multipart/form-data`
- **Form Fields:**
  - `file` (required, single file): PDF (`application/pdf`), JPEG (`image/jpeg`), or PNG (`image/png`), `<= 4 MB`.
- **Privacy in `PUBLIC_DEMO_MODE=true`:** If a duplicate matches another session's private invoice, `hasDuplicates` and blocking statuses remain intact while `matchedInvoiceId` is `"redacted"`, `matchedVendorName` / `matchedVendorTaxId` / `matchedInvoiceNumber` are `null`, `matchedFilename` is `"Protected record (redacted)"`, and `isRedacted` is `true`.
- **Responses:**
  - `201 Created`: Invoice created with initial status (`READY_FOR_REVIEW`, `NEEDS_REVIEW`, `POSSIBLE_DUPLICATE`, or `BLOCKED`). Never `REVIEWED`. Sets `ig_demo_session` HttpOnly cookie on workspace extraction when needed.
  - `400 Bad Request`: `MISSING_FILE`, `MULTIPLE_FILES_NOT_ALLOWED`, `INVALID_FILE`, `EMPTY_FILE`, `INVALID_FILE_SIGNATURE`, `MIME_SIGNATURE_MISMATCH`
  - `401 Unauthorized` / `403 Forbidden`: Missing/invalid token or cross-origin workspace request (`FORBIDDEN_ORIGIN`)
  - `413 Payload Too Large`: `FILE_TOO_LARGE` (`> 4 MB`)
  - `415 Unsupported Media Type`: `INVALID_CONTENT_TYPE`
  - `429 Too Many Requests`: `RATE_LIMITED` or `AI_QUOTA_EXCEEDED`
  - `502 Bad Gateway` / `503 Service Unavailable` / `504 Gateway Timeout`: `AI_EXTRACTION_FAILED`, `AI_EXTRACTION_INVALID_JSON`, `AI_EXTRACTION_SCHEMA_MISMATCH`, `AI_SERVICE_UNAVAILABLE`, `AI_EXTRACTION_TIMEOUT`, `GEMINI_CONFIGURATION_ERROR`

---

### 3. `GET /api/invoices` (and `/api/workspace/invoices`)
Lists visible invoices with search, status filtering, and pagination (`isPublicBaselineSample: true` / `PUBLIC_DEMO_BASELINE_IDS` / own `demoSessionHash` when acting as an anonymous public demo visitor).

- **Auth:** Required on `/api/invoices`; workspace-scoped on `/api/workspace/invoices`.
- **Query Params:**
  - `q` (optional string, max 120 chars): Case-insensitive substring search across filename, extracted/corrected vendor name, vendor tax ID, and invoice number.
  - `status` (optional enum): `READY_FOR_REVIEW | NEEDS_REVIEW | POSSIBLE_DUPLICATE | BLOCKED | REVIEWED | ON_HOLD`
  - `page` (optional integer `>= 1`, default `1`)
  - `limit` (optional integer `1..100`, default `20`)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoices retrieved successfully", data: { items: InvoiceDto[], pagination: { page, limit, totalItems, totalPages } } }`

---

### 4. `GET /api/invoices/[id]` (and `/api/workspace/invoices/[id]`)
Retrieves full invoice details, preserving `extractedData` separately from `correctedData`, `effectiveData`, `validation`, `duplicateCheck`, `discrepancyClassification`, `status`, and `version` (omitting internal `demoSessionHash`).

- **Auth & Visibility:** Requests for another session's private invoice or an unowned non-allowlisted record in `PUBLIC_DEMO_MODE=true` return `404 INVOICE_NOT_FOUND`.
- **Path Params:** `id` (MongoDB ObjectId string)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoice retrieved successfully", data: InvoiceDto }`
  - `400 Bad Request`: `INVALID_ID`
  - `404 Not Found`: `INVOICE_NOT_FOUND`

---

### 5. `DELETE /api/invoices/[id]` (and `/api/workspace/invoices/[id]`)
Deletes any visible unconfirmed invoice record (`status !== "REVIEWED"`) from MongoDB. Confirmed `REVIEWED` invoices remain protected atomically (`{ _id, status: { $ne: "REVIEWED" } }`), and another session's hidden private records return `404 INVOICE_NOT_FOUND`.

- **Auth:** Required on `/api/invoices/[id]`; workspace same-origin CSRF check on `/api/workspace/invoices/[id]`.
- **Path Params:** `id` (MongoDB ObjectId string)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoice deleted successfully", data: { deletedId } }`
  - `400 Bad Request`: `INVALID_ID`
  - `404 Not Found`: `INVOICE_NOT_FOUND`
  - `409 Conflict`: `REVIEWED_INVOICE_PROTECTED`

---

### 6. `PATCH /api/invoices/[id]/review` (and `/api/workspace/invoices/[id]/review`)
Supports human verification actions (`revalidate`, `confirm`, `hold`), optionally updating `discrepancyClassification`, `correctedData`, and `reviewNotes`. Always preserves original `extractedData`, re-runs Zod schema validation, deterministic financial validation, and duplicate detection server-side, and enforces optimistic concurrency (`version` / `updatedAt`).

- **Auth & Isolation:** In `PUBLIC_DEMO_MODE=true`, baseline records cannot be modified (`403 RECORD_PROTECTED_IN_PUBLIC_DEMO`), private other-session records return `404 INVOICE_NOT_FOUND`, and confirmed `REVIEWED` records cannot be re-confirmed or downgraded (`409 ALREADY_REVIEWED` / `409 REVIEWED_INVOICE_PROTECTED`).
- **Path Params:** `id` (MongoDB ObjectId string)
- **Request Body:**
  ```json
  {
    "action": "confirm",
    "discrepancyClassification": "extraction_mistake",
    "confirmVerification": true,
    "expectedVersion": 1,
    "correctedData": {
      "invoiceNumber": "INV-2026-001",
      "uncertainFields": [],
      "extractionWarnings": []
    },
    "reviewNotes": "Corrected AI OCR typo in invoice number against original PDF."
  }
  ```
  - `action` (required): `"revalidate" | "confirm" | "hold"`
  - `discrepancyClassification` (optional `"extraction_mistake" | "supplier_error" | null`): Once flagged `"supplier_error"` (or placed on hold as a genuine supplier invoice error), confirmation is permanently blocked until a corrected replacement invoice is supplied.
  - `correctedData` (optional partial `InvoiceData` patch): Merged over current `correctedData ?? extractedData` and validated strictly. Intended only for fixing AI transcription mistakes against the printed document.
  - `reviewNotes` (optional string | null, max 2000 chars)
  - `confirmVerification` (required `true` when `action === "confirm"`)
  - `expectedVersion` or `expectedUpdatedAt` (required when `action === "confirm"`)
- **Responses:**
  - `200 OK`: Updated `InvoiceDto`
  - `400 Bad Request`: `INVALID_ID`, `INVALID_JSON`, `VALIDATION_ERROR`
  - `403 Forbidden`: `RECORD_PROTECTED_IN_PUBLIC_DEMO`, `FORBIDDEN_ORIGIN`
  - `404 Not Found`: `INVOICE_NOT_FOUND`
  - `409 Conflict`: `STALE_INVOICE_DATA`, `ALREADY_REVIEWED`, `REVIEWED_INVOICE_PROTECTED`, `DUPLICATE_INVOICE_CONFLICT`, `CONCURRENT_DUPLICATE_CONFIRMATION`
  - `422 Unprocessable Entity`: `VALIDATION_BLOCKED`, `GENUINE_SUPPLIER_ERROR`, `UNSUPPORTED_STRUCTURE_BLOCKED`, `RESOLUTION_NOTES_REQUIRED`

---

## Frontend Architecture & Integration Contract (3 Pages)

1. **Upload Invoice (`/`):** Initially shows only the dropzone, supported file formats, instructions, and synthetic-only public demo notice. Validates `PDF`/`JPEG`/`PNG` (`<= 4 MB`) and browser magic bytes before conditionally rendering **Document Preview** (`DocumentPreviewPanel`) and **Extract Invoice Data** (`POST /api/workspace/invoices/extract`). Preserves file selection on AI extraction failures (`keepFile`) and restores the initial layout on `Remove file`.
2. **Invoice History (`/invoices`):** Displays the synthetic-only notice, search bar, status filter, pagination (`GET /api/workspace/invoices`), dynamic multi-currency totals, `View Invoice`, and a red Delete button (disabled on `REVIEWED` rows) opening a `document.body` React Portal confirmation modal (`DELETE /api/workspace/invoices/[id]`).
3. **Invoice Review (`/invoices/[id]`):** Split-screen document preview alongside editable `effectiveData` (with immutable `extractedData` diff provenance), multi-currency formatting (`Intl.NumberFormat` across 9 ISO 4217 currencies), backend `reconciliationFormula`, separate printed vs. calculated totals (`Not Checked` when unavailable, `Not Provided` when absent), visible baseline/own duplicate links or redacted private-duplicate privacy notices, `PASSED`/`INFO`/`WARNING`/`ERROR`/`NOT_CHECKED` badges, and **AI Extraction Mistake** vs. **Genuine Supplier Invoice Error** confirmation controls (**Revalidate**, **Put on Hold**, **Confirm Reviewed Invoice**).
