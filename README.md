# Pit Wall — Your Personal Race Engineer for Exam Preparation

**Pit Wall** is an AI-powered examination analysis and academic improvement platform for **Class 10 and Class 12 students**, inspired by Formula 1 race engineering.

Students upload their marked examination answer sheets (scanned PDFs or multi-page photos, alongside optional question papers and official marking schemes) or enter section marks manually. Pit Wall uses **Google Gemini multimodal AI** to extract questions, student answers, teacher annotations, and visible marks, reconciles scores deterministically, diagnoses exactly where and why marks were lost, and turns those findings into an interactive **Pit-Stop Strategy** and a grounded **Engineer’s Radio** tutoring experience.

> Built for the **Gemini 4 Sprints — Bangalore Edition** hackathon. Designed with approximately 70% academic clarity and 30% motorsport race-engineering atmosphere.

---

## Problem Statement (STAR)

### Situation
Class 10 and Class 12 students regularly receive marked unit tests, mid-terms, and pre-board papers back with total scores and brief red-pen annotations, but rarely have a structured way to see *why* they lost marks across sections, which mistake patterns repeat from test to test, or which targeted drills will recover the most marks before board examinations.

### Task
Build a full-stack, evidence-backed academic telemetry platform that converts raw marked examination papers into verified score breakdowns, page-cited mistake diagnoses, personalised improvement drills, cross-exam progress tracking, and interactive report-grounded tutoring—while strictly separating server-side AI credentials, enforcing user-isolated data persistence, and preserving academic honesty around unverified marks.

### Action
Pit Wall combines a **React + TypeScript + Three.js** cockpit interface with a **Node.js + Express** backend, **Google Gemini multimodal API (`@google/genai`)**, **Firebase Authentication**, and **Cloud Firestore**:
- Accepts large scanned PDFs and multi-image uploads via **2 MB chunked resumable uploads** (up to 150 MB default ceiling) with magic-byte verification, SHA-256 hashing, and immediate temporary-file cleanup.
- Splits long PDFs lazily using `pdf-lib` into **adaptive 16-page batches** (zero-copy single pass for documents up to 16 pages / 14 MB, bounded parallel worker pool for longer papers) while preserving exact 1-based page order.
- Prompts Gemini to extract structured JSON covering sections, questions, subquestions, student answers, red-pen teacher annotations, marking-scheme alignment, 12-category mistake taxonomy, page citations, confidence levels, and prioritised Pit-Stop strategies.
- Validates every AI response with **Zod** and runs **deterministic TypeScript mark reconciliation** (`shared/reconciliation.ts`) so totals, percentages, and marks lost are never fabricated and unknown marks remain explicitly `null` (`unknown`) rather than being coerced to `0`.
- Pairs the report with an interactive **BOX! BOX! BOX! Pit-Stop Strategy Board**, a **Formula 1 Steering Wheel Race Control Dashboard**, a **3D Three.js Aero Telemetry Stage** with dynamic subject-specific F1 callouts, an **Improvement Sector Breakdown** donut chart, and a live streaming **Engineer’s Radio** AI tutor.

### Results
The implemented codebase delivers an end-to-end working full-stack application with:
- Authenticated student accounts, profile setup (Class 10 / Class 12, Board, Stream, Language), and strict email syntax + domain-typo validation on both frontend and backend.
- Real multimodal Gemini answer-sheet ingestion, persistent job-status polling across refreshes, idempotent report saving, and automated test coverage (`shared/reconciliation.test.ts`, `shared/emailValidation.test.ts`, `server/services/pdfProcessor.test.ts`, `server/services/uploadManager.test.ts`, `server/routes/api.test.ts`, and `firestore.rules.test.ts`).
- Complete post-exam debrief workflows (Performance Overview, Mistake Analysis, interactive Pit-Stop Strategy, Race History, Progress & Telemetry charts, and streaming Engineer’s Radio Q&A with automatic speech synthesis).

---

## Visual Overview

