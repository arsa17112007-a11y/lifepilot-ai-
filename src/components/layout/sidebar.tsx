'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Bot,
  Receipt,
  RefreshCw,
  FileText,
  Plane,
  ShoppingCart,
  ShieldCheck,
  Activity,
  ScrollText,
  Shield,
  Settings,
  Menu,
  X,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const navItems = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/agent', label: 'Agent Control', icon: Bot },
  { href: '/bills', label: 'Bills Manager', icon: Receipt },
  { href: '/renewals', label: 'Renewals', icon: RefreshCw },
  { href: '/documents', label: 'Documents & Forms', icon: FileText },
  { href: '/travel', label: 'Travel Planner', icon: Plane },
  { href: '/grocery', label: 'Grocery Manager', icon: ShoppingCart },
  { href: '/approvals', label: 'Approval Center', icon: ShieldCheck },
  { href: '/monitor', label: 'Execution Monitor', icon: Activity },
  { href: '/audit', label: 'Audit Trail', icon: ScrollText },
  { href: '/safety', label: 'Safety Center', icon: Shield },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="lg:hidden fixed top-3.5 left-4 z-50 rounded-md bg-slate-900 p-2 text-white shadow"
        aria-label="Toggle Menu"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-64 bg-slate-950 text-slate-100 flex flex-col border-r border-slate-800 transition-transform lg:translate-x-0 lg:static',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 text-white shadow-md">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="font-bold text-base tracking-tight text-white">LifePilot AI</div>
            <div className="text-[11px] text-cyan-400 font-medium">Track 2 · Life Admin</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                )}
              >
                <Icon className={cn('h-4 w-4', active ? 'text-cyan-200' : 'text-slate-400')} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-400">
          <div className="font-medium text-slate-200">Sandbox Mode Active</div>
          <div className="mt-0.5">External actions require approval</div>
        </div>
      </aside>
    </>
  );
}
