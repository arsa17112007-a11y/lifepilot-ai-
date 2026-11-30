'use client';

import React, { useEffect, useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/utils';

interface AuditEvent {
  id: string;
  runId: string | null;
  taskId: string | null;
  eventType: string;
  severity: string;
  summary: string;
  toolName: string | null;
  trigger: string;
  timestamp: string;
}

export default function AuditPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState('all');

  useEffect(() => {
    fetch(`/api/audit?severity=${severity}`)
      .then((r) => r.json())
      .then((d) => setEvents(d.events || []));
  }, [severity]);

  const filtered = events.filter(
    (e) =>
      !query ||
      e.summary.toLowerCase().includes(query.toLowerCase()) ||
      e.eventType.toLowerCase().includes(query.toLowerCase()) ||
      (e.toolName || '').toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Immutable Audit Trail</h1>
        <p className="text-sm text-slate-500 mt-1">
          Searchable, redacted log of every plan, tool invocation, approval decision, and safety event
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-blue-600" />
            Audit Events ({filtered.length})
          </CardTitle>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search summary, tool, type..."
                className="pl-8 w-64"
              />
            </div>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
            >
              <option value="all">All Severities</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {filtered.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">No audit events match filter.</div>
            ) : (
              filtered.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {ev.eventType}
                      </Badge>
                      {ev.toolName && (
                        <Badge className="bg-cyan-100 text-cyan-800 font-mono text-[11px]">
                          {ev.toolName}
                        </Badge>
                      )}
                      <span className="font-medium text-slate-900">{ev.summary}</span>
                    </div>
                    <div className="text-xs text-slate-400 font-mono">
                      Task: {ev.taskId || '—'} · Run: {ev.runId || '—'} · {formatDateTime(ev.timestamp)}
                    </div>
                  </div>
                  <Badge
                    className={
                      ev.severity === 'critical' || ev.severity === 'error'
                        ? 'bg-red-100 text-red-800'
                        : ev.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-700'
                    }
                  >
                    {ev.severity}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
