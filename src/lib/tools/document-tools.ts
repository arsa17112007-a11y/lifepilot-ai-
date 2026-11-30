// LifePilot AI — Document Tools
// Tools for reading documents and extracting structured invoice/bill data

import { z } from 'zod';
import prisma from '../db';
import { createAIProvider } from '../ai/provider';
import type { ToolDefinition, ToolResult } from '../agent/types';

// ─── Schemas ─────────────────────────────────────────────────────────────────

const readDocumentInputSchema = z.union([
  z.object({
    documentId: z.string().min(1, 'documentId is required'),
  }),
  z.object({
    content: z.string().min(1, 'content is required'),
    mimeType: z.string().min(1, 'mimeType is required'),
  }),
]);

const readDocumentOutputSchema = z.object({
  text: z.string(),
  pageCount: z.number(),
  mimeType: z.string(),
});

const extractInvoiceDataInputSchema = z.object({
  text: z.string().min(1, 'text is required'),
  documentType: z.enum(['invoice', 'renewal', 'form', 'receipt']),
});

const extractInvoiceDataOutputSchema = z.object({
  provider: z.string(),
  invoiceNumber: z.string(),
  amount: z.number(),
  currency: z.string(),
  issueDate: z.string(),
  dueDate: z.string(),
  status: z.string(),
  category: z.string(),
  confidence: z.number(),
  flags: z.array(z.string()),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Extracts text from PDF-like content (simplified text extraction).
 * In production, this would use a real PDF parser like pdf-parse.
 */
function extractPdfText(content: string): { text: string; pageCount: number } {
  // Simple heuristic: if the content appears to be base64-encoded PDF, decode and extract text
  if (content.startsWith('JVBERi0') || content.startsWith('%PDF')) {
    // For base64 PDF, attempt to extract readable ASCII text
    try {
      const decoded = Buffer.from(content, 'base64').toString('utf-8');
      const readable = decoded.replace(/[^\x20-\x7E\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim();
      const pageMatches = decoded.match(/\/Type\s*\/Page[^s]/g);
      return {
        text: readable || '[PDF content - text extraction requires pdf-parse library]',
        pageCount: pageMatches ? pageMatches.length : 1,
      };
    } catch {
      return {
        text: '[PDF content - text extraction requires pdf-parse library]',
        pageCount: 1,
      };
    }
  }
  // If it's plain text that looks like a PDF document, return as-is
  const pageBreaks = content.split(/\f|--- ?Page/i);
  return {
    text: content,
    pageCount: Math.max(1, pageBreaks.length),
  };
}

/**
 * OCR text extraction for image content (JPG/PNG).
 * Uses Gemini Vision API when GEMINI_API_KEY is configured and AI_PROVIDER is not 'mock';
 * otherwise returns a safe sandbox OCR placeholder.
 */
async function extractImageText(content: string, mimeType: string): Promise<{ text: string; pageCount: number }> {
  const isBase64Image =
    content.startsWith('/9j/') || // JPEG
    content.startsWith('iVBOR') || // PNG
    content.startsWith('R0lGOD'); // GIF

  if (isBase64Image || mimeType.startsWith('image/')) {
    const apiKey = process.env.GEMINI_API_KEY;
    const provider = process.env.AI_PROVIDER;
    if (apiKey && provider !== 'mock' && isBase64Image) {
      try {
        const model = process.env.AI_MODEL || 'gemini-2.0-flash';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: 'Extract all visible text from this document image verbatim. Output only the extracted text.' },
                    { inlineData: { mimeType: mimeType || 'image/png', data: content } },
                  ],
                },
              ],
            }),
          }
        );
        if (res.ok) {
          const json = await res.json();
          const ocrText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof ocrText === 'string' && ocrText.trim()) {
            return { text: ocrText.trim(), pageCount: 1 };
          }
        }
      } catch {
        // Fall through to sandbox placeholder on network/API error
      }
    }

    return {
      text: '[Image content detected - OCR extraction simulated in sandbox mode. Set GEMINI_API_KEY and AI_PROVIDER="gemini" for live Gemini Vision OCR.]',
      pageCount: 1,
    };
  }

  return { text: content, pageCount: 1 };
}

