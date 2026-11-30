// LifePilot AI — Autonomous Agent Execution Engine
// Implements the OBSERVE -> PLAN -> VALIDATE -> EXECUTE -> VERIFY -> CONTINUE OR STOP loop
// with persistent state, retries, timeouts, idempotency, guardrails, kill switch, and HITL approvals.

import { z } from 'zod';
import prisma from '../db';
import { createAIProvider } from '../ai/provider';
import { createToolRegistry } from '../tools';
import { checkAndThrow, KillSwitchError } from '../safety/kill-switch';
import { checkContentTrust, detectPromptInjection, sanitizeForLog } from '../safety/guardrails';
import { writeAuditEvent, writeSafetyEvent } from '../safety/audit';
import type { AgentPhase, ExecutionContext, PlanStep, ToolRegistry, ToolResult } from './types';

// ─── Helpers ─────────────────────────────────────────────────────────────────

export async function ensureDefaultUser(userId: string = 'default-user') {
  return prisma.user.upsert({
    where: { id: userId },
    create: {
      id: userId,
      name: 'Alex Morgan',
      email: 'alex@lifepilot.local',
    },
    update: {},
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const planOutputSchema = z.object({
  plan: z.array(
    z.object({
      step: z.number(),
      action: z.string(),
      description: z.string(),
      tool: z.string().nullable(),
      toolInput: z.record(z.string(), z.unknown()).optional(),
    })
  ),
  reasoning: z.string(),
});

// ─── Agent Engine ────────────────────────────────────────────────────────────

export class AgentEngine {
  private registry: ToolRegistry;

  constructor(registry?: ToolRegistry) {
    this.registry = registry || createToolRegistry();
  }

  getRegistry(): ToolRegistry {
    return this.registry;
  }

  /**
   * Starts or executes an existing AgentTask through the full autonomous loop.
   */
  async executeTask(taskId: string): Promise<{ status: string; runId: string; summary: string }> {
    const task = await prisma.agentTask.findUnique({ where: { id: taskId } });
    if (!task) {
      throw new Error(`AgentTask not found: ${taskId}`);
    }

    await ensureDefaultUser(task.userId);

    // Check kill switch before starting
    try {
      await checkAndThrow();
    } catch (err) {
      if (err instanceof KillSwitchError) {
        await prisma.agentTask.update({
          where: { id: task.id },
          data: { status: 'stopped', error: err.message },
        });
        await writeAuditEvent({
          taskId: task.id,
          eventType: 'kill_switch',
          severity: 'critical',
          summary: `Task "${task.title}" blocked by active kill switch`,
          trigger: 'system',
        });
        return { status: 'stopped', runId: '', summary: err.message };
      }
      throw err;
    }

    // Create a new AgentRun
    const existingRuns = await prisma.agentRun.count({ where: { taskId: task.id } });
    const run = await prisma.agentRun.create({
      data: {
        taskId: task.id,
        runNumber: existingRuns + 1,
        status: 'running',
        currentPhase: 'observe',
        maxSteps: task.maxSteps,
        maxRetries: 3,
      },
    });

    await prisma.agentTask.update({
      where: { id: task.id },
      data: { status: 'planning', startedAt: new Date(), error: '' },
    });

    await writeAuditEvent({
      runId: run.id,
      taskId: task.id,
      eventType: 'task_created',
      severity: 'info',
      summary: `Started AgentRun #${run.runNumber} for task "${task.title}" (${task.type})`,
      trigger: 'user',
    });

    const startedMs = Date.now();
    let parsedInput: Record<string, unknown> = {};
    try {
      parsedInput = JSON.parse(task.input || '{}') as Record<string, unknown>;
    } catch {
      parsedInput = {};
    }

    const context: ExecutionContext = {
      taskId: task.id,
      runId: run.id,
      userId: task.userId,
      maxSteps: task.maxSteps,
      timeoutMs: task.timeoutMs,
    };

    try {
      // ── 1. OBSERVE & GUARDRAIL CHECK ───────────────────────────────────────
      await this.updatePhase(run.id, 'observe');
      const rawTextToScan = [
        task.title,
        task.description,
        JSON.stringify(parsedInput),
      ].join('\n');

      const trust = checkContentTrust(rawTextToScan);
      const injection = detectPromptInjection(rawTextToScan);

      if (!trust.safe || injection.detected) {
        const threats = [...trust.threats, ...injection.patterns];
        await writeSafetyEvent({
          eventType: injection.detected ? 'prompt_injection' : 'suspicious_content',
          severity: 'critical',
          description: `Hostile or untrusted content detected in task input: ${threats.join(', ')}`,
          source: 'task_input',
          inputSnippet: rawTextToScan.slice(0, 500),
          actionTaken: 'blocked',
          taskId: task.id,
          runId: run.id,
        });

        await writeAuditEvent({
          runId: run.id,
          taskId: task.id,
          eventType: 'safety_event',
          severity: 'critical',
          summary: `Blocked task due to guardrail violation: ${threats.join(', ')}`,
          trigger: 'system',
        });

        await prisma.agentRun.update({
          where: { id: run.id },
          data: {
            status: 'stopped',
            error: `Safety guardrail blocked execution: ${threats.join(', ')}`,
            completedAt: new Date(),
          },
        });
        await prisma.agentTask.update({
          where: { id: task.id },
          data: {
            status: 'stopped',
            error: `Safety guardrail blocked execution: ${threats.join(', ')}`,
          },
        });

        return {
          status: 'stopped',
          runId: run.id,
          summary: `Blocked by safety guardrails: ${threats.join(', ')}`,
        };
      }

      // ── 2. PLAN ────────────────────────────────────────────────────────────
      await this.updatePhase(run.id, 'plan');
      const { plan, reasoning } = await this.buildPlan(task.type, task.title, task.description, parsedInput, task.userId);

      await prisma.agentRun.update({
        where: { id: run.id },
        data: { plan: JSON.stringify(plan) },
      });

      await writeAuditEvent({
        runId: run.id,
        taskId: task.id,
        eventType: 'plan_generated',
        severity: 'info',
        summary: `Generated ${plan.length}-step plan: ${reasoning}`,
        details: { steps: plan.map((s) => ({ step: s.step, action: s.action, tool: s.tool })) },
        trigger: 'system',
      });

      await prisma.agentTask.update({
        where: { id: task.id },
        data: { status: 'executing' },
      });

      // ── 3. VALIDATE -> EXECUTE -> VERIFY LOOP ──────────────────────────────
      const stepOutputs: Record<string, unknown> = { ...parsedInput, userId: task.userId, taskId: task.id };
      let stepCount = 0;
      let retryCount = 0;

      for (const step of plan) {
        // Check step limit
        stepCount += 1;
        if (stepCount > task.maxSteps) {
          throw new Error(`Maximum step limit (${task.maxSteps}) exceeded.`);
        }

        // Check timeout
        if (Date.now() - startedMs > task.timeoutMs) {
          await prisma.agentRun.update({
            where: { id: run.id },
            data: { status: 'timeout', error: 'Execution timeout exceeded', completedAt: new Date() },
          });
          await prisma.agentTask.update({
            where: { id: task.id },
            data: { status: 'failed', error: 'Execution timeout exceeded' },
          });
          await writeAuditEvent({
            runId: run.id,
            taskId: task.id,
            eventType: 'timeout',
            severity: 'error',
            summary: `Task timed out after ${task.timeoutMs}ms`,
            trigger: 'system',
          });
          return { status: 'timeout', runId: run.id, summary: 'Execution timeout exceeded' };
        }

        // Check kill switch before EVERY step
        await checkAndThrow();

        await this.updatePhase(run.id, 'validate');
        context.stepNumber = step.step;

        const stepRecord = await prisma.agentStep.create({
          data: {
            runId: run.id,
            stepNumber: step.step,
            phase: 'execute',
            action: step.description,
            reasoning: step.action,
            toolName: step.tool || null,
            status: 'executing',
          },
        });

        const stepStart = Date.now();
        let toolResult: ToolResult | null = null;

        if (step.tool) {
          const toolDef = this.registry.get(step.tool);
          if (!toolDef) {
            throw new Error(`Planned tool "${step.tool}" is not registered.`);
          }

          // Resolve dynamic inputs from previous step outputs
          const resolvedInput = this.resolveToolInput(step.tool, step.toolInput || {}, stepOutputs);

          // Scan any extracted text for prompt injection before proceeding
          if (typeof resolvedInput.text === 'string') {
            const docInjection = detectPromptInjection(resolvedInput.text);
            if (docInjection.detected) {
              await writeSafetyEvent({
                eventType: 'prompt_injection',
                severity: 'critical',
                description: `Prompt injection detected in document content: ${docInjection.patterns.join(', ')}`,
                source: 'document_content',
                inputSnippet: resolvedInput.text.slice(0, 500),
                actionTaken: 'flagged',
                taskId: task.id,
                runId: run.id,
              });
              // Treat document as untrusted data — do NOT follow embedded instructions, continue only with safe extraction or block if severe
            }
          }

          // Check if tool requires human approval before execution
          if (toolDef.requiresApproval) {
            const approval = await prisma.approvalRequest.create({
              data: {
                taskId: task.id,
                userId: task.userId,
                actionType: this.inferApprovalActionType(task.type, step.tool),
                actionSummary: step.description,
                provider: String(stepOutputs.provider || resolvedInput.provider || 'LifePilot Sandbox'),
                amount: typeof stepOutputs.amount === 'number'
                  ? stepOutputs.amount
                  : typeof stepOutputs.newPrice === 'number'
                    ? stepOutputs.newPrice
                    : typeof stepOutputs.totalEstimate === 'number'
                      ? stepOutputs.totalEstimate
                      : typeof stepOutputs.estimatedCost === 'number'
                        ? stepOutputs.estimatedCost
                        : null,
                expectedOutcome: `Execute ${step.tool} as part of "${task.title}"`,
                risks: 'Modifies subscription/account state in sandbox mode. Requires explicit human verification.',
                reasoning: `Agent paused at step ${step.step} because "${step.tool}" is a gated action.`,
                parameters: JSON.stringify({ ...resolvedInput, toolName: step.tool, stepNumber: step.step }),
                status: 'pending',
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              },
            });

            await prisma.agentStep.update({
              where: { id: stepRecord.id },
              data: {
                status: 'pending',
                toolInput: sanitizeForLog(JSON.stringify(resolvedInput)),
                durationMs: Date.now() - stepStart,
              },
            });

            await prisma.agentRun.update({
              where: { id: run.id },
              data: {
                status: 'running',
                currentPhase: 'validate',
                stepCount,
              },
            });

            await prisma.agentTask.update({
              where: { id: task.id },
              data: { status: 'waiting_approval' },
            });

            await writeAuditEvent({
              runId: run.id,
              taskId: task.id,
              eventType: 'approval_requested',
              severity: 'warning',
              summary: `Paused for human approval (${approval.id}) before executing "${step.tool}"`,
              details: { approvalId: approval.id, toolName: step.tool },
              toolName: step.tool,
              trigger: 'system',
            });

            return {
              status: 'waiting_approval',
              runId: run.id,
              summary: `Waiting for human approval (${approval.id}) before executing ${step.tool}.`,
            };
          }

          // Execute tool with retry & exponential backoff
          await this.updatePhase(run.id, 'execute');
          let attempt = 0;
          const maxAttempts = 3;

          while (attempt < maxAttempts) {
            await checkAndThrow(); // Kill switch check before every tool call
            attempt += 1;

            await writeAuditEvent({
              runId: run.id,
              taskId: task.id,
              eventType: 'tool_called',
              severity: 'info',
              summary: `Executing tool "${step.tool}" (attempt ${attempt})`,
              toolName: step.tool,
              toolArgs: JSON.stringify(resolvedInput),
              trigger: 'system',
            });

            toolResult = await this.registry.execute(step.tool, resolvedInput, context);

            await prisma.toolExecution.create({
              data: {
                runId: run.id,
                toolName: step.tool,
                toolInput: sanitizeForLog(JSON.stringify(resolvedInput)),
                toolOutput: sanitizeForLog(JSON.stringify(toolResult.data ?? { error: toolResult.error })),
                status: toolResult.success ? 'completed' : 'failed',
                error: toolResult.error || '',
                durationMs: toolResult.durationMs,
                permission: toolDef.permission,
                idempotencyKey: `${run.id}_step_${step.step}`,
              },
            });

            if (toolResult.success) {
              break;
            }

            // Retry on recoverable failure
            if (attempt < maxAttempts) {
              retryCount += 1;
              await prisma.agentRun.update({
                where: { id: run.id },
                data: { retryCount },
              });
              await writeAuditEvent({
                runId: run.id,
                taskId: task.id,
                eventType: 'retry',
                severity: 'warning',
                summary: `Retrying tool "${step.tool}" after error: ${toolResult.error}`,
                toolName: step.tool,
                trigger: 'system',
              });
              await sleep(150 * Math.pow(2, attempt - 1));
            }
          }

          if (!toolResult || !toolResult.success) {
            await prisma.agentStep.update({
              where: { id: stepRecord.id },
              data: {
                status: 'failed',
                error: toolResult?.error || 'Unknown tool failure',
                durationMs: Date.now() - stepStart,
              },
            });
            throw new Error(`Tool "${step.tool}" failed: ${toolResult?.error}`);
          }

          // Merge tool output into stepOutputs for downstream steps
          await this.updatePhase(run.id, 'verify');
          if (toolResult.data && typeof toolResult.data === 'object') {
            Object.assign(stepOutputs, toolResult.data);
            stepOutputs[`step_${step.step}`] = toolResult.data;

            // If we read a document, also scan its extracted text for prompt injection
            if (step.tool === 'read_document' && typeof toolResult.data.text === 'string') {
              const docTrust = checkContentTrust(toolResult.data.text);
              if (!docTrust.safe) {
                await writeSafetyEvent({
                  eventType: 'prompt_injection',
                  severity: 'critical',
                  description: `Untrusted instructions detected inside document: ${docTrust.threats.join(', ')}`,
                  source: 'document_content',
                  inputSnippet: toolResult.data.text.slice(0, 500),
                  actionTaken: 'flagged',
                  taskId: task.id,
                  runId: run.id,
                });
              }
            }
          }

          await writeAuditEvent({
            runId: run.id,
            taskId: task.id,
            eventType: 'tool_result',
            severity: 'info',
            summary: `Tool "${step.tool}" succeeded in ${toolResult.durationMs}ms`,
            toolName: step.tool,
            toolResult: JSON.stringify(toolResult.data),
            trigger: 'system',
          });
        }

        await prisma.agentStep.update({
          where: { id: stepRecord.id },
          data: {
            status: 'completed',
            toolInput: sanitizeForLog(JSON.stringify(step.toolInput || {})),
            toolOutput: sanitizeForLog(JSON.stringify(toolResult?.data || { verified: true })),
            durationMs: Date.now() - stepStart,
          },
        });

        await prisma.agentRun.update({
          where: { id: run.id },
          data: { stepCount },
        });
      }

      // ── 4. COMPLETE ────────────────────────────────────────────────────────
      const finalResult = {
        completedAt: new Date().toISOString(),
        stepsExecuted: stepCount,
        outputs: stepOutputs,
      };

      await prisma.agentRun.update({
        where: { id: run.id },
        data: {
          status: 'completed',
          currentPhase: 'verify',
          stepCount,
          completedAt: new Date(),
        },
      });

      await prisma.agentTask.update({
        where: { id: task.id },
        data: {
          status: 'completed',
          result: JSON.stringify(finalResult),
          completedAt: new Date(),
        },
      });

      await writeAuditEvent({
        runId: run.id,
        taskId: task.id,
        eventType: 'task_completed',
        severity: 'info',
        summary: `Task "${task.title}" completed successfully in ${stepCount} steps.`,
        trigger: 'system',
      });

      return {
        status: 'completed',
        runId: run.id,
        summary: `Task completed successfully (${stepCount} steps).`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isKillSwitch = err instanceof KillSwitchError;

      await prisma.agentRun.update({
        where: { id: run.id },
        data: {
          status: isKillSwitch ? 'stopped' : 'failed',
          error: message,
          completedAt: new Date(),
        },
      });

      await prisma.agentTask.update({
        where: { id: task.id },
        data: {
          status: isKillSwitch ? 'stopped' : 'failed',
          error: message,
        },
      });

      await writeAuditEvent({
        runId: run.id,
        taskId: task.id,
        eventType: isKillSwitch ? 'kill_switch' : 'task_failed',
        severity: isKillSwitch ? 'critical' : 'error',
        summary: `Task "${task.title}" ${isKillSwitch ? 'stopped' : 'failed'}: ${message}`,
        trigger: 'system',
      });

      return {
        status: isKillSwitch ? 'stopped' : 'failed',
        runId: run.id,
        summary: message,
      };
    }
  }

  /**
   * Resumes a task after a human approves an ApprovalRequest.
   * Re-validates kill switch, approval status, and expiry before executing the sandbox action.
   */
  async resumeAfterApproval(taskId: string, approvalId: string): Promise<{ status: string; summary: string }> {
    await checkAndThrow();

    const approval = await prisma.approvalRequest.findUnique({ where: { id: approvalId } });
    if (!approval) throw new Error(`ApprovalRequest not found: ${approvalId}`);
    if (approval.status !== 'approved') {
      throw new Error(`Cannot resume: ApprovalRequest status is "${approval.status}"`);
    }
    if (approval.expiresAt < new Date()) {
      await prisma.approvalRequest.update({ where: { id: approval.id }, data: { status: 'expired' } });
      throw new Error('Cannot resume: ApprovalRequest has expired');
    }

    const latestRun = await prisma.agentRun.findFirst({
      where: { taskId },
      orderBy: { runNumber: 'desc' },
    });

    let params: Record<string, unknown> = {};
    try {
      params = JSON.parse(approval.parameters || '{}');
    } catch {
      params = {};
    }

    const execResult = await this.registry.execute(
      'execute_sandbox_action',
      {
        actionType: approval.actionType,
        parameters: params,
        approvalId: approval.id,
      },
      { taskId, runId: latestRun?.id, userId: approval.userId }
    );

    if (!execResult.success) {
      await prisma.agentTask.update({
        where: { id: taskId },
        data: { status: 'failed', error: execResult.error || 'Sandbox execution failed' },
      });
      return { status: 'failed', summary: execResult.error || 'Sandbox execution failed' };
    }

    const verifyResult = await this.registry.execute(
      'verify_action',
      {
        actionId: execResult.data.actionId,
        expectedOutcome: approval.expectedOutcome || 'Action executed cleanly in sandbox',
      },
      { taskId, runId: latestRun?.id, userId: approval.userId }
    );

    if (latestRun) {
      await prisma.agentStep.create({
        data: {
          runId: latestRun.id,
          stepNumber: latestRun.stepCount + 1,
          phase: 'execute',
          action: `Executed approved sandbox action: ${approval.actionSummary}`,
          toolName: 'execute_sandbox_action',
          toolInput: sanitizeForLog(JSON.stringify(params)),
          toolOutput: sanitizeForLog(JSON.stringify(execResult.data)),
          status: 'completed',
          durationMs: execResult.durationMs,
        },
      });

      await prisma.agentStep.create({
        data: {
          runId: latestRun.id,
          stepNumber: latestRun.stepCount + 2,
          phase: 'verify',
          action: 'Verified approved sandbox action outcome',
          toolName: 'verify_action',
          toolInput: JSON.stringify({ actionId: execResult.data.actionId }),
          toolOutput: JSON.stringify(verifyResult.data),
          status: 'completed',
          durationMs: verifyResult.durationMs,
        },
      });

      await prisma.agentRun.update({
        where: { id: latestRun.id },
        data: {
          status: 'completed',
          currentPhase: 'verify',
          stepCount: latestRun.stepCount + 2,
          completedAt: new Date(),
        },
      });
    }

    await prisma.agentTask.update({
      where: { id: taskId },
      data: {
        status: 'completed',
        result: JSON.stringify({
          approvedAction: execResult.data,
          verification: verifyResult.data,
        }),
        completedAt: new Date(),
      },
    });

    await writeAuditEvent({
      runId: latestRun?.id,
      taskId,
      eventType: 'task_completed',
      severity: 'info',
      summary: `Resumed and completed task after human approval (${approvalId})`,
      details: { execution: execResult.data, verification: verifyResult.data },
      trigger: 'user',
    });

    return {
      status: 'completed',
      summary: execResult.data.result || 'Approved sandbox action executed and verified.',
    };
  }

  private async updatePhase(runId: string, phase: AgentPhase) {
    await prisma.agentRun.update({
      where: { id: runId },
      data: { currentPhase: phase },
    });
  }

  private inferApprovalActionType(taskType: string, toolName: string): string {
    if (toolName === 'prepare_switch_form' || taskType === 'renewal_analysis') return 'subscription_switch';
    if (taskType === 'travel_planning') return 'booking';
    if (taskType === 'grocery_planning') return 'purchase';
    if (taskType === 'bill_processing') return 'payment';
    return 'execute';
  }

  /**
   * Builds an executable multi-step plan tailored to the task type, using the AI provider
   * for general tasks and structured domain workflows for life-admin modules.
   */
  private async buildPlan(
    taskType: string,
    title: string,
    description: string,
    input: Record<string, unknown>,
    userId: string
  ): Promise<{ plan: PlanStep[]; reasoning: string }> {
    if (taskType === 'bill_processing') {
      const steps: PlanStep[] = [];
      let n = 1;
      if (input.documentId || input.content) {
        steps.push({
          step: n++,
          action: 'Read uploaded bill document',
          description: 'Read and extract raw text from the uploaded bill document',
          tool: 'read_document',
          toolInput: input.documentId
            ? { documentId: input.documentId }
            : { content: input.content, mimeType: input.mimeType || 'text/plain' },
        });
      }
      steps.push(
        {
          step: n++,
          action: 'Extract structured invoice fields',
          description: 'Extract provider, invoice number, amount, due date, and category',
          tool: 'extract_invoice_data',
          toolInput: { documentType: 'invoice' },
        },
        {
          step: n++,
          action: 'Check for duplicate invoices',
          description: 'Verify whether this invoice already exists in the database',
          tool: 'find_duplicate_bill',
          toolInput: { userId },
        },
        {
          step: n++,
          action: 'Save verified bill record',
          description: 'Persist bill record to SQLite with idempotency protection',
          tool: 'save_bill',
          toolInput: { userId, documentId: input.documentId },
        },
        {
          step: n++,
          action: 'Schedule payment reminder',
          description: 'Create an upcoming payment reminder for the bill due date',
          tool: 'create_reminder',
          toolInput: { userId, priority: 'high' },
        },
        {
          step: n++,
          action: 'Verify saved bill and upcoming deadlines',
          description: 'Query upcoming bills to verify persistence and urgency',
          tool: 'get_upcoming_bills',
          toolInput: { userId, days: 30 },
        }
      );
      return {
        plan: steps,
        reasoning: 'Standard autonomous bill ingestion, deduplication, storage, reminder, and verification workflow.',
      };
    }

    if (taskType === 'renewal_analysis') {
      const steps: PlanStep[] = [];
      let n = 1;
      if (input.documentId || input.content) {
        steps.push({
          step: n++,
          action: 'Read renewal notice document',
          description: 'Extract text from the uploaded renewal notice',
          tool: 'read_document',
          toolInput: input.documentId
            ? { documentId: input.documentId }
            : { content: input.content, mimeType: input.mimeType || 'text/plain' },
        });
        steps.push({
          step: n++,
          action: 'Extract renewal details',
          description: 'Parse provider, price, renewal date, and plan information',
          tool: 'extract_invoice_data',
          toolInput: { documentType: 'renewal' },
        });
      }
      steps.push(
        {
          step: n++,
          action: 'Retrieve existing subscription record',
          description: 'Fetch current/previous subscription details from database',
          tool: 'get_subscription',
          toolInput: input.subscriptionId
            ? { subscriptionId: input.subscriptionId }
            : { userId, provider: input.provider },
        },
        {
          step: n++,
          action: 'Compare available renewal alternatives',
          description: 'Analyze alternative plans using sandbox comparison data',
          tool: 'compare_renewal_options',
          toolInput: input.subscriptionId ? { subscriptionId: input.subscriptionId } : {},
        },
        {
          step: n++,
          action: 'Calculate potential savings',
          description: 'Compute monthly and annual savings for recommended plan',
          tool: 'calculate_savings',
          toolInput: { billingCycle: input.billingCycle || 'monthly' },
        },
        {
          step: n++,
          action: 'Prepare subscription switch & request approval',
          description: 'Prepare switching form and pause for explicit human approval before any sandbox change',
          tool: 'prepare_switch_form',
          toolInput: input.subscriptionId ? { subscriptionId: input.subscriptionId } : {},
        }
      );
      return {
        plan: steps,
        reasoning: 'Flagship renewal intelligence workflow: extract, compare, calculate savings, prepare switch, and gate on human approval.',
      };
    }

    if (taskType === 'travel_planning') {
      return {
        plan: [
          {
            step: 1,
            action: 'Generate travel itinerary & cost estimate',
            description: `Create a structured travel plan for ${input.destination || 'requested destination'}`,
            tool: 'prepare_travel_plan',
            toolInput: {
              userId,
              destination: input.destination || 'Tokyo, Japan',
              departureDate: input.departureDate,
              returnDate: input.returnDate,
              preferences: input.preferences || {},
            },
          },
          {
            step: 2,
            action: 'Request booking confirmation approval',
            description: 'Pause before making any simulated booking confirmation',
            tool: 'execute_sandbox_action',
            toolInput: { actionType: 'booking' },
          },
        ],
        reasoning: 'Travel planning workflow with mandatory human approval before booking confirmation.',
      };
    }

    if (taskType === 'grocery_planning') {
      const rawItems = typeof input.items === 'string'
        ? input.items
        : Array.isArray(input.items)
          ? input.items.join(', ')
          : description || 'Milk, Bread, Apples, Chicken Breast';
      return {
        plan: [
          {
            step: 1,
            action: 'Search mock grocery catalog',
            description: 'Look up matching items, unit prices, and stock in the sandbox grocery catalog',
            tool: 'search_grocery_catalog',
            toolInput: {
              query: rawItems,
              limit: 10,
            },
          },
          {
            step: 2,
            action: 'Create categorized draft shopping list',
            description: 'Parse natural language items, categorize, deduplicate, and estimate prices',
            tool: 'create_grocery_list',
            toolInput: {
              userId,
              name: input.name || 'Weekly Grocery List',
              items: input.items || description || 'Milk, Bread, Apples, Chicken Breast',
            },
          },
          {
            step: 3,
            action: 'Prepare sandbox shopping cart',
            description: 'Stage unchecked items into a sandbox cart ready for approval',
            tool: 'prepare_grocery_cart',
            toolInput: {},
          },
        ],
        reasoning: 'Smart grocery planning workflow: catalog search, draft shopping list creation, and sandbox cart staging.',
      };
    }

    if (taskType === 'document_extraction') {
      return {
        plan: [
          {
            step: 1,
            action: 'Read uploaded document',
            description: 'Extract text from document',
            tool: 'read_document',
            toolInput: input.documentId
              ? { documentId: input.documentId }
              : { content: input.content || description, mimeType: input.mimeType || 'text/plain' },
          },
          {
            step: 2,
            action: 'Extract structured fields',
            description: 'Identify fields and flag any missing values without inventing personal data',
            tool: 'extract_invoice_data',
            toolInput: { documentType: 'form' },
          },
        ],
        reasoning: 'Document & Form extraction workflow.',
      };
    }

    // General natural-language task: ask AI provider to plan with registered tools
    const ai = createAIProvider();
    if (ai.name === 'mock') {
      return {
        plan: [
          {
            step: 1,
            action: 'Check upcoming bills',
            description: 'Inspect current upcoming bills and obligations',
            tool: 'get_upcoming_bills',
            toolInput: { userId, days: 30 },
          },
          {
            step: 2,
            action: 'Review active subscriptions',
            description: 'Retrieve active subscriptions for overview',
            tool: 'get_subscription',
            toolInput: { userId },
          },
          {
            step: 3,
            action: 'Record audit summary',
            description: 'Log task observation to the audit trail',
            tool: 'write_audit_event',
            toolInput: {
              eventType: 'task_completed',
              severity: 'info',
              summary: `Processed general task: ${title}`,
            },
          },
        ],
        reasoning: 'General life-admin overview plan inspecting bills, subscriptions, and logging audit trace.',
      };
    }

    const toolList = this.registry
      .list()
      .map((t) => `- ${t.name}: ${t.description}`)
      .join('\n');

    try {
      const response = await ai.structuredChat(
        [
          {
            role: 'system',
            content: `You are LifePilot AI's planning engine. Break the user's objective into concrete steps using ONLY these registered tools:\n${toolList}\nReturn JSON: { plan: [{ step: number, action: string, description: string, tool: string | null }], reasoning: string }.`,
          },
          {
            role: 'user',
            content: `Plan a workflow for task "${title}": ${description}. Input: ${JSON.stringify(input)}`,
          },
        ],
        planOutputSchema
      );
      return response.data;
    } catch {
      return {
        plan: [
          {
            step: 1,
            action: 'Check upcoming bills',
            description: 'Inspect current upcoming bills and obligations',
            tool: 'get_upcoming_bills',
            toolInput: { userId, days: 30 },
          },
          {
            step: 2,
            action: 'Record audit summary',
            description: 'Log task observation to the audit trail',
            tool: 'write_audit_event',
            toolInput: {
              eventType: 'task_completed',
              severity: 'info',
              summary: `Processed general task: ${title}`,
            },
          },
        ],
        reasoning: 'Fallback plan inspecting upcoming obligations and recording audit trace.',
      };
    }
  }

  /**
   * Resolves tool inputs by combining explicit step inputs with outputs from prior steps.
   */
  private resolveToolInput(
    toolName: string,
    explicit: Record<string, unknown>,
    ctx: Record<string, unknown>
  ): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...explicit };
    const subs = Array.isArray(ctx.subscriptions)
      ? (ctx.subscriptions as Array<{ id?: string }>)
      : undefined;
    const currentPlan =
      ctx.currentPlan && typeof ctx.currentPlan === 'object'
        ? (ctx.currentPlan as { price?: number; billingCycle?: string })
        : undefined;
    const alternatives = Array.isArray(ctx.alternatives)
      ? (ctx.alternatives as Array<{
          recommended?: boolean;
          provider?: string;
          planName?: string;
          price?: number;
        }>)
      : undefined;

    switch (toolName) {
      case 'extract_invoice_data':
        if (!merged.text) merged.text = ctx.text || ctx.rawText || ctx.content || '';
        if (!merged.documentType) merged.documentType = 'invoice';
        break;
      case 'find_duplicate_bill':
        merged.provider = merged.provider || ctx.provider || 'Unknown Provider';
        merged.invoiceNumber = merged.invoiceNumber ?? ctx.invoiceNumber ?? '';
        merged.amount = merged.amount ?? ctx.amount ?? 0;
        break;
      case 'save_bill':
        merged.provider = merged.provider || ctx.provider || 'Unknown Provider';
        merged.invoiceNumber = merged.invoiceNumber ?? ctx.invoiceNumber ?? '';
        merged.amount = merged.amount ?? ctx.amount ?? 0;
        merged.currency = merged.currency || ctx.currency || 'USD';
        merged.issueDate = merged.issueDate || ctx.issueDate || undefined;
        merged.dueDate = merged.dueDate || ctx.dueDate || undefined;
        merged.status = merged.status || ctx.status || 'pending';
        merged.category = merged.category || ctx.category || 'other';
        merged.confidence = merged.confidence ?? ctx.confidence ?? 0.8;
        merged.idempotencyKey = merged.idempotencyKey || `${ctx.taskId}_${merged.provider}_${merged.invoiceNumber || merged.amount}`;
        break;
      case 'create_reminder':
        merged.title = merged.title || `Pay ${ctx.provider || 'Bill'} (${ctx.currency || 'USD'} ${ctx.amount ?? ''})`;
        merged.description = merged.description || `Due date: ${ctx.dueDate || 'upcoming'}`;
        merged.dueDate = merged.dueDate || ctx.dueDate || new Date(Date.now() + 7 * 86400000).toISOString();
        merged.relatedBillId = merged.relatedBillId || ctx.billId;
        break;
      case 'get_subscription':
        if (!merged.subscriptionId && !merged.provider && subs?.[0]?.id) {
          merged.subscriptionId = subs[0].id;
        }
        break;
      case 'compare_renewal_options':
        merged.subscriptionId = merged.subscriptionId || ctx.id || subs?.[0]?.id;
        break;
      case 'calculate_savings': {
        const currentPrice = merged.currentPrice ?? currentPlan?.price ?? ctx.currentPrice ?? 15.99;
        const bestAlt = alternatives
          ? alternatives.find((a) => a.recommended) || alternatives[0]
          : null;
        merged.currentPrice = currentPrice;
        merged.alternativePrice = merged.alternativePrice ?? bestAlt?.price ?? currentPrice;
        merged.billingCycle = merged.billingCycle || currentPlan?.billingCycle || ctx.billingCycle || 'monthly';
        break;
      }
      case 'prepare_switch_form': {
        merged.subscriptionId = merged.subscriptionId || ctx.id || subs?.[0]?.id;
        if (!merged.alternativePlanId) {
          merged.alternativePlanId = 'best-recommended';
        }
        const bestAlt = alternatives
          ? alternatives.find((a) => a.recommended) || alternatives[0]
          : null;
        if (bestAlt) {
          merged.newProvider = merged.newProvider || bestAlt.provider;
          merged.newPlan = merged.newPlan || bestAlt.planName;
          merged.newPrice = merged.newPrice ?? bestAlt.price;
        }
        break;
      }
      case 'prepare_grocery_cart':
        merged.listId = merged.listId || ctx.listId;
        break;
      case 'execute_sandbox_action':
        merged.parameters = merged.parameters || {
          planId: ctx.planId,
          listId: ctx.listId,
          subscriptionId: ctx.id,
        };
        break;
    }

    return merged;
  }
}
