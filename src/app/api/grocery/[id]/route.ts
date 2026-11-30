import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const list = await prisma.groceryList.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!list) {
      return NextResponse.json({ error: 'Grocery list not found' }, { status: 404 });
    }

    return NextResponse.json({ list });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch grocery list' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    if (body.itemId && typeof body.checked === 'boolean') {
      await prisma.groceryItem.update({
        where: { id: body.itemId },
        data: { checked: body.checked },
      });
    }

    if (body.status) {
      await prisma.groceryList.update({
        where: { id },
        data: { status: body.status },
      });
    }

    const updated = await prisma.groceryList.findUnique({
      where: { id },
      include: { items: true },
    });

    return NextResponse.json({ list: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update grocery list' },
      { status: 500 }
    );
  }
}
