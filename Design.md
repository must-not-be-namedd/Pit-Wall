# Pit Wall — System Architecture, API Contracts & Engineering Design

**Pit Wall — Your Personal Race Engineer for Exam Preparation** is a full-stack evidence-based academic evaluation and improvement platform for Class 10 and Class 12 students, engineered for the **₹0 Google AI Studio Starter Tier** deployment architecture.

---

## 1. Modular Monolithic Architecture

Pit Wall runs as a single integrated TypeScript application (`server.ts` + `src/`):

- **React 19 + Vite 8 Frontend (`src/`)**:
  - 14+ connected academic & motorsport-inspired screens (`Welcome`, `Onboarding`, `Authentication`, `Profile Setup`, `Race Control Dashboard`, `Prepare Your Lap`, `Upload / Manual Marks Entry`, `Live AI Analysis`, `Performance Overview`, `Mistake Analysis`, `Pit-Stop Strategy`, `Engineer’s Radio`, `Race History`, `Progress & Analytics`, and `Profile, Privacy & Developer Diagnostics`).
  - Three.js PBR 3D Pit Wall telemetry stages (`src/components/PitWall3DStage.tsx`) with orbit/zoom, pause, camera reset, 2D fallback, reduced-motion awareness, and full WebGL resource disposal.
  - Original synthesized Web Audio sound engine (`src/lib/soundEngine.ts`, `src/context/SoundContext.tsx`) — **silent by default** until user opt-in, with header mute and volume controls.
  - Never holds `GEMINI_API_KEY` or trusts AI arithmetic.
- **Node.js + Express Backend (`server.ts`, `server/`)**:
  - Mounts `/api/*` **before** Vite middleware (development) and static `dist/` SPA fallback (production), with explicit JSON 404 and error handlers so `/api/*` never returns `index.html`.
  - Verifies Firebase ID tokens server-side via `firebase-admin/auth` (`verifyIdToken()` — zero custom IAM service accounts required on Starter Tier).
  - Streams large documents in resumable 2 MB chunks, validates magic bytes, batches multi-page PDFs on demand without base64 memory bloat, calls `@google/genai` server-side, validates schemas via Zod, reconciles marks deterministically, and powers live **Engineer’s Radio** streaming chat.
- **Firebase Authentication & Cloud Firestore (`firestore.rules`, `src/lib/firestoreRepo.ts`)**:
  - Strict owner-isolated security rules (`request.auth.uid == userId && request.auth.token.email_verified == true`), terminal state locking on completed attempts, ID format guards, and chunked subcollection writes (`sections`, `questions`, `mistakes`, `strategies`, `dailyActivity`, `progressSummaries`).

---

## 2. Visual & Experience Direction (70% Academic Clarity / 30% Motorsport Engineering)

- **Color Palette**:
  - Midnight Navy (`#081020`), Carbon Panel (`#0A1326`, `#0E1A30`), Steel Border (`#1E3254`)
  - Precision Blue (`#2D68BA`, `#3B82F6`), Muted Telemetry Cyan (`#00A9A5`, `#22D3EE`), Restrained Racing Yellow (`#F9C846`), Crisp Silver-White (`#E6EBF5`)
- **Typography**:
  - `Orbitron` for major headings, KPI bands, and race-control headers
  - `Inter` for academic descriptions, paper evidence, and Engineer’s Radio explanations
  - `JetBrains Mono` (`tabular-nums`) for marks, percentages, batch counters, and latency telemetry

---

## 3. Environment Variables & Automatic Gemini Model Resolution

