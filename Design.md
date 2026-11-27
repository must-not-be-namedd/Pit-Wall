# Pit Wall — System Architecture & Engineering Design

## 1. Product Architecture (₹0 Google AI Studio Starter Tier Monolith)
Pit Wall is implemented as a modular monolithic full-stack TypeScript application running on Node.js + Express (`server.ts`) and React + Vite (`src/`), backed by Firebase Authentication, Cloud Firestore, and the server-side `@google/genai` SDK.

### Layer Responsibilities
- **React Frontend (`src/`)**: All 14 screens, accessible F1 race-control UI, chunked binary upload UX, job polling/recovery, client-side Firestore SDK persistence under strict owner-only security rules, and Developer Diagnostics UI. Never holds `GEMINI_API_KEY` or performs authoritative AI arithmetic.
- **Express Backend (`server.ts`, `server/`)**: Mounted on port `3000` with `/api/*` registered **before** Vite middleware (dev) and static `dist/` SPA fallback (prod). Handles Firebase ID token verification (`firebase-admin/auth` `verifyIdToken()` — no IAM needed), chunked resumable file intake, magic-byte validation, `pdf-lib` multi-page batch splitting, multimodal Gemini calls, Zod schema validation, deterministic mark reconciliation, persistent job state machine, and temporary-file cleanup.
- **Firebase Auth & Firestore**: Provisioned on the Starter Tier (`firebase-applet-config.json`). Strict per-user data isolation enforced by `firestore.rules` across `users/{uid}` and all subcollections (`examAttempts`, `sections`, `questions`, `mistakes`, `strategies`, `dailyActivity`, `progressSummaries`).

## 2. Root-Cause Fixes for Previous Failures
1. **"Received an HTML page instead of JSON from the API route"**:
   - *Root cause*: `package.json` previously ran standalone `vite` without Express, or SPA fallback intercepted `/api/*`.
   - *Fix*: Updated `"dev": "tsx server.ts"` and `"start": "NODE_ENV=production tsx server.ts"`. In `server.ts`, `app.use('/api', apiRouter)` is mounted first, `apiRouter` includes a terminal JSON 404 handler and JSON error middleware, and `src/lib/apiClient.ts` validates `content-type: application/json` on every response.
2. **"Cannot read properties of undefined (reading 'attemptSummary')"**:
   - *Root cause*: Unvalidated or partial report objects persisted without an `attemptSummary` contract.
   - *Fix*: `reconcileExamReport()` in `shared/reconciliation.ts` deterministically constructs a guaranteed `attemptSummary`, `server/services/jobStore.ts` validates `report.attemptSummary` before transitioning to `completed`, `firestore.rules` requires `attemptSummary is map`, and `ensureAttemptSummary()` heals any legacy read safely.

## 3. Large File Upload & Multi-Page PDF Pipeline
- **Resumable Chunked Uploads (`/api/uploads/*`)**: Files up to 100 MB (no arbitrary 10 MB cap) are uploaded in 2 MB binary chunks (`application/octet-stream`) directly to ephemeral `/tmp/pitwall-runtime/uploads` with strict `path.sep` confinement, per-chunk retry, cancellation (`DELETE`), and magic-byte header verification (`%PDF-`, PNG, JPEG, WEBP).
- **Ordered PDF Batching (`server/services/pdfProcessor.ts`)**: Uses `pdf-lib` to inspect exact page counts and split PDFs of arbitrary length (20, 40, 80+ pages — no arbitrary 20-page cap) into ordered 8-page PDF batches preserving 1-based original page numbers (`startPage..endPage`).
- **Transient V1 Privacy**: Raw bytes are deleted immediately after successful completion or cancellation and never stored in Firestore.

## 4. Gemini Model Configuration & Deterministic Reconciliation
- Centralised in `server/config/gemini.ts` (`GEMINI_MODEL`, defaulting to `gemini-4-hydrogen` on the free tier; configurable via environment variable).
- Structured JSON output enforced via `responseMimeType: 'application/json'`, `responseSchema`, and server-side Zod validation.
- Deterministic arithmetic enforced in `shared/reconciliation.ts`:
  - `maximumMarks > 0`; `0 <= awardedMarks <= maximumMarks`
  - Unknown marks preserved as `null` (never coerced to `0`)
  - No double-counting between sections and questions; incomplete coverage never fabricates totals
  - `percentage = (marksObtained / maximumMarks) * 100`; `marksLost = maximumMarks - marksObtained`
  - Manual marks entry strictly labels `student_manual_entry` and never invents question-level mistakes.

## 5. Security & Firestore Data Model
```
users/{uid}
  examAttempts/{attemptId}
    sections/{sectionId}
    questions/{questionId}
    mistakes/{mistakeId}
    strategies/{strategyId}
  dailyActivity/{YYYY-MM-DD}
  progressSummaries/{summaryId}
```
All collections are protected by hardened owner-only `firestore.rules` validated via `@firebase/eslint-plugin-security-rules` and deployed to Firebase.
