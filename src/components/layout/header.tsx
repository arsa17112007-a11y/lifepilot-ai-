'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, Power, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function Header() {
  const [killSwitchActive, setKillSwitchActive] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/agent/kill-switch');
      if (res.ok) {
        const data = await res.json();
        setKillSwitchActive(Boolean(data.active));
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchStatus();
    }, 0);
    const id = setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
    };
  }, []);

  const toggleKillSwitch = async () => {
    setLoading(true);
    try {
      const action = killSwitchActive ? 'deactivate' : 'activate';
      const res = await fetch('/api/agent/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reason:
            action === 'activate'
              ? 'Emergency STOP ALL triggered from top bar'
              : 'Resumed by operator',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setKillSwitchActive(Boolean(data.active));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-6 pl-16 lg:pl-6">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              killSwitchActive ? 'bg-red-500 animate-pulse' : 'bg-emerald-500'
            }`}
          />
          <span className="text-slate-700">
            Agent Status:{' '}
            <strong className={killSwitchActive ? 'text-red-600' : 'text-emerald-700'}>
              {killSwitchActive ? 'STOPPED (KILL SWITCH)' : 'ONLINE'}
            </strong>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button
          variant={killSwitchActive ? 'success' : 'destructive'}
          size="sm"
          onClick={toggleKillSwitch}
          disabled={loading}
          className="font-semibold"
        >
          {killSwitchActive ? (
            <>
              <Power className="h-4 w-4" />
              RESUME AGENT
            </>
          ) : (
            <>
              <AlertOctagon className="h-4 w-4" />
              STOP ALL AGENT ACTIVITY
            </>
          )}
        </Button>

        <Link href="/settings">
          <Button variant="outline" size="icon" aria-label="Settings">
            <Settings className="h-4 w-4" />
          </Button>
        </Link>
      </div>
    </header>
  );
}
