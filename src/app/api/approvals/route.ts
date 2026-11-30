import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    const status = req.nextUrl.searchParams.get('status');
    await ensureSeedData(userId);

    // Expire any stale pending approvals automatically
    await prisma.approvalRequest.updateMany({
      where: {
        userId,
        status: 'pending',
        expiresAt: { lt: new Date() },
      },
      data: { status: 'expired' },
    });

    const approvals = await prisma.approvalRequest.findMany({
      where: {
        userId,
        ...(status && status !== 'all' ? { status } : {}),
      },
      include: { task: true },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ approvals });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch approvals' },
      { status: 500 }
    );
  }
}
