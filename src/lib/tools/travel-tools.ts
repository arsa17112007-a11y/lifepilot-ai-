// LifePilot AI — Travel Tools
// Tool for generating travel itineraries and cost estimates (sandbox data)

import { z } from 'zod';
import prisma from '../db';
import { createAIProvider } from '../ai/provider';
import type { ToolDefinition, ToolResult } from '../agent/types';

const prepareTravelPlanInputSchema = z.object({
  userId: z.string().min(1),
  destination: z.string().min(1),
  departureDate: z.string().optional(),
  returnDate: z.string().optional(),
  preferences: z.record(z.string(), z.unknown()).default({}),
});

const travelItinerarySchema = z.object({
  itinerary: z.object({
    destination: z.string(),
    days: z.array(
      z.object({
        day: z.number(),
        activities: z.array(z.string()),
      })
    ),
  }),
  estimatedCost: z.number(),
  source: z.string().default('sandbox'),
});

const prepareTravelPlanOutputSchema = z.object({
  planId: z.string(),
  destination: z.string(),
  itinerary: z.any(),
  estimatedCost: z.number(),
  source: z.literal('sandbox'),
});

export const prepareTravelPlan: ToolDefinition = {
  name: 'prepare_travel_plan',
  description:
    'Generates a travel itinerary and cost breakdown using AI and sandbox pricing, then saves the TravelPlan to the database. Actual bookings require human approval.',
  inputSchema: prepareTravelPlanInputSchema,
  outputSchema: prepareTravelPlanOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof prepareTravelPlanInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const ai = createAIProvider();
      const depDate = input.departureDate ? new Date(input.departureDate) : null;
      const retDate = input.returnDate ? new Date(input.returnDate) : null;

      let itineraryData: z.infer<typeof travelItinerarySchema>;
      try {
        const res = await ai.structuredChat(
          [
            {
              role: 'system',
              content:
                'You are a travel planning assistant. Generate a structured day-by-day itinerary and estimated cost in USD. All pricing is sandbox/simulated.',
            },
            {
              role: 'user',
              content: `Plan a trip to ${input.destination}. Departure: ${input.departureDate || 'flexible'}, Return: ${input.returnDate || 'flexible'}. Preferences: ${JSON.stringify(input.preferences)}. Return JSON with itinerary: { destination, days: [{ day, activities[] }] }, estimatedCost: number, source: "sandbox".`,
            },
          ],
          travelItinerarySchema
        );
        itineraryData = res.data;
      } catch {
        // Fallback deterministic sandbox itinerary if AI fails
        itineraryData = {
          itinerary: {
            destination: input.destination,
            days: [
              {
                day: 1,
                activities: [
                  `Arrive in ${input.destination} and check into hotel`,
                  'Local orientation walk and dinner',
                ],
              },
              {
                day: 2,
                activities: [
                  `Explore top landmarks in ${input.destination}`,
                  'Afternoon cultural visit & local cuisine',
                ],
              },
              {
                day: 3,
                activities: ['Morning market visit', 'Departure transfer to airport'],
              },
            ],
          },
          estimatedCost: 1450,
          source: 'sandbox',
        };
      }

      const plan = await prisma.travelPlan.create({
        data: {
          userId: input.userId,
          destination: input.destination,
          departureDate: depDate && !isNaN(depDate.getTime()) ? depDate : null,
          returnDate: retDate && !isNaN(retDate.getTime()) ? retDate : null,
          preferences: JSON.stringify(input.preferences),
          itinerary: JSON.stringify(itineraryData.itinerary),
          estimatedCost: itineraryData.estimatedCost,
          currency: 'USD',
          status: 'ready',
          notes: 'Generated via sandbox travel planner. Booking requires explicit human approval.',
        },
      });

      return {
        success: true,
        data: {
          planId: plan.id,
          destination: plan.destination,
          itinerary: itineraryData.itinerary,
          estimatedCost: plan.estimatedCost,
          source: 'sandbox' as const,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `prepare_travel_plan failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
