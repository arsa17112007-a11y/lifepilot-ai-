'use client';

import React, { useEffect, useState } from 'react';
import { Check, ShieldCheck, X, Ban } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDateTime, getStatusColor } from '@/lib/utils';

interface ApprovalRequest {
  id: string;
  taskId: string;
  actionType: string;
  actionSummary: string;
  provider: string;
  amount: number | null;
  currency: string;
  expectedOutcome: string;
  risks: string;
  reasoning: string;
  parameters: string;
  status: string;
  decision: string;
  expiresAt: string;
  createdAt: string;
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    const res = await fetch('/api/approvals');
    if (res.ok) {
      const data = await res.json();
      setApprovals(data.approvals || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const decide = async (id: string, action: 'approve' | 'reject' | 'cancel') => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/approvals/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to process decision');
      setFeedback(
        action === 'approve'
          ? `Approved & verified sandbox execution: ${data.execution?.summary || 'Completed'}`
          : `Action ${action}ed. Agent will not execute or auto-retry.`
      );
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusyId(null);
    }
  };

  const pending = approvals.filter((a) => a.status === 'pending');
  const history = approvals.filter((a) => a.status !== 'pending');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Human Approval Center</h1>
        <p className="text-sm text-slate-500 mt-1">
          Mandatory backend-enforced approval gate for payments, switches, bookings, and external actions
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          {feedback}
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
          Pending Approvals ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-slate-500">
              No pending approval requests.
            </CardContent>
          </Card>
        ) : (
          pending.map((a) => (
            <Card key={a.id} className="border-amber-300 bg-amber-50/20">
              <CardHeader className="flex flex-row items-start justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-amber-600" />
                    {a.actionSummary}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Provider: <strong>{a.provider || 'N/A'}</strong> · Action ID:{' '}
                    <span className="font-mono text-xs">{a.id}</span>
                  </CardDescription>
                </div>
                <Badge className={getStatusColor(a.status)}>{a.actionType}</Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg bg-white p-3 border border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">Expected Outcome</div>
                    <div className="text-slate-800">{a.expectedOutcome}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Risks & Safeguards</div>
                    <div className="text-slate-800">{a.risks}</div>
                  </div>
                  {a.amount !== null && (
                    <div>
                      <div className="text-xs text-slate-500">Amount</div>
                      <div className="font-bold text-slate-900">
                        {formatCurrency(a.amount, a.currency)}
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-xs text-slate-500">Expires At</div>
                    <div className="text-slate-700">{formatDateTime(a.expiresAt)}</div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-500 mb-1">Exact Action Parameters</div>
                  <pre className="rounded bg-slate-950 p-2.5 text-xs text-cyan-300 overflow-x-auto">
                    {a.parameters}
                  </pre>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="success"
                    disabled={busyId === a.id}
                    onClick={() => decide(a.id, 'approve')}
                  >
                    <Check className="h-4 w-4" />
                    APPROVE
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busyId === a.id}
                    onClick={() => decide(a.id, 'reject')}
                  >
                    <X className="h-4 w-4" />
                    REJECT
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busyId === a.id}
                    onClick={() => decide(a.id, 'cancel')}
                  >
                    <Ban className="h-4 w-4" />
                    CANCEL
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {history.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Decision History ({history.length})
          </h2>
          {history.map((a) => (
            <Card key={a.id}>
              <CardContent className="py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-900">{a.actionSummary}</div>
                  <div className="text-xs text-slate-500">
                    {a.provider} · {a.decision || a.status} · {formatDateTime(a.createdAt)}
                  </div>
                </div>
                <Badge className={getStatusColor(a.status)}>{a.status}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
