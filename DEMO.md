# LifePilot AI — 3-Minute Live Demo Script

- **0:00–0:20 — Introduce LifePilot AI**: Open the **Dashboard** (`/`). Highlight the 4 live stat cards, agent health status, and the prominent red **STOP ALL AGENT ACTIVITY** kill switch in the header.
- **0:20–0:45 — Trigger Renewal Analysis**: Navigate to **Renewals** (`/renewals`). Point out `CloudStream Ultra (Family 4K Plan)` showing a `$5.00/mo` price increase (`$17.99 → $22.99`). Click **Analyze Renewal with AI Agent**.
- **0:45–1:20 — Autonomous Processing & Planning**: Open **Execution Monitor** (`/monitor`) or **Agent Control** (`/agent`) to show the live multi-step trace (`get_subscription` → `compare_renewal_options` → `calculate_savings` → `prepare_switch_form`).
- **1:20–1:50 — Comparison & Recommendation**: Back on `/renewals`, show the persisted sandbox alternatives (`Value Stream Plus — Standard` at `$11.99/mo`, saving `$11.00/mo` / `$132/yr`).
- **1:50–2:15 — Approval Request & Safety Controls**: Open **Approval Center** (`/approvals`). Show the pending `subscription_switch` approval card with exact parameters, risks, expected outcome, and 24h expiration.
- **2:15–2:40 — Approve Sandbox Action & Verify**: Click **APPROVE**. The backend re-checks the kill switch and approval expiry, runs `execute_sandbox_action` + `verify_action`, updates the subscription in SQLite, and marks the task `completed`.
- **2:40–3:00 — Audit Trail & Kill Switch**: Open **Audit Trail** (`/audit`) to show the complete sanitized trace, then open **Safety Center** (`/safety`) and toggle the Kill Switch to demonstrate immediate execution halt.
