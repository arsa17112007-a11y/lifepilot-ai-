'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileUp, Receipt } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency, formatDate, getStatusColor } from '@/lib/utils';

interface Bill {
  id: string;
  provider: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  status: string;
  category: string;
  confidence: number;
  flagged: boolean;
  flagReason: string;
}

export default function BillsPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [totalPending, setTotalPending] = useState(0);
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<Bill | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const loadBills = useCallback(async () => {
    const res = await fetch(`/api/bills?status=${filter}`);
    if (res.ok) {
      const data = await res.json();
      setBills(data.bills || []);
      setTotalPending(data.totalPending || 0);
    }
  }, [filter]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadBills();
    }, 0);
    return () => clearTimeout(t);
  }, [loadBills]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('docType', 'invoice');
      const res = await fetch('/api/bills/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setUploadMsg(`Bill "${file.name}" uploaded — agent extraction started (Task ${data.taskId})`);
      setTimeout(loadBills, 1500);
    } catch (err) {
      setUploadMsg(err instanceof Error ? err.message : 'Upload error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Bills Manager</h1>
          <p className="text-sm text-slate-500 mt-1">
            Upload PDF/JPG/PNG bills for autonomous extraction, duplicate detection, and reminder scheduling
          </p>
        </div>

        <label className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 cursor-pointer shadow-sm">
          <FileUp className="h-4 w-4" />
          {uploading ? 'Processing...' : 'Upload Bill'}
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,.txt" className="hidden" onChange={handleUpload} />
        </label>
      </div>

      {uploadMsg && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          {uploadMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Total Pending Amount</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{formatCurrency(totalPending)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Tracked Bills</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{bills.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">Overdue / Flagged</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">
              {bills.filter((b) => b.status === 'overdue' || b.flagged).length}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-blue-600" />
              Bill Ledger
            </CardTitle>
            <CardDescription>Click any bill row to inspect extracted details</CardDescription>
          </div>
          <div className="flex gap-2">
            {['all', 'pending', 'paid', 'overdue'].map((st) => (
              <Button
                key={st}
                size="sm"
                variant={filter === st ? 'default' : 'outline'}
                onClick={() => setFilter(st)}
                className="capitalize"
              >
                {st}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-3 px-2">Provider</th>
                  <th className="py-3 px-2">Invoice #</th>
                  <th className="py-3 px-2">Category</th>
                  <th className="py-3 px-2">Due Date</th>
                  <th className="py-3 px-2">Amount</th>
                  <th className="py-3 px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr
                    key={b.id}
                    onClick={() => setSelected(b)}
                    className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-3 px-2 font-medium text-slate-900 flex items-center gap-2">
                      {b.provider}
                      {b.flagged && <AlertTriangle className="h-4 w-4 text-amber-500" />}
                    </td>
                    <td className="py-3 px-2 font-mono text-xs text-slate-600">
                      {b.invoiceNumber || '—'}
                    </td>
                    <td className="py-3 px-2 capitalize text-slate-600">{b.category}</td>
                    <td className="py-3 px-2 text-slate-600">{formatDate(b.dueDate)}</td>
                    <td className="py-3 px-2 font-semibold">{formatCurrency(b.amount, b.currency)}</td>
                    <td className="py-3 px-2">
                      <Badge className={getStatusColor(b.status)}>{b.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={Boolean(selected)} onOpenChange={() => setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected?.provider}</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div className="text-slate-500">Invoice Number:</div>
                <div className="font-mono">{selected.invoiceNumber || 'N/A'}</div>
                <div className="text-slate-500">Amount:</div>
                <div className="font-semibold">{formatCurrency(selected.amount, selected.currency)}</div>
                <div className="text-slate-500">Due Date:</div>
                <div>{formatDate(selected.dueDate)}</div>
                <div className="text-slate-500">Extraction Confidence:</div>
                <div>{Math.round(selected.confidence * 100)}%</div>
              </div>
              {selected.flagged && (
                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-amber-800 text-xs">
                  Flagged: {selected.flagReason}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
