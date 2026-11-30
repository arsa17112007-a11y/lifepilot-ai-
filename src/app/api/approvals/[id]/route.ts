import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { AgentEngine } from '@/lib/agent/engine';
import { writeAuditEvent, writeSafetyEvent } from '@/lib/safety/audit';
import { isKillSwitchActive } from '@/lib/safety/kill-switch';

const decisionSchema = z.object({
  action: z.enum(['approve', 'reject', 'cancel']),
  decision: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = decisionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid approval decision payload' }, { status: 400 });
    }

    const approval = await prisma.approvalRequest.findUnique({ where: { id } });
    if (!approval) {
      return NextResponse.json({ error: 'Approval request not found' }, { status: 404 });
    }

    if (approval.status !== 'pending') {
      return NextResponse.json(
        { error: `Approval request is already ${approval.status}` },
        { status: 400 }
      );
    }

    // Check expiration
    if (approval.expiresAt < new Date()) {
      await prisma.approvalRequest.update({
        where: { id },
        data: { status: 'expired' },
      });
      await writeSafetyEvent({
        eventType: 'approval_expired',
        severity: 'warning',
        description: `Rejected stale approval ${id} (expired at ${approval.expiresAt.toISOString()})`,
        actionTaken: 'blocked',
        taskId: approval.taskId,
      });
      return NextResponse.json({ error: 'Approval request has expired' }, { status: 400 });
    }

    const { action, decision } = parsed.data;

    if (action === 'approve') {
      // Enforce kill switch before allowing execution
      if (await isKillSwitchActive()) {
        return NextResponse.json(
          { error: 'Cannot execute approved action while Kill Switch is active.' },
          { status: 423 }
        );
      }

      await prisma.approvalRequest.update({
        where: { id },
        data: {
          status: 'approved',
          decision: decision || 'Approved by human operator',
          decidedAt: new Date(),
        },
      });

      await writeAuditEvent({
        taskId: approval.taskId,
        eventType: 'approval_decided',
        severity: 'info',
        summary: `Human APPROVED "${approval.actionSummary}" (${id})`,
        trigger: 'user',
      });

      const engine = new AgentEngine();
      const resumeResult = await engine.resumeAfterApproval(approval.taskId, id);

      return NextResponse.json({
        status: 'approved',
        execution: resumeResult,
      });
    }

    // Reject or cancel — never execute, never auto-retry
    const nextStatus = action === 'reject' ? 'rejected' : 'cancelled';
    await prisma.approvalRequest.update({
      where: { id },
      data: {
        status: nextStatus,
        decision: decision || `${nextStatus} by human operator`,
        decidedAt: new Date(),
      },
    });

    await prisma.agentTask.update({
      where: { id: approval.taskId },
      data: {
        status: 'cancelled',
        error: `Action ${nextStatus} by human operator`,
        completedAt: new Date(),
      },
    });

    await writeAuditEvent({
      taskId: approval.taskId,
      eventType: 'approval_decided',
      severity: 'warning',
      summary: `Human ${nextStatus.toUpperCase()} "${approval.actionSummary}" (${id})`,
      trigger: 'user',
    });

    return NextResponse.json({ status: nextStatus });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to process approval' },
      { status: 500 }
    );
  }
}
