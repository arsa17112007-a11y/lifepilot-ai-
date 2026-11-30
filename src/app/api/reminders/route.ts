import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';

const createReminderSchema = z.object({
  userId: z.string().default('default-user'),
  title: z.string().min(1),
  description: z.string().default(''),
  dueDate: z.string().min(1),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
});

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const reminders = await prisma.reminder.findMany({
      where: { userId },
      orderBy: { dueDate: 'asc' },
    });

    return NextResponse.json({ reminders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch reminders' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createReminderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid reminder payload' }, { status: 400 });
    }

    const d = parsed.data;
    await ensureSeedData(d.userId);

    const reminder = await prisma.reminder.create({
      data: {
        userId: d.userId,
        title: d.title,
        description: d.description,
        dueDate: new Date(d.dueDate),
        priority: d.priority,
        status: 'pending',
      },
    });

    return NextResponse.json({ reminder }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create reminder' },
      { status: 500 }
    );
  }
}
