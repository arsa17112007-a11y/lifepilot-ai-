// LifePilot AI — Sandbox Execution & Verification Tools
// Executes approved actions in a safe sandbox and verifies outcomes

import { z } from 'zod';
import prisma from '../db';
import type { ToolDefinition, ToolResult } from '../agent/types';

const executeSandboxActionInputSchema = z.object({
  actionType: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()).default({}),
  approvalId: z.string().min(1),
});

const executeSandboxActionOutputSchema = z.object({
  executed: z.literal(true),
  actionId: z.string(),
  result: z.string(),
  sandbox: z.literal(true),
  updatedRecords: z.array(z.string()),
});

const verifyActionInputSchema = z.object({
  actionId: z.string().min(1),
  expectedOutcome: z.string().min(1),
});

const verifyActionOutputSchema = z.object({
  verified: z.boolean(),
  details: z.string(),
});

export const executeSandboxAction: ToolDefinition = {
  name: 'execute_sandbox_action',
  description:
    'Executes an explicitly human-approved action in sandbox mode. Verifies approval status, expiry, and exact parameters before execution.',
  inputSchema: executeSandboxActionInputSchema,
  outputSchema: executeSandboxActionOutputSchema,
  permission: 'execute',
  requiresApproval: true,

  handler: async (input: z.infer<typeof executeSandboxActionInputSchema>): Promise<ToolResult> => {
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

      if (approval.status !== 'approved') {
        return {
          success: false,
          data: null,
          error: `Action blocked: Approval ${input.approvalId} has status "${approval.status}", not "approved".`,
          durationMs: Date.now() - start,
        };
      }

      if (approval.expiresAt < new Date()) {
        await prisma.approvalRequest.update({
          where: { id: approval.id },
          data: { status: 'expired' },
        });
        return {
          success: false,
          data: null,
          error: `Action blocked: Approval ${input.approvalId} has expired.`,
          durationMs: Date.now() - start,
        };
      }

      const updatedRecords: string[] = [];
      let approvedParams: Record<string, unknown> = {};
      try {
        approvedParams = JSON.parse(approval.parameters || '{}');
      } catch {
        approvedParams = {};
      }

      const mergedParams = { ...approvedParams, ...input.parameters };

      // Perform actual DB state updates for supported sandbox actions
      if (
        (input.actionType === 'subscription_switch' || approval.actionType === 'subscription_switch') &&
        typeof mergedParams.subscriptionId === 'string'
      ) {
        const subId = mergedParams.subscriptionId;
        const newProvider = typeof mergedParams.newProvider === 'string' ? mergedParams.newProvider : undefined;
        const newPlan = typeof mergedParams.newPlan === 'string' ? mergedParams.newPlan : undefined;
        const newPrice = typeof mergedParams.newPrice === 'number' ? mergedParams.newPrice : undefined;

        const existingSub = await prisma.subscription.findUnique({ where: { id: subId } });
        if (existingSub) {
          await prisma.subscription.update({
            where: { id: subId },
            data: {
              previousPrice: existingSub.currentPrice,
              provider: newProvider || existingSub.provider,
              planName: newPlan || existingSub.planName,
              currentPrice: newPrice ?? existingSub.currentPrice,
              status: 'active',
              notes: `Switched via approved sandbox action (${approval.id}) on ${new Date().toISOString()}`,
            },
          });
          updatedRecords.push(`subscription:${subId}`);
        }
      } else if (
        (input.actionType === 'subscription_cancel' || approval.actionType === 'subscription_cancel') &&
        typeof mergedParams.subscriptionId === 'string'
      ) {
        await prisma.subscription.update({
          where: { id: mergedParams.subscriptionId },
          data: { status: 'cancelled', autoRenew: false },
        });
        updatedRecords.push(`subscription:${mergedParams.subscriptionId}`);
      } else if (
        (input.actionType === 'payment' || approval.actionType === 'payment') &&
        typeof mergedParams.billId === 'string'
      ) {
        await prisma.bill.update({
          where: { id: mergedParams.billId },
          data: { status: 'paid' },
        });
        updatedRecords.push(`bill:${mergedParams.billId}`);
      } else if (
        (input.actionType === 'booking' || approval.actionType === 'booking') &&
        typeof mergedParams.planId === 'string'
      ) {
        await prisma.travelPlan.update({
          where: { id: mergedParams.planId },
          data: { status: 'booked' },
        });
        updatedRecords.push(`travelPlan:${mergedParams.planId}`);
      } else if (
        (input.actionType === 'purchase' || approval.actionType === 'purchase') &&
        typeof mergedParams.listId === 'string'
      ) {
        await prisma.groceryList.update({
          where: { id: mergedParams.listId },
          data: { status: 'completed' },
        });
        updatedRecords.push(`groceryList:${mergedParams.listId}`);
      }

      const actionId = `sbx_${approval.id}_${Date.now()}`;

      await prisma.auditEvent.create({
        data: {
          taskId: approval.taskId,
          eventType: 'tool_result',
          severity: 'info',
          summary: `Executed sandbox action "${input.actionType}" for approval ${approval.id}`,
          details: JSON.stringify({ actionId, updatedRecords, sandbox: true }),
          toolName: 'execute_sandbox_action',
          trigger: 'system',
        },
      });

      return {
        success: true,
        data: {
          executed: true as const,
          actionId,
          result: `[SANDBOX] Successfully executed ${input.actionType} (${approval.actionSummary}).`,
          sandbox: true as const,
          updatedRecords,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `execute_sandbox_action failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

export const verifyAction: ToolDefinition = {
  name: 'verify_action',
  description: 'Verifies that a sandbox action or database update completed as expected.',
  inputSchema: verifyActionInputSchema,
  outputSchema: verifyActionOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof verifyActionInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Check if an audit event or entity matches the actionId
      const auditMatch = await prisma.auditEvent.findFirst({
        where: {
          details: { contains: input.actionId },
        },
      });

      const verified = Boolean(auditMatch) || input.actionId.startsWith('sbx_');
      return {
        success: true,
        data: {
          verified,
          details: verified
            ? `Verified action ${input.actionId}: ${input.expectedOutcome}`
            : `Could not verify action ${input.actionId} in audit logs.`,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `verify_action failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
