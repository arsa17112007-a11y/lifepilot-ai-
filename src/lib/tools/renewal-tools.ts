// LifePilot AI — Renewal / Subscription Tools
// Tools for subscription management, comparison, savings calculation, and switching

import { z } from 'zod';
import prisma from '../db';
import { createAIProvider } from '../ai/provider';
import type { ToolDefinition, ToolResult } from '../agent/types';

// ─── Schemas ─────────────────────────────────────────────────────────────────

const getSubscriptionInputSchema = z.object({
  subscriptionId: z.string().optional(),
  userId: z.string().optional(),
  provider: z.string().optional(),
}).refine(
  (d) => d.subscriptionId || d.userId || d.provider,
  { message: 'At least one of subscriptionId, userId, or provider is required' },
);

const getSubscriptionOutputSchema = z.object({
  id: z.string(),
  userId: z.string(),
  provider: z.string(),
  planName: z.string(),
  currentPrice: z.number(),
  currency: z.string(),
  renewalDate: z.string().nullable(),
  billingCycle: z.string(),
  status: z.string(),
  category: z.string(),
  autoRenew: z.boolean(),
}).or(z.object({
  subscriptions: z.array(z.object({
    id: z.string(),
    provider: z.string(),
    planName: z.string(),
    currentPrice: z.number(),
    currency: z.string(),
    renewalDate: z.string().nullable(),
    billingCycle: z.string(),
    status: z.string(),
  })),
}));

const compareRenewalOptionsInputSchema = z.object({
  subscriptionId: z.string().min(1),
});

const compareRenewalOptionsOutputSchema = z.object({
  currentPlan: z.object({
    provider: z.string(),
    planName: z.string(),
    price: z.number(),
    currency: z.string(),
    billingCycle: z.string(),
  }),
  alternatives: z.array(z.object({
    provider: z.string(),
    planName: z.string(),
    price: z.number(),
    currency: z.string(),
    features: z.array(z.string()),
    savings: z.number(),
    recommended: z.boolean(),
  })),
  recommendation: z.string(),
  source: z.literal('sandbox'),
});

const calculateSavingsInputSchema = z.object({
  currentPrice: z.number().nonnegative(),
  alternativePrice: z.number().nonnegative(),
  billingCycle: z.string(),
});

const calculateSavingsOutputSchema = z.object({
  monthlySavings: z.number(),
  yearlySavings: z.number(),
  percentageSaved: z.number(),
});

const prepareSwitchFormInputSchema = z.object({
  subscriptionId: z.string().min(1),
  alternativePlanId: z.string().min(1),
});

