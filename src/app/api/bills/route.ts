import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';

const createBillSchema = z.object({
  userId: z.string().default('default-user'),
  provider: z.string().min(1),
  invoiceNumber: z.string().default(''),
  amount: z.number().nonnegative(),
  currency: z.string().default('USD'),
  issueDate: z.string().optional(),
  dueDate: z.string().optional(),
  status: z.string().default('pending'),
  category: z.string().default('other'),
});

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    const status = req.nextUrl.searchParams.get('status');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 50), 200);

    await ensureSeedData(userId);

    const bills = await prisma.bill.findMany({
      where: {
        userId,
        ...(status && status !== 'all' ? { status } : {}),
      },
      orderBy: { dueDate: 'asc' },
      take: limit,
    });

    const totalPending = bills
      .filter((b) => b.status === 'pending' || b.status === 'overdue')
      .reduce((sum, b) => sum + b.amount, 0);

    return NextResponse.json({ bills, totalPending });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch bills' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createBillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid bill payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    await ensureSeedData(d.userId);

    const bill = await prisma.bill.create({
      data: {
        userId: d.userId,
        provider: d.provider,
        invoiceNumber: d.invoiceNumber,
        amount: d.amount,
        currency: d.currency,
        issueDate: d.issueDate ? new Date(d.issueDate) : null,
        dueDate: d.dueDate ? new Date(d.dueDate) : null,
        status: d.status,
        category: d.category,
        confidence: 1.0,
      },
    });

    return NextResponse.json({ bill }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create bill' },
      { status: 500 }
    );
  }
}
