# Pit Wall — Your Personal Race Engineer for Exam Preparation

An evidence-based AI examination analysis and academic improvement platform for Class 10 and Class 12 students, inspired by Formula 1 race engineering.

## Key Capabilities

- **Multimodal Answer-Sheet Evaluation**: Upload marked answer sheets (PDF, JPG, PNG, WEBP — including >10 MB scans up to 150 MB via 2 MB resumable chunks and 25/45+ page PDFs processed in ordered batches without truncation), plus optional question papers and official marking schemes.
- **Deterministic Mark Reconciliation**: Server-side score verification (`shared/reconciliation.ts`) preserving mark provenance (`examiner_visible`, `student_manual_entry`, `ai_estimate`, `unknown`) and keeping unknown marks as `null` rather than `0`.
- **Evidence-Backed Mistake Diagnosis & Pit-Stop Strategies**: Structured 12-category mistake taxonomy with exact page citations, red-pen examiner annotation capture, confidence flags, and interactive Pit-Stop drills persisted to Cloud Firestore.
- **Engineer’s Radio (Live AI Academic Race Engineer)**: Authenticated, streaming Gemini-powered Race Engineer chatbot grounded strictly in the student's owned examination reports and history.
- **3D Pit Wall Telemetry & Opt-In Motorsport Sound Design**: Scoped Three.js PBR open-wheel telemetry car stage (with pause, camera reset, 2D fallback, and reduced-motion support) and silent-by-default synthesized Web Audio cues.
- **Permanent Developer Diagnostics**: Live end-to-end verification suite under *Profile & Settings* with JSON export.

## Local Development & Verification

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment** (`.env.local`):
   ```env
   GEMINI_API_KEY="your_actual_gemini_api_key"
   # GEMINI_MODEL is optional and automatically resolved (defaults to gemini-4-hydrogen with live fallback)
   ```
3. **Start integrated Express + Vite development server** (port `3000`):
   ```bash
   npm run dev
   ```
4. **Run typecheck, Firestore rules lint, automated tests, and production build**:
   ```bash
   npm run lint
   npm run lint:rules
   npm test
   npm run build
   npm start
   ```

See [Design.md](Design.md) and [security_spec.md](security_spec.md) for full architecture, API contracts, Firestore schemas, and ₹0 Starter Tier deployment details.
