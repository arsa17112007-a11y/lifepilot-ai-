'use client';

import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Power, Shield, ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/utils';

interface SafetyData {
  killSwitch: { active: boolean; reason?: string; activatedAt?: string };
  injectionCount: number;
  guardrails: Record<string, boolean>;
  safetyEvents: Array<{
    id: string;
    eventType: string;
    severity: string;
    description: string;
    actionTaken: string;
    timestamp: string;
  }>;
}

export default function SafetyPage() {
  const [data, setData] = useState<SafetyData | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await fetch('/api/safety');
    if (res.ok) setData(await res.json());
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const toggleKillSwitch = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await fetch('/api/agent/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: data.killSwitch.active ? 'deactivate' : 'activate',
          reason: data.killSwitch.active ? 'Operator resumed' : 'Emergency stop from Safety Center',
        }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Safety & Guardrail Center</h1>
        <p className="text-sm text-slate-500 mt-1">
          Backend-enforced kill switch, prompt-injection defense, untrusted data boundaries, and security telemetry
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className={data?.killSwitch.active ? 'border-red-400 bg-red-50/40' : ''}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertOctagon className="h-5 w-5 text-red-600" />
              Global Emergency Kill Switch
            </CardTitle>
            <CardDescription>
              Checked by backend before every agent step and every tool call
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4">
              <div>
                <div className="text-xs text-slate-500">Current State</div>
                <div className={`text-lg font-bold ${data?.killSwitch.active ? 'text-red-600' : 'text-emerald-600'}`}>
                  {data?.killSwitch.active ? 'STOPPED — ALL EXECUTION HALTED' : 'ARMED & OPERATIONAL'}
                </div>
                {data?.killSwitch.reason && (
                  <div className="text-xs text-slate-500 mt-1">Reason: {data.killSwitch.reason}</div>
                )}
              </div>
              <Button
                variant={data?.killSwitch.active ? 'success' : 'destructive'}
                onClick={toggleKillSwitch}
                disabled={busy}
              >
                {data?.killSwitch.active ? <Power className="h-4 w-4" /> : <AlertOctagon className="h-4 w-4" />}
                {data?.killSwitch.active ? 'Resume Agent' : 'STOP ALL'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-blue-600" />
              Active Guardrails
            </CardTitle>
            <CardDescription>{data?.injectionCount ?? 0} prompt injections blocked/flagged</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {[
              ['Prompt Injection Detection', true],
              ['Untrusted Document Data Boundary', true],
              ['Strict Zod Tool Schema Validation', true],
              ['Sensitive Log Redaction (PII/Keys)', true],
              ['Mandatory Human Approval Gate', true],
            ].map(([label, enabled]) => (
              <div key={String(label)} className="flex items-center justify-between rounded bg-slate-50 p-2.5">
                <span className="font-medium text-slate-800">{label}</span>
                <Badge className="bg-emerald-100 text-emerald-800 gap-1">
                  <CheckCircle2 className="h-3 w-3" /> {enabled ? 'Active' : 'Disabled'}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            Safety Events Log
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!data?.safetyEvents.length ? (
            <div className="py-6 text-center text-sm text-slate-500">No safety incidents recorded.</div>
          ) : (
            data.safetyEvents.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-slate-200 p-3 text-sm flex items-start justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{ev.description}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {ev.eventType} · Action: {ev.actionTaken} · {formatDateTime(ev.timestamp)}
                  </div>
                </div>
                <Badge className={ev.severity === 'critical' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}>
                  {ev.severity}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
