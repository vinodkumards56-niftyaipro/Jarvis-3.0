import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Mail,
  MessageSquare,
  PenLine,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CommChannel,
  CommConversation,
  CommDraftTone,
  JarvisSettings,
  PendingCommDraft,
  SecurityAuditEntry,
  SecurityPolicyConfig,
  TaskHistoryEntry,
} from '../types/jarvis';
import { evaluateActionLocally } from '../lib/securityPermissionEngine';
import {
  formatImportanceLabel,
  formatThreadForPrompt,
  isImportantConversation,
  sortConversationsByImportance,
} from '../lib/commsAgentStore';
import { routeCommsAnalyze, routeCommsDraftReply } from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

type CommsSubTab = 'inbox' | 'approvals' | 'compose';
type InboxFilter = 'all' | 'important' | 'email' | 'sms';

export interface QueuedCommsAction {
  kind: 'analyze' | 'draft' | 'open';
  query?: string;
  nonce: number;
}

interface CommunicationAgentPanelProps {
  conversations: CommConversation[];
  onUpdateConversations: (updater: (prev: CommConversation[]) => CommConversation[]) => void;
  pendingDrafts: PendingCommDraft[];
  onUpdateDrafts: (updater: (prev: PendingCommDraft[]) => PendingCommDraft[]) => void;
  settings: JarvisSettings;
  systemPrompt: string;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  queuedAction: QueuedCommsAction | null;
  onConsumeQueuedAction: () => void;
  securityPolicy?: SecurityPolicyConfig;
  onSecurityAudit?: (entry: Omit<SecurityAuditEntry, 'id' | 'timestamp'>) => void;
}

