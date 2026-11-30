'use client';

import React, { useEffect, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/utils';

interface DocumentItem {
  id: string;
  filename: string;
  docType: string;
  rawText: string;
  createdAt: string;
}

interface FormDraft {
  id: string;
  title: string;
  formType: string;
  fields: string;
  missingFields: string;
  status: string;
  createdAt: string;
}

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [drafts, setDrafts] = useState<FormDraft[]>([]);
  const [filename, setFilename] = useState('application-form.txt');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    const res = await fetch('/api/documents');
    if (res.ok) {
      const data = await res.json();
      setDocuments(data.documents || []);
      setDrafts(data.formDrafts || []);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, content, docType: 'form' }),
      });
      setContent('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Documents & Form Assistant</h1>
        <p className="text-sm text-slate-500 mt-1">
          Extract fields from documents and detect missing required information without inventing personal data
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-blue-600" />
              Extract Document Fields
            </CardTitle>
            <CardDescription>Paste key:value form content or document text to prepare a draft</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3">
              <Input
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="Document name"
              />
              <Textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={'fullName: Alex Morgan\nemail: alex@example.com'}
                rows={5}
              />
              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? 'Extracting...' : 'Extract & Create Form Draft'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-cyan-600" />
              Prepared Form Drafts
            </CardTitle>
            <CardDescription>Review extracted fields and missing items before export</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {drafts.length === 0 ? (
              <div className="text-sm text-slate-500">No form drafts yet.</div>
            ) : (
              drafts.map((d) => {
                let missing: string[] = [];
                try {
                  missing = JSON.parse(d.missingFields || '[]');
                } catch {}
                return (
                  <div key={d.id} className="rounded-lg border border-slate-200 p-3 text-sm space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{d.title}</span>
                      <Badge variant="outline">{d.status}</Badge>
                    </div>
                    {missing.length > 0 && (
                      <div className="text-xs text-amber-700">
                        Missing required fields (not invented): {missing.join(', ')}
                      </div>
                    )}
                    <div className="text-xs text-slate-400">{formatDateTime(d.createdAt)}</div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Uploaded Documents ({documents.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {documents.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between rounded border border-slate-100 p-3 text-sm">
              <div>
                <div className="font-medium text-slate-900">{doc.filename}</div>
                <div className="text-xs text-slate-500">{doc.docType} · {formatDateTime(doc.createdAt)}</div>
              </div>
              <Badge variant="secondary">{doc.docType}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
