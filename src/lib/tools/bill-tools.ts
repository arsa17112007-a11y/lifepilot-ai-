// LifePilot AI — Bill Tools
// Tools for saving, deduplicating, and querying bills

import { z } from 'zod';
import prisma from '../db';
import type { ToolDefinition, ToolResult } from '../agent/types';

// ─── Schemas ─────────────────────────────────────────────────────────────────

const saveBillInputSchema = z.object({
  userId: z.string().min(1),
  provider: z.string().min(1),
  invoiceNumber: z.string().default(''),
  amount: z.number().nonnegative(),
  currency: z.string().default('USD'),
  issueDate: z.string().optional(),
  dueDate: z.string().optional(),
  status: z.string().default('pending'),
  category: z.string().default('other'),
  confidence: z.number().min(0).max(1).default(0),
  documentId: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

const saveBillOutputSchema = z.object({
  billId: z.string(),
  saved: z.literal(true),
});

const findDuplicateBillInputSchema = z.object({
  provider: z.string().min(1),
  invoiceNumber: z.string(),
  amount: z.number(),
  userId: z.string().min(1),
});

const findDuplicateBillOutputSchema = z.object({
  isDuplicate: z.boolean(),
  existingBillId: z.string().optional(),
  matchType: z.string(),
});

const getUpcomingBillsInputSchema = z.object({
  userId: z.string().min(1),
  days: z.number().int().positive().default(30),
});

const getUpcomingBillsOutputSchema = z.object({
  bills: z.array(z.object({
    id: z.string(),
    provider: z.string(),
    invoiceNumber: z.string(),
    amount: z.number(),
    currency: z.string(),
    dueDate: z.string().nullable(),
    status: z.string(),
    category: z.string(),
  })),
  totalPending: z.number(),
  urgentCount: z.number(),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseDate(dateStr: string | undefined): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

// ─── Tool: save_bill ─────────────────────────────────────────────────────────

export const saveBill: ToolDefinition = {
  name: 'save_bill',
  description:
    'Saves a bill record to the database. Supports idempotency keys to prevent duplicate saves from retries.',
  inputSchema: saveBillInputSchema,
  outputSchema: saveBillOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof saveBillInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Check for idempotency key collision
      if (input.idempotencyKey) {
        const existing = await prisma.bill.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (existing) {
          return {
            success: true,
            data: { billId: existing.id, saved: true },
            durationMs: Date.now() - start,
          };
        }
      }

      const bill = await prisma.bill.create({
        data: {
          userId: input.userId,
          provider: input.provider,
          invoiceNumber: input.invoiceNumber,
          amount: input.amount,
          currency: input.currency,
          issueDate: parseDate(input.issueDate),
          dueDate: parseDate(input.dueDate),
          status: input.status,
          category: input.category,
          confidence: input.confidence,
          documentId: input.documentId || null,
          idempotencyKey: input.idempotencyKey || null,
        },
      });

      return {
        success: true,
        data: { billId: bill.id, saved: true },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `save_bill failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: find_duplicate_bill ───────────────────────────────────────────────

export const findDuplicateBill: ToolDefinition = {
  name: 'find_duplicate_bill',
  description:
    'Checks the database for duplicate bills by matching provider + invoice number, or provider + amount within a recent window.',
  inputSchema: findDuplicateBillInputSchema,
  outputSchema: findDuplicateBillOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof findDuplicateBillInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Exact match: same provider + invoice number (case-insensitive via JS for SQLite compatibility)
      if (input.invoiceNumber) {
        const userBills = await prisma.bill.findMany({
          where: {
            userId: input.userId,
            invoiceNumber: input.invoiceNumber,
          },
        });
        const exactMatch = userBills.find(
          (b) => b.provider.toLowerCase() === input.provider.toLowerCase(),
        );

        if (exactMatch) {
          return {
            success: true,
            data: {
              isDuplicate: true,
              existingBillId: exactMatch.id,
              matchType: 'exact_invoice_number',
            },
            durationMs: Date.now() - start,
          };
        }
      }

      // Fuzzy match: same provider + same amount within last 7 days
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

      const recentBills = await prisma.bill.findMany({
        where: {
          userId: input.userId,
          amount: input.amount,
          createdAt: { gte: sevenDaysAgo },
        },
      });
      const amountMatch = recentBills.find(
        (b) => b.provider.toLowerCase() === input.provider.toLowerCase(),
      );

      if (amountMatch) {
        return {
          success: true,
          data: {
            isDuplicate: true,
            existingBillId: amountMatch.id,
            matchType: 'provider_amount_recent',
          },
          durationMs: Date.now() - start,
        };
      }

      return {
        success: true,
        data: {
          isDuplicate: false,
          matchType: 'none',
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `find_duplicate_bill failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: get_upcoming_bills ────────────────────────────────────────────────

export const getUpcomingBills: ToolDefinition = {
  name: 'get_upcoming_bills',
  description:
    'Returns upcoming bills within N days (default 30) for a user. Includes counts of total pending and urgent (due within 3 days) bills.',
  inputSchema: getUpcomingBillsInputSchema,
  outputSchema: getUpcomingBillsOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof getUpcomingBillsInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const now = new Date();
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + input.days);

      const urgentDate = new Date();
      urgentDate.setDate(urgentDate.getDate() + 3);

      const bills = await prisma.bill.findMany({
        where: {
          userId: input.userId,
          status: { in: ['pending', 'overdue'] },
          dueDate: {
            gte: now,
            lte: futureDate,
          },
        },
        orderBy: { dueDate: 'asc' },
      });

      const formatted = bills.map((b) => ({
        id: b.id,
        provider: b.provider,
        invoiceNumber: b.invoiceNumber,
        amount: b.amount,
        currency: b.currency,
        dueDate: b.dueDate ? b.dueDate.toISOString().split('T')[0] : null,
        status: b.status,
        category: b.category,
      }));

      const urgentCount = bills.filter(
        (b) => b.dueDate && b.dueDate <= urgentDate,
      ).length;

      return {
        success: true,
        data: {
          bills: formatted,
          totalPending: bills.length,
          urgentCount,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `get_upcoming_bills failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
