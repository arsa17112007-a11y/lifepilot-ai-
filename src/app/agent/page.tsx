'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  FileUp,
  MessageSquare,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { getStatusColor } from '@/lib/utils';

interface AgentStep {
  id: string;
  stepNumber: number;
  phase: string;
  action: string;
  toolName: string | null;
  toolOutput: string;
  status: string;
  durationMs: number;
  error: string;
}

interface AgentRun {
  id: string;
  status: string;
  currentPhase: string;
  stepCount: number;
  retryCount: number;
  error: string;
  startedAt: string;
  task: { id: string; title: string; type: string; status: string };
  steps: AgentStep[];
}

interface PendingApproval {
  id: string;
  actionType: string;
  actionSummary: string;
  provider: string;
  amount: number | null;
  expectedOutcome: string;
  risks: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status?: string;
  taskId?: string;
  steps?: AgentStep[];
  pendingApproval?: PendingApproval | null;
  approvalResolved?: 'approved' | 'rejected';
}

const QUICK_PROMPTS = [
  'Check my upcoming bills and subscriptions',
  'Analyze my CloudStream Pro renewal and find savings',
  'Plan a 3-day trip to Tokyo',
  'Create a grocery list for milk, eggs, bread, coffee, apples',
];

export default function AgentControlPage() {
  const [activeTab, setActiveTab] = useState<'chat' | 'workflow'>('chat');

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am **LifePilot AI**. Ask me to check upcoming bills, analyze subscription renewals for savings, plan a trip, or build a grocery list. High-risk actions automatically pause for your approval.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Workflow launcher state
  const [title, setTitle] = useState('');
  const [taskType, setTaskType] = useState('general');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/run?limit=10');
      if (res.ok) {
        const data = await res.json();
        setRuns(data.runs || []);
      }
    } catch {
      // Ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      void loadRuns();
    }, 0);
    const id = setInterval(() => {
      void loadRuns();
    }, 3000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(id);
    };
  }, [loadRuns]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendChatMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || chatLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);

    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Agent request failed');
      }

      if (data.taskId) {
        setActiveTaskId(data.taskId);
      }

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Task completed.',
        status: data.status,
        taskId: data.taskId,
        steps: data.steps || [],
        pendingApproval: data.pendingApproval || null,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      await loadRuns();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Something went wrong.',
          status: 'failed',
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendChatMessage(chatInput);
  };

  const handleApprovalDecision = async (
    msgId: string,
    approvalId: string,
    action: 'approve' | 'reject'
  ) => {
    setApprovingId(approvalId);
    try {
      const res = await fetch(`/api/approvals/${approvalId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval failed');

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                approvalResolved: action === 'approve' ? ('approved' as const) : ('rejected' as const),
              }
            : m
        ),
        {
          id: `decision-${Date.now()}`,
          role: 'assistant',
          content:
            action === 'approve'
              ? `Approved & executed! ${data.execution?.summary || 'Sandbox action verified.'}`
              : 'Action rejected. No changes were made and it will not be retried.',
          status: action === 'approve' ? 'completed' : 'stopped',
        },
      ]);
      await loadRuns();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Failed to process decision',
          status: 'failed',
        },
      ]);
    } finally {
      setApprovingId(null);
    }
  };

  const handleStartTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('docType', taskType === 'renewal_analysis' ? 'renewal' : 'invoice');
        const res = await fetch('/api/bills/upload', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        setActiveTaskId(data.taskId);
        setMessage(`Uploaded "${file.name}" and started autonomous task (${data.taskId})`);
        setFile(null);
      } else {
        const res = await fetch('/api/agent/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: taskType,
            title: title || 'Autonomous Life Admin Task',
            description,
            input: { content: description },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to start task');
        setActiveTaskId(data.taskId);
        setMessage(`Started autonomous agent task (${data.taskId})`);
        setTitle('');
        setDescription('');
      }
      await loadRuns();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Error starting task');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmergencyStop = async () => {
    await fetch('/api/agent/kill-switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'activate', reason: 'Stopped from Agent Control Center' }),
    });
    await loadRuns();
  };

  const activeRun = activeTaskId
    ? runs.find((r) => r.task?.id === activeTaskId) || runs[0]
    : runs[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">AI Agent Control Center</h1>
          <p className="text-sm text-slate-500 mt-1">
            Chat with LifePilot AI or launch document-driven workflows through the OBSERVE → PLAN → VALIDATE → EXECUTE → VERIFY engine
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'chat'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Agent Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('workflow')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'workflow'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              Workflow & Upload
            </button>
          </div>
          <Button variant="destructive" size="sm" onClick={handleEmergencyStop}>
            <XCircle className="h-4 w-4" />
            Stop Agent
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left Column: Interactive Agent Chat OR Workflow Launcher */}
        {activeTab === 'chat' ? (
          <Card className="lg:col-span-2 flex flex-col h-[640px]">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-blue-600" />
                Live AI Agent Chat
              </CardTitle>
              <CardDescription>
                Natural-language commands executed with real tools & safety gates
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col overflow-hidden p-4 gap-3">
              {/* Quick Prompts */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={chatLoading}
                    onClick={() => void sendChatMessage(q)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 transition disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {m.role === 'assistant' && (
                      <div className="h-7 w-7 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        m.role === 'user'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      {m.content}

                      {m.steps && m.steps.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 flex flex-wrap gap-1">
                          {m.steps.map((s) => (
                            <Badge
                              key={s.id}
                              variant="outline"
                              className="text-[10px] font-mono bg-white"
                            >
                              {s.toolName || `step-${s.stepNumber}`}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {m.pendingApproval && !m.approvalResolved && (
                        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-950 space-y-2">
                          <div className="flex items-center gap-1.5 font-semibold text-[11px]">
                            <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
                            Approval Required
                          </div>
                          <p className="text-[11px]">{m.pendingApproval.actionSummary}</p>
                          <div className="flex items-center gap-2 pt-1">
                            <Button
                              size="sm"
                              disabled={approvingId === m.pendingApproval.id}
                              onClick={() =>
                                void handleApprovalDecision(
                                  m.id,
                                  m.pendingApproval!.id,
                                  'approve'
                                )
                              }
                              className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700"
                            >
                              Approve & Execute
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={approvingId === m.pendingApproval.id}
                              onClick={() =>
                                void handleApprovalDecision(
                                  m.id,
                                  m.pendingApproval!.id,
                                  'reject'
                                )
                              }
                              className="h-7 px-2.5 text-[11px]"
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                      )}

                      {m.approvalResolved && (
                        <div className="mt-2 text-[11px] font-medium text-emerald-700">
                          Decision recorded: {m.approvalResolved}
                        </div>
                      )}
                    </div>
                    {m.role === 'user' && (
                      <div className="h-7 w-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                ))}
                {chatLoading && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 pl-9">
                    <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
                    Agent is planning and executing tools...
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input */}
              <form onSubmit={handleChatSubmit} className="flex gap-2 pt-2 border-t border-slate-100">
                <Input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask LifePilot AI to do something..."
                  disabled={chatLoading}
                  className="text-sm"
                />
                <Button type="submit" disabled={chatLoading || !chatInput.trim()} size="sm">
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-blue-600" />
                Launch Autonomous Task
              </CardTitle>
              <CardDescription>Give LifePilot AI an objective or upload a document</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleStartTask} className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-slate-600">Workflow Type</label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    className="mt-1 w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="general">General Life Admin (AI Planned)</option>
                    <option value="renewal_analysis">Renewal Intelligence (Flagship)</option>
                    <option value="bill_processing">Bill Processing & Reminder</option>
                    <option value="document_extraction">Document & Form Extraction</option>
                    <option value="travel_planning">Travel Planning</option>
                    <option value="grocery_planning">Smart Grocery List</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600">Task Title</label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Analyze CloudStream renewal notice"
                    className="mt-1"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600">Instructions / Document Text</label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what you want LifePilot AI to do, or paste invoice/renewal text..."
                    rows={4}
                    className="mt-1"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600">Or Upload Document (PDF, TXT, JPG, PNG)</label>
                  <label className="mt-1 flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-200 p-4 text-sm text-slate-500 hover:border-blue-400 cursor-pointer">
                    <FileUp className="h-4 w-4 text-blue-600" />
                    <span>{file ? file.name : 'Click to attach document'}</span>
                    <input
                      type="file"
                      accept=".pdf,.txt,.jpg,.jpeg,.png"
                      className="hidden"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                {message && (
                  <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800">
                    {message}
                  </div>
                )}

                <Button type="submit" disabled={submitting} className="w-full">
                  <Play className="h-4 w-4" />
                  {submitting ? 'Launching...' : 'Start Task'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Live Execution Trace */}
        <Card className="lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Live Execution Trace</CardTitle>
              <CardDescription>
                {activeRun ? `${activeRun.task?.title} · Phase: ${activeRun.currentPhase}` : 'Select or start a task'}
              </CardDescription>
            </div>
            {activeRun && (
              <Badge className={getStatusColor(activeRun.task?.status || activeRun.status)}>
                {activeRun.task?.status || activeRun.status}
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {!activeRun ? (
              <div className="text-sm text-slate-500 py-8 text-center">No runs recorded yet.</div>
            ) : (
              <>
                {activeRun.error && (
                  <div className="rounded-md bg-red-50 border border-red-200 p-3 text-xs text-red-800 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {activeRun.error}
                  </div>
                )}

                <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                  {activeRun.steps.map((step) => (
                    <div key={step.id} className="rounded-lg border border-slate-200 p-3 bg-white">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white text-xs font-bold">
                            {step.stepNumber}
                          </span>
                          <span className="text-sm font-medium text-slate-900">{step.action}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {step.toolName && (
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {step.toolName}
                            </Badge>
                          )}
                          <Badge className={getStatusColor(step.status)}>{step.status}</Badge>
                        </div>
                      </div>
                      {step.toolOutput && step.toolOutput !== '{}' && (
                        <pre className="mt-2 max-h-28 overflow-auto rounded bg-slate-950 p-2 text-[11px] text-cyan-300">
                          {step.toolOutput}
                        </pre>
                      )}
                      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {step.durationMs}ms
                        </span>
                        {step.status === 'completed' && (
                          <span className="flex items-center gap-1 text-emerald-600">
                            <CheckCircle2 className="h-3 w-3" /> Verified
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
