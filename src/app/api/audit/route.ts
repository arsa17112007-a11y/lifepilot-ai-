import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const taskId = req.nextUrl.searchParams.get('taskId');
    const eventType = req.nextUrl.searchParams.get('eventType');
    const severity = req.nextUrl.searchParams.get('severity');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 100), 500);
    const offset = Math.max(Number(req.nextUrl.searchParams.get('offset') || 0), 0);

    const events = await prisma.auditEvent.findMany({
      where: {
        ...(taskId ? { taskId } : {}),
        ...(eventType && eventType !== 'all' ? { eventType } : {}),
        ...(severity && severity !== 'all' ? { severity } : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: limit,
      skip: offset,
    });

    return NextResponse.json({ events });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch audit trail' },
      { status: 500 }
    );
  }
}