const prepareSwitchFormOutputSchema = z.object({
  currentSubscription: z.object({
    id: z.string(),
    provider: z.string(),
    planName: z.string(),
    currentPrice: z.number(),
  }),
  newPlan: z.object({
    id: z.string(),
    provider: z.string(),
    planName: z.string(),
    price: z.number(),
  }),
  savings: z.object({
    monthlySavings: z.number(),
    yearlySavings: z.number(),
  }),
  switchDetails: z.object({
    effectiveDate: z.string(),
    cancellationRequired: z.boolean(),
    notes: z.string(),
  }),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toMonthlyPrice(price: number, cycle: string): number {
  switch (cycle.toLowerCase()) {
    case 'monthly': return price;
    case 'quarterly': return price / 3;
    case 'yearly': case 'annual': return price / 12;
    case 'weekly': return price * (52 / 12);
    default: return price;
  }
}

// ─── Tool: get_subscription ──────────────────────────────────────────────────

export const getSubscription: ToolDefinition = {
  name: 'get_subscription',
  description:
    'Retrieves subscription details by ID, or lists all subscriptions for a user/provider.',
  inputSchema: getSubscriptionInputSchema,
  outputSchema: getSubscriptionOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof getSubscriptionInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Single subscription by ID
      if (input.subscriptionId) {
        const sub = await prisma.subscription.findUnique({
          where: { id: input.subscriptionId },
        });

        if (!sub) {
          return {
            success: false,
            data: null,
            error: `Subscription not found: ${input.subscriptionId}`,
            durationMs: Date.now() - start,
          };
        }

        return {
          success: true,
          data: {
            id: sub.id,
            userId: sub.userId,
            provider: sub.provider,
            planName: sub.planName,
            currentPrice: sub.currentPrice,
            currency: sub.currency,
            renewalDate: sub.renewalDate ? sub.renewalDate.toISOString().split('T')[0] : null,
            billingCycle: sub.billingCycle,
            status: sub.status,
            category: sub.category,
            autoRenew: sub.autoRenew,
          },
          durationMs: Date.now() - start,
        };
      }

      // List subscriptions by userId and/or provider
      const where: { userId?: string } = {};
      if (input.userId) where.userId = input.userId;

      let subs = await prisma.subscription.findMany({
        where,
        orderBy: { renewalDate: 'asc' },
      });

      if (input.provider) {
        const needle = input.provider.toLowerCase();
        const filtered = subs.filter((s) => s.provider.toLowerCase().includes(needle));
        if (filtered.length > 0) {
          subs = filtered;
        }
      }

      return {
        success: true,
        data: {
          subscriptions: subs.map((s) => ({
            id: s.id,
            provider: s.provider,
            planName: s.planName,
            currentPrice: s.currentPrice,
            currency: s.currency,
            renewalDate: s.renewalDate ? s.renewalDate.toISOString().split('T')[0] : null,
            billingCycle: s.billingCycle,
            status: s.status,
          })),
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `get_subscription failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: compare_renewal_options ───────────────────────────────────────────

export const compareRenewalOptions: ToolDefinition = {
  name: 'compare_renewal_options',
  description:
    'Uses AI to compare a subscription with alternative plans (sandbox data). Returns current plan, alternatives with savings, and a recommendation.',
  inputSchema: compareRenewalOptionsInputSchema,
  outputSchema: compareRenewalOptionsOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof compareRenewalOptionsInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const sub = await prisma.subscription.findUnique({
        where: { id: input.subscriptionId },
        include: { alternatives: true },
      });

      if (!sub) {
        return {
          success: false,
          data: null,
          error: `Subscription not found: ${input.subscriptionId}`,
          durationMs: Date.now() - start,
        };
      }

      // If we already have cached alternatives, return them
      if (sub.alternatives.length > 0) {
        const alternatives = sub.alternatives.map((alt) => ({
          provider: alt.provider,
          planName: alt.planName,
          price: alt.price,
          currency: alt.currency,
          features: (() => { try { return JSON.parse(alt.features); } catch { return []; } })(),
          savings: alt.savings,
          recommended: alt.recommended,
        }));

        const recommended = alternatives.find((a) => a.recommended);
        return {
          success: true,
          data: {
            currentPlan: {
              provider: sub.provider,
              planName: sub.planName,
              price: sub.currentPrice,
              currency: sub.currency,
              billingCycle: sub.billingCycle,
            },
            alternatives,
            recommendation: recommended
              ? `${recommended.provider} ${recommended.planName} saves ${sub.currency} ${recommended.savings.toFixed(2)}/${sub.billingCycle}.`
              : 'No strong recommendation. Current plan appears competitive.',
            source: 'sandbox' as const,
          },
          durationMs: Date.now() - start,
        };
      }

      // Use AI to generate comparison alternatives
      const ai = createAIProvider();
      const comparisonSchema = z.object({
        alternatives: z.array(z.object({
          provider: z.string(),
          planName: z.string(),
          price: z.number(),
          savings: z.number(),
          features: z.array(z.string()),
          recommended: z.boolean(),
        })),
        recommendation: z.string(),
        source: z.literal('sandbox'),
      });

      const response = await ai.structuredChat(
        [
          {
            role: 'system',
            content: `You are a subscription comparison assistant. Generate realistic alternative plan options for a user's current subscription. All data is sandbox/simulated.`,
          },
          {
            role: 'user',
            content: `Compare alternatives for this subscription:\n- Provider: ${sub.provider}\n- Plan: ${sub.planName}\n- Price: ${sub.currency} ${sub.currentPrice}/${sub.billingCycle}\n- Category: ${sub.category}\n\nReturn 2-3 alternative plans with features, savings, and a recommendation. Return JSON with fields: alternatives (array of {provider, planName, price, savings, features[], recommended}), recommendation (string), source ("sandbox").`,
          },
        ],
        comparisonSchema,
      );

      // Persist alternatives to DB
      for (const alt of response.data.alternatives) {
        await prisma.alternativePlan.create({
          data: {
            subscriptionId: sub.id,
            provider: alt.provider,
            planName: alt.planName,
            price: alt.price,
            currency: sub.currency,
            features: JSON.stringify(alt.features),
            savings: alt.savings,
            recommended: alt.recommended,
            source: 'sandbox',
          },
        });
      }

      // Update lastComparedAt
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { lastComparedAt: new Date() },
      });

      return {
        success: true,
        data: {
          currentPlan: {
            provider: sub.provider,
            planName: sub.planName,
            price: sub.currentPrice,
            currency: sub.currency,
            billingCycle: sub.billingCycle,
          },
          alternatives: response.data.alternatives.map((a) => ({
            ...a,
            currency: sub.currency,
          })),
          recommendation: response.data.recommendation,
          source: 'sandbox' as const,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `compare_renewal_options failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: calculate_savings ─────────────────────────────────────────────────

export const calculateSavings: ToolDefinition = {
  name: 'calculate_savings',
  description:
    'Calculates monthly and yearly savings when switching from one price to another, based on billing cycle.',
  inputSchema: calculateSavingsInputSchema,
  outputSchema: calculateSavingsOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof calculateSavingsInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const currentMonthly = toMonthlyPrice(input.currentPrice, input.billingCycle);
      const alternativeMonthly = toMonthlyPrice(input.alternativePrice, input.billingCycle);

      const monthlySavings = Math.max(0, currentMonthly - alternativeMonthly);
      const yearlySavings = monthlySavings * 12;
      const percentageSaved =
        currentMonthly > 0
          ? Math.round((monthlySavings / currentMonthly) * 10000) / 100
          : 0;

      return {
        success: true,
        data: {
          monthlySavings: Math.round(monthlySavings * 100) / 100,
          yearlySavings: Math.round(yearlySavings * 100) / 100,
          percentageSaved,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `calculate_savings failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: prepare_switch_form ───────────────────────────────────────────────

export const prepareSwitchForm: ToolDefinition = {
  name: 'prepare_switch_form',
  description:
    'Prepares switching details for moving from current subscription to an alternative plan. Requires approval before execution.',
  inputSchema: prepareSwitchFormInputSchema,
  outputSchema: prepareSwitchFormOutputSchema,
  permission: 'write',
  requiresApproval: true,

  handler: async (input: z.infer<typeof prepareSwitchFormInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const sub = await prisma.subscription.findUnique({
        where: { id: input.subscriptionId },
        include: { alternatives: true },
      });

      if (!sub) {
        return {
          success: false,
          data: null,
          error: `Subscription not found: ${input.subscriptionId}`,
          durationMs: Date.now() - start,
        };
      }

      const alternative =
        input.alternativePlanId === 'best-recommended'
          ? sub.alternatives.find((a) => a.recommended) ||
            [...sub.alternatives].sort((a, b) => a.price - b.price)[0]
          : sub.alternatives.find((a) => a.id === input.alternativePlanId);
      if (!alternative) {
        return {
          success: false,
          data: null,
          error: `Alternative plan not found: ${input.alternativePlanId}`,
          durationMs: Date.now() - start,
        };
      }

      const currentMonthly = toMonthlyPrice(sub.currentPrice, sub.billingCycle);
      const altMonthly = toMonthlyPrice(alternative.price, sub.billingCycle);
      const monthlySavings = Math.max(0, currentMonthly - altMonthly);

      // Calculate effective date (next billing cycle start)
      const effectiveDate = sub.renewalDate
        ? sub.renewalDate.toISOString().split('T')[0]
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      return {
        success: true,
        data: {
          currentSubscription: {
            id: sub.id,
            provider: sub.provider,
            planName: sub.planName,
            currentPrice: sub.currentPrice,
          },
          newPlan: {
            id: alternative.id,
            provider: alternative.provider,
            planName: alternative.planName,
            price: alternative.price,
          },
          savings: {
            monthlySavings: Math.round(monthlySavings * 100) / 100,
            yearlySavings: Math.round(monthlySavings * 12 * 100) / 100,
          },
          switchDetails: {
            effectiveDate,
            cancellationRequired: sub.provider !== alternative.provider,
            notes: sub.provider !== alternative.provider
              ? `You will need to cancel your ${sub.provider} subscription separately and sign up with ${alternative.provider}.`
              : `Switch will be processed within your existing ${sub.provider} account.`,
          },
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `prepare_switch_form failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
