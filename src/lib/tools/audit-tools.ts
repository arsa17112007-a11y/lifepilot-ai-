// LifePilot AI — Audit Tools
// Tool for writing structured audit events

import { z } from 'zod';
import prisma from '../db';
import { sanitizeForLog } from '../safety/guardrails';
import type { ToolDefinition, ToolResult } from '../agent/types';

const writeAuditEventInputSchema = z.object({
  runId: z.string().optional(),
  taskId: z.string().optional(),
  eventType: z.string().min(1),
  severity: z.enum(['info', 'warning', 'error', 'critical']).default('info'),
  summary: z.string().min(1),
  details: z.record(z.string(), z.unknown()).default({}),
  toolName: z.string().optional(),
  trigger: z.string().default('system'),
});

const writeAuditEventOutputSchema = z.object({
  eventId: z.string(),
});

export const writeAuditEventTool: ToolDefinition = {
  name: 'write_audit_event',
  description: 'Writes a persistent, sanitized audit event to the AuditEvent table.',
  inputSchema: writeAuditEventInputSchema,
  outputSchema: writeAuditEventOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof writeAuditEventInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const created = await prisma.auditEvent.create({
        data: {
          runId: input.runId || null,
          taskId: input.taskId || null,
          eventType: input.eventType,
          severity: input.severity,
          summary: sanitizeForLog(input.summary),
          details: sanitizeForLog(JSON.stringify(input.details)),
          toolName: input.toolName || null,
          trigger: input.trigger,
        },
      });

      return {
        success: true,
        data: { eventId: created.id },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `write_audit_event failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
