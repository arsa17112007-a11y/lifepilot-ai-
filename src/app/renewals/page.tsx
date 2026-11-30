'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, RefreshCw, Sparkles, TrendingDown } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate, getStatusColor } from '@/lib/utils';

interface AlternativePlan {
  id: string;
  provider: string;
  planName: string;
  price: number;
  currency: string;
  features: string;
  savings: number;
  recommended: boolean;
  source: string;
}

interface Subscription {
  id: string;
  provider: string;
  planName: string;
  currentPrice: number;
  previousPrice: number | null;
  currency: string;
  renewalDate: string | null;
  billingCycle: string;
  status: string;
  category: string;
  notes: string;
  alternatives: AlternativePlan[];
}

export default function RenewalsPage() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const loadSubs = async () => {
    const res = await fetch('/api/subscriptions');
    if (res.ok) {
      const data = await res.json();
      setSubscriptions(data.subscriptions || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSubs();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const analyzeRenewal = async (sub: Subscription) => {
    setAnalyzingId(sub.id);
    setBanner(null);
    try {
      const res = await fetch('/api/agent/run?sync=true', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'renewal_analysis',
          title: `Analyze Renewal: ${sub.provider} (${sub.planName})`,
          description: `Compare ${sub.provider} ${sub.planName} ($${sub.currentPrice}/${sub.billingCycle}) against alternatives and prepare switch approval`,
          input: {
            subscriptionId: sub.id,
            provider: sub.provider,
            billingCycle: sub.billingCycle,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Renewal analysis failed');
      setBanner(
        `Agent completed analysis for ${sub.provider}: ${data.summary} — Review in Approval Center.`
      );
      await loadSubs();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Error analyzing renewal');
    } finally {
      setAnalyzingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Renewal Intelligence</h1>
          <p className="text-sm text-slate-500 mt-1">
            Flagship Workflow: Detect price increases, compare sandbox alternatives, calculate savings, and gate switches on human approval
          </p>
        </div>
        <Link href="/approvals">
          <Button variant="outline" size="sm">
            Open Approval Center <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </div>

      {banner && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 flex items-center justify-between gap-4">
          <span>{banner}</span>
          <Link href="/approvals">
            <Button size="sm">Approve / Reject</Button>
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {subscriptions.map((sub) => {
          const priceIncrease =
            sub.previousPrice !== null && sub.currentPrice > sub.previousPrice
              ? sub.currentPrice - sub.previousPrice
              : 0;

          return (
            <Card key={sub.id} className="flex flex-col">
              <CardHeader className="flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 text-blue-600" />
                    {sub.provider}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {sub.planName} · {sub.category}
                  </CardDescription>
                </div>
                <Badge className={getStatusColor(sub.status)}>{sub.status}</Badge>
              </CardHeader>

              <CardContent className="space-y-4 flex-1">
                <div className="flex items-baseline justify-between rounded-lg bg-slate-50 p-3 border border-slate-100">
                  <div>
                    <div className="text-xs text-slate-500">Current Price</div>
                    <div className="text-xl font-bold text-slate-900">
                      {formatCurrency(sub.currentPrice, sub.currency)}
                      <span className="text-xs font-normal text-slate-500">/{sub.billingCycle}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Renewal Date</div>
                    <div className="text-sm font-medium text-slate-800">
                      {formatDate(sub.renewalDate)}
                    </div>
                  </div>
                </div>

                {priceIncrease > 0 && (
                  <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                    Price increased by {formatCurrency(priceIncrease, sub.currency)} from previous{' '}
                    {formatCurrency(sub.previousPrice!, sub.currency)}
                  </div>
                )}

                {sub.alternatives.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                      <TrendingDown className="h-3.5 w-3.5 text-emerald-600" />
                      Sandbox Alternatives Compared
                    </div>
                    {sub.alternatives.map((alt) => (
                      <div
                        key={alt.id}
                        className={`rounded-lg border p-2.5 text-xs flex items-center justify-between ${
                          alt.recommended
                            ? 'border-emerald-300 bg-emerald-50/50'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                            {alt.provider} — {alt.planName}
                            {alt.recommended && (
                              <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                                <CheckCircle2 className="h-3 w-3 mr-1" /> Recommended
                              </Badge>
                            )}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            Saves {formatCurrency(alt.savings, alt.currency)}/{sub.billingCycle} · Source: {alt.source}
                          </div>
                        </div>
                        <div className="font-bold text-slate-900">
                          {formatCurrency(alt.price, alt.currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <Button
                  onClick={() => analyzeRenewal(sub)}
                  disabled={analyzingId === sub.id}
                  className="w-full"
                >
                  <Sparkles className="h-4 w-4" />
                  {analyzingId === sub.id ? 'Running Agent Analysis...' : 'Analyze Renewal with AI Agent'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
