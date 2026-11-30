'use client';

import React, { useEffect, useState } from 'react';
import { Activity, AlertCircle, RotateCcw } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatDateTime, getStatusColor } from '@/lib/utils';

interface Run {
  id: string;
  runNumber: number;
  status: string;
  currentPhase: string;
  stepCount: number;
  maxSteps: number;
  retryCount: number;
  error: string;
  startedAt: string;
  completedAt: string | null;
  task: { title: string; type: string; status: string };
  steps: Array<{
    id: string;
    stepNumber: number;
    action: string;
    toolName: string | null;
    status: string;
    durationMs: number;
  }>;
}

export default function MonitorPage() {
  const [runs, setRuns] = useState<Run[]>([]);

  const load = async () => {
    const res = await fetch('/api/agent/run?limit=15');
    if (res.ok) {
      const data = await res.json();
      setRuns(data.runs || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    const id = setInterval(() => {
      void load();
    }, 4000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Execution Monitor</h1>
        <p className="text-sm text-slate-500 mt-1">
          Live timeline of agent runs, phases, retries, durations, and tool executions
        </p>
      </div>

      <div className="space-y-4">
        {runs.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-slate-500">
              No executions recorded yet.
            </CardContent>
          </Card>
        ) : (
          runs.map((run) => {
            const pct = run.steps.length
              ? Math.round(
                  (run.steps.filter((s) => s.status === 'completed').length / run.steps.length) * 100
                )
              : 0;
            return (
              <Card key={run.id}>
                <CardHeader className="flex flex-row items-start justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-blue-600" />
                      {run.task?.title || 'Agent Run'} (Run #{run.runNumber})
                    </CardTitle>
                    <CardDescription className="mt-1">
                      Phase: <span className="uppercase font-semibold">{run.currentPhase}</span> · Started{' '}
                      {formatDateTime(run.startedAt)}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {run.retryCount > 0 && (
                      <Badge variant="outline" className="gap-1">
                        <RotateCcw className="h-3 w-3" /> {run.retryCount} retries
                      </Badge>
                    )}
                    <Badge className={getStatusColor(run.task?.status || run.status)}>
                      {run.task?.status || run.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Progress ({run.stepCount} / {run.maxSteps} max steps)</span>
                      <span>{pct}%</span>
                    </div>
                    <Progress value={pct} />
                  </div>

                  {run.error && (
                    <div className="rounded bg-red-50 border border-red-200 p-2.5 text-xs text-red-800 flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      {run.error}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {run.steps.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div className="truncate pr-2">
                          <span className="font-bold mr-1.5">#{s.stepNumber}</span>
                          <span className="text-slate-700">{s.action}</span>
                        </div>
                        <Badge className={getStatusColor(s.status)}>{s.status}</Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
