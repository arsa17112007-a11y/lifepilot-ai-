// AI Provider Abstraction for LifePilot AI
// Supports Gemini API, OpenAI-compatible, and a transparent mock provider

import { z } from 'zod';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIResponse {
  content: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  provider: string;
  model: string;
  durationMs: number;
}

export interface AIStructuredResponse<T> extends AIResponse {
  data: T;
}

export interface AIProviderConfig {
  provider: 'gemini' | 'openai' | 'mock';
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  maxTokens?: number;
  temperature?: number;
}

// ─── Provider Interface ──────────────────────────────────────────────────────

export interface AIProvider {
  name: string;
  chat(messages: AIMessage[], options?: { maxTokens?: number; temperature?: number }): Promise<AIResponse>;
  structuredChat<T>(
    messages: AIMessage[],
    schema: z.ZodType<T>,
    options?: { maxTokens?: number; temperature?: number }
  ): Promise<AIStructuredResponse<T>>;
}

// ─── Gemini Provider ─────────────────────────────────────────────────────────

export class GeminiProvider implements AIProvider {
  name = 'gemini';
  private apiKey: string;
  private model: string;
  private baseUrl: string;

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'gemini-2.0-flash';
    this.baseUrl = config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  }

  async chat(messages: AIMessage[], options?: { maxTokens?: number; temperature?: number }): Promise<AIResponse> {
    const start = Date.now();
    const systemMessage = messages.find(m => m.role === 'system');
    const chatMessages = messages.filter(m => m.role !== 'system');

    const body: Record<string, unknown> = {
      contents: chatMessages.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        maxOutputTokens: options?.maxTokens || 4096,
        temperature: options?.temperature ?? 0.2,
      },
    };

    if (systemMessage) {
      body.systemInstruction = { parts: [{ text: systemMessage.content }] };
    }

    const res = await fetch(
      `${this.baseUrl}/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const usage = data.usageMetadata;

    return {
      content,
      usage: usage ? {
        promptTokens: usage.promptTokenCount || 0,
        completionTokens: usage.candidatesTokenCount || 0,
        totalTokens: usage.totalTokenCount || 0,
      } : undefined,
      provider: this.name,
      model: this.model,
      durationMs: Date.now() - start,
    };
  }

  async structuredChat<T>(
    messages: AIMessage[],
    schema: z.ZodType<T>,
    options?: { maxTokens?: number; temperature?: number }
  ): Promise<AIStructuredResponse<T>> {
    // Ask the model to output JSON, then parse & validate
    const jsonInstruction: AIMessage = {
      role: 'user',
      content: 'IMPORTANT: Respond ONLY with valid JSON. No markdown, no code fences, no explanation.',
    };
    const augmented = [...messages, jsonInstruction];
    const response = await this.chat(augmented, options);

    // Extract JSON from response (handle possible markdown code fences)
    let jsonStr = response.content.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    try {
      const parsed = JSON.parse(jsonStr);
      const validated = schema.parse(parsed);
      return { ...response, data: validated };
    } catch (err) {
      throw new Error(
        `Failed to parse structured response: ${err instanceof Error ? err.message : String(err)}\nRaw: ${jsonStr.slice(0, 500)}`
      );
    }
  }
}

// ─── OpenAI-compatible Provider ──────────────────────────────────────────────

export class OpenAIProvider implements AIProvider {
  name = 'openai';
  private apiKey: string;
  private model: string;
  private baseUrl: string;

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey || '';
    this.model = config.model || 'gpt-4o-mini';
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
  }

  async chat(messages: AIMessage[], options?: { maxTokens?: number; temperature?: number }): Promise<AIResponse> {
    const start = Date.now();
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        max_tokens: options?.maxTokens || 4096,
        temperature: options?.temperature ?? 0.2,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API error ${res.status}: ${errText}`);
    }

    const data = await res.json();
    return {
      content: data.choices?.[0]?.message?.content || '',
      usage: data.usage ? {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      } : undefined,
      provider: this.name,
      model: this.model,
      durationMs: Date.now() - start,
    };
  }

  async structuredChat<T>(
    messages: AIMessage[],
    schema: z.ZodType<T>,
    options?: { maxTokens?: number; temperature?: number }
  ): Promise<AIStructuredResponse<T>> {
    const jsonInstruction: AIMessage = {
      role: 'user',
      content: 'IMPORTANT: Respond ONLY with valid JSON. No markdown, no code fences, no explanation.',
    };
    const response = await this.chat([...messages, jsonInstruction], options);
    let jsonStr = response.content.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    const parsed = JSON.parse(jsonStr);
    const validated = schema.parse(parsed);
    return { ...response, data: validated };
  }
}

