'use client';

import React, { useEffect, useState } from 'react';
import { CheckSquare, ShoppingCart, Square } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, getStatusColor } from '@/lib/utils';

interface GroceryItem {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  estimatedPrice: number | null;
  checked: boolean;
}

interface GroceryList {
  id: string;
  name: string;
  status: string;
  totalEstimate: number;
  currency: string;
  items: GroceryItem[];
}

export default function GroceryPage() {
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [name, setName] = useState('Weekly Groceries');
  const [itemsText, setItemsText] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await fetch('/api/grocery');
    if (res.ok) {
      const data = await res.json();
      setLists(data.lists || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemsText.trim()) return;
    setLoading(true);
    try {
      await fetch('/api/grocery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, items: itemsText }),
      });
      setItemsText('');
      await load();
    } finally {
      setLoading(false);
    }
  };

  const toggleItem = async (listId: string, item: GroceryItem) => {
    await fetch(`/api/grocery/${listId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, checked: !item.checked }),
    });
    await load();
  };

  const prepareCart = async (list: GroceryList) => {
    await fetch('/api/agent/run?sync=true', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'general',
        title: `Prepare Sandbox Grocery Cart: ${list.name}`,
        description: `Stage grocery cart for approval`,
        input: { listId: list.id },
      }),
    });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Smart Grocery Manager</h1>
        <p className="text-sm text-slate-500 mt-1">
          Create categorized, deduplicated grocery lists from natural language with sandbox cost estimates
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-blue-600" />
              New Grocery List
            </CardTitle>
            <CardDescription>Type items naturally (e.g., &quot;2 liter Milk, Bread, 6 Apples, Chicken&quot;)</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-3">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="List name" />
              <Textarea
                value={itemsText}
                onChange={(e) => setItemsText(e.target.value)}
                placeholder="2 liter Milk, Sourdough Bread, 6 Apples, Chicken Breast, Coffee..."
                rows={4}
              />
              <Button type="submit" disabled={loading} className="w-full">
                {loading ? 'Creating List...' : 'Create Smart List'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-2 space-y-4">
          {lists.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-slate-500">
                No grocery lists yet.
              </CardContent>
            </Card>
          ) : (
            lists.map((list) => (
              <Card key={list.id}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle>{list.name}</CardTitle>
                    <CardDescription>
                      {list.items.length} items · Est. {formatCurrency(list.totalEstimate, list.currency)}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={getStatusColor(list.status)}>{list.status}</Badge>
                    <Button size="sm" variant="outline" onClick={() => prepareCart(list)}>
                      Prepare Sandbox Cart
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {list.items.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => toggleItem(list.id, item)}
                      className="w-full flex items-center justify-between rounded-lg border border-slate-100 p-2.5 text-sm hover:bg-slate-50 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        {item.checked ? (
                          <CheckSquare className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                        <span className={item.checked ? 'line-through text-slate-400' : 'font-medium text-slate-900'}>
                          {item.quantity} {item.unit} {item.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="capitalize text-[11px]">
                          {item.category}
                        </Badge>
                        {item.estimatedPrice !== null && (
                          <span className="text-slate-600 font-medium">
                            {formatCurrency(item.estimatedPrice * item.quantity, list.currency)}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
