import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';
import { createAIProvider } from '@/lib/ai/provider';

const chatRequestSchema = z.object({
  message: z.string().min(1, 'Message cannot be empty').max(4000),
  userId: z.string().default('default-user'),
});

function inferTaskFromMessage(message: string): {
  type: string;
  title: string;
  input: Record<string, unknown>;
} {
  const lower = message.toLowerCase();

  // Travel planning
  if (/\b(travel|trip|itinerary|vacation|flight|hotel|visit)\b/i.test(lower)) {
    const destMatch = message.match(/\b(?:to|in|for|visit)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)*)/);
    const destination = destMatch ? destMatch[1].trim() : 'Tokyo, Japan';
    return {
      type: 'travel_planning',
      title: `Travel Plan: ${destination}`,
      input: { destination, content: message },
    };
  }

  // Grocery planning
  if (/\b(grocery|groceries|shopping\s+list|shopping\s+cart|buy)\b/i.test(lower)) {
    const afterColon = message.includes(':') ? message.split(':').slice(1).join(':').trim() : '';
    const afterFor = message.match(/\bfor\s+(.+)$/i)?.[1]?.trim() || '';
    const items = afterColon || afterFor || message;
    return {
      type: 'grocery_planning',
      title: 'Smart Grocery List',
      input: { items, name: 'AI Grocery List', content: message },
    };
  }

  // Read-only overview queries (e.g. "Check my upcoming bills and subscriptions")
  if (
    /\b(check|show|list|view|what|overview|status)\b/i.test(lower) &&
    /\b(bill|bills|subscription|subscriptions)\b/i.test(lower) &&
    !/\b(analy[sz]e|compare|switch|renew|cancel)\b/i.test(lower)
  ) {
    return {
      type: 'general',
      title: message.length > 60 ? `${message.slice(0, 57)}...` : message,
      input: { content: message },
    };
  }

  // Renewal / subscription intelligence
  if (/\b(renew|renewal|subscription|subscriptions|switch\s+plan|save\s+money|cloudstream|value\s*stream|fibernet|vaultcloud|netflix|spotify)\b/i.test(lower)) {
    let provider: string | undefined;
    if (lower.includes('value stream')) provider = 'Value Stream Plus';
    else if (lower.includes('fibernet')) provider = 'FiberNet Home';
    else if (lower.includes('vaultcloud')) provider = 'VaultCloud Backup';
    else if (lower.includes('cloudstream')) provider = 'CloudStream Pro';
    else if (lower.includes('netflix')) provider = 'Netflix';
    else if (lower.includes('spotify')) provider = 'Spotify';
    const hasNoticeText = message.length > 120 || /\$\d+/.test(message);
    return {
      type: 'renewal_analysis',
      title: provider ? `Analyze ${provider} Renewal` : 'Subscription Renewal Analysis',
      input: {
        ...(hasNoticeText ? { content: message } : {}),
        ...(provider ? { provider } : {}),
      },
    };
  }

  // Bill processing (when user pastes invoice/bill details) vs checking upcoming bills
  if (
    /\b(bill|invoice)\b/i.test(lower) &&
    (/\$\d+|\binv[-_\s]?\d+|\bamount\b|\bdue\b/i.test(lower) && !/\b(check|show|list|view|upcoming|what|my)\b/i.test(lower))
  ) {
    return {
      type: 'bill_processing',
      title: 'Process New Bill',
      input: { content: message },
    };
  }

  return {
    type: 'general',
    title: message.length > 60 ? `${message.slice(0, 57)}...` : message,
    input: { content: message },
  };
}

