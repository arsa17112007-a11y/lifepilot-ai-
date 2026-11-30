import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}

export function formatDate(date: string | Date | null | undefined): string {
  if (!date) return 'N/A';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(date));
}

export function formatDateTime(date: string | Date | null | undefined): string {
  if (!date) return 'N/A';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}

export function getStatusColor(status: string): string {
  const colors: Record<string, string> = {
    pending: 'bg-amber-100 text-amber-800 border-amber-200',
    active: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    completed: 'bg-blue-100 text-blue-800 border-blue-200',
    failed: 'bg-red-100 text-red-800 border-red-200',
    cancelled: 'bg-slate-100 text-slate-700 border-slate-200',
    stopped: 'bg-red-100 text-red-800 border-red-200',
    approved: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rejected: 'bg-red-100 text-red-800 border-red-200',
    paid: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    overdue: 'bg-red-100 text-red-800 border-red-200',
    expired: 'bg-slate-100 text-slate-600 border-slate-200',
    running: 'bg-cyan-100 text-cyan-800 border-cyan-200',
    planning: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    executing: 'bg-blue-100 text-blue-800 border-blue-200',
    waiting_approval: 'bg-amber-100 text-amber-800 border-amber-200',
    pending_renewal: 'bg-amber-100 text-amber-800 border-amber-200',
    ready: 'bg-cyan-100 text-cyan-800 border-cyan-200',
    booked: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  };
  return colors[status] || 'bg-slate-100 text-slate-800 border-slate-200';
}
