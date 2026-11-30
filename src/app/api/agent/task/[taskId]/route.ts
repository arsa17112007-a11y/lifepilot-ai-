import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const { taskId } = await context.params;
    const task = await prisma.agentTask.findUnique({
      where: { id: taskId },
      include: {
        runs: {
          orderBy: { runNumber: 'desc' },
          include: {
            steps: { orderBy: { stepNumber: 'asc' } },
            toolExecutions: { orderBy: { createdAt: 'asc' } },
          },
        },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    return NextResponse.json({ task });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch task' },
      { status: 500 }
    );
  }
}
