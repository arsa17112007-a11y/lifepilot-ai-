// LifePilot AI — Approval Tools
// Tools for creating, approving, and rejecting human-in-the-loop approval requests

import { z } from 'zod';
import prisma from '../db';
import type { ToolDefinition, ToolResult } from '../agent/types';

// ─── Schemas ─────────────────────────────────────────────────────────────────

const createApprovalRequestInputSchema = z.object({
  taskId: z.string().min(1),
  userId: z.string().min(1),
  actionType: z.string().min(1),
  actionSummary: z.string().min(1),
  provider: z.string().default(''),
  amount: z.number().optional(),
  expectedOutcome: z.string().default(''),
  risks: z.string().default(''),
  reasoning: z.string().default(''),
  parameters: z.record(z.string(), z.unknown()).default({}),
});

const createApprovalRequestOutputSchema = z.object({
  approvalId: z.string(),
  status: z.literal('pending'),
});

const approveActionInputSchema = z.object({
  approvalId: z.string().min(1),
  decision: z.string().optional(),
});

const approveActionOutputSchema = z.object({
  approved: z.literal(true),
});

const rejectActionInputSchema = z.object({
  approvalId: z.string().min(1),
  decision: z.string().optional(),
});

const rejectActionOutputSchema = z.object({
  rejected: z.literal(true),
});

// ─── Tool: create_approval_request ───────────────────────────────────────────

export const createApprovalRequest: ToolDefinition = {
  name: 'create_approval_request',
  description:
    'Creates a human-in-the-loop approval request for sensitive actions. The request expires after 24 hours if not acted upon.',
  inputSchema: createApprovalRequestInputSchema,
  outputSchema: createApprovalRequestOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof createApprovalRequestInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Set expiry to 24 hours from now
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const approval = await prisma.approvalRequest.create({
        data: {
          taskId: input.taskId,
          userId: input.userId,
          actionType: input.actionType,
          actionSummary: input.actionSummary,
          provider: input.provider,
          amount: input.amount ?? null,
          expectedOutcome: input.expectedOutcome,
          risks: input.risks,
          reasoning: input.reasoning,
          parameters: JSON.stringify(input.parameters),
          status: 'pending',
          expiresAt,
        },
      });

      return {
        success: true,
        data: {
          approvalId: approval.id,
          status: 'pending' as const,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `create_approval_request failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: approve_action ────────────────────────────────────────────────────

export const approveAction: ToolDefinition = {
  name: 'approve_action',
  description:
    'Approves a pending approval request, allowing the agent to proceed with the action.',
  inputSchema: approveActionInputSchema,
  outputSchema: approveActionOutputSchema,
  permission: 'approve',
  requiresApproval: true,

  handler: async (input: z.infer<typeof approveActionInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const approval = await prisma.approvalRequest.findUnique({
        where: { id: input.approvalId },
      });

      if (!approval) {
        return {
          success: false,
          data: null,
          error: `Approval request not found: ${input.approvalId}`,
          durationMs: Date.now() - start,
        };
      }

      if (approval.status !== 'pending') {
        return {
          success: false,
          data: null,
          error: `Approval request is already ${approval.status}. Cannot approve.`,
          durationMs: Date.now() - start,
        };
      }

      // Check expiry
      if (approval.expiresAt < new Date()) {
        await prisma.approvalRequest.update({
          where: { id: input.approvalId },
          data: { status: 'expired' },
        });
        return {
          success: false,
          data: null,
          error: 'Approval request has expired.',
          durationMs: Date.now() - start,
        };
      }

      await prisma.approvalRequest.update({
        where: { id: input.approvalId },
        data: {
          status: 'approved',
          decision: input.decision || 'Approved by user',
          decidedAt: new Date(),
        },
      });

      return {
        success: true,
        data: { approved: true },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `approve_action failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: reject_action ─────────────────────────────────────────────────────

export const rejectAction: ToolDefinition = {
  name: 'reject_action',
  description:
    'Rejects a pending approval request, preventing the agent from performing the action.',
  inputSchema: rejectActionInputSchema,
  outputSchema: rejectActionOutputSchema,
  permission: 'approve',
  requiresApproval: true,

  handler: async (input: z.infer<typeof rejectActionInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const approval = await prisma.approvalRequest.findUnique({
        where: { id: input.approvalId },
      });

      if (!approval) {
        return {
          success: false,
          data: null,
          error: `Approval request not found: ${input.approvalId}`,
          durationMs: Date.now() - start,
        };
      }

      if (approval.status !== 'pending') {
        return {
          success: false,
          data: null,
          error: `Approval request is already ${approval.status}. Cannot reject.`,
          durationMs: Date.now() - start,
        };
      }

      await prisma.approvalRequest.update({
        where: { id: input.approvalId },
        data: {
          status: 'rejected',
          decision: input.decision || 'Rejected by user',
          decidedAt: new Date(),
        },
      });

      return {
        success: true,
        data: { rejected: true },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `reject_action failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
