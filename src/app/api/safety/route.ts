import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { getKillSwitchStatus } from '@/lib/safety/kill-switch';
import { getRecentSafetyEvents } from '@/lib/safety/audit';

export async function GET() {
  try {
    const [killSwitch, safetyEvents, approvalStats] = await Promise.all([
      getKillSwitchStatus(),
      getRecentSafetyEvents(50),
      prisma.approvalRequest.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const injectionCount = safetyEvents.filter((e) => e.eventType === 'prompt_injection').length;

    return NextResponse.json({
      killSwitch,
      safetyEvents,
      injectionCount,
      guardrails: {
        promptInjectionDetection: true,
        schemaValidation: true,
        untrustedDataBoundary: true,
        logSanitization: true,
        humanApprovalGate: true,
      },
      approvalStats: approvalStats.map((s) => ({
        status: s.status,
        count: s._count._all,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load safety overview' },
      { status: 500 }
    );
  }
}
