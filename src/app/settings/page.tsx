'use client';

import React, { useEffect, useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export default function SettingsPage() {
  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('gemini-2.0-flash');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.provider) setProvider(d.provider);
        if (d.model) setModel(d.model);
      });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, model, geminiApiKey, openaiApiKey }),
    });
    if (res.ok) {
      setSavedMsg('Settings updated for active session.');
      setGeminiApiKey('');
      setOpenaiApiKey('');
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-500 mt-1">
          Configure AI provider, model, and execution guardrails
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-600" />
            AI Provider Configuration
          </CardTitle>
          <CardDescription>
            Supports Gemini API, OpenAI-compatible APIs, or the transparent local Mock Provider
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="text-xs font-medium text-slate-600">AI Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="mt-1 w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="mock">Mock Provider (Local Testing — No API Key Required)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI Compatible API</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600">Model Name</label>
              <Input value={model} onChange={(e) => setModel(e.target.value)} className="mt-1" />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600">Gemini API Key (Optional)</label>
              <Input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder="AIza..."
                className="mt-1"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600">OpenAI API Key (Optional)</label>
              <Input
                type="password"
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder="sk-..."
                className="mt-1"
              />
            </div>

            <div className="flex items-center justify-between rounded bg-slate-50 p-3 text-xs text-slate-600">
              <span>Max Steps: 20 · Timeout: 5m · Sandbox Mode: Enabled</span>
              <Badge variant="outline">Enforced</Badge>
            </div>

            {savedMsg && (
              <div className="rounded bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-emerald-800">
                {savedMsg}
              </div>
            )}

            <Button type="submit">
              <Save className="h-4 w-4" />
              Save Configuration
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
