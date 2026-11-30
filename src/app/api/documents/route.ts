import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('userId') || 'default-user';
    await ensureSeedData(userId);

    const [documents, formDrafts] = await Promise.all([
      prisma.document.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.formDraft.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return NextResponse.json({ documents, formDrafts });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch documents' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const userId = body.userId || 'default-user';
    await ensureSeedData(userId);

    const filename = body.filename || 'document.txt';
    const rawText = body.content || '';
    const docType = body.docType || 'form';

    const doc = await prisma.document.create({
      data: {
        userId,
        filename,
        mimeType: body.mimeType || 'text/plain',
        size: rawText.length,
        rawText,
        docType,
        processed: true,
      },
    });

    // Extract simple key:value fields without inventing missing personal info
    const lines = rawText.split(/\r?\n/).filter(Boolean);
    const fields: Record<string, { value: string; confidence: number; source: string }> = {};
    const requiredKeys = ['fullName', 'email', 'phone', 'address'];

    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        if (key && value) {
          fields[key] = { value, confidence: 0.9, source: 'document' };
        }
      }
    }

    const missingFields = requiredKeys.filter(
      (reqKey) => !Object.keys(fields).some((k) => k.toLowerCase().replace(/\s+/g, '') === reqKey.toLowerCase())
    );

    const formDraft = await prisma.formDraft.create({
      data: {
        documentId: doc.id,
        title: `Form Draft: ${filename}`,
        formType: docType,
        fields: JSON.stringify(fields),
        missingFields: JSON.stringify(missingFields),
        status: missingFields.length > 0 ? 'review' : 'draft',
      },
    });

    return NextResponse.json({ document: doc, formDraft }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to process document' },
      { status: 500 }
    );
  }
}