| Variable | Required | Scope | Description |
| :--- | :---: | :---: | :--- |
| `GEMINI_API_KEY` | **Yes** | Server secret | Actual Gemini API credential injected via AI Studio Secrets or `.env.local`. Never exposed to client code or logs. |
| `GEMINI_MODEL` | Optional | Server config | Optional runtime model override (non-secret). If unset, blank, deprecated (`gemini-1.5-*`/`2.0-*`/`2.5-*`), or invalid, `server/config/gemini.ts` automatically selects and verifies the best accessible multimodal model (`gemini-4-hydrogen` -> `gemini-4-argon` -> `gemini-4-neon` -> `gemini-4-carbon` -> `gemini-3.5-flash-lite`) via `ai.models.list()` with automatic 404 runtime fallback. |
| `PORT` | Optional | Server config | Listening port (defaults to `3000`). |
| `PITWALL_MAX_FILE_BYTES` | Optional | Server config | Per-document transient upload ceiling in bytes (defaults to `157286400` = 150 MB). |
| `PITWALL_PDF_BATCH_PAGES` | Optional | Server config | Ordered PDF pages per multimodal Gemini batch (defaults to `8`). |

---

## 4. API Route Contracts (`/api/*` — Strictly `application/json` / `text/event-stream`)

Every `/api/*` response attaches `X-Request-Id` and `Cache-Control: no-store`:

- `GET /api/health` — Returns runtime health, uptime, active `geminiModel` & resolution metadata, Firebase project status, temp directory readiness, and upload/batch limits.
- `POST /api/uploads/init` *(Auth)* — Opens a resumable chunked upload session (`answer_sheet`, `question_paper`, `marking_scheme`) up to 150 MB.
- `GET /api/uploads/:uploadId` *(Auth)* — Returns `receivedChunks` and session state so interrupted uploads resume from the exact missing chunk.
- `PUT /api/uploads/:uploadId/chunk?index=N` *(Auth)* — Streams a 2 MB `application/octet-stream` chunk with path-confined offset writes.
- `POST /api/uploads/:uploadId/complete` *(Auth)* — Verifies file magic bytes (`%PDF-`, PNG, JPEG, WEBP), inspects exact PDF page count via `pdf-lib`, computes streaming SHA-256 prefix, and marks upload `ready`.
- `DELETE /api/uploads/:uploadId` *(Auth)* — Cancels upload and deletes transient bytes immediately.
- `POST /api/analysis/jobs` *(Auth)* — Creates (or idempotently deduplicates) a persistent analysis job (`upload` or `manual` mode).
- `GET /api/analysis/jobs` & `GET /api/analysis/jobs/:jobId` *(Auth)* — Retrieves persistent job status (`created -> uploading -> uploaded -> queued -> processing -> validating -> saving -> completed`, plus `upload_failed`, `analysis_failed`, `validation_failed`, `persistence_failed`, `cancelled`).
- `POST /api/analysis/jobs/:jobId/retry` & `POST /api/analysis/jobs/:jobId/cancel` *(Auth)* — Safe retry (without duplicating completed reports) and user cancellation.
- `POST /api/analysis/jobs/:jobId/persistence` *(Auth)* — Records client Firestore save completion or `persistence_failed` so unpersisted reports survive refresh without re-running Gemini.
- `POST /api/radio/chat` *(Auth)* — **Engineer’s Radio** live conversational AI assistant supporting SSE streaming (`?stream=1`) and JSON fallback, strictly enforcing `ownerUid === req.authUser.uid` on report context.
- `GET /api/diagnostics/run` — Executes live server diagnostics (JSON contract, Firebase token check, resumable upload + cleanup, >10 MB chunked stream, 25/45-page ordered PDF batching, and Gemini connectivity/model probe).

---

## 5. Firestore Data Schema & Security

```
users/{uid}
  examAttempts/{attemptId}
    sections/{sectionId}
    questions/{questionId}     // includes subquestion, examinerAnnotation, markingCriteria
    mistakes/{mistakeId}
    strategies/{strategyId}
  dailyActivity/{YYYY-MM-DD}
  progressSummaries/{summaryId}
```

- **Zero Raw Paper Bytes in Firestore**: Under the ₹0 Starter Tier bundle (where Firebase Storage is not provisioned to avoid paid billing), uploads are processed transiently in confined container storage and deleted immediately after validation.
- **Deterministic Mark Reconciliation (`shared/reconciliation.ts`)**: `maximumMarks > 0`, `0 <= awardedMarks <= maximumMarks`, unknown marks preserved as `null` (never coerced to `0`), zero double-counting between sections and questions, and guaranteed `attemptSummary` schema integrity across creation, persistence, and legacy reads.
