import { NextRequest, NextResponse } from 'next/server';

export async function GET() {
  const provider =
    process.env.AI_PROVIDER ||
    (process.env.GEMINI_API_KEY ? 'gemini' : process.env.OPENAI_API_KEY ? 'openai' : 'mock');

  return NextResponse.json({
    provider,
    model: process.env.AI_MODEL || (provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.0-flash'),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY),
    sandboxMode: true,
    maxSteps: 20,
    timeoutMs: 300000,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    // Runtime config overrides for the active server process
    if (body.provider) process.env.AI_PROVIDER = String(body.provider);
    if (body.model) process.env.AI_MODEL = String(body.model);
    if (body.geminiApiKey) process.env.GEMINI_API_KEY = String(body.geminiApiKey);
    if (body.openaiApiKey) process.env.OPENAI_API_KEY = String(body.openaiApiKey);

    return NextResponse.json({
      saved: true,
      provider: process.env.AI_PROVIDER || 'mock',
      model: process.env.AI_MODEL || 'gemini-2.0-flash',
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update settings' },
      { status: 500 }
    );
  }
}
