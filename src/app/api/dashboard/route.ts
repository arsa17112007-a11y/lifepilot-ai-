import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { getKillSwitchStatus } from '@/lib/safety/kill-switch';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const [
      totalTasks,
      activeTasks,
      pendingBills,
      upcomingBillsList,
      pendingRenewals,
      pendingApprovals,
      completedRuns,
      recentRuns,
      upcomingReminders,
      killSwitch,
    ] = await Promise.all([
      prisma.agentTask.count({ where: { userId } }),
      prisma.agentTask.count({
        where: { userId, status: { in: ['pending', 'planning', 'executing', 'waiting_approval'] } },
      }),
      prisma.bill.count({ where: { userId, status: { in: ['pending', 'overdue'] } } }),
      prisma.bill.findMany({
        where: { userId, status: { in: ['pending', 'overdue'] } },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }),
      prisma.subscription.count({
        where: { userId, status: { in: ['active', 'pending_renewal'] } },
      }),
      prisma.approvalRequest.count({ where: { userId, status: 'pending' } }),
      prisma.agentRun.count({ where: { status: 'completed' } }),
      prisma.agentRun.findMany({
        include: { task: true, steps: { orderBy: { stepNumber: 'asc' } } },
        orderBy: { startedAt: 'desc' },
        take: 8,
      }),
      prisma.reminder.findMany({
        where: { userId, status: 'pending' },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }),
      getKillSwitchStatus(),
    ]);

    return NextResponse.json({
      totalTasks,
      activeTasks,
      pendingBills,
      upcomingBills: upcomingBillsList,
      pendingRenewals,
      pendingApprovals,
      completedRuns,
      recentRuns,
      upcomingReminders,
      agentHealth: killSwitch.active ? 'stopped' : 'healthy',
      killSwitch,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load dashboard' },
      { status: 500 }
    );
  }
}
