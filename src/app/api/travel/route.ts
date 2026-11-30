import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';

const createTravelSchema = z.object({
  userId: z.string().default('default-user'),
  destination: z.string().min(1),
  departureDate: z.string().optional(),
  returnDate: z.string().optional(),
  preferences: z.record(z.string(), z.unknown()).default({}),
});

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const plans = await prisma.travelPlan.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ plans });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch travel plans' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createTravelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid travel payload' }, { status: 400 });
    }

    const d = parsed.data;
    await ensureSeedData(d.userId);

    const task = await prisma.agentTask.create({
      data: {
        userId: d.userId,
        type: 'travel_planning',
        title: `Plan Trip: ${d.destination}`,
        description: `Generate itinerary and prepare booking approval for ${d.destination}`,
        input: JSON.stringify(d),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const result = await engine.executeTask(task.id);

    const plans = await prisma.travelPlan.findMany({
      where: { userId: d.userId },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    return NextResponse.json({ taskId: task.id, outcome: result, plan: plans[0] || null }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create travel plan' },
      { status: 500 }
    );
  }
}