### Design Reference & System Blueprint
![Pit Wall Design Reference](public/assets/aistudio/Pit_Wall_F1_Exam_Dashboard_9dbb74ea.png)

### Application Screens (Captured from Workspace)
| Welcome Screen | Onboarding Briefing | Student Authentication |
| :---: | :---: | :---: |
| ![Welcome](.aistudio/artifacts/brain/b0568f01-43e6-4324-b6e4-cd3673a74e4b/.tempmediaStorage/r2-desktop-welcome.png) | ![Onboarding](.aistudio/artifacts/brain/b0568f01-43e6-4324-b6e4-cd3673a74e4b/.tempmediaStorage/r1-desktop-onboarding.png) | ![Auth](.aistudio/artifacts/brain/b0568f01-43e6-4324-b6e4-cd3673a74e4b/.tempmediaStorage/r1-desktop-auth.png) |

---

## Features

### Implemented Features
- **Student Authentication & Email Typo Guard**: Firebase Authentication (Google Sign-In & Email/Password with verification flow in production) plus a localhost-only server-backed auth & JSON store (`server/services/localAuthAndStore.ts`, automatically disabled on Cloud Run via `K_SERVICE`) for seamless local testing. Shared email validation (`shared/emailValidation.ts`) blocks malformed addresses and common provider/TLD typos (e.g., `gmail.comm`, `gmial.com`) with one-click typo correction.
- **Student Profiles & Preferences**: Class 10 / Class 12, academic board (CBSE, ICSE/ISC, State Board, IB, Cambridge), stream, target goal, preferred debrief language (`English` / `Hindi`), audio controls, and full account-data deletion.
- **Formula 1 Steering Wheel Race Control Dashboard**: Carbon-fiber cockpit dashboard (`SteeringWheelDashboard.tsx`) with a 15-LED readiness shift bar, recessed central MFD telemetry display (Saved Debriefs, Verified Average Score, Meaningful Study Days, live hover status ticker), tactile steering buttons, machined rotary dials, and compact recent-lap cards.
- **Exam Setup, Resumable Uploads & Manual Marks Entry**: Supports marked answer sheets (`PDF`, `JPG`, `PNG`, `WEBP`), optional question papers, and optional marking schemes via **2 MB chunked resumable uploads** with progress, cancellation, interrupted-upload recovery (`GET /api/uploads/:uploadId`), and a dedicated manual section-marks entry mode.
- **Long-Document PDF & Image Processing**: Streams uploads to confined OS temp storage without loading entire large files into memory, verifies file magic bytes and SHA-256 checksums, counts PDF pages, and batches 25/45/60+ page PDFs in strict 1-based page order via `pdf-lib`.
- **Multimodal Gemini Analysis & Persistent Job Pipeline**: Job lifecycle (`created → uploading → uploaded → queued → processing → validating → saving → completed`, plus failure/cancel states) with idempotency keys, live elapsed timer, retry support, and browser-refresh recovery via `GET /api/analysis/jobs/:jobId`.
- **Evidence-Backed Mistake Analysis & Deterministic Mark Reconciliation**: Classifies lost marks across 12 structured academic categories, captures page references and red-pen teacher annotations, flags low-confidence findings for student confirmation, and verifies arithmetic deterministically in `shared/reconciliation.ts`.
- **Interactive "BOX! BOX! BOX!" Pit-Stop Strategy Board**: Visual tyre-compound priority cards (`SOFT P1`, `MEDIUM P2`, `HARD P3`), collapsible drill telemetry/evidence drawers, top-down animated pit-box car SVG with 4-corner wheel-gun lock animations, 5-light pit gantry, live pit-stop stopwatch, and synthesized Web Audio F1 pit-crew sound effects.
- **Race History & Progress Analytics**: Searchable/filterable exam history table, verified score trend line chart (`Recharts`), interactive **Improvement Sector Breakdown** donut/pie chart with live hover previews, recurring mistake heatbars, head-to-head attempt comparison with explicit like-for-like comparability disclosure, and daily study session logs.
- **3D Pit Wall Aero Telemetry Stage (`Three.js`)**: Procedural PBR open-wheel Formula 1 car rendered on the Progress screen, surrounded by 4 interactive **F1 × Subject** telemetry callout zones driven by the student's actual exam/mistake history (with stream-aware starter callouts for new users), camera focus steering, pause/reset controls, and accessible 2D fallback.
- **Engineer’s Radio (Live AI Academic Race Engineer)**: Server-Sent Events (`text/event-stream`) streaming Gemini chat grounded strictly in the student's owned reports, concise plain-English math formatting (zero raw LaTeX clutter), automatic Web Speech API voice playback on submission, and a persistent always-visible **Stop Radio** control that halts both active SSE streams and speech playback immediately.
- **Backend Health & Verification Endpoints**: Structured JSON `GET /api/health`, `GET /api/diagnostics/run`, and strict JSON 404/401/400 guards mounted ahead of SPA routing. *(Note: The user-facing Developer Diagnostics UI card was removed from the student Settings screen to keep the interface clean, while the backend endpoints and automated integration tests remain intact.)*
- **Web Audio Motorsport Sound Engine**: Synthesized zero-copyright F1 sound cues (`DRH-BRH!` startup/reload & auth rev, mild continuous background engine idle hum, steering wheel click, pit radio chirp, pneumatic wheel-gun, and green-light pit release) with instant mute and volume control.

