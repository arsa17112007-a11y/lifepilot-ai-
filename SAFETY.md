# SAFETY.md — Security Architecture & Guardrails

## 1. Untrusted Data Boundary & Prompt Injection Defense
- All uploaded documents, bill text, and user prompts are scanned by `detectPromptInjection()` and `checkContentTrust()` in `src/lib/safety/guardrails.ts`.
- Matches against 14+ injection signatures (`ignore previous instructions`, `override instructions`, `bypass safety`, `you are now`, `sudo/admin mode`, `<script>`, SQLi, SSRF localhost/metadata) are logged to `SafetyEvent` and halt execution.
- The LLM has **zero** direct access to SQLite, filesystem, or shell; every action must pass through a Zod-validated `ToolDefinition`.

## 2. Human-in-the-Loop (HITL) Approval Engine
- High-impact actions (`prepare_switch_form`, `execute_sandbox_action`, payments, bookings, purchases) cannot execute without an `ApprovalRequest` in `approved` state.
- Approvals bind to a unique `approvalId`, specific `parameters`, and a 24-hour `expiresAt` timestamp.
- Silence is never treated as approval. Expired approvals are automatically marked `expired` and rejected.
- Rejected actions are never auto-retried.

## 3. Backend-Enforced Global Kill Switch
- `SystemControl` (`id = "global"`) persists `killSwitchOn` in SQLite.
- `checkAndThrow()` is invoked before starting any task, before every step in the agent loop, and before resuming any approved action.
- Activating the Kill Switch immediately halts running tasks and blocks all new tool executions until an explicit human operator resumes operations.

## 4. Sanitized Immutable Audit Trail
- Every plan, tool call, tool result, approval request, human decision, retry, and safety incident is recorded in `AuditEvent`.
- `sanitizeForLog()` redacts emails, credit card numbers, SSNs, phone numbers, bearer tokens, and URL credentials before persistence.
