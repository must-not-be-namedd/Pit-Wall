# 🏎️ PIT WALL
### Your Personal Race Engineer for Exam Preparation

**Every mark tells a story. Every mistake is data. Every exam is another lap.**

Pit Wall is an AI-powered academic analysis platform built for Class 10 and Class 12 students. Inspired by Formula 1 race engineering, it turns marked answer sheets into actionable insights, personalised study strategies, and measurable academic improvement.

Upload your answer sheet. Get your debrief. Find your next move.

---

## 🏁 The Problem

Students get their marks back. But do they really understand where they went wrong?

A score tells you *how you performed*. It doesn't always tell you:
- Why you lost marks.
- Which mistakes keep repeating.
- What concepts need attention.
- How to improve before the next exam.

**Pit Wall turns exam feedback into an improvement strategy.**

## ⚡ The Solution

Think of every exam as a race.

Pit Wall acts as your personal race engineer—analysing performance, identifying weak sectors, and helping you prepare for the next lap.

### Your race-day toolkit

- 📄 **Upload & Analyse** — Upload scanned answer sheets, PDFs, question papers, or marking schemes. Manual marks entry is also supported.
- 🧠 **Gemini-Powered Debrief** — Multimodal AI analyses answers, visible marks, teacher annotations, and marking criteria.
- 🎯 **Mistake Analysis** — Understand where marks were lost, with page references, confidence indicators, and explanations.
- 🛠️ **Pit-Stop Strategy** — Get prioritised improvement drills and targeted study recommendations.
- 📻 **Engineer's Radio** — Ask follow-up questions and receive tutoring grounded in your exam reports.
- 📊 **Race History & Telemetry** — Track scores, recurring mistakes, study activity, and progress across exams.
- 🏎️ **Immersive Race Control** — An F1-inspired interface with an interactive steering-wheel dashboard, 3D telemetry stage, and motorsport audio.

## 🧠 Powered by Google Gemini

Gemini is at the heart of Pit Wall.

Using the Google GenAI SDK, the platform analyses scanned documents and images to extract structured examination insights.

The important part? **AI does the interpretation. Code does the arithmetic.**

- Structured AI responses are validated before use.
- Marks and totals are reconciled deterministically.
- Unreadable or missing marks remain *unknown* rather than being guessed.
- Uncertain findings are flagged for student confirmation.
- Engineer's Radio uses the authenticated student's own report context.

This keeps the feedback useful, traceable, and honest.

## 🏎️ Under the Hood

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express |
| AI | Google Gemini API (`@google/genai`) |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Document Processing | pdf-lib |
| Visualisation | Three.js, Recharts |
| Validation | Zod |
| Audio | Web Audio API, Web Speech API |

### System Architecture

```mermaid
flowchart TD
    A["🎓 Student"] --> B["Pit Wall Frontend"]
    B --> C["Firebase Authentication"]
    B --> D["Express API"]
    D --> E["Upload & PDF Processing"]
    E --> F["Google Gemini"]
    F --> G["Structured Analysis"]
    G --> H["Validation & Mark Reconciliation"]
    H --> I["Exam Debrief"]
    I --> J["Pit-Stop Strategy"]
    I --> K["Engineer's Radio"]
    I --> L["Progress & Race History"]
    C --> M["Cloud Firestore"]
    H --> M
```

## 🎨 Inside the Cockpit

### Design & Experience

Built around a premium motorsport aesthetic—carbon textures, steering-wheel controls, telemetry-inspired visualisations, and a focused academic workspace.

**70% academic clarity. 30% F1 atmosphere.**

### 🏁 The Main Dashboard

The starting point of the Pit Wall experience.

<p align="center">
  <img src="https://github.com/user-attachments/assets/6039f2a8-6ddd-4996-9470-ce7bc77eec3a" alt="Pit Wall Main Dashboard" width="100%">
</p>

### ⚡ Explore the Cockpit

| 📄 Paper Upload | 🛠️ Pit-Stop Strategy |
|:---:|:---:|
| <img src="https://github.com/user-attachments/assets/1d275bc7-e1bc-48d2-95a0-bdb404def5f4" alt="Paper Upload" width="100%"> | <img src="https://github.com/user-attachments/assets/2432bfa0-7aa1-403e-94dd-5faec6461424" alt="Pit-Stop Strategy" width="100%"> |
| Upload and analyse examination papers. | Turn mistakes into your next improvement plan. |

| 📊 Progress & Telemetry | 📻 Engineer's Radio |
|:---:|:---:|
| <img src="https://github.com/user-attachments/assets/8c4dcb36-3cd6-4a35-823a-4ab5248a3d8a" alt="Progress and Telemetry" width="100%"> | <img src="https://github.com/user-attachments/assets/703ec436-9d4b-478d-9bba-3945485ea1ab" alt="Engineer's Radio Live Chatbot" width="100%"> |
| Track performance and academic progress. | Get interactive, AI-powered academic guidance. |

## 🔧 Get Started

### Prerequisites
- Node.js 20+
- Git
- Google Gemini API key
- Firebase project for production authentication and Firestore

### Installation

```bash
git clone https://github.com/must-not-be-namedd/Pit-Wall.git
cd Pit-Wall
npm install
```

Create your local environment file:

```powershell
Copy-Item .env.example .env.local
```

Add your Gemini API key to `.env.local`:

```env
GEMINI_API_KEY=your_gemini_api_key
PORT=3000
```

Configure your Firebase environment variables using `.env.example`, then start the application:

```bash
npm run dev
```

Open **http://localhost:3000** and enter the cockpit.

### Useful Commands

```bash
npm run lint        # TypeScript checks
npm run lint:rules  # Firestore rules checks
npm test            # Automated tests
npm run build       # Production build
npm start           # Production server
```

## 🔐 Security & Reliability

- Gemini API credentials stay on the server.
- Protected APIs require authenticated access.
- Firestore rules enforce student-level data ownership.
- Uploaded documents undergo file-type and integrity checks.
- Temporary documents are cleaned up after processing.
- AI-generated marks are never silently treated as verified scores.

## ⚠️ Current Limitations

We're keeping the engineering transparent:

- **Document retention:** Uploaded answer sheets are temporarily processed and deleted after analysis. Permanent file archival is not yet implemented.
- **Job recovery:** Active analysis jobs are held in server memory and may not survive a server restart.
- **Handwriting quality:** Analysis accuracy depends on scan clarity and readable examiner annotations.
- **Demo telemetry:** Built-in sample data is available to demonstrate dashboards and visualisations.
- **Production verification:** Multi-instance deployment and production-scale load testing remain future validation work.

## 🏆 What's Next?

The next lap is about making Pit Wall even more capable:

- Persistent document storage.
- Distributed job processing and recovery.
- Educator and parent dashboards.
- Deeper cross-exam performance insights.

## 💬 The Philosophy

> Don't just chase a higher score. Understand the race behind it.

Pit Wall was built for students who want more than a marksheet. It brings together multimodal AI, evidence-backed feedback, and a little Formula 1 engineering spirit to make academic improvement more structured and actionable.

**Lights out. Analyse. Improve. Repeat.** 🏁

---

*Built for the Gemini 4 Sprints — Bangalore Edition.*
