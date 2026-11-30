import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  activateKillSwitch,
  deactivateKillSwitch,
  getKillSwitchStatus,
} from '@/lib/safety/kill-switch';
import { writeAuditEvent, writeSafetyEvent } from '@/lib/safety/audit';
import prisma from '@/lib/db';

const killSwitchSchema = z.object({
  action: z.enum(['activate', 'deactivate']),
  reason: z.string().optional(),
  actor: z.string().default('human-operator'),
});

export async function GET() {
  try {
    const status = await getKillSwitchStatus();
    return NextResponse.json(status);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to get kill switch status' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = killSwitchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid kill switch payload' }, { status: 400 });
    }

    const { action, reason, actor } = parsed.data;

    if (action === 'activate') {
      const msg = reason || 'Emergency stop triggered by operator';
      await activateKillSwitch(msg, actor);

      // Mark any running tasks/runs as stopped
      await prisma.agentTask.updateMany({
        where: { status: { in: ['pending', 'planning', 'executing'] } },
        data: { status: 'stopped', error: msg },
      });
      await prisma.agentRun.updateMany({
        where: { status: 'running' },
        data: { status: 'stopped', error: msg, completedAt: new Date() },
      });

      await writeSafetyEvent({
        eventType: 'kill_switch_activated',
        severity: 'critical',
        description: msg,
        source: actor,
        actionTaken: 'stopped',
      });
      await writeAuditEvent({
        eventType: 'kill_switch',
        severity: 'critical',
        summary: `Emergency kill switch ACTIVATED by ${actor}: ${msg}`,
        trigger: 'user',
      });
    } else {
      await deactivateKillSwitch();
      await writeAuditEvent({
        eventType: 'kill_switch',
        severity: 'info',
        summary: `Kill switch DEACTIVATED by ${actor}. Agent operations resumed.`,
        trigger: 'user',
      });
    }

    const status = await getKillSwitchStatus();
    return NextResponse.json(status);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update kill switch' },
      { status: 500 }
    );
  }
}
