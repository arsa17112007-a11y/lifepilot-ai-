// LifePilot AI — Initial Seed Helper
// Ensures default user and sample life-admin records exist for immediate demo & testing

import prisma from './db';

export async function ensureSeedData(userId: string = 'default-user') {
  await prisma.user.upsert({
    where: { id: userId },
    create: {
      id: userId,
      name: 'Alex Morgan',
      email: 'alex@lifepilot.local',
    },
    update: {},
  });

  await prisma.systemControl.upsert({
    where: { id: 'global' },
    create: {
      id: 'global',
      agentEnabled: true,
      killSwitchOn: false,
      killSwitchBy: '',
      reason: '',
    },
    update: {},
  });

  const subCount = await prisma.subscription.count({ where: { userId } });
  if (subCount === 0) {
    const renewalSoon = new Date(Date.now() + 12 * 86400000);
    const renewalLater = new Date(Date.now() + 28 * 86400000);

    await prisma.subscription.createMany({
      data: [
        {
          userId,
          provider: 'CloudStream Ultra',
          planName: 'Family 4K Plan',
          currentPrice: 22.99,
          previousPrice: 17.99,
          currency: 'USD',
          renewalDate: renewalSoon,
          billingCycle: 'monthly',
          status: 'pending_renewal',
          category: 'entertainment',
          autoRenew: true,
          notes: 'Price increased by $5.00/mo on upcoming renewal notice.',
        },
        {
          userId,
          provider: 'FiberNet Home',
          planName: 'Gigabit Pro',
          currentPrice: 79.99,
          previousPrice: 69.99,
          currency: 'USD',
          renewalDate: renewalLater,
          billingCycle: 'monthly',
          status: 'active',
          category: 'telecom',
          autoRenew: true,
          notes: 'Annual promotional discount expiring soon.',
        },
        {
          userId,
          provider: 'VaultCloud Backup',
          planName: '2TB Personal',
          currentPrice: 11.99,
          previousPrice: 11.99,
          currency: 'USD',
          renewalDate: renewalLater,
          billingCycle: 'monthly',
          status: 'active',
          category: 'software',
          autoRenew: true,
          notes: 'Standard cloud backup subscription.',
        },
      ],
    });
  }

  const billCount = await prisma.bill.count({ where: { userId } });
  if (billCount === 0) {
    const dueSoon = new Date(Date.now() + 5 * 86400000);
    const dueNextWeek = new Date(Date.now() + 14 * 86400000);

    const bill1 = await prisma.bill.create({
      data: {
        userId,
        provider: 'Metro Electric & Power',
        invoiceNumber: 'MEP-2026-8841',
        amount: 142.50,
        currency: 'USD',
        issueDate: new Date(Date.now() - 10 * 86400000),
        dueDate: dueSoon,
        status: 'pending',
        category: 'utilities',
        confidence: 0.96,
      },
    });

    await prisma.bill.create({
      data: {
        userId,
        provider: 'City Water Works',
        invoiceNumber: 'CWW-2026-3109',
        amount: 48.20,
        currency: 'USD',
        issueDate: new Date(Date.now() - 7 * 86400000),
        dueDate: dueNextWeek,
        status: 'pending',
        category: 'utilities',
        confidence: 0.94,
      },
    });

    await prisma.reminder.create({
      data: {
        userId,
        title: 'Pay Metro Electric & Power ($142.50)',
        description: 'Invoice MEP-2026-8841 due in 5 days',
        dueDate: dueSoon,
        status: 'pending',
        priority: 'high',
        relatedBillId: bill1.id,
      },
    });
  }
}