function buildReadableSummary(
  status: string,
  summary: string,
  steps: Array<{
    stepNumber: number;
    action: string;
    toolName: string | null;
    toolOutput: string;
    status: string;
    error: string;
  }>,
  pendingApproval: {
    id: string;
    actionSummary: string;
    provider: string;
    amount: number | null;
    expectedOutcome: string;
  } | null
): string {
  if (status === 'stopped') {
    return `Execution stopped by safety controls: ${summary}`;
  }
  if (status === 'failed') {
    return `I ran into an error while executing that task: ${summary}`;
  }

  const lines: string[] = [];

  if (status === 'waiting_approval' && pendingApproval) {
    lines.push(
      `I completed the analysis steps and paused at the **Human-in-the-Loop Approval Gate**.`
    );
    lines.push(
      `**Pending Action:** ${pendingApproval.actionSummary} (${pendingApproval.provider}${
        pendingApproval.amount != null ? ` — $${pendingApproval.amount.toFixed(2)}` : ''
      })`
    );
    lines.push(`Review the details below and click **Approve & Execute** or **Reject**.`);
  } else {
    lines.push(`Done! ${summary}`);
  }

  // Extract useful highlights from completed tool outputs
  for (const step of steps) {
    if (step.status !== 'completed' || !step.toolOutput || step.toolOutput === '{}') continue;
    try {
      const out = JSON.parse(step.toolOutput) as Record<string, unknown>;
      if (step.toolName === 'get_upcoming_bills' && Array.isArray(out.bills)) {
        const bills = out.bills as Array<{ provider?: string; amount?: number; dueDate?: string; status?: string }>;
        if (bills.length === 0) {
          lines.push(`• **Upcoming Bills:** No pending bills found in the next 30 days.`);
        } else {
          const billList = bills
            .slice(0, 5)
            .map((b) => `${b.provider || 'Bill'} ($${Number(b.amount || 0).toFixed(2)})`)
            .join(', ');
          lines.push(`• **Upcoming Bills (${bills.length}):** ${billList}`);
        }
      } else if (step.toolName === 'calculate_savings' && typeof out.annualSavings === 'number') {
        lines.push(
          `• **Savings Found:** $${Number(out.monthlySavings || 0).toFixed(2)}/mo ($${Number(
            out.annualSavings
          ).toFixed(2)}/year, ${Number(out.percentageSaved || 0).toFixed(1)}% saved)`
        );
      } else if (step.toolName === 'prepare_travel_plan' && out.destination) {
        lines.push(
          `• **Travel Itinerary:** ${String(out.destination)} — Estimated cost $${Number(
            out.estimatedCost || 0
          ).toFixed(2)} (sandbox)`
        );
      } else if (step.toolName === 'create_grocery_list' && Array.isArray(out.items)) {
        lines.push(
          `• **Grocery List:** ${out.items.length} items categorized (Est. total $${Number(
            out.totalEstimate || 0
          ).toFixed(2)})`
        );
      } else if (step.toolName === 'save_bill' && out.provider) {
        lines.push(
          `• **Saved Bill:** ${String(out.provider)} — $${Number(out.amount || 0).toFixed(2)}`
        );
      }
    } catch {
      // Ignore non-JSON tool outputs
    }
  }

  return lines.join('\n');
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid chat request', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { message, userId } = parsed.data;
    await ensureSeedData(userId);

    const inferred = inferTaskFromMessage(message);

    const task = await prisma.agentTask.create({
      data: {
        userId,
        type: inferred.type,
        title: inferred.title,
        description: message,
        input: JSON.stringify(inferred.input),
        status: 'pending',
        priority: 'medium',
      },
    });

    const engine = new AgentEngine();
    const outcome = await engine.executeTask(task.id);

    const run = outcome.runId
      ? await prisma.agentRun.findUnique({
          where: { id: outcome.runId },
          include: {
            steps: { orderBy: { stepNumber: 'asc' } },
            toolExecutions: { orderBy: { createdAt: 'asc' } },
          },
        })
      : null;

    const pendingApproval =
      outcome.status === 'waiting_approval'
        ? await prisma.approvalRequest.findFirst({
            where: { taskId: task.id, status: 'pending' },
            orderBy: { createdAt: 'desc' },
          })
        : null;

    let reply = buildReadableSummary(
      outcome.status,
      outcome.summary,
      run?.steps || [],
      pendingApproval
        ? {
            id: pendingApproval.id,
            actionSummary: pendingApproval.actionSummary,
            provider: pendingApproval.provider,
            amount: pendingApproval.amount,
            expectedOutcome: pendingApproval.expectedOutcome,
          }
        : null
    );

    // If a real AI provider (Gemini/OpenAI) is configured and task completed, polish reply naturally
    const ai = createAIProvider();
    if (ai.name !== 'mock' && outcome.status === 'completed' && run?.steps.length) {
      try {
        const aiRes = await ai.chat([
          {
            role: 'system',
            content:
              'You are LifePilot AI, a concise, helpful Life Admin assistant. Summarize the executed tool results clearly for the user using only the facts provided.',
          },
          {
            role: 'user',
            content: `User asked: "${message}"\n\nExecution summary:\n${reply}\n\nTool outputs:\n${run.steps
              .map((s) => `${s.toolName || s.action}: ${s.toolOutput.slice(0, 400)}`)
              .join('\n')}`,
          },
        ]);
        if (aiRes.content.trim()) {
          reply = aiRes.content.trim();
        }
      } catch {
        // Keep deterministic readable summary on LLM error
      }
    }

    return NextResponse.json({
      reply,
      taskId: task.id,
      runId: outcome.runId,
      status: outcome.status,
      steps: run?.steps || [],
      pendingApproval: pendingApproval
        ? {
            id: pendingApproval.id,
            actionType: pendingApproval.actionType,
            actionSummary: pendingApproval.actionSummary,
            provider: pendingApproval.provider,
            amount: pendingApproval.amount,
            expectedOutcome: pendingApproval.expectedOutcome,
            risks: pendingApproval.risks,
          }
        : null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Agent chat failed' },
      { status: 500 }
    );
  }
}