// ─── Tool: read_document ─────────────────────────────────────────────────────

export const readDocument: ToolDefinition = {
  name: 'read_document',
  description:
    'Reads a document from the database by ID, or processes raw content (text, PDF, image). Extracts text from PDFs and performs mock OCR on images.',
  inputSchema: readDocumentInputSchema,
  outputSchema: readDocumentOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof readDocumentInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      // Case 1: Load from database by documentId
      if ('documentId' in input) {
        const doc = await prisma.document.findUnique({
          where: { id: input.documentId },
        });

        if (!doc) {
          return {
            success: false,
            data: null,
            error: `Document not found: ${input.documentId}`,
            durationMs: Date.now() - start,
          };
        }

        // If already processed, return cached text
        if (doc.processed && doc.rawText) {
          return {
            success: true,
            data: {
              text: doc.rawText,
              pageCount: 1,
              mimeType: doc.mimeType,
            },
            durationMs: Date.now() - start,
          };
        }

        // Extract text based on mimeType
        let extracted: { text: string; pageCount: number };
        if (doc.mimeType === 'application/pdf') {
          extracted = extractPdfText(doc.rawText || '');
        } else if (doc.mimeType.startsWith('image/')) {
          extracted = await extractImageText(doc.rawText || '', doc.mimeType);
        } else {
          extracted = { text: doc.rawText || '', pageCount: 1 };
        }

        // Update the document with extracted text
        await prisma.document.update({
          where: { id: doc.id },
          data: {
            rawText: extracted.text,
            processed: true,
          },
        });

        return {
          success: true,
          data: {
            text: extracted.text,
            pageCount: extracted.pageCount,
            mimeType: doc.mimeType,
          },
          durationMs: Date.now() - start,
        };
      }

      // Case 2: Process raw content
      const { content, mimeType } = input as { content: string; mimeType: string };
      let extracted: { text: string; pageCount: number };

      if (mimeType === 'application/pdf') {
        extracted = extractPdfText(content);
      } else if (mimeType.startsWith('image/')) {
        extracted = await extractImageText(content, mimeType);
      } else {
        // Plain text, HTML, etc.
        extracted = { text: content, pageCount: 1 };
      }

      return {
        success: true,
        data: {
          text: extracted.text,
          pageCount: extracted.pageCount,
          mimeType,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `read_document failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

// ─── Tool: extract_invoice_data ──────────────────────────────────────────────

export const extractInvoiceData: ToolDefinition = {
  name: 'extract_invoice_data',
  description:
    'Uses AI to extract structured invoice/bill/receipt data from document text. Returns provider, amounts, dates, and confidence scores.',
  inputSchema: extractInvoiceDataInputSchema,
  outputSchema: extractInvoiceDataOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof extractInvoiceDataInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const ai = createAIProvider();

      const systemPrompt = `You are a document data extraction AI for LifePilot. Extract structured data from the following ${input.documentType} text.

Return a JSON object with these exact fields:
- provider: string (company/service name)
- invoiceNumber: string (invoice/receipt number, or "" if not found)
- amount: number (total amount due)
- currency: string (3-letter currency code, default "USD")
- issueDate: string (ISO date YYYY-MM-DD, or "" if not found)
- dueDate: string (ISO date YYYY-MM-DD, or "" if not found)
- status: string (one of: "pending", "paid", "overdue", "disputed")
- category: string (one of: "utilities", "insurance", "telecom", "subscription", "housing", "healthcare", "transport", "government", "education", "other")
- confidence: number (0.0-1.0 confidence in extraction accuracy)
- flags: string[] (any warnings like "amount_unusually_high", "date_unclear", "provider_ambiguous", "partial_extraction")

Be precise. If a field cannot be determined, use sensible defaults and reduce confidence.`;

      const response = await ai.structuredChat(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Extract data from this ${input.documentType}:\n\n${input.text}` },
        ],
        extractInvoiceDataOutputSchema,
      );

      return {
        success: true,
        data: response.data,
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `extract_invoice_data failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};
