# InvoiceGuard API & Integration Documentation

Base URL (local): `http://localhost:3000`

All `/api/invoices/*` endpoints require demo authentication via either:
- `Authorization: Bearer <DEMO_ACCESS_TOKEN>`
- `Authorization: Basic <base64(user:DEMO_ACCESS_TOKEN)>`
- `x-demo-token: <DEMO_ACCESS_TOKEN>`

Browser UI pages (`/`, `/invoices`, `/invoices/[id]`) and `/api/workspace/invoices*` proxies are protected by [src/proxy.ts](file:///C:/Users/me/.gemini/antigravity/scratch/invoiceguard/src/proxy.ts) and [src/utils/workspace-proxy.ts](file:///C:/Users/me/.gemini/antigravity/scratch/invoiceguard/src/utils/workspace-proxy.ts):
- In public/production deployments (or whenever `ALLOW_LOCAL_DEV_BYPASS` is not explicitly `"true"`), valid `Bearer`, HTTP Basic auth, or `x-demo-token` credentials are required (`401 UNAUTHORIZED` with `WWW-Authenticate: Basic`), with same-origin CSRF checks on mutations.
- Direct unauthenticated browser access to the workspace is enabled **only** when `NODE_ENV=development`, `ALLOW_LOCAL_DEV_BYPASS=true`, `VERCEL` is unset, and the request host is `localhost`, `127.0.0.1`, or `[::1]`.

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
Checks environment configuration, MongoDB Atlas connectivity, and optionally Gemini model capability verification (`?checkGemini=true`).

- **Auth:** Public (returns no secrets or invoice data).
- **Query Params:**
  - `checkGemini` (`"true"` optional): verifies `GEMINI_MODEL` via Gemini `models.get`.
- **Responses:**
  - `200 OK`: `{ success: true, message: "InvoiceGuard backend is healthy.", data: { status, timestamp, environment, database, gemini } }`
  - `503 Service Unavailable`: `{ success: false, error: { code: "CONFIGURATION_ERROR" | "HEALTH_CHECK_DEGRADED", ... } }`

---

### 2. `POST /api/invoices/extract` (and `/api/workspace/invoices/extract`)
Uploads a single invoice document (`PDF`, `JPEG`, or `PNG`, max 4 MB), validates file signatures, extracts structured fields via Gemini multimodal output, runs deterministic `Decimal.js` validation, checks Level 1 (`EXACT_DUPLICATE_FILE` SHA-256) and Level 2 (`RESCANNED_DUPLICATE` vendor name + invoice number; `POSSIBLE_BUSINESS_DUPLICATE` tax ID + invoice number) duplicates, and saves the invoice record without persisting the raw document binary.

- **Auth:** Required (`Bearer`, Basic, `x-demo-token`, or workspace proxy).
- **Content-Type:** `multipart/form-data`
- **Form Fields:**
  - `file` (required, single file): PDF (`application/pdf`), JPEG (`image/jpeg`), or PNG (`image/png`), `<= 4 MB`.
- **Responses:**
  - `201 Created`: Invoice created with initial status (`READY_FOR_REVIEW`, `NEEDS_REVIEW`, `POSSIBLE_DUPLICATE`, or `BLOCKED`). Never `REVIEWED`.
  - `400 Bad Request`: `MISSING_FILE`, `MULTIPLE_FILES_NOT_ALLOWED`, `INVALID_FILE`, `EMPTY_FILE`, `INVALID_FILE_SIGNATURE`, `MIME_SIGNATURE_MISMATCH`
  - `401 Unauthorized` / `403 Forbidden`: Missing/invalid token or cross-origin workspace request
  - `413 Payload Too Large`: `FILE_TOO_LARGE` (> 4 MB)
  - `415 Unsupported Media Type`: `INVALID_CONTENT_TYPE`
  - `429 Too Many Requests`: `RATE_LIMITED` or `AI_QUOTA_EXCEEDED`
  - `502 Bad Gateway` / `503 Service Unavailable` / `504 Gateway Timeout`: `AI_EXTRACTION_FAILED`, `AI_EXTRACTION_INVALID_JSON`, `AI_EXTRACTION_SCHEMA_MISMATCH`, `AI_SERVICE_UNAVAILABLE`, `AI_EXTRACTION_TIMEOUT`, `GEMINI_CONFIGURATION_ERROR`

---

### 3. `GET /api/invoices` (and `/api/workspace/invoices`)
Lists stored invoices with search, status filtering, and pagination.

- **Auth:** Required.
- **Query Params:**
  - `q` (optional string, max 120 chars): Case-insensitive substring search across filename, extracted/corrected vendor name, vendor tax ID, and invoice number.
  - `status` (optional enum): `READY_FOR_REVIEW | NEEDS_REVIEW | POSSIBLE_DUPLICATE | BLOCKED | REVIEWED | ON_HOLD`
  - `page` (optional integer >= 1, default `1`)
  - `limit` (optional integer 1..100, default `20`)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoices retrieved successfully", data: { items: InvoiceDto[], pagination: { page, limit, totalItems, totalPages } } }`

---

### 4. `GET /api/invoices/[id]` (and `/api/workspace/invoices/[id]`)
Retrieves full invoice details, preserving `extractedData` separately from `correctedData`, `effectiveData`, `validation`, `duplicateCheck`, `discrepancyClassification`, `status`, and `version`.

- **Auth:** Required.
- **Path Params:** `id` (MongoDB ObjectId string)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoice retrieved successfully", data: InvoiceDto }`
  - `400 Bad Request`: `INVALID_ID`
  - `404 Not Found`: `INVOICE_NOT_FOUND`

---

### 5. `DELETE /api/invoices/[id]` (and `/api/workspace/invoices/[id]`)
Deletes an eligible unconfirmed invoice record from MongoDB (`status !== "REVIEWED"`). Confirmed `REVIEWED` invoices are protected atomically on the backend (`{ _id, status: { $ne: "REVIEWED" } }`) to preserve duplicate detection and audit history.

- **Auth:** Required (`Bearer`, Basic, `x-demo-token`, or workspace proxy with same-origin CSRF check).
- **Path Params:** `id` (MongoDB ObjectId string)
- **Responses:**
  - `200 OK`: `{ success: true, message: "Invoice deleted successfully", data: { deletedId } }`
  - `400 Bad Request`: `INVALID_ID`
  - `404 Not Found`: `INVOICE_NOT_FOUND`
  - `409 Conflict`: `REVIEWED_INVOICE_PROTECTED`

---

### 6. `PATCH /api/invoices/[id]/review` (and `/api/workspace/invoices/[id]/review`)
Supports human verification actions (`revalidate`, `confirm`, `hold`), optionally updating `discrepancyClassification`, `correctedData`, and `reviewNotes`. Always preserves original `extractedData`, re-runs Zod schema validation, deterministic financial validation, and duplicate detection server-side, and enforces optimistic concurrency (`version` / `updatedAt`).

- **Auth:** Required.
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
  - `discrepancyClassification` (optional `"extraction_mistake" | "supplier_error" | null`): Once flagged `"supplier_error"` (or placed on hold as a genuine supplier invoice error), confirmation is permanently blocked for that record until a corrected invoice document is supplied by the supplier.
  - `correctedData` (optional partial `InvoiceData` patch): Merged over current `correctedData ?? extractedData` and validated strictly. Intended only for fixing AI transcription mistakes against the original document.
  - `reviewNotes` (optional string | null, max 2000 chars)
  - `confirmVerification` (required `true` when `action === "confirm"`)
  - `expectedVersion` or `expectedUpdatedAt` (required when `action === "confirm"`)
- **Responses:**
  - `200 OK`: Updated `InvoiceDto`
  - `400 Bad Request`: `INVALID_ID`, `INVALID_JSON`, `VALIDATION_ERROR`
  - `404 Not Found`: `INVOICE_NOT_FOUND`
  - `409 Conflict`: `STALE_INVOICE_DATA`, `ALREADY_REVIEWED`, `DUPLICATE_INVOICE_CONFLICT` (blocks confirmation whenever **any** unresolved `EXACT_FILE` or `BUSINESS_IDENTIFIER` duplicate exists, regardless of `reviewNotes`), `CONCURRENT_DUPLICATE_CONFIRMATION`
  - `422 Unprocessable Entity`: `VALIDATION_BLOCKED` (unresolved `severity: "error"` issues), `GENUINE_SUPPLIER_ERROR` (record locked `ON_HOLD` as a supplier error), `UNSUPPORTED_STRUCTURE_BLOCKED` (mixed/unsupported financial or mixed-currency structure), `RESOLUTION_NOTES_REQUIRED` (warnings remain without `>= 5` char explanatory `reviewNotes`)

---

## Frontend Architecture & Integration Contract (3 Pages)

1. **Upload Invoice (`/`):** Uploads a single PDF/JPEG/PNG (`POST /api/workspace/invoices/extract`), caches the ephemeral browser preview blob by SHA-256 hash, preserves file selection on errors, and redirects to `/invoices/[id]`.
2. **Invoice History (`/invoices`):** Searches, filters by `status`, paginates (`GET /api/workspace/invoices`), links to `/invoices/[id]`, and provides a guarded Delete icon + React Portal confirmation modal (`DELETE /api/workspace/invoices/[id]`, disabled on `REVIEWED` rows).
3. **Invoice Review (`/invoices/[id]`):** Split-screen document preview alongside editable `effectiveData` (with immutable `extractedData` diff provenance), multi-currency formatting (`Intl.NumberFormat` across 9 ISO 4217 currencies), backend `reconciliationFormula`, separate printed vs. independently calculated totals (`Not Checked` when unavailable, `Not Provided` when absent), duplicate match links, `PASSED`/`INFO`/`WARNING`/`ERROR`/`NOT_CHECKED` badges, and **AI Extraction Mistake** vs. **Genuine Supplier Invoice Error** controls (`Confirm Reviewed Invoice` disabled whenever `hasBlockingErrors`, unresolved duplicates, unsupported structures, `supplier_error` lock, or unsaved edits exist).
