// LifePilot AI — Reminder Tools
// Tool for creating reminders linked to bills or subscriptions

import { z } from 'zod';
import prisma from '../db';
import type { ToolDefinition, ToolResult } from '../agent/types';

const createReminderInputSchema = z.object({
  userId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().default(''),
  dueDate: z.string().min(1),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  relatedBillId: z.string().optional(),
  relatedSubId: z.string().optional(),
});

const createReminderOutputSchema = z.object({
  reminderId: z.string(),
  dueDate: z.string(),
  priority: z.string(),
});

export const createReminder: ToolDefinition = {
  name: 'create_reminder',
  description: 'Creates a scheduled reminder for a bill, subscription renewal, or administrative task.',
  inputSchema: createReminderInputSchema,
  outputSchema: createReminderOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof createReminderInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const parsedDate = new Date(input.dueDate);
      const dueDate = isNaN(parsedDate.getTime())
        ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        : parsedDate;

      const reminder = await prisma.reminder.create({
        data: {
          userId: input.userId,
          title: input.title,
          description: input.description,
          dueDate,
          priority: input.priority,
          status: 'pending',
          relatedBillId: input.relatedBillId || null,
          relatedSubId: input.relatedSubId || null,
        },
      });

      return {
        success: true,
        data: {
          reminderId: reminder.id,
          dueDate: reminder.dueDate.toISOString(),
          priority: reminder.priority,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `create_reminder failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
