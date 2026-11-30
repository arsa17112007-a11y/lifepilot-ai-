// LifePilot AI — Audit Trail
// Writes and queries immutable audit events and safety events for full
// observability into every agent action.

import prisma from '@/lib/db';
import { sanitizeForLog } from '@/lib/safety/guardrails';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Event types that can be recorded in the audit trail */
export type AuditEventType =
  | 'task_created'
  | 'plan_generated'
  | 'tool_called'
  | 'tool_result'
  | 'approval_requested'
  | 'approval_decided'
  | 'error'
  | 'safety_event'
  | 'kill_switch'
  | 'task_completed'
  | 'task_failed'
  | 'task_stopped'
  | 'step_started'
  | 'step_completed'
  | 'step_failed'
  | 'retry'
  | 'timeout';

/** Severity levels for audit events */
export type AuditSeverity = 'info' | 'warning' | 'error' | 'critical';

/** Trigger sources for audit events */
export type AuditTrigger = 'user' | 'schedule' | 'document' | 'system' | '';

/** Input to write an audit event */
export interface WriteAuditEventInput {
  runId?: string;
  taskId?: string;
  eventType: AuditEventType;
  severity?: AuditSeverity;
  summary: string;
  details?: Record<string, unknown>;
  toolName?: string;
  toolArgs?: string;
  toolResult?: string;
  trigger?: AuditTrigger;
}

/** Safety event types */
export type SafetyEventType =
  | 'prompt_injection'
  | 'unauthorized_action'
  | 'guardrail_triggered'
  | 'kill_switch_activated'
  | 'approval_expired'
  | 'suspicious_content'
  | 'validation_failure'
  | 'content_trust_failure';

/** Severity levels for safety events */
export type SafetySeverity = 'warning' | 'critical';

/** Action taken in response to a safety event */
export type SafetyAction = 'blocked' | 'flagged' | 'stopped' | '';

/** Input to write a safety event */
export interface WriteSafetyEventInput {
  eventType: SafetyEventType;
  severity?: SafetySeverity;
  description: string;
  source?: string;
  inputSnippet?: string;
  actionTaken?: SafetyAction;
  taskId?: string;
  runId?: string;
}

// ─── Write Functions ─────────────────────────────────────────────────────────

/**
 * Writes an immutable audit event to the AuditEvent table.
 * Automatically sanitizes tool arguments and results to redact sensitive data.
 *
 * @param event - The audit event data to record
 */
export async function writeAuditEvent(event: WriteAuditEventInput): Promise<void> {
  try {
    await prisma.auditEvent.create({
      data: {
        runId: event.runId || null,
        taskId: event.taskId || null,
        eventType: event.eventType,
        severity: event.severity || 'info',
        summary: event.summary,
        details: event.details ? JSON.stringify(event.details) : '{}',
        toolName: event.toolName || null,
        toolArgs: event.toolArgs ? sanitizeForLog(event.toolArgs) : '',
        toolResult: event.toolResult ? sanitizeForLog(event.toolResult) : '',
        trigger: event.trigger || '',
      },
    });
  } catch (error) {
    // Audit writes must never crash the agent — log and continue
    console.error(
      '[Audit] Failed to write audit event:',
      error instanceof Error ? error.message : String(error),
      { eventType: event.eventType, summary: event.summary }
    );
  }
}

/**
 * Writes a safety event to the SafetyEvent table.
 * Automatically sanitizes input snippets to redact sensitive data.
 *
 * @param event - The safety event data to record
 */
export async function writeSafetyEvent(event: WriteSafetyEventInput): Promise<void> {
  try {
    await prisma.safetyEvent.create({
      data: {
        eventType: event.eventType,
        severity: event.severity || 'warning',
        description: event.description,
        source: event.source || '',
        inputSnippet: event.inputSnippet
          ? sanitizeForLog(event.inputSnippet.slice(0, 1000))
          : '',
        actionTaken: event.actionTaken || '',
        taskId: event.taskId || null,
        runId: event.runId || null,
      },
    });
  } catch (error) {
    // Safety event writes must never crash the agent — log and continue
    console.error(
      '[Audit] Failed to write safety event:',
      error instanceof Error ? error.message : String(error),
      { eventType: event.eventType, description: event.description }
    );
  }
}

// ─── Query Functions ─────────────────────────────────────────────────────────

/** Prisma AuditEvent row shape (returned by queries) */
export interface AuditEventRecord {
  id: string;
  runId: string | null;
  taskId: string | null;
  eventType: string;
  severity: string;
  summary: string;
  details: string;
  toolName: string | null;
  toolArgs: string;
  toolResult: string;
  trigger: string;
  timestamp: Date;
}

/**
 * Retrieves the full audit trail for a specific task, ordered chronologically.
 *
 * @param taskId - The AgentTask ID to query
 * @returns Array of audit events for the task
 */
export async function getAuditTrail(taskId: string): Promise<AuditEventRecord[]> {
  const events = await prisma.auditEvent.findMany({
    where: { taskId },
    orderBy: { timestamp: 'asc' },
  });

  return events as AuditEventRecord[];
}

/**
 * Retrieves the most recent audit events across all tasks.
 *
 * @param limit - Maximum number of events to return (default: 50)
 * @returns Array of the most recent audit events
 */
export async function getRecentAuditEvents(limit: number = 50): Promise<AuditEventRecord[]> {
  const safeLimit = Math.min(Math.max(1, limit), 500);

  const events = await prisma.auditEvent.findMany({
    orderBy: { timestamp: 'desc' },
    take: safeLimit,
  });

  return events as AuditEventRecord[];
}

/**
 * Retrieves the most recent safety events.
 *
 * @param limit - Maximum number of events to return (default: 50)
 * @returns Array of the most recent safety events
 */
export async function getRecentSafetyEvents(limit: number = 50) {
  const safeLimit = Math.min(Math.max(1, limit), 500);

  return prisma.safetyEvent.findMany({
    orderBy: { timestamp: 'desc' },
    take: safeLimit,
  });
}

/**
 * Retrieves unresolved safety events for review.
 *
 * @returns Array of unresolved safety events
 */
export async function getUnresolvedSafetyEvents() {
  return prisma.safetyEvent.findMany({
    where: { resolved: false },
    orderBy: { timestamp: 'desc' },
  });
}
