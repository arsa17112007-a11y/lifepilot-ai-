import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import prisma from '@/lib/db';
import { ensureSeedData } from '@/lib/seed';
import { AgentEngine } from '@/lib/agent/engine';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawContent = formData.get('content') as string | null;
    const docType = (formData.get('docType') as string) || 'invoice';
    const userId = (formData.get('userId') as string) || 'default-user';

    await ensureSeedData(userId);

    let filename = 'uploaded-document.txt';
    let mimeType = 'text/plain';
    let size = 0;
    let extractedText = rawContent || '';
    let storagePath = '';

    if (file) {
      filename = file.name;
      mimeType = file.type || 'text/plain';
      size = file.size;

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);

      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await mkdir(uploadDir, { recursive: true });
      const safeName = `${Date.now()}_${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      storagePath = `/uploads/${safeName}`;
      await writeFile(path.join(uploadDir, safeName), buffer);

      if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const pdfParse = require('pdf-parse');
          const parsed = await pdfParse(buffer);
          extractedText = parsed.text || buffer.toString('utf-8');
        } catch {
          extractedText = buffer.toString('utf-8');
        }
      } else if (mimeType.startsWith('image/')) {
        extractedText = `[Image uploaded: ${filename}] OCR extraction queued in sandbox mode.`;
      } else {
        extractedText = buffer.toString('utf-8');
      }
    }

    if (!extractedText) {
      return NextResponse.json({ error: 'No file or content provided' }, { status: 400 });
    }

    const doc = await prisma.document.create({
      data: {
        userId,
        filename,
        mimeType,
        size,
        storagePath,
        rawText: extractedText,
        docType,
        processed: true,
      },
    });

    const taskType = docType === 'renewal' ? 'renewal_analysis' : 'bill_processing';
    const task = await prisma.agentTask.create({
      data: {
        userId,
        type: taskType,
        title: `Process ${docType}: ${filename}`,
        description: `Autonomous processing of uploaded ${docType} document "${filename}"`,
        input: JSON.stringify({ documentId: doc.id, docType, filename }),
        status: 'pending',
      },
    });

    const engine = new AgentEngine();
    engine.executeTask(task.id).catch((err) => {
      console.error('[BillsUpload] Agent execution error:', err);
    });

    return NextResponse.json({ documentId: doc.id, taskId: task.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to upload bill' },
      { status: 500 }
    );
  }
}
