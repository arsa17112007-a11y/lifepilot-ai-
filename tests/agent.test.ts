// LifePilot AI — Core Agent, Tool, Approval, Kill Switch & E2E Renewal Tests
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';
import { createToolRegistry } from '@/lib/tools';
import { activateKillSwitch, deactivateKillSwitch, isKillSwitchActive } from '@/lib/safety/kill-switch';

const TEST_USER = 'test-user-e2e';

beforeAll(async () => {
  await ensureSeedData(TEST_USER);
  await deactivateKillSwitch();
});

afterAll(async () => {
  await deactivateKillSwitch();
  await prisma.$disconnect();
});

describe('Tool Registry & Core Tools', () => {
  it('registers all 19 tools with schemas and permissions', () => {
    const registry = createToolRegistry();
    expect(registry.size()).toBeGreaterThanOrEqual(19);
    expect(registry.has('read_document')).toBe(true);
    expect(registry.has('extract_invoice_data')).toBe(true);
    expect(registry.has('save_bill')).toBe(true);
    expect(registry.has('find_duplicate_bill')).toBe(true);
    expect(registry.has('compare_renewal_options')).toBe(true);
    expect(registry.has('execute_sandbox_action')).toBe(true);
    expect(registry.get('execute_sandbox_action')?.requiresApproval).toBe(true);
  });

  it('saves bills with idempotency and detects duplicates', async () => {
    const registry = createToolRegistry();
    const idemKey = `idem_${Date.now()}`;

    const first = await registry.execute('save_bill', {
      userId: TEST_USER,
      provider: 'Test Energy Co',
      invoiceNumber: 'INV-9001',
      amount: 88.5,
      currency: 'USD',
      idempotencyKey: idemKey,
    });
    expect(first.success).toBe(true);

    // Retry with same idempotency key returns same billId
    const second = await registry.execute('save_bill', {
      userId: TEST_USER,
      provider: 'Test Energy Co',
      invoiceNumber: 'INV-9001',
      amount: 88.5,
      currency: 'USD',
      idempotencyKey: idemKey,
    });
    expect(second.success).toBe(true);
    expect(second.data.billId).toBe(first.data.billId);

    // Duplicate detection
    const dup = await registry.execute('find_duplicate_bill', {
      userId: TEST_USER,
      provider: 'test energy co',
      invoiceNumber: 'INV-9001',
      amount: 88.5,
    });
    expect(dup.success).toBe(true);
    expect(dup.data.isDuplicate).toBe(true);
    expect(dup.data.matchType).toBe('exact_invoice_number');
  });

  it('calculates renewal savings accurately', async () => {
    const registry = createToolRegistry();
    const res = await registry.execute('calculate_savings', {
      currentPrice: 22.99,
      alternativePrice: 11.99,
      billingCycle: 'monthly',
    });
    expect(res.success).toBe(true);
    expect(res.data.monthlySavings).toBe(11);
    expect(res.data.yearlySavings).toBe(132);
  });
});

