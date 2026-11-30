import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const subscription = await prisma.subscription.findUnique({
      where: { id },
      include: { alternatives: true },
    });

    if (!subscription) {
      return NextResponse.json({ error: 'Subscription not found' }, { status: 404 });
    }

    return NextResponse.json({ subscription });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch subscription' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    const updated = await prisma.subscription.update({
      where: { id },
      data: {
        ...(body.provider !== undefined ? { provider: body.provider } : {}),
        ...(body.planName !== undefined ? { planName: body.planName } : {}),
        ...(body.currentPrice !== undefined ? { currentPrice: Number(body.currentPrice) } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.autoRenew !== undefined ? { autoRenew: Boolean(body.autoRenew) } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
      include: { alternatives: true },
    });

    return NextResponse.json({ subscription: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update subscription' },
      { status: 500 }
    );
  }
}
