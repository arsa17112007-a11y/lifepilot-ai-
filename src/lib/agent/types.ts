// LifePilot AI — Agent Type Definitions

import { z } from 'zod';

// ─── Tool System Types ──────────────────────────────────────────────────────

export interface ToolResult {
  success: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  error?: string;
  durationMs: number;
}

export interface ToolDefinition {
  name: string;
  description: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inputSchema: z.ZodType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  outputSchema: z.ZodType<any>;
  permission: 'read' | 'write' | 'approve' | 'execute';
  requiresApproval: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handler: (input: any, context?: ExecutionContext) => Promise<ToolResult>;
}

// ─── Execution Context ──────────────────────────────────────────────────────

export interface ExecutionContext {
  taskId?: string;
  runId?: string;
  userId?: string;
  stepNumber?: number;
  maxSteps?: number;
  timeoutMs?: number;
  dryRun?: boolean;
}

// ─── Agent Phases ────────────────────────────────────────────────────────────

export type AgentPhase = 'observe' | 'plan' | 'validate' | 'execute' | 'verify';

export type TaskStatus =
  | 'pending'
  | 'planning'
  | 'executing'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'stopped';

export type RunStatus = 'running' | 'completed' | 'failed' | 'stopped' | 'timeout';

// ─── Tool Registry ──────────────────────────────────────────────────────────

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered.`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  listByPermission(permission: ToolDefinition['permission']): ToolDefinition[] {
    return this.list().filter((t) => t.permission === permission);
  }

  names(): string[] {
    return Array.from(this.tools.keys());
  }

  size(): number {
    return this.tools.size;
  }

  async execute(
    name: string,
    input: unknown,
    context?: ExecutionContext,
  ): Promise<ToolResult> {
    const tool = this.get(name);
    if (!tool) {
      return {
        success: false,
        data: null,
        error: `Tool "${name}" not found in registry.`,
        durationMs: 0,
      };
    }

    // Validate input
    const parseResult = tool.inputSchema.safeParse(input);
    if (!parseResult.success) {
      return {
        success: false,
        data: null,
        error: `Input validation failed: ${parseResult.error.message}`,
        durationMs: 0,
      };
    }

    const start = Date.now();
    try {
      const result = await tool.handler(parseResult.data, context);
      return result;
    } catch (err) {
      return {
        success: false,
        data: null,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - start,
      };
    }
  }
}

// ─── Agent Plan Step ─────────────────────────────────────────────────────────

export interface PlanStep {
  step: number;
  action: string;
  description: string;
  tool: string | null;
  toolInput?: Record<string, unknown>;
}

// ─── Agent Task Input ────────────────────────────────────────────────────────

export interface AgentTaskInput {
  type: string;
  title: string;
  description?: string;
  userId: string;
  input: Record<string, unknown>;
  priority?: string;
  maxSteps?: number;
  timeoutMs?: number;
}
