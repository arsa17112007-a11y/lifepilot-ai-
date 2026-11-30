import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';

const startTaskSchema = z.object({
  type: z.string().min(1).default('general'),
  title: z.string().min(1),
  description: z.string().default(''),
  input: z.record(z.string(), z.unknown()).default({}),
  userId: z.string().default('default-user'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = startTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { type, title, description, input, userId, priority } = parsed.data;
    await ensureSeedData(userId);

    const task = await prisma.agentTask.create({
      data: {
        userId,
        type,
        title,
        description,
        input: JSON.stringify(input),
        status: 'pending',
        priority,
      },
    });

    const engine = new AgentEngine();
    // Execute asynchronously so UI can poll live steps, or await if ?sync=true
    const sync = req.nextUrl.searchParams.get('sync') === 'true';
    if (sync) {
      const outcome = await engine.executeTask(task.id);
      return NextResponse.json({
        taskId: task.id,
        runId: outcome.runId,
        status: outcome.status,
        summary: outcome.summary,
      });
    }

    engine.executeTask(task.id).catch((err) => {
      console.error('[AgentEngine] Background execution error:', err);
    });

    return NextResponse.json({
      taskId: task.id,
      status: 'started',
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start agent task' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const status = req.nextUrl.searchParams.get('status');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 20), 100);

    const runs = await prisma.agentRun.findMany({
      where: status ? { status } : undefined,
      include: {
        task: true,
        steps: { orderBy: { stepNumber: 'asc' } },
        toolExecutions: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });

    return NextResponse.json({ runs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch runs' },
      { status: 500 }
    );
  }
}