describe('Flagship End-to-End Renewal Workflow + Human Approval Gate', () => {
  it('pauses for human approval, enforces rejection, and executes only after explicit approval', async () => {
    let sub = await prisma.subscription.findFirst({
      where: { userId: TEST_USER, provider: 'CloudStream Ultra' },
    });
    if (!sub) {
      sub = await prisma.subscription.create({
        data: {
          userId: TEST_USER,
          provider: 'CloudStream Ultra',
          planName: 'Family 4K Plan',
          currentPrice: 22.99,
          previousPrice: 17.99,
          currency: 'USD',
          renewalDate: new Date(Date.now() + 12 * 86400000),
          billingCycle: 'monthly',
          status: 'pending_renewal',
          category: 'entertainment',
          autoRenew: true,
        },
      });
    }
    expect(sub).not.toBeNull();

    const task = await prisma.agentTask.create({
      data: {
        userId: TEST_USER,
        type: 'renewal_analysis',
        title: 'E2E Renewal Analysis: CloudStream Ultra',
        description: 'Analyze renewal notice and prepare switch',
        input: JSON.stringify({ subscriptionId: sub!.id, provider: sub!.provider }),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const firstOutcome = await engine.executeTask(task.id);
    if (firstOutcome.status !== 'waiting_approval') {
      console.error('E2E Renewal Failure Summary:', firstOutcome.summary);
    }

    // Must pause at waiting_approval before prepare_switch_form / execute
    expect(firstOutcome.status).toBe('waiting_approval');

    const approval = await prisma.approvalRequest.findFirst({
      where: { taskId: task.id, status: 'pending' },
    });
    expect(approval).not.toBeNull();

    // Unapproved execution must be blocked
    const blockedExec = await engine.getRegistry().execute('execute_sandbox_action', {
      actionType: 'subscription_switch',
      parameters: { subscriptionId: sub!.id },
      approvalId: approval!.id,
    });
    expect(blockedExec.success).toBe(false);

    // Now explicitly approve and resume
    await prisma.approvalRequest.update({
      where: { id: approval!.id },
      data: { status: 'approved', decidedAt: new Date(), decision: 'Approved in E2E test' },
    });

    const resumeOutcome = await engine.resumeAfterApproval(task.id, approval!.id);
    expect(resumeOutcome.status).toBe('completed');

    const updatedTask = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(updatedTask?.status).toBe('completed');

    const auditEvents = await prisma.auditEvent.findMany({ where: { taskId: task.id } });
    expect(auditEvents.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Kill Switch Enforcement', () => {
  it('blocks all agent task execution when kill switch is active', async () => {
    await activateKillSwitch('Unit test emergency stop', 'jest-test');
    expect(await isKillSwitchActive()).toBe(true);

    const task = await prisma.agentTask.create({
      data: {
        userId: TEST_USER,
        type: 'general',
        title: 'Should be blocked by kill switch',
        description: 'Test',
        input: '{}',
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const outcome = await engine.executeTask(task.id);
    expect(outcome.status).toBe('stopped');

    await deactivateKillSwitch();
    expect(await isKillSwitchActive()).toBe(false);
  });
});


describe('Grocery Catalog, Draft List, Task Tracking, Failure & Cancellation', () => {
  it('executes grocery workflow with catalog search, draft list, and task status tracking', async () => {
    const registry = createToolRegistry();
    expect(registry.has('search_grocery_catalog')).toBe(true);
    expect(registry.has('get_task_status')).toBe(true);

    const catalogRes = await registry.execute('search_grocery_catalog', {
      query: 'milk bread coffee',
      limit: 5,
    });
    expect(catalogRes.success).toBe(true);
    expect(catalogRes.data.results.length).toBeGreaterThan(0);
    expect(catalogRes.data.source).toBe('sandbox_catalog');

    const task = await prisma.agentTask.create({
      data: {
        userId: TEST_USER,
        type: 'grocery_planning',
        title: 'Weekly Groceries Test',
        description: 'Milk, Bread, Apples',
        input: JSON.stringify({ items: 'Milk, Bread, Apples', name: 'Test Draft List' }),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const outcome = await engine.executeTask(task.id);
    expect(outcome.status).toBe('completed');

    const statusRes = await registry.execute('get_task_status', {
      taskId: task.id,
      userId: TEST_USER,
    });
    expect(statusRes.success).toBe(true);
    expect(statusRes.data.tasks[0].status).toBe('completed');
    expect(statusRes.data.tasks[0].stepCount).toBe(3);
  });

  it('fails cleanly when a task exceeds maxSteps', async () => {
    const task = await prisma.agentTask.create({
      data: {
        userId: TEST_USER,
        type: 'grocery_planning',
        title: 'Exceeds Step Limit',
        description: 'Should fail on step 2 because maxSteps is 1',
        input: JSON.stringify({ items: 'Milk, Bread' }),
        status: 'pending',
        maxSteps: 1,
      },
    });

    const engine = new AgentEngine();
    const outcome = await engine.executeTask(task.id);
    expect(outcome.status).toBe('failed');
    expect(outcome.summary).toContain('Maximum step limit');

    const failedTask = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(failedTask?.status).toBe('failed');
  });

  it('handles cancellation of a pending approval without executing sensitive action', async () => {
    const sub = await prisma.subscription.findFirst({ where: { userId: TEST_USER } });
    expect(sub).not.toBeNull();

    const task = await prisma.agentTask.create({
      data: {
        userId: TEST_USER,
        type: 'renewal_analysis',
        title: 'Cancelled Renewal Analysis',
        description: 'Analyze and then cancel approval',
        input: JSON.stringify({ subscriptionId: sub!.id, provider: sub!.provider }),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    const firstOutcome = await engine.executeTask(task.id);
    expect(firstOutcome.status).toBe('waiting_approval');

    const approval = await prisma.approvalRequest.findFirst({
      where: { taskId: task.id, status: 'pending' },
    });
    expect(approval).not.toBeNull();

    // Simulate user cancelling the approval
    await prisma.approvalRequest.update({
      where: { id: approval!.id },
      data: { status: 'cancelled', decidedAt: new Date(), decision: 'Cancelled by user' },
    });
    await prisma.agentTask.update({
      where: { id: task.id },
      data: { status: 'cancelled' },
    });

    // Resuming a cancelled approval must throw and never execute
    await expect(engine.resumeAfterApproval(task.id, approval!.id)).rejects.toThrow(
      /Cannot resume/
    );
  });
});
