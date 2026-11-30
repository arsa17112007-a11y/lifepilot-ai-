# LifePilot AI

**Your Life. Organized. Automated. Safely.**

> **Agentware 2026 — Track 2: Life Admin**
> An autonomous, stateful, safety-first AI Life Administration Agent that manages bills, subscription renewals, documents/forms, travel planning, and grocery lists through a real multi-step execution engine and human-in-the-loop approval gate.

---

## 1. Why LifePilot AI Qualifies for Track 2 (Life Admin)

LifePilot AI is **not** a chatbot or static dashboard. It implements a genuine autonomous execution engine (`OBSERVE → PLAN → VALIDATE → EXECUTE → VERIFY → CONTINUE OR STOP`) backed by:

- **19 typed, Zod-validated tools** registered in a central [`ToolRegistry`](src/lib/agent/types.ts).
- **Persistent SQLite state** via Prisma ORM (tasks, runs, steps, tool executions, approvals, audit events, safety events, and global kill switch).
- **Flagship End-to-End Renewal Intelligence** workflow: ingests a renewal notice, compares alternatives (sandbox dataset), calculates savings, prepares a switch form, **pauses for explicit human approval**, executes the approved sandbox action, verifies the outcome, and writes a complete audit trail.
- **4 Independently Demonstrable Safety Controls**: Guardrails (prompt-injection & untrusted content boundary), Live Execution Monitor, Backend-enforced Global Kill Switch, and Immutable Sanitized Audit Trail.

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          Next.js App Router UI                          │
│  Dashboard · Agent Control · Bills · Renewals · Documents · Travel      │
│  Grocery · Approval Center · Execution Monitor · Audit · Safety         │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ REST API (/api/*)
┌────────────────────────────────▼────────────────────────────────────────┐
│                       Autonomous Agent Engine                           │
│   OBSERVE ─▶ PLAN ─▶ VALIDATE ─▶ EXECUTE ─▶ VERIFY ─▶ CONTINUE / STOP   │
│                                                                         │
│  • Kill Switch Check (before every step & tool call)                    │
│  • Guardrails (prompt injection scan + Zod schema validation)           │
│  • Retries (exponential backoff, max 3) & Timeouts (5m default)         │
│  • Mandatory HITL Approval Gate (pauses until human APPROVE/REJECT)     │
└──────┬─────────────────────────┬──────────────────────────┬─────────────┘
       │                         │                          │
┌──────▼──────┐          ┌───────▼────────┐         ┌───────▼────────┐
│ AI Provider │          │ Tool Registry  │         │  Prisma / DB   │
│ Gemini /    │          │ 19 Typed Tools │         │  SQLite dev.db │
│ OpenAI /    │          │ (Sandbox + DB) │         │  16 Models     │
│ Mock        │          └────────────────┘         └────────────────┘
└─────────────┘
```

---

## 3. Technology Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI, Lucide Icons
- **Backend**: Next.js API Routes, TypeScript, Zod validation
- **Database**: SQLite + Prisma ORM (`prisma@6.5.0`)
- **AI Abstraction**: `GeminiProvider`, `OpenAIProvider`, and transparent `MockProvider` (`src/lib/ai/provider.ts`)
- **Testing**: Jest + `ts-jest` (unit, integration, E2E renewal, and local Trap Pack tests)

---

## 4. Quick Setup (< 5 Minutes)

```bash
cd lifepilot-ai
npm install
cp .env.example .env
npx prisma db push
npx prisma generate
npm run dev
```

Open **http://localhost:3000**. Sample subscriptions, bills, and reminders are automatically seeded on first load.

---

## 5. Environment & API Credentials

Copy `.env.example` to `.env`:

```env
DATABASE_URL="file:./dev.db"
AI_PROVIDER="mock"         # "gemini" | "openai" | "mock"
AI_MODEL="gemini-2.0-flash"
GEMINI_API_KEY=""          # Optional: Google AI Studio key
OPENAI_API_KEY=""          # Optional: OpenAI key
```

- **Mock Mode (Default)**: Zero API cost, runs completely locally for deterministic judge evaluation.
- **Gemini Mode**: Set `AI_PROVIDER="gemini"` and `GEMINI_API_KEY="..."`. Estimated cost: `< $0.01` per full multi-step workflow using `gemini-2.0-flash`.

---

## 6. Running Tests

```bash
npx tsc --noEmit
npx jest --runInBand
npm run build
```

All 13 automated tests across `tests/agent.test.ts` and `tests/trap-pack.test.ts` verify:
- 19-tool registry & Zod schema validation
- Bill storage, idempotency keys, and duplicate detection
- Savings calculation & renewal comparison
- End-to-end Renewal Intelligence workflow with HITL pause & resume
- Backend Kill Switch enforcement
- 10 adversarial Trap Pack scenarios (prompt injection, PII redaction, expired approvals, invalid inputs)

---

## 7. Sandbox Mode & Known Limitations

- **Sandbox Operations**: External payments, subscription switches, travel bookings, and grocery orders execute against a clearly labeled **local sandbox adapter** (`execute_sandbox_action`) and update local SQLite state only. No real money is moved.
- **OCR**: Image uploads (JPG/PNG) use a sandbox OCR placeholder unless an external vision/OCR service is configured; PDFs use `pdf-parse` and plain-text extraction.
- **Trap Pack Note**: No external organizer Trap Pack files were present in the workspace; `tests/trap-pack.test.ts` implements all 10 local adversarial test cases specified for evaluation.
