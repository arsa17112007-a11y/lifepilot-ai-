// LifePilot AI — Grocery Tools
// Tools for creating categorized grocery lists and preparing sandbox shopping carts

import { z } from 'zod';
import prisma from '../db';
import { createAIProvider } from '../ai/provider';
import type { ToolDefinition, ToolResult } from '../agent/types';

const createGroceryListInputSchema = z.object({
  userId: z.string().min(1),
  name: z.string().default('Shopping List'),
  items: z.union([z.string().min(1), z.array(z.string().min(1))]),
});

const parsedGrocerySchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      category: z.string().default('other'),
      quantity: z.number().default(1),
      unit: z.string().default('item'),
      estimatedPrice: z.number().default(3.99),
    })
  ),
  totalEstimate: z.number().optional(),
});

const createGroceryListOutputSchema = z.object({
  listId: z.string(),
  items: z.array(z.any()),
  totalEstimate: z.number(),
  duplicatesRemoved: z.number(),
});

const prepareGroceryCartInputSchema = z.object({
  listId: z.string().min(1),
});

const prepareGroceryCartOutputSchema = z.object({
  listId: z.string(),
  itemCount: z.number(),
  totalEstimate: z.number(),
  status: z.string(),
  sandbox: z.literal(true),
  requiresApproval: z.literal(true),
});

function categorizeFallback(itemName: string): { category: string; estimatedPrice: number } {
  const lower = itemName.toLowerCase();
  if (/milk|cheese|yogurt|butter|egg/.test(lower)) return { category: 'dairy', estimatedPrice: 3.99 };
  if (/bread|bagel|croissant|roll|bun/.test(lower)) return { category: 'bakery', estimatedPrice: 3.49 };
  if (/apple|banana|tomato|lettuce|onion|potato|carrot|spinach|fruit|veg/.test(lower))
    return { category: 'produce', estimatedPrice: 2.99 };
  if (/chicken|beef|pork|fish|salmon|meat|turkey/.test(lower))
    return { category: 'meat', estimatedPrice: 8.99 };
  if (/water|juice|soda|coffee|tea/.test(lower)) return { category: 'beverages', estimatedPrice: 4.49 };
  if (/chip|cookie|cracker|snack/.test(lower)) return { category: 'snacks', estimatedPrice: 3.79 };
  if (/soap|detergent|paper|towel|cleaner/.test(lower))
    return { category: 'household', estimatedPrice: 6.49 };
  return { category: 'other', estimatedPrice: 4.29 };
}

export const createGroceryList: ToolDefinition = {
  name: 'create_grocery_list',
  description:
    'Parses natural-language grocery items, categorizes them, deduplicates items, estimates prices, and saves a GroceryList in the database.',
  inputSchema: createGroceryListInputSchema,
  outputSchema: createGroceryListOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof createGroceryListInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const rawText = Array.isArray(input.items) ? input.items.join(', ') : input.items;
      const ai = createAIProvider();

      let parsedItems: z.infer<typeof parsedGrocerySchema>['items'] = [];
      try {
        const res = await ai.structuredChat(
          [
            {
              role: 'system',
              content:
                'You are a smart grocery assistant. Parse the requested items into structured grocery items with category (produce, dairy, meat, bakery, frozen, beverages, snacks, household, other), quantity, unit, and estimatedPrice in USD.',
            },
            {
              role: 'user',
              content: `Create a grocery list from: "${rawText}". Return JSON: { items: [{ name, category, quantity, unit, estimatedPrice }], totalEstimate }`,
            },
          ],
          parsedGrocerySchema
        );
        parsedItems = res.data.items;
      } catch {
        // Deterministic fallback parser
        const split = rawText
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        parsedItems = split.map((item) => {
          const match = item.match(/^(\d+(?:\.\d+)?)\s*(kg|lb|liter|oz|pack|x)?\s+(.+)$/i);
          const name = match ? match[3].trim() : item;
          const quantity = match ? parseFloat(match[1]) : 1;
          const unit = match?.[2] || 'item';
          const { category, estimatedPrice } = categorizeFallback(name);
          return { name, category, quantity, unit, estimatedPrice };
        });
      }

      // Deduplicate by normalized item name
      const dedupedMap = new Map<string, (typeof parsedItems)[number]>();
      let duplicatesRemoved = 0;
      for (const item of parsedItems) {
        const key = item.name.trim().toLowerCase();
        if (dedupedMap.has(key)) {
          const existing = dedupedMap.get(key)!;
          existing.quantity += item.quantity;
          duplicatesRemoved += 1;
        } else {
          dedupedMap.set(key, { ...item });
        }
      }

      const finalItems = Array.from(dedupedMap.values());
      const totalEstimate =
        Math.round(
          finalItems.reduce((sum, i) => sum + (i.estimatedPrice || 0) * (i.quantity || 1), 0) * 100
        ) / 100;

      const list = await prisma.groceryList.create({
        data: {
          userId: input.userId,
          name: input.name,
          status: 'active',
          totalEstimate,
          currency: 'USD',
          items: {
            create: finalItems.map((item) => ({
              name: item.name,
              category: item.category || 'other',
              quantity: item.quantity || 1,
              unit: item.unit || 'item',
              estimatedPrice: item.estimatedPrice ?? null,
              checked: false,
            })),
          },
        },
        include: { items: true },
      });

      return {
        success: true,
        data: {
          listId: list.id,
          items: list.items,
          totalEstimate: list.totalEstimate,
          duplicatesRemoved,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `create_grocery_list failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};

export const prepareGroceryCart: ToolDefinition = {
  name: 'prepare_grocery_cart',
  description:
    'Prepares a sandbox grocery cart from an existing GroceryList. Checkout/ordering requires human approval.',
  inputSchema: prepareGroceryCartInputSchema,
  outputSchema: prepareGroceryCartOutputSchema,
  permission: 'write',
  requiresApproval: false,

  handler: async (input: z.infer<typeof prepareGroceryCartInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    try {
      const list = await prisma.groceryList.findUnique({
        where: { id: input.listId },
        include: { items: true },
      });

      if (!list) {
        return {
          success: false,
          data: null,
          error: `Grocery list not found: ${input.listId}`,
          durationMs: Date.now() - start,
        };
      }

      const uncheckedItems = list.items.filter((i) => !i.checked);
      const totalEstimate =
        Math.round(
          uncheckedItems.reduce((sum, i) => sum + (i.estimatedPrice || 0) * (i.quantity || 1), 0) *
            100
        ) / 100;

      await prisma.groceryList.update({
        where: { id: list.id },
        data: { totalEstimate },
      });

      return {
        success: true,
        data: {
          listId: list.id,
          itemCount: uncheckedItems.length,
          totalEstimate,
          status: 'cart_prepared_sandbox',
          sandbox: true as const,
          requiresApproval: true as const,
        },
        durationMs: Date.now() - start,
      };
    } catch (err) {
      return {
        success: false,
        data: null,
        error: `prepare_grocery_cart failed: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - start,
      };
    }
  },
};


