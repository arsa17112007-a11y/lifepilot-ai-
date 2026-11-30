import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';

const createGrocerySchema = z.object({
  userId: z.string().default('default-user'),
  name: z.string().default('Shopping List'),
  items: z.union([z.string().min(1), z.array(z.string().min(1))]),
});

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const lists = await prisma.groceryList.findMany({
      where: { userId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ lists });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch grocery lists' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createGrocerySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid grocery payload' }, { status: 400 });
    }

    const d = parsed.data;
    await ensureSeedData(d.userId);

    const task = await prisma.agentTask.create({
      data: {
        userId: d.userId,
        type: 'grocery_planning',
        title: `Grocery List: ${d.name}`,
        description: Array.isArray(d.items) ? d.items.join(', ') : d.items,
        input: JSON.stringify(d),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const outcome = await engine.executeTask(task.id);

    const lists = await prisma.groceryList.findMany({
      where: { userId: d.userId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    return NextResponse.json({ taskId: task.id, outcome, list: lists[0] || null }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create grocery list' },
      { status: 500 }
    );
  }
}
