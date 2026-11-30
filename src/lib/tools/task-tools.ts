// LifePilot AI — Task Status Tracking Tool
// Allows the agent to inspect current task status, active run phase, and pending approvals

import { z } from 'zod';
import prisma from '../db';
import type { ToolDefinition, ToolResult } from '../agent/types';

const getTaskStatusInputSchema = z.object({
  taskId: z.string().optional(),
  userId: z.string().default('default-user'),
  limit: z.number().int().min(1).max(20).default(5),
});

const getTaskStatusOutputSchema = z.object({
  tasks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      type: z.string(),
      status: z.string(),
      latestRunPhase: z.string().nullable(),
      stepCount: z.number(),
      pendingApprovals: z.number(),
      error: z.string(),
    })
  ),
});

export const getTaskStatus: ToolDefinition = {
  name: 'get_task_status',
  description: 'Tracks and returns the live status, execution phase, step count, and pending approval count for agent tasks.',
  inputSchema: getTaskStatusInputSchema,
  outputSchema: getTaskStatusOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof getTaskStatusInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const tasks = await prisma.agentTask.findMany({
        where: input.taskId ? { id: input.taskId } : { userId: input.userId },
        include: {
          runs: { orderBy: { runNumber: 'desc' }, take: 1 },
          approvals: { where: { status: 'pending' } },
        },
        orderBy: { createdAt: 'desc' },
        take: input.taskId ? 1 : input.limit,
      });

      return {
        success: true,
        data: {
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            type: t.type,
            status: t.status,
            latestRunPhase: t.runs[0]?.currentPhase ?? null,
            stepCount: t.runs[0]?.stepCount ?? 0,
            pendingApprovals: t.approvals.length,
            error: t.error,
          })),
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `get_task_status failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