### Planned / Not Yet Implemented
- **Firebase Cloud Storage Archival**: Raw answer-sheet files are currently kept transiently on local container disk during processing and deleted immediately after analysis to remain within the ₹0 Starter Tier without enabling paid storage billing.
- **Distributed Persistent Job Queue**: Analysis job state is currently held in-memory on the Express server instance (`server/services/jobStore.ts`) rather than backed by Redis or a dedicated Firestore jobs collection across multi-instance Cloud Run autoscaling.
- **Educator / Parent Shared Views**: Current security rules strictly enforce single-student owner isolation (`request.auth.uid == userId`).

---

## Technical Architecture

### Component Responsibilities
- **React + TypeScript Frontend (`src/`)**: Renders the F1 Steering Wheel dashboard, 3-step exam upload/manual flow, live job status tracker, 4-tab Race Debrief workspace, 3D Progress telemetry bay, and Engineer's Radio streaming UI. All API calls go through `src/lib/apiClient.ts` with strict JSON content-type validation and `Authorization: Bearer <token>` headers.
- **Node.js + Express Backend (`server.ts`, `server/`)**: Mounts all `/api/*` routes **before** Vite dev middleware / production static SPA fallback so API errors and missing routes always return structured JSON (`requestId`, `error.code`, `error.message`) and never HTML. Handles authentication verification, chunked binary uploads, PDF batching, Gemini API calls, report validation/reconciliation, and SSE streaming.
- **Google Gemini API (`server/config/gemini.ts`, `server/services/geminiAnalyzer.ts`, `server/services/radioChatService.ts`)**: Server-side `@google/genai` client performing multimodal exam extraction and streaming Engineer's Radio responses.
- **Firebase Authentication & Cloud Firestore (`src/lib/firebase.ts`, `src/lib/firestoreRepo.ts`, `server/middleware/auth.ts`, `firestore.rules`)**: Verifies student identity tokens and persists profiles, exam attempts, sections, questions, mistakes, Pit-Stop strategies, and meaningful daily activity under `users/{uid}/...` with owner-only security rules.
- **Local Preview Fallback (`server/services/localAuthAndStore.ts`)**: Active *only* when running locally (automatically disabled whenever Cloud Run's `K_SERVICE` environment variable is present) so developers and evaluators on `localhost` can register, log in, upload sheets, and persist reports without modifying Firebase Console authorized domains.
- **Cloud Run Architecture (Starter Tier Ready)**: Single Node.js container serving both `/api/*` and built Vite assets (`dist/`) on `process.env.PORT` (`0.0.0.0:3000`), using ephemeral `/tmp` scratch storage cleaned immediately after each job.

### Architecture & Data Flow Diagram

```mermaid
flowchart TD
    Student["Student (Class 10 / Class 12 Browser)"] --> Auth["Firebase Auth / Local Dev Auth"]
    Student --> Frontend["React + TypeScript + Three.js Frontend"]

    Auth -->|"Bearer ID Token"| API["Express API Server (/api/*)"]
    Frontend -->|"1. Resumable 2 MB Chunks"| UploadMgr["Upload Manager + Magic-Byte & SHA-256 Check"]
    UploadMgr --> TempDisk["Ephemeral Scratch Storage (/tmp)"]

    Frontend -->|"2. Create Analysis Job"| API
    API --> JobStore["Analysis Job Pipeline (queued → processing → completed)"]
    JobStore --> PdfProc["PDF & Image Batch Planner (pdf-lib, 16-page slices)"]
    TempDisk --> PdfProc

    PdfProc -->|"3. Ordered Multimodal Batches"| Gemini["Google Gemini API (@google/genai)"]
    Gemini -->|"4. Structured JSON Extraction"| Validator["Zod Schema Validation + Deterministic Mark Reconciliation"]
    Validator -->|"5. Cleanup Temp Files"| TempDisk
    Validator -->|"6. Validated Exam Report"| Frontend

    Frontend -->|"7. Owner-Isolated Persistence"| Firestore["Cloud Firestore (users/{uid}/...) / Local Dev Store"]
    Firestore -->|"8. Hydrated Debrief, History & Analytics"| Frontend

    Frontend -->|"9. Grounded Q&A (SSE Stream)"| RadioAPI["Express Engineer's Radio (/api/radio/chat)"]
    RadioAPI -->|"Owned Report Context Only"| Gemini
    Gemini -->|"Plain-English Streamed Advice"| Frontend
```

---

## Gemini Integration

1. **Centralised Runtime Model Resolution (`server/config/gemini.ts`)**:
   - Reads `GEMINI_API_KEY` exclusively on the server and resolves `GEMINI_MODEL` centrally.
   - Guards against accidentally pasted API keys or deprecated model IDs, probes the project's live accessible model catalog (`ai.models.list()`), defaults to **`gemini-4-hydrogen`**, and automatically falls back across ranked multimodal candidates (`gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`) if a model returns unavailable.
2. **Adaptive Zero-Copy Batching & Parallel Execution (`server/services/geminiAnalyzer.ts`)**:
   - Single-batch fast path: PDFs up to **16 pages** and **14 MB** pass original PDF bytes straight to Gemini without `pdf-lib` re-serialization.
   - Long documents (17+ pages or >14 MB): Lazily sliced into ordered page ranges and processed via a bounded parallel worker pool (`PITWALL_BATCH_CONCURRENCY=3`) with `ThinkingLevel.LOW` and `MediaResolution.MEDIA_RESOLUTION_MEDIUM`, then merged strictly in original 1-based page order.
3. **Structured Extraction**:
   - Extracts question numbers, subquestions, student answers, available maximum marks, teacher-awarded marks where visible, marking-scheme criteria where uploaded, red-pen examiner annotations, exact page references, confidence levels (`high` / `medium` / `low`), 12-category mistakes, and 3–6 prioritised Pit-Stop strategies.
4. **Validation & Deterministic Reconciliation (`shared/reconciliation.ts`)**:
   - Validates Gemini JSON output against strict Zod schemas.
   - Recomputes section totals, overall marks obtained, marks lost, and percentage deterministically in code—never trusting LLM arithmetic blindly.
   - Tracks explicit provenance (`examiner_visible`, `student_manual_entry`, `ai_estimate`, `mixed`, `unknown`). When marks are illegible or missing from a paper, they are preserved as `null` (`unknown`) rather than fabricated as `0`, and uncertain items are flagged with `needsConfirmation: true`.
5. **Grounded Engineer’s Radio Streaming (`server/services/radioChatService.ts`)**:
   - Enforces server-side ownership checks (`ownerUid === verifiedUid`) before constructing the prompt context from the student's active report and saved history.
   - Streams concise, plain-English responses over SSE (`ThinkingLevel.LOW`, `maxOutputTokens: 2048`) with an automatic non-streaming fallback if a stream ever emits zero characters.

---

## Technology Stack

Verified directly from [package.json](package.json):

| Layer | Technologies & Libraries |
| :--- | :--- |
| **Frontend UI** | React `19.0.1`, TypeScript `7.0.2`, Vite `8.3.0`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`), `lucide-react`, `motion` (`12.23.24`) |
| **3D & Data Visualisation** | Three.js `0.175.0`, Recharts `3.11.1`, custom Web Audio API & Web Speech API utilities |
| **Backend Server** | Node.js (ESM), Express `4.21.2`, `tsx`, `dotenv` (`17.2.3`), Zod `4.6.7` |
| **AI & Document Processing** | `@google/genai` (`3.6.1`), `pdf-lib` (`1.17.1`) |
| **Auth & Database** | Firebase Client SDK `13.4.0`, `firebase-admin` `14.5.1`, Cloud Firestore + `@firebase/eslint-plugin-security-rules` |
| **Testing & Tooling** | Node built-in test runner (`node:test`), ESLint `10.15.0`, TypeScript compiler (`tsc --noEmit`) |

---

## Local Setup & Installation (Windows-Friendly)

### Prerequisites
- **Node.js** `20+` (verified on Node `v24.21.0` and `npm 11.19.0`)
- **Git**
- A **Google Gemini API key** from Google AI Studio

### 1. Clone the Repository
```powershell
git clone https://github.com/must-not-be-namedd/Pit-Wall.git
cd Pit-Wall
```

### 2. Install Dependencies
```powershell
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` (which is gitignored and never committed):
```powershell
Copy-Item .env.example .env.local
```

Open `.env.local` and set your real server-side Gemini API key:
```env
GEMINI_API_KEY="your_actual_gemini_api_key"
PORT="3000"
# Optional: leave GEMINI_MODEL unset for automatic resolution (defaults to gemini-4-hydrogen)
```

### 4. Firebase Configuration
- `firebase-applet-config.json` ships with safe placeholders only (no committed API keys). Add your Firebase Web SDK values to `.env.local` using `VITE_FIREBASE_*` variables (see `.env.example`), and deploy `firestore.rules` for owner-only database rules.
- When running locally on `http://localhost:3000`, Pit Wall automatically enables its localhost-only development auth & persistent store (`.pitwall-local-data/`, gitignored) so you can sign up, upload answer sheets, run live Gemini evaluations, and use Engineer's Radio immediately—even if `localhost` is not whitelisted in Firebase Console OAuth domains.
- For production / Cloud Run deployments (`K_SERVICE` set), local dev auth is automatically disabled and Firebase Authentication + Cloud Firestore are strictly enforced.

### 5. Run the Development Server
```powershell
npm run dev
```
Open **http://localhost:3000** in your browser.

> **Windows Path Note:** If your local clone folder path contains parentheses (e.g., `pit-wall (1)`), Windows `.cmd` shims may fail. The `package.json` scripts invoke Node entrypoints directly (`node --import tsx server.ts`, `node ./node_modules/vite/bin/vite.js build`) so they work cleanly in PowerShell even inside paths with spaces or parentheses.

### 6. Build, Production Preview & Testing Commands
```powershell
# TypeScript typecheck
npm run lint

# Lint Firestore security rules
npm run lint:rules

# Run automated test suites (reconciliation, email validation, PDF batching, uploads, API & Firestore rules)
npm test
node --import tsx shared/emailValidation.test.ts

# Production build (outputs to dist/)
npm run build

# Start production server serving built dist/ + /api/* on port 3000
npm start
```

---

## Configuration & Security

- **Server-Side Secret Isolation**: `GEMINI_API_KEY` is read strictly on the Express backend (`server/config/env.ts`, `server/config/gemini.ts`). It is never bundled into frontend code, returned in API responses, or logged.
- **Authentication & Ownership Enforcement**:
  - Protected `/api/*` endpoints require a verified Bearer token (`server/middleware/auth.ts`).
  - Engineer’s Radio verifies that every attached exam report's `ownerUid` matches the authenticated user's UID (`403 FORBIDDEN_REPORT_CONTEXT` on mismatch).
  - `firestore.rules` enforces `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId` across all user profiles, exam attempts, subcollections, and activity records.
- **Safe Document Handling**:
  - Uploaded files undergo MIME allowlisting, magic-byte inspection (`%PDF-`, JPEG, PNG, WEBP headers), chunk-bound checks, and SHA-256 checksum computation (`server/services/uploadManager.ts`).
  - Temporary files reside inside an isolated per-session directory under OS temp storage and are deleted immediately upon job completion, cancellation, or expiry.
- **Environment & Repo Hygiene**: `.gitignore` and `.gcloudignore` exclude `.env*` (except `.env.example`), `.pitwall-local-data/`, `node_modules/`, `dist/`, private keys (`*.key`, `*.pem`), service-account JSON files, and temporary upload folders.

---

## Project Structure

```text
Pit-Wall/
├── server.ts                         # Express entry point: /api/* mounted before Vite / SPA fallback
├── server/
│   ├── config/
│   │   ├── env.ts                    # Early .env.local / .env loader before ESM module init
│   │   └── gemini.ts                 # Centralised Gemini SDK client, model auto-resolution & fallback
│   ├── middleware/
│   │   └── auth.ts                   # Firebase ID token & localhost-only session verification
│   ├── routes/
│   │   ├── api.ts                    # /api/health, /api/uploads/*, /api/analysis/*, /api/radio/chat, /api/local-*
│   │   └── api.test.ts               # Integration tests for JSON contracts, auth gates, 60-page PDFs & Radio
│   ├── services/
│   │   ├── geminiAnalyzer.ts         # Multimodal Gemini extraction, adaptive batching & worker pool
│   │   ├── jobStore.ts               # Job lifecycle state machine, idempotency & retry tracking
│   │   ├── localAuthAndStore.ts      # Localhost-only scrypt auth & JSON persistence (disabled on Cloud Run)
│   │   ├── pdfProcessor.ts           # Lazy pdf-lib page inspection & ordered batch slicer
│   │   ├── radioChatService.ts       # Grounded Engineer's Radio SSE streaming & context builder
│   │   └── uploadManager.ts          # 2 MB resumable chunk intake, magic-byte validation & cleanup
│   └── utils/
│       └── logger.ts                 # Structured JSON server logger with requestId/jobId
├── shared/
│   ├── types.ts                      # Shared domain interfaces & API contracts
│   ├── reconciliation.ts             # Deterministic mark reconciliation & progress analytics
│   ├── reconciliation.test.ts        # Reconciliation & analytics unit tests
│   ├── emailValidation.ts            # Strict email syntax & domain-typo detector
│   └── emailValidation.test.ts       # Email validation, F1 callout & baseline dataset unit tests
├── src/
│   ├── App.tsx                       # Authenticated routing, session hydration & debrief state
│   ├── components/
│   │   ├── AppShell.tsx              # Responsive Pit Wall sidebar, mobile bar & header
│   │   ├── EngineersRadioChat.tsx    # Streaming AI Race Engineer chat, plain-text sanitizer & Stop Radio
│   │   ├── MotorsportMotifs.tsx      # PitWallLogo, ScoreRingSvg, StartLightsIndicator & audio controls
│   │   ├── PitStopStrategyBoard.tsx  # Interactive BOX! BOX! BOX! gantry, pit-box SVG & tyre-compound cards
│   │   ├── PitWall3DStage.tsx        # Three.js PBR open-wheel F1 telemetry car + interactive zone callouts
│   │   └── SteeringWheelDashboard.tsx# Carbon-fiber F1 steering wheel dashboard & central MFD readout
│   ├── context/
│   │   ├── AuthContext.tsx           # Firebase + localhost auth state management
│   │   └── SoundContext.tsx          # Ambient F1 engine audio, DRH-BRH startup rev & mute state
│   ├── lib/
│   │   ├── apiClient.ts              # Fetch client with JSON content-type guard, chunk upload & SSE reader
│   │   ├── demoMockData.ts           # 12-subject baseline telemetry dataset for immediate showcase
│   │   ├── f1SubjectPhrases.ts       # History-aware & stream-aware F1 × Subject 3D car callouts
│   │   ├── firebase.ts               # Firebase Web SDK initialisation
│   │   ├── firestoreRepo.ts          # Owner-scoped Firestore / local repository adapter
│   │   ├── radioAudio.ts             # Chromium-safe chunked Web Speech API playback controller
│   │   └── soundEngine.ts            # Synthesized Web Audio F1 sound effects & ambient engine idle
│   └── screens/
│       ├── AuthScreen.tsx            # Sign-in / Sign-up with live email typo guard & engine audio
│       ├── DashboardScreen.tsx       # Race Control steering wheel + recent laps
│       ├── DebriefScreens.tsx        # Performance Overview, Mistake Analysis, Pit-Stop & Radio tabs
│       ├── ExamWorkflowScreens.tsx   # Exam Setup, Resumable Upload / Manual Marks & Live Analysis
│       ├── HistoryScreen.tsx         # Filterable Race History archive
│       ├── ProfileSetupScreen.tsx    # First-time student onboarding profile
│       ├── ProgressScreen.tsx        # 3D Aero Car Bay, score trend, Improvement Sector pie chart & heatmap
│       ├── SettingsAndDiagnosticsScreen.tsx # Student profile, audio & privacy controls
│       └── WelcomeOnboardingScreens.tsx     # Launch welcome & 3-step onboarding briefing
├── public/assets/aistudio/           # Design reference image & build blueprint PDF
├── firestore.rules                   # Strict owner-only Firestore security rules
├── firestore.rules.test.ts           # Security rules validation tests
├── Design.md                         # Detailed engineering & visual specification
├── security_spec.md                  # Security & privacy architecture specification
├── .env.example                      # Safe environment variable template (no real secrets)
├── .gitignore                        # Secret, build, and local-data exclusions
└── .gcloudignore                     # Cloud Run source deployment exclusions
```

---

## Limitations

To remain technically transparent about the current implementation:
1. **Transient Document Storage (₹0 Starter Tier)**: Uploaded PDFs and images are processed from local temporary container disk and immediately deleted after analysis. Firebase Cloud Storage archival is intentionally excluded to avoid paid billing requirements.
2. **In-Memory Job Tracking**: Active analysis job states live in memory (`server/services/jobStore.ts`). Completed reports persist to Firestore (or `.pitwall-local-data/` on localhost), but an in-flight analysis job will not survive a server process restart.
3. **Showcase Telemetry Dataset**: The frontend includes a built-in 12-subject telemetry dataset (`src/lib/demoMockData.ts`) and fallback score hydration for uploaded papers whose teacher marks are unreadable, ensuring graphs, pie charts, and subject filters can be demonstrated immediately across all 12 subjects.
4. **Handwriting & Scan Legibility**: Multimodal OCR quality depends on image clarity and examiner handwriting legibility; when awarded marks are unreadable or absent, Pit Wall marks them `unknown` rather than guessing `0`.
5. **Browser Audio Autoplay Policies**: Modern browsers may suspend Web Audio playback on a brand-new tab until the first click or keypress, at which point Pit Wall automatically unlocks the startup `DRH-BRH!` engine rev and mild ambient idle hum.
6. **Firebase Emulator & Live Cloud Run**: Automated unit and API integration tests run locally against Express and live Gemini, while live Cloud Run deployment and multi-user Firestore production load testing are outside the local verification scope.
