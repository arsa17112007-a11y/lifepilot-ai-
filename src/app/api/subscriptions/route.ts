import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';

const createSubSchema = z.object({
  userId: z.string().default('default-user'),
  provider: z.string().min(1),
  planName: z.string().default('Standard'),
  currentPrice: z.number().nonnegative(),
  previousPrice: z.number().nonnegative().optional(),
  currency: z.string().default('USD'),
  renewalDate: z.string().optional(),
  billingCycle: z.enum(['monthly', 'yearly', 'quarterly']).default('monthly'),
  category: z.string().default('other'),
  autoRenew: z.boolean().default(true),
  notes: z.string().default(''),
});

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const subscriptions = await prisma.subscription.findMany({
      where: { userId },
      include: { alternatives: true },
      orderBy: { renewalDate: 'asc' },
    });

    return NextResponse.json({ subscriptions });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch subscriptions' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createSubSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid subscription payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    await ensureSeedData(d.userId);

    const subscription = await prisma.subscription.create({
      data: {
        userId: d.userId,
        provider: d.provider,
        planName: d.planName,
        currentPrice: d.currentPrice,
        previousPrice: d.previousPrice ?? null,
        currency: d.currency,
        renewalDate: d.renewalDate ? new Date(d.renewalDate) : null,
        billingCycle: d.billingCycle,
        category: d.category,
        autoRenew: d.autoRenew,
        notes: d.notes,
        status: 'active',
      },
    });

    return NextResponse.json({ subscription }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create subscription' },
      { status: 500 }
    );
  }
}