export const CommunicationAgentPanel: React.FC<CommunicationAgentPanelProps> = ({
  conversations,
  onUpdateConversations,
  pendingDrafts,
  onUpdateDrafts,
  settings,
  systemPrompt,
  onAddHistory,
  queuedAction,
  onConsumeQueuedAction,
  securityPolicy,
  onSecurityAudit,
}) => {
  const [subTab, setSubTab] = useState<CommsSubTab>('inbox');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => conversations[0]?.id ?? '');

  // Global AI digest & scanning state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [overallDigest, setOverallDigest] = useState<string | null>(null);
  const [commsError, setCommsError] = useState<string | null>(null);

  // Context-aware reply drafter state for active thread
  const [draftTone, setDraftTone] = useState<CommDraftTone>('executive');
  const [draftInstruction, setDraftInstruction] = useState('');
  const [isDrafting, setIsDrafting] = useState(false);
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftContextUsed, setDraftContextUsed] = useState<string[]>([]);
  const [draftAlternatives, setDraftAlternatives] = useState<{ label: string; body: string }[]>([]);

  // Import / Add incoming message form
  const [showAddMessage, setShowAddMessage] = useState(false);
  const [newMsgChannel, setNewMsgChannel] = useState<CommChannel>('email');
  const [newMsgName, setNewMsgName] = useState('');
  const [newMsgAddress, setNewMsgAddress] = useState('');
  const [newMsgSubject, setNewMsgSubject] = useState('');
  const [newMsgBody, setNewMsgBody] = useState('');

  // Compose brand-new outbound SMS / Email state
  const [composeChannel, setComposeChannel] = useState<CommChannel>('email');
  const [composeName, setComposeName] = useState('');
  const [composeAddress, setComposeAddress] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeTone, setComposeTone] = useState<CommDraftTone>('executive');
  const [composeInstruction, setComposeInstruction] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeContextUsed, setComposeContextUsed] = useState<string[]>([]);
  const [isComposeDrafting, setIsComposeDrafting] = useState(false);

  const sortedConversations = useMemo(
    () => sortConversationsByImportance(conversations),
    [conversations],
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedConversations.filter((c) => {
      if (filter === 'important' && !isImportantConversation(c)) return false;
      if (filter === 'email' && c.channel !== 'email') return false;
      if (filter === 'sms' && c.channel !== 'sms') return false;
      if (!q) return true;
      return (
        c.contactName.toLowerCase().includes(q) ||
        c.contactAddress.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
      );
    });
  }, [sortedConversations, filter, searchQuery]);

  const activeConversation =
    conversations.find((c) => c.id === selectedId) ?? filteredConversations[0] ?? null;

  // Reset inline draft fields when switching threads
  useEffect(() => {
    if (!activeConversation) return;
    setDraftSubject(
      activeConversation.channel === 'email'
        ? activeConversation.subject.startsWith('Re:')
          ? activeConversation.subject
          : `Re: ${activeConversation.subject}`
        : activeConversation.subject,
    );
    setDraftBody('');
    setDraftContextUsed([]);
    setDraftAlternatives([]);
    setDraftInstruction('');
  }, [activeConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const waitingDrafts = useMemo(
    () => pendingDrafts.filter((d) => d.status === 'pending_approval'),
    [pendingDrafts],
  );
  const sentDrafts = useMemo(
    () => pendingDrafts.filter((d) => d.status === 'sent'),
    [pendingDrafts],
  );

  const activeThreadPendingDraft = activeConversation
    ? waitingDrafts.find((d) => d.conversationId === activeConversation.id) ?? null
    : null;

  const handleAnalyzeConversations = async (focusId?: string) => {
    if (conversations.length === 0 || isAnalyzing) return;
    setIsAnalyzing(true);
    setCommsError(null);
    try {
      const targetList = focusId
        ? conversations.filter((c) => c.id === focusId)
        : conversations;
      const result = await routeCommsAnalyze({
        settings,
        conversations: targetList.map((c) => ({
          id: c.id,
          channel: c.channel,
          contactName: c.contactName,
          contactAddress: c.contactAddress,
          subject: c.subject,
          unread: c.unread,
          messages: c.messages.map((m) => ({
            senderName: m.senderName,
            text: m.text,
            timestamp: m.timestamp,
          })),
        })),
        focusConversationId: focusId,
      });

      const byId = new Map(result.items.map((item) => [item.id, item]));
      onUpdateConversations((prev) =>
        prev.map((c) => {
          const match = byId.get(c.id);
          if (!match) return c;
          return {
            ...c,
            importance: match.importance,
            importanceReason: match.importanceReason || c.importanceReason,
            aiSummary: match.summary,
            actionItems: Array.isArray(match.actionItems) ? match.actionItems : [],
          };
        }),
      );

      if (!focusId && result.overallDigest) {
        setOverallDigest(result.overallDigest);
        setFilter('important');
      }

      if (settings.voiceFeedback && result.spokenBriefing) {
        speakText(result.spokenBriefing, settings.voiceProfile);
      }
    } catch (err) {
      setCommsError(err instanceof Error ? err.message : 'Unable to analyze conversations.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handlePrepareContextReply = async (
    targetConv: CommConversation,
    overrideInstruction?: string,
  ) => {
    if (isDrafting) return;
    setIsDrafting(true);
    setCommsError(null);
    try {
      const result = await routeCommsDraftReply({
        settings,
        channel: targetConv.channel,
        contactName: targetConv.contactName,
        contactAddress: targetConv.contactAddress,
        subject: targetConv.subject,
        threadText: formatThreadForPrompt(targetConv),
        tone: draftTone,
        instruction: overrideInstruction ?? draftInstruction,
        systemInstruction: systemPrompt,
      });

      setDraftSubject(
        result.subject ||
          (targetConv.channel === 'email' ? `Re: ${targetConv.subject}` : targetConv.subject),
      );
      setDraftBody(result.primaryDraft);
      setDraftContextUsed(result.contextUsed);
      setDraftAlternatives(result.alternatives);
    } catch (err) {
      setCommsError(err instanceof Error ? err.message : 'Unable to prepare reply draft.');
    } finally {
      setIsDrafting(false);
    }
  };

  const handleQueueReplyForApproval = (conv: CommConversation) => {
    const cleanBody = draftBody.trim();
    if (!cleanBody) return;
    const draft: PendingCommDraft = {
      id: `draft-${Date.now()}`,
      conversationId: conv.id,
      channel: conv.channel,
      recipientName: conv.contactName,
      recipientAddress: conv.contactAddress,
      subject: draftSubject.trim() || conv.subject,
      body: cleanBody,
      tone: draftTone,
      contextUsed: draftContextUsed,
      alternatives: draftAlternatives,
      createdAt: new Date().toISOString(),
      status: 'pending_approval',
    };
    onUpdateDrafts((prev) => [draft, ...prev]);
    if (settings.voiceFeedback) {
      speakText(
        `Prepared ${conv.channel === 'sms' ? 'SMS' : 'email'} reply to ${conv.contactName}. Awaiting your approval before sending, sir.`,
        settings.voiceProfile,
      );
    }
  };

  const handleApproveAndSend = (draft: PendingCommDraft) => {
    if (securityPolicy) {
      const check = evaluateActionLocally({
        actionDescription: `Send ${draft.channel} to ${draft.recipientName}: ${draft.subject} ${draft.body}`,
        target: `${draft.recipientName} <${draft.recipientAddress}>`,
        explicitDomain: 'outbound_messages',
        policy: securityPolicy,
        conversations,
      });
      if (check.verdict === 'block') {
        setCommsError(`Security Agent blocked send: ${check.policyRuleTriggered} — ${check.reason}`);
        onSecurityAudit?.({
          sourceAgent: 'Communication Agent',
          domain: check.domain,
          action: `Attempted ${draft.channel.toUpperCase()} send to ${draft.recipientName}`,
          target: `${draft.recipientName} <${draft.recipientAddress}>`,
          riskLevel: check.riskLevel,
          outcome: 'blocked',
          reason: `${check.policyRuleTriggered}: ${check.reason}`,
        });
        if (settings.voiceFeedback) {
          speakText(check.spokenAlert, settings.voiceProfile);
        }
        return;
      }
    }

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nowIso = new Date().toISOString();

    onUpdateDrafts((prev) =>
      prev.map((d) => (d.id === draft.id ? { ...d, status: 'sent' } : d)),
    );

    if (draft.conversationId) {
      onUpdateConversations((prev) =>
        prev.map((c) =>
          c.id === draft.conversationId
            ? {
                ...c,
                unread: false,
                lastUpdated: nowTime,
                messages: [
                  ...c.messages,
                  {
                    id: `sent-${Date.now()}`,
                    sender: 'me',
                    senderName: 'You',
                    text: draft.body,
                    timestamp: `Today, ${nowTime}`,
                  },
                ],
              }
            : c,
        ),
      );
    } else {
      const newConvId = `comm-out-${Date.now()}`;
      onUpdateConversations((prev) => [
        {
          id: newConvId,
          channel: draft.channel,
          contactName: draft.recipientName,
          contactAddress: draft.recipientAddress,
          subject: draft.subject,
          unread: false,
          importance: 'normal',
          importanceReason: 'Outbound conversation initiated by operator.',
          lastUpdated: nowTime,
          messages: [
            {
              id: `sent-${Date.now()}`,
              sender: 'me',
              senderName: 'You',
              text: draft.body,
              timestamp: `Today, ${nowTime}`,
            },
          ],
        },
        ...prev,
      ]);
      setSelectedId(newConvId);
    }

    onAddHistory({
      id: `hist-comm-${Date.now()}`,
      goal: `[Comms · ${draft.channel.toUpperCase()}] Approved & sent to ${draft.recipientName}`,
      status: 'success',
      steps: 1,
      startedAt: draft.createdAt,
      finishedAt: nowIso,
      logs: [
        `Channel: ${draft.channel.toUpperCase()}`,
        `Recipient: ${draft.recipientName} <${draft.recipientAddress}>`,
        `Subject: ${draft.subject}`,
        `Approved and sent: "${draft.body.slice(0, 160)}"`,
      ],
    });

    if (draft.conversationId === activeConversation?.id) {
      setDraftBody('');
      setDraftContextUsed([]);
      setDraftAlternatives([]);
    }

    onSecurityAudit?.({
      sourceAgent: 'Communication Agent',
      domain: 'outbound_messages',
      action: `Approved & sent ${draft.channel.toUpperCase()} to ${draft.recipientName}`,
      target: `${draft.recipientName} <${draft.recipientAddress}>`,
      riskLevel: 'medium',
      outcome: 'approved',
      reason: `Operator explicitly approved outbound ${draft.channel} draft ("${draft.subject || draft.body.slice(0, 60)}").`,
    });

    if (settings.voiceFeedback) {
      speakText(
        `Approved and sent ${draft.channel === 'sms' ? 'SMS' : 'email'} to ${draft.recipientName}, sir.`,
        settings.voiceProfile,
      );
    }
  };

  const handleRejectDraft = (draftId: string) => {
    const targetDraft = pendingDrafts.find((d) => d.id === draftId);
    onUpdateDrafts((prev) =>
      prev.map((d) => (d.id === draftId ? { ...d, status: 'rejected' } : d)),
    );
    if (targetDraft) {
      onSecurityAudit?.({
        sourceAgent: 'Communication Agent',
        domain: 'outbound_messages',
        action: `Rejected ${targetDraft.channel.toUpperCase()} draft to ${targetDraft.recipientName}`,
        target: `${targetDraft.recipientName} <${targetDraft.recipientAddress}>`,
        riskLevel: 'low',
        outcome: 'denied',
        reason: 'Operator rejected outbound message draft prior to dispatch.',
      });
    }
  };

  const handleAddIncomingMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMsgName.trim() || !newMsgBody.trim()) return;
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const id = `comm-${Date.now()}`;
    const newConv: CommConversation = {
      id,
      channel: newMsgChannel,
      contactName: newMsgName.trim(),
      contactAddress:
        newMsgAddress.trim() ||
        (newMsgChannel === 'email' ? `${newMsgName.trim().toLowerCase().replace(/\s+/g, '.')}@example.com` : '+1 (555) 010-0000'),
      subject:
        newMsgSubject.trim() ||
        (newMsgChannel === 'sms' ? 'SMS Conversation' : 'Incoming Message'),
      unread: true,
      importance: 'normal',
      importanceReason: 'Newly received message awaiting review.',
      lastUpdated: nowTime,
      messages: [
        {
          id: `turn-${Date.now()}`,
          sender: 'contact',
          senderName: newMsgName.trim(),
          text: newMsgBody.trim(),
          timestamp: `Today, ${nowTime}`,
        },
      ],
    };
    onUpdateConversations((prev) => [newConv, ...prev]);
    setSelectedId(id);
    setNewMsgName('');
    setNewMsgAddress('');
    setNewMsgSubject('');
    setNewMsgBody('');
    setShowAddMessage(false);
  };

  const handleAiComposeNew = async () => {
    if (!composeInstruction.trim() || isComposeDrafting) return;
    setIsComposeDrafting(true);
    setCommsError(null);
    try {
      const result = await routeCommsDraftReply({
        settings,
        channel: composeChannel,
        contactName: composeName.trim() || 'Recipient',
        contactAddress: composeAddress.trim(),
        subject: composeSubject.trim(),
        threadText: '(New outbound conversation)',
        tone: composeTone,
        instruction: composeInstruction.trim(),
        systemInstruction: systemPrompt,
      });
      if (result.subject && composeChannel === 'email') {
        setComposeSubject(result.subject);
      }
      setComposeBody(result.primaryDraft);
      setComposeContextUsed(result.contextUsed);
    } catch (err) {
      setCommsError(err instanceof Error ? err.message : 'Unable to draft new message.');
    } finally {
      setIsComposeDrafting(false);
    }
  };

  const handleQueueNewComposeForApproval = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeName.trim() || !composeBody.trim()) return;
    const draft: PendingCommDraft = {
      id: `draft-${Date.now()}`,
      conversationId: null,
      channel: composeChannel,
      recipientName: composeName.trim(),
      recipientAddress:
        composeAddress.trim() ||
        (composeChannel === 'email' ? 'recipient@example.com' : '+1 (555) 010-0000'),
      subject:
        composeSubject.trim() ||
        (composeChannel === 'sms' ? 'New SMS' : 'Quick Follow-up'),
      body: composeBody.trim(),
      tone: composeTone,
      contextUsed: composeContextUsed,
      alternatives: [],
      createdAt: new Date().toISOString(),
      status: 'pending_approval',
    };
    onUpdateDrafts((prev) => [draft, ...prev]);
    setComposeName('');
    setComposeAddress('');
    setComposeSubject('');
    setComposeInstruction('');
    setComposeBody('');
    setComposeContextUsed([]);
    setSubTab('approvals');
  };

  // Handle voice / HUD queued actions
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();
    if (action.kind === 'analyze') {
      setSubTab('inbox');
      void handleAnalyzeConversations();
    } else if (action.kind === 'draft' && action.query) {
      const q = action.query.toLowerCase();
      const matched = conversations.find(
        (c) =>
          q.includes(c.contactName.toLowerCase()) ||
          q.includes(c.contactName.split(' ')[0].toLowerCase()) ||
          q.includes(c.subject.toLowerCase()),
      );
      if (matched) {
        setSubTab('inbox');
        setSelectedId(matched.id);
        setDraftInstruction(action.query);
        void handlePrepareContextReply(matched, action.query);
      } else {
        setSubTab('compose');
        setComposeChannel(q.includes('sms') || q.includes('text') ? 'sms' : 'email');
        setComposeInstruction(action.query);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedAction]);

  const unreadCount = conversations.filter((c) => c.unread).length;
  const importantCount = conversations.filter(isImportantConversation).length;

  const importanceColorClass = (imp: CommConversation['importance']) => {
    if (imp === 'urgent') return 'text-rose-600 dark:text-rose-400 font-semibold';
    if (imp === 'action_required') return 'text-amber-600 dark:text-amber-400 font-semibold';
    if (imp === 'important') return 'text-sky-600 dark:text-sky-400 font-medium';
    return 'text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Cockpit Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Communication Agent
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>{conversations.length} threads</span>
            <span aria-hidden="true">·</span>
            <span>{unreadCount} unread</span>
            <span aria-hidden="true">·</span>
            <span>{importantCount} important</span>
            <span aria-hidden="true">·</span>
            <span className={waitingDrafts.length > 0 ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>
              {waitingDrafts.length} awaiting send approval
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'inbox' as const, label: 'Conversations', count: unreadCount },
              { id: 'approvals' as const, label: 'Approval Queue', count: waitingDrafts.length },
              { id: 'compose' as const, label: 'New SMS / Email' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                subTab === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {'count' in tab && typeof tab.count === 'number' && tab.count > 0 && (
                <span className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {commsError && (
        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{commsError}</span>
          <button type="button" onClick={() => setCommsError(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Executive Digest Banner after AI Importance Scan */}
      {overallDigest && subTab === 'inbox' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-sky-600 dark:text-sky-400">
              AI Inbox & SMS Priority Digest
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {overallDigest}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => speakText(overallDigest, settings.voiceProfile)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Read Aloud
            </button>
            <button
              type="button"
              onClick={() => setOverallDigest(null)}
              aria-label="Close digest"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: CONVERSATIONS & CONTEXTUAL REPLY DRAFTER */}
      {subTab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 4 cols: Important Conversations Finder & Thread List */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-4 space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isAnalyzing || conversations.length === 0}
                onClick={() => void handleAnalyzeConversations()}
                className="flex-1 h-10 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap transition-colors"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {isAnalyzing ? 'Analyzing Threads...' : 'Find Important & Summarize'}
              </button>
              <button
                type="button"
                onClick={() => setShowAddMessage((v) => !v)}
                title="Add or paste an incoming SMS or Email"
                className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            {showAddMessage && (
              <form
                onSubmit={handleAddIncomingMessage}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070B16] space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <select
                    value={newMsgChannel}
                    onChange={(e) => setNewMsgChannel(e.target.value as CommChannel)}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs"
                  >
                    <option value="email">Email</option>
                    <option value="sms">SMS</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={newMsgName}
                    onChange={(e) => setNewMsgName(e.target.value)}
                    placeholder="Sender name"
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={newMsgAddress}
                  onChange={(e) => setNewMsgAddress(e.target.value)}
                  placeholder={newMsgChannel === 'email' ? 'sender@company.com' : '+1 (555) 010-2030'}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs"
                />
                <input
                  type="text"
                  value={newMsgSubject}
                  onChange={(e) => setNewMsgSubject(e.target.value)}
                  placeholder={newMsgChannel === 'email' ? 'Subject line' : 'Topic'}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs"
                />
                <textarea
                  rows={2}
                  required
                  value={newMsgBody}
                  onChange={(e) => setNewMsgBody(e.target.value)}
                  placeholder="Paste incoming message text..."
                  className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddMessage(false)}
                    className="px-2.5 py-1 rounded-lg text-xs text-slate-500"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg text-xs font-medium bg-sky-600 text-white"
                  >
                    Save Message
                  </button>
                </div>
              </form>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contacts or message text..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'all' as const, label: 'All' },
                  { id: 'important' as const, label: 'Important' },
                  { id: 'email' as const, label: 'Email' },
                  { id: 'sms' as const, label: 'SMS' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`flex-1 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === f.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-0.5">
              {filteredConversations.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No conversations match this filter.
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const isSelected = activeConversation?.id === conv.id;
                  const latest = conv.messages[conv.messages.length - 1];
                  const hasPending = waitingDrafts.some((d) => d.conversationId === conv.id);
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(conv.id);
                        if (conv.unread) {
                          onUpdateConversations((prev) =>
                            prev.map((c) => (c.id === conv.id ? { ...c, unread: false } : c)),
                          );
                        }
                      }}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors space-y-1 ${
                        isSelected
                          ? 'border-sky-500/80 bg-sky-50/60 dark:bg-sky-950/25'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#070B16] hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="uppercase text-slate-500 dark:text-slate-400">
                            {conv.channel}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className={importanceColorClass(conv.importance)}>
                            {formatImportanceLabel(conv.importance)}
                          </span>
                        </div>
                        <span className="text-slate-400 shrink-0">{conv.lastUpdated}</span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm truncate ${
                            conv.unread
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'font-medium text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {conv.contactName}
                        </span>
                        {hasPending && (
                          <span className="text-[11px] font-mono-tabular text-amber-600 dark:text-amber-400 shrink-0">
                            Approval Pending
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                        {conv.subject}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {latest?.text}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right 8 cols: Thread Reader, Summary & Context-Aware Reply Composer */}
          <div className="lg:col-span-8 space-y-6">
            {!activeConversation ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-12 text-center text-sm text-slate-500">
                Select a conversation on the left to read, summarize, and prepare a context-aware reply.
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
                  {/* Thread Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 uppercase">
                          {activeConversation.channel === 'email' ? (
                            <Mail className="w-3.5 h-3.5 text-sky-500" />
                          ) : (
                            <MessageSquare className="w-3.5 h-3.5 text-sky-500" />
                          )}
                          {activeConversation.channel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={importanceColorClass(activeConversation.importance)}>
                          {formatImportanceLabel(activeConversation.importance)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{activeConversation.contactAddress}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {activeConversation.contactName} — {activeConversation.subject}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {activeConversation.importanceReason}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const latest =
                            activeConversation.messages[activeConversation.messages.length - 1];
                          speakText(
                            activeConversation.aiSummary ||
                              `${activeConversation.channel === 'sms' ? 'Text message' : 'Email'} from ${activeConversation.contactName}. ${latest?.text ?? ''}`,
                            settings.voiceProfile,
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Read Aloud
                      </button>
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => void handleAnalyzeConversations(activeConversation.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                        )}
                        Summarize Thread
                      </button>
                    </div>
                  </div>

                  {/* AI Thread Summary */}
                  {activeConversation.aiSummary && (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070B16] space-y-2">
                      <div className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                        Thread Summary
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        {activeConversation.aiSummary}
                      </p>
                      {activeConversation.actionItems && activeConversation.actionItems.length > 0 && (
                        <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Action Items
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                            {activeConversation.actionItems.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Multi-Turn Message History */}
                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {activeConversation.messages.map((turn) => (
                      <div
                        key={turn.id}
                        className={`flex ${turn.sender === 'me' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-1 ${
                            turn.sender === 'me'
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-50 dark:bg-[#070B16] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-between gap-4 text-[11px] font-mono-tabular ${
                              turn.sender === 'me' ? 'text-sky-100' : 'text-slate-400'
                            }`}
                          >
                            <span className="font-medium">{turn.senderName}</span>
                            <span>{turn.timestamp}</span>
                          </div>
                          <p className="whitespace-pre-wrap">{turn.text}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Inline Pending Send Approval Gate for Active Thread */}
                  {activeThreadPendingDraft && (
                    <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/30 space-y-3">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1 min-w-0 flex-1">
                          <h4 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                            Approval Required Before Sending ({activeThreadPendingDraft.channel.toUpperCase()})
                          </h4>
                          <div className="text-xs font-mono-tabular text-amber-900/80 dark:text-amber-300/80">
                            To: {activeThreadPendingDraft.recipientName} &lt;{activeThreadPendingDraft.recipientAddress}&gt;
                            {activeThreadPendingDraft.channel === 'email'
                              ? ` · Subject: ${activeThreadPendingDraft.subject}`
                              : ''}
                          </div>
                          <div className="mt-2 p-3 rounded-lg bg-white/85 dark:bg-[#070B16]/85 border border-amber-200 dark:border-amber-800/60 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                            {activeThreadPendingDraft.body}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleRejectDraft(activeThreadPendingDraft.id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap"
                        >
                          Discard Draft
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftSubject(activeThreadPendingDraft.subject);
                            setDraftBody(activeThreadPendingDraft.body);
                            handleRejectDraft(activeThreadPendingDraft.id);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          Edit First
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApproveAndSend(activeThreadPendingDraft)}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Approve & Send
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Context-Aware Reply Preparation Panel */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Prepare Context-Aware {activeConversation.channel === 'sms' ? 'SMS' : 'Email'} Reply
                      </div>
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
                        {(['executive', 'concise', 'friendly', 'diplomatic'] as CommDraftTone[]).map(
                          (tone) => (
                            <button
                              key={tone}
                              type="button"
                              onClick={() => setDraftTone(tone)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                                draftTone === tone
                                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {tone}
                            </button>
                          ),
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={draftInstruction}
                        onChange={(e) => setDraftInstruction(e.target.value)}
                        placeholder='Optional instruction (e.g. "Approve BOM sign-off and ask for 75 units")'
                        className="flex-1 min-w-[220px] h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#070B16] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                      />
                      <button
                        type="button"
                        disabled={isDrafting}
                        onClick={() => void handlePrepareContextReply(activeConversation)}
                        className="h-10 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        {isDrafting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {isDrafting ? 'Drafting Reply...' : 'Prepare Reply from Context'}
                      </button>
                    </div>

                    {draftContextUsed.length > 0 && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#070B16] border border-slate-200/80 dark:border-slate-800 space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Conversation Context Used
                        </div>
                        <div className="text-xs text-slate-700 dark:text-slate-300">
                          {draftContextUsed.join(' · ')}
                        </div>
                      </div>
                    )}

                    {draftAlternatives.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-slate-400">Quick angles:</span>
                        {draftAlternatives.map((alt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setDraftBody(alt.body)}
                            className="px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B16] text-slate-700 dark:text-slate-300 hover:border-sky-500 transition-colors whitespace-nowrap"
                          >
                            {alt.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {activeConversation.channel === 'email' && (
                      <input
                        type="text"
                        value={draftSubject}
                        onChange={(e) => setDraftSubject(e.target.value)}
                        placeholder="Email Subject"
                        className="w-full h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070B16] text-xs font-medium text-slate-900 dark:text-slate-100"
                      />
                    )}

                    <textarea
                      rows={activeConversation.channel === 'sms' ? 3 : 5}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      placeholder={`Review or edit your ${activeConversation.channel === 'sms' ? 'SMS' : 'email'} response here. Nothing is sent until you explicitly approve it.`}
                      className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070B16] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/70"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs font-mono-tabular text-slate-400 flex items-center gap-2">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Approval required before sending</span>
                        <span aria-hidden="true">·</span>
                        <span>{draftBody.length} chars</span>
                      </div>

                      <button
                        type="button"
                        disabled={!draftBody.trim()}
                        onClick={() => handleQueueReplyForApproval(activeConversation)}
                        className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Request Send Approval
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DEDICATED APPROVAL QUEUE */}
      {subTab === 'approvals' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Pending Send Approvals ({waitingDrafts.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every drafted SMS and email holds here until you review and explicitly click Approve & Send
              </p>
            </div>

            {waitingDrafts.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  No drafts awaiting approval
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Prepare a context-aware reply in Conversations or draft a new SMS/Email to review it here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {waitingDrafts.map((draft) => (
                  <div
                    key={draft.id}
                    className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/70 dark:bg-amber-950/20 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                      <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
                        <span className="uppercase font-semibold text-amber-700 dark:text-amber-400">
                          {draft.channel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          To: {draft.recipientName} &lt;{draft.recipientAddress}&gt;
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">Tone: {draft.tone}</span>
                      </div>
                      <span className="text-slate-400">
                        {new Date(draft.createdAt).toLocaleTimeString()}
                      </span>
                    </div>

                    {draft.channel === 'email' && (
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Subject: {draft.subject}
                      </div>
                    )}

                    <textarea
                      rows={draft.channel === 'sms' ? 2 : 4}
                      value={draft.body}
                      onChange={(e) => {
                        const nextBody = e.target.value;
                        onUpdateDrafts((prev) =>
                          prev.map((d) => (d.id === draft.id ? { ...d, body: nextBody } : d)),
                        );
                      }}
                      className="w-full p-3 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-[#070B16] text-xs text-slate-800 dark:text-slate-200"
                    />

                    {draft.contextUsed.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Context: {draft.contextUsed.join(' · ')}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleRejectDraft(draft.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproveAndSend(draft)}
                        className="px-4 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Approve & Send
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {sentDrafts.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Approved & Sent ({sentDrafts.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sentDrafts.slice(0, 8).map((d) => (
                  <div key={d.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {d.channel.toUpperCase()} · {d.recipientName} ({d.recipientAddress})
                      </div>
                      <div className="text-sm text-slate-800 dark:text-slate-200 truncate mt-0.5">
                        {d.body}
                      </div>
                    </div>
                    <span className="text-xs font-mono-tabular text-emerald-600 dark:text-emerald-400 shrink-0">
                      Sent
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: NEW OUTBOUND SMS / EMAIL DRAFTER */}
      {subTab === 'compose' && (
        <form
          onSubmit={handleQueueNewComposeForApproval}
          className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4 max-w-3xl"
        >
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Draft New SMS or Email
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Let Jarvis draft from your brief, review and edit, then send through the Approval Queue
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
              {(['email', 'sms'] as CommChannel[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setComposeChannel(ch)}
                  className={`px-3 py-1 rounded-md text-xs font-medium uppercase transition-colors ${
                    composeChannel === ch
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
              {(['executive', 'concise', 'friendly', 'diplomatic'] as CommDraftTone[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setComposeTone(t)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                    composeTone === t
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={composeName}
              onChange={(e) => setComposeName(e.target.value)}
              placeholder="Recipient name (e.g. Sarah Jenkins)"
              className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#070B16] text-sm"
            />
            <input
              type="text"
              value={composeAddress}
              onChange={(e) => setComposeAddress(e.target.value)}
              placeholder={
                composeChannel === 'email' ? 'sarah@company.com' : '+1 (415) 555-0199'
              }
              className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#070B16] text-sm"
            />
          </div>

          {composeChannel === 'email' && (
            <input
              type="text"
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Email Subject"
              className="w-full h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#070B16] text-sm"
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={composeInstruction}
              onChange={(e) => setComposeInstruction(e.target.value)}
              placeholder='Tell Jarvis what to say (e.g. "Follow up on Friday launch checklist and ask for final QA sign-off")'
              className="flex-1 min-w-[220px] h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#070B16] text-xs"
            />
            <button
              type="button"
              disabled={isComposeDrafting || !composeInstruction.trim()}
              onClick={() => void handleAiComposeNew()}
              className="h-10 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            >
              {isComposeDrafting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              AI Draft
            </button>
          </div>

          <textarea
            rows={composeChannel === 'sms' ? 3 : 6}
            required
            value={composeBody}
            onChange={(e) => setComposeBody(e.target.value)}
            placeholder="Message body..."
            className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070B16] text-sm"
          />

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-mono-tabular text-slate-400">
              {composeBody.length} chars · Routes to Approval Queue before sending
            </span>
            <button
              type="submit"
              disabled={!composeName.trim() || !composeBody.trim()}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Send to Approval Queue
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