// ─── Tool: search_grocery_catalog ────────────────────────────────────────────

const MOCK_GROCERY_CATALOG = [
  { sku: 'CAT-DAIRY-01', name: 'Whole Milk (1L)', category: 'dairy', price: 3.49, unit: 'liter', inStock: true },
  { sku: 'CAT-DAIRY-02', name: 'Free-Range Eggs (12ct)', category: 'dairy', price: 4.99, unit: 'carton', inStock: true },
  { sku: 'CAT-DAIRY-03', name: 'Cheddar Cheese Block', category: 'dairy', price: 4.49, unit: 'pack', inStock: true },
  { sku: 'CAT-BAKERY-01', name: 'Sourdough Bread Loaf', category: 'bakery', price: 3.99, unit: 'loaf', inStock: true },
  { sku: 'CAT-BAKERY-02', name: 'Whole Wheat Bread', category: 'bakery', price: 2.99, unit: 'loaf', inStock: true },
  { sku: 'CAT-PRODUCE-01', name: 'Honeycrisp Apples (6ct)', category: 'produce', price: 4.99, unit: 'bag', inStock: true },
  { sku: 'CAT-PRODUCE-02', name: 'Organic Bananas', category: 'produce', price: 1.99, unit: 'bunch', inStock: true },
  { sku: 'CAT-PRODUCE-03', name: 'Baby Spinach', category: 'produce', price: 3.29, unit: 'bag', inStock: true },
  { sku: 'CAT-MEAT-01', name: 'Chicken Breast (1kg)', category: 'meat', price: 8.99, unit: 'kg', inStock: true },
  { sku: 'CAT-BEV-01', name: 'Arabica Ground Coffee', category: 'beverages', price: 7.99, unit: 'bag', inStock: true },
  { sku: 'CAT-BEV-02', name: 'Orange Juice (1L)', category: 'beverages', price: 3.99, unit: 'bottle', inStock: true },
  { sku: 'CAT-HOUSE-01', name: 'Dish Soap', category: 'household', price: 3.49, unit: 'bottle', inStock: true },
];

const searchGroceryCatalogInputSchema = z.object({
  query: z.string().default(''),
  category: z.string().optional(),
  limit: z.number().int().min(1).max(20).default(10),
});

const searchGroceryCatalogOutputSchema = z.object({
  results: z.array(
    z.object({
      sku: z.string(),
      name: z.string(),
      category: z.string(),
      price: z.number(),
      unit: z.string(),
      inStock: z.boolean(),
    })
  ),
  totalMatches: z.number(),
  source: z.literal('sandbox_catalog'),
});

export const searchGroceryCatalog: ToolDefinition = {
  name: 'search_grocery_catalog',
  description: 'Searches the sandbox grocery catalog by item keywords or category to look up prices and availability.',
  inputSchema: searchGroceryCatalogInputSchema,
  outputSchema: searchGroceryCatalogOutputSchema,
  permission: 'read',
  requiresApproval: false,

  handler: async (input: z.infer<typeof searchGroceryCatalogInputSchema>): Promise<ToolResult> => {
    const start = Date.now();
    const tokens = input.query
      .toLowerCase()
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

    let matches = MOCK_GROCERY_CATALOG.filter((item) => {
      if (input.category && item.category !== input.category.toLowerCase()) {
        return false;
      }
      if (tokens.length === 0) return true;
      const hay = `${item.name} ${item.category}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });

    if (matches.length === 0) {
      matches = MOCK_GROCERY_CATALOG.slice(0, Math.min(4, input.limit));
    }

    return {
      success: true,
      data: {
        results: matches.slice(0, input.limit),
        totalMatches: matches.length,
        source: 'sandbox_catalog' as const,
      },
      durationMs: Date.now() - start,
    };
  },
};