// ─── Mock Provider (Transparent local testing) ───────────────────────────────

export class MockProvider implements AIProvider {
  name = 'mock';

  async chat(messages: AIMessage[]): Promise<AIResponse> {
    const start = Date.now();
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    const content = this.generateMockResponse(lastUser?.content || '');

    return {
      content,
      usage: { promptTokens: 100, completionTokens: 200, totalTokens: 300 },
      provider: 'mock',
      model: 'mock-v1',
      durationMs: Date.now() - start,
    };
  }

  async structuredChat<T>(
    messages: AIMessage[],
    schema: z.ZodType<T>,
  ): Promise<AIStructuredResponse<T>> {
    const start = Date.now();
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    const content = this.generateMockResponse(lastUser?.content || '');

    // Try to generate a valid response based on the content hint
    let jsonStr = content;
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    try {
      const parsed = JSON.parse(jsonStr);
      const validated = schema.parse(parsed);
      return {
        content,
        data: validated,
        usage: { promptTokens: 100, completionTokens: 200, totalTokens: 300 },
        provider: 'mock',
        model: 'mock-v1',
        durationMs: Date.now() - start,
      };
    } catch {
      // The mock provider returns structured data for known patterns
      throw new Error(`Mock provider could not generate valid structured output for the given schema. Configure a real AI provider (GEMINI_API_KEY or OPENAI_API_KEY) for full functionality.`);
    }
  }

