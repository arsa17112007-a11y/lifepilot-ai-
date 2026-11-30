'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Bot,
  Calendar,
  CheckCircle2,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Upload,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate, formatDateTime, getStatusColor } from '@/lib/utils';

interface DashboardData {
  totalTasks: number;
  activeTasks: number;
  pendingBills: number;
  upcomingBills: Array<{
    id: string;
    provider: string;
    amount: number;
    currency: string;
    dueDate: string | null;
    status: string;
  }>;
  pendingRenewals: number;
  pendingApprovals: number;
  completedRuns: number;
  recentRuns: Array<{
    id: string;
    status: string;
    stepCount: number;
    startedAt: string;
    task: { id: string; title: string; type: string; status: string };
  }>;
  upcomingReminders: Array<{
    id: string;
    title: string;
    dueDate: string;
    priority: string;
  }>;
  agentHealth: string;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await fetch('/api/dashboard');
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            LifePilot AI Command Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Your Life. Organized. Automated. Safely.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/bills">
            <Button variant="outline" size="sm">
              <Upload className="h-4 w-4" />
              Upload Bill
            </Button>
          </Link>
          <Link href="/renewals">
            <Button variant="outline" size="sm">
              <RefreshCw className="h-4 w-4" />
              Analyze Renewals
            </Button>
          </Link>
          <Link href="/agent">
            <Button size="sm">
              <Bot className="h-4 w-4" />
              New Agent Task
            </Button>
          </Link>
          <Link href="/grocery">
            <Button variant="secondary" size="sm">
              <ShoppingCart className="h-4 w-4" />
              Grocery List
            </Button>
          </Link>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Active Agent Tasks</CardTitle>
            <Activity className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? '—' : data?.activeTasks ?? 0}</div>
            <p className="text-xs text-slate-500 mt-1">
              {data?.completedRuns ?? 0} completed runs · {data?.totalTasks ?? 0} total
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Pending Bills</CardTitle>
            <Receipt className="h-4 w-4 text-cyan-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? '—' : data?.pendingBills ?? 0}</div>
            <p className="text-xs text-slate-500 mt-1">Tracked with due-date reminders</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Tracked Subscriptions</CardTitle>
            <RefreshCw className="h-4 w-4 text-indigo-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? '—' : data?.pendingRenewals ?? 0}</div>
            <p className="text-xs text-slate-500 mt-1">Ready for renewal intelligence</p>
          </CardContent>
        </Card>

        <Card className={data?.pendingApprovals ? 'border-amber-300 bg-amber-50/40' : ''}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Pending Approvals</CardTitle>
            <ShieldAlert className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? '—' : data?.pendingApprovals ?? 0}</div>
            <Link
              href="/approvals"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline mt-1"
            >
              Review approval queue <ArrowRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Agent Runs */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Agent Executions</CardTitle>
              <CardDescription>Autonomous multi-step workflows and verification status</CardDescription>
            </div>
            <Link href="/monitor">
              <Button variant="ghost" size="sm">
                View Monitor <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {!data?.recentRuns?.length ? (
              <div className="text-sm text-slate-500 py-8 text-center">
                No agent runs yet. Start a task in the Agent Control Center or analyze a renewal!
              </div>
            ) : (
              <div className="space-y-3">
                {data.recentRuns.map((run) => (
                  <div
                    key={run.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 p-3"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 truncate">
                        {run.task?.title || 'Agent Task'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {run.task?.type} · {run.stepCount} steps · {formatDateTime(run.startedAt)}
                      </div>
                    </div>
                    <Badge className={getStatusColor(run.task?.status || run.status)}>
                      {run.task?.status || run.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Upcoming Deadlines & Health */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Agent Health
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Execution Engine</span>
                <Badge className={data?.agentHealth === 'healthy' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}>
                  {data?.agentHealth === 'healthy' ? 'Operational' : 'Halted'}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Human Approval Gate</span>
                <Badge className="bg-blue-100 text-blue-800">Enforced</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Prompt Guardrails</span>
                <Badge className="bg-cyan-100 text-cyan-800">Active</Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-blue-600" />
                Upcoming Deadlines
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!data?.upcomingBills?.length ? (
                <div className="text-sm text-slate-500">No upcoming bills due.</div>
              ) : (
                <div className="space-y-3">
                  {data.upcomingBills.map((bill) => (
                    <div key={bill.id} className="flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium text-slate-900">{bill.provider}</div>
                        <div className="text-xs text-slate-500">Due {formatDate(bill.dueDate)}</div>
                      </div>
                      <div className="font-semibold text-slate-900">
                        {formatCurrency(bill.amount, bill.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
