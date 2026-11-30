# AGENT.md — Autonomous Agent Architecture & Tool Registry

## Models & Stack

- **LLM / Vision Models**: Google Gemini (`gemini-2.0-flash`, default when `AI_PROVIDER="gemini"`), OpenAI-compatible (`gpt-4o-mini` when `AI_PROVIDER="openai"`), and deterministic `MockProvider` (`AI_PROVIDER="mock"` for offline/CI evaluation).
- **Framework & Runtime**: Next.js 16 (App Router), React 19, TypeScript 5, Zod 4 validation.
- **Persistence & State**: SQLite via Prisma ORM (`@prisma/client@6.5.0`).
- **Document Parsing**: `pdf-parse` for PDFs, plain-text extraction, and Gemini Vision API (`inlineData`) for JPG/PNG OCR.

## Execution Loop

LifePilot AI implements a stateful multi-step execution engine in `src/lib/agent/engine.ts`:

```
OBSERVE ─▶ PLAN ─▶ VALIDATE ─▶ EXECUTE ─▶ VERIFY ─▶ CONTINUE OR STOP
```

1. **OBSERVE**: Loads `AgentTask`, ensures user context, scans all inputs and descriptions through `checkContentTrust()` and `detectPromptInjection()`.
2. **PLAN**: Generates a structured `PlanStep[]` array (domain workflow or AI-planned using registered tools). Persists plan to `AgentRun.plan`.
3. **VALIDATE**: Checks `maxSteps` (20), `timeoutMs` (300,000ms), `isKillSwitchActive()`, and Zod input schema for the target tool.
4. **EXECUTE**:
   - If `tool.requiresApproval === true`, creates an `ApprovalRequest` (24h expiry), sets task status to `waiting_approval`, writes an `AuditEvent`, and **stops cleanly** until human decision.
   - Otherwise executes the tool via `ToolRegistry.execute()` with up to 3 retries and exponential backoff.
5. **VERIFY**: Records `AgentStep`, `ToolExecution`, and `AuditEvent` in SQLite; scans extracted document text for embedded prompt injections.
6. **CONTINUE / STOP**: Advances to the next step or completes the run.

## Registered Tools (21)

| Tool | Permission | Approval Required | Purpose |
|---|---|---|---|
| `read_document` | `read` | No | Read DB document or extract PDF/text/image (Gemini Vision OCR) |
| `extract_invoice_data` | `read` | No | Structured extraction of bills/renewals/forms |
| `save_bill` | `write` | No | Save bill with idempotency key protection |
| `find_duplicate_bill` | `read` | No | Exact invoice # & fuzzy amount/provider dedup |
| `get_upcoming_bills` | `read` | No | Query pending/overdue bills within N days |
| `create_reminder` | `write` | No | Schedule due-date reminder |
| `get_subscription` | `read` | No | Retrieve subscription record(s) |
| `compare_renewal_options` | `read` | No | Compare against sandbox alternatives |
| `calculate_savings` | `read` | No | Compute monthly/annual & % savings |
| `prepare_switch_form` | `write` | **Yes** | Prepare subscription switch details |
| `create_approval_request` | `write` | No | Create 24h-expiring HITL approval request |
| `approve_action` | `approve` | **Yes** | Mark approval approved (human endpoint only) |
| `reject_action` | `approve` | **Yes** | Mark approval rejected (never auto-retried) |
| `prepare_travel_plan` | `write` | No | Generate itinerary & sandbox cost estimate |
| `create_grocery_list` | `write` | No | Parse, categorize, deduplicate grocery items |
| `search_grocery_catalog` | `read` | No | Search mock grocery catalog for prices & stock |
| `prepare_grocery_cart` | `write` | No | Stage sandbox cart for checkout approval |
| `get_task_status` | `read` | No | Track live task status, phase, and pending approvals |
| `execute_sandbox_action` | `execute` | **Yes** | Execute verified, approved sandbox action |
| `verify_action` | `read` | No | Verify sandbox execution in audit logs |
| `write_audit_event` | `write` | No | Persist sanitized audit event |