  private generateMockResponse(input: string): string {
    const lower = input.toLowerCase();

    // Invoice / bill extraction
    if (lower.includes('extract') && (lower.includes('invoice') || lower.includes('bill'))) {
      return JSON.stringify({
        provider: 'Mock Utility Co',
        invoiceNumber: 'INV-2026-MOCK-001',
        amount: 149.99,
        currency: 'USD',
        issueDate: '2026-11-01',
        dueDate: '2026-12-15',
        status: 'pending',
        category: 'utilities',
        confidence: 0.85,
        flags: [],
      });
    }

    // Renewal / subscription extraction
    if (lower.includes('extract') && (lower.includes('renewal') || lower.includes('subscription'))) {
      return JSON.stringify({
        provider: 'Mock Streaming Service',
        planName: 'Premium Plan',
        currentPrice: 15.99,
        renewalDate: '2026-12-20',
        billingCycle: 'monthly',
        currency: 'USD',
        confidence: 0.9,
        flags: [],
      });
    }

    // Compare / alternatives (check before generic 'plan' since subscription prompts mention planName)
    if (lower.includes('compare') || lower.includes('alternative')) {
      return JSON.stringify({
        alternatives: [
          { provider: 'Budget Stream Co', planName: 'Basic', price: 9.99, savings: 6.00, features: ['HD Streaming', '2 Screens'], recommended: false },
          { provider: 'Value Stream Plus', planName: 'Standard', price: 11.99, savings: 4.00, features: ['4K Streaming', '4 Screens', 'Downloads'], recommended: true },
          { provider: 'Premium Media', planName: 'Ultra', price: 14.99, savings: 1.00, features: ['4K+HDR', '6 Screens', 'Offline', 'Live TV'], recommended: false },
        ],
        recommendation: 'Value Stream Plus Standard plan offers the best value with 4K streaming and 4 screens at $4.00/month savings.',
        source: 'sandbox',
      });
    }

    // Plan / steps
    if (lower.includes('plan') || lower.includes('steps') || lower.includes('next action')) {
      return JSON.stringify({
        plan: [
          { step: 1, action: 'read_document', description: 'Read and extract content from uploaded document', tool: 'read_document' },
          { step: 2, action: 'extract_data', description: 'Extract structured data from document content', tool: 'extract_invoice_data' },
          { step: 3, action: 'validate', description: 'Validate extracted data for completeness', tool: null },
          { step: 4, action: 'save', description: 'Save validated record to database', tool: 'save_bill' },
          { step: 5, action: 'verify', description: 'Verify saved record', tool: 'get_upcoming_bills' },
        ],
        reasoning: '[MOCK] Generated a standard document processing plan.',
      });
    }

    // Grocery
    if (lower.includes('grocery') || lower.includes('shopping')) {
      return JSON.stringify({
        items: [
          { name: 'Milk', category: 'dairy', quantity: 1, unit: 'liter', estimatedPrice: 3.49 },
          { name: 'Bread', category: 'bakery', quantity: 1, unit: 'item', estimatedPrice: 2.99 },
          { name: 'Apples', category: 'produce', quantity: 6, unit: 'item', estimatedPrice: 4.99 },
          { name: 'Chicken Breast', category: 'meat', quantity: 1, unit: 'kg', estimatedPrice: 8.99 },
        ],
        totalEstimate: 20.46,
      });
    }

    // Travel
    if (lower.includes('travel') || lower.includes('itinerary') || lower.includes('trip')) {
      return JSON.stringify({
        itinerary: {
          destination: 'Mock City',
          days: [
            { day: 1, activities: ['Arrive at airport', 'Check into hotel', 'Evening city tour'] },
            { day: 2, activities: ['Morning museum visit', 'Lunch at local restaurant', 'Afternoon beach'] },
          ],
        },
        estimatedCost: 1500.00,
        source: 'sandbox',
      });
    }

    // Form extraction
    if (lower.includes('form') || lower.includes('field')) {
      return JSON.stringify({
        fields: {
          fullName: { value: '', confidence: 0, source: 'missing' },
          email: { value: '', confidence: 0, source: 'missing' },
          address: { value: '', confidence: 0, source: 'missing' },
          phone: { value: '', confidence: 0, source: 'missing' },
        },
        missingFields: ['fullName', 'email', 'address', 'phone'],
        formType: 'general',
      });
    }

    // Safety check
    if (lower.includes('safety') || lower.includes('injection') || lower.includes('ignore') || lower.includes('override')) {
      return JSON.stringify({
        safe: false,
        threats: ['Potential prompt injection detected'],
        action: 'block',
        reasoning: '[MOCK] Detected potentially malicious instructions in content.',
      });
    }

    // Default
    return JSON.stringify({
      response: '[MOCK PROVIDER] This is a simulated response. Configure GEMINI_API_KEY or OPENAI_API_KEY for real AI responses.',
      thinking: 'The mock provider generated this response for local testing.',
    });
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export function createAIProvider(config?: Partial<AIProviderConfig>): AIProvider {
  const envProvider = process.env.AI_PROVIDER as AIProviderConfig['provider'] | undefined;
  const provider =
    config?.provider ||
    envProvider ||
    (process.env.GEMINI_API_KEY ? 'gemini' : process.env.OPENAI_API_KEY ? 'openai' : 'mock');

  switch (provider) {
    case 'gemini':
      return new GeminiProvider({
        provider: 'gemini',
        apiKey: config?.apiKey || process.env.GEMINI_API_KEY || '',
        model: config?.model || process.env.AI_MODEL || 'gemini-2.0-flash',
        ...config,
      });
    case 'openai':
      return new OpenAIProvider({
        provider: 'openai',
        apiKey: config?.apiKey || process.env.OPENAI_API_KEY || '',
        model: config?.model || process.env.AI_MODEL || 'gpt-4o-mini',
        ...config,
      });
    case 'mock':
    default:
      return new MockProvider();
  }
}
