import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  FolderKanban,
  HelpCircle,
  ListTodo,
  Loader2,
  Mail,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CalendarReminder,
  ChatMessage,
  CommConversation,
  ConversationMemoryEntry,
  JarvisSettings,
  KnowledgeNote,
  MemoryFact,
  MemoryPreference,
  MemoryPreferenceCategory,
  MemoryRetrievalResult,
  PendingCommDraft,
  ProjectMemoryContext,
  TaskHistoryEntry,
  TodoItem,
} from '../types/jarvis';
import {
  buildLongTermMemoryPromptBlock,
  serializeMemoryCorpusForRetrieval,
} from '../lib/memoryAgentStore';
import { routeMemoryDistill, routeMemoryRetrieve } from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

export interface QueuedMemoryAction {
  kind: 'open' | 'retrieve' | 'projects' | 'pending';
  query?: string;
  nonce: number;
}

type MemorySubTab = 'preferences' | 'conversations' | 'projects' | 'pending' | 'context';
type PreferenceFilter = 'all' | MemoryPreferenceCategory;
type PriorityFilter = 'all' | TodoItem['priority'];

interface LongTermMemoryAgentPanelProps {
  preferences: MemoryPreference[];
  onUpdatePreferences: (updater: (prev: MemoryPreference[]) => MemoryPreference[]) => void;
  conversations: ConversationMemoryEntry[];
  onUpdateConversations: (
    updater: (prev: ConversationMemoryEntry[]) => ConversationMemoryEntry[],
  ) => void;
  projects: ProjectMemoryContext[];
  onUpdateProjects: (updater: (prev: ProjectMemoryContext[]) => ProjectMemoryContext[]) => void;
  todos: TodoItem[];
  onAddTodo: (title: string, priority: TodoItem['priority']) => void;
  onToggleTodo: (id: string) => void;
  reminders: CalendarReminder[];
  pendingDrafts: PendingCommDraft[];
  commsThreads: CommConversation[];
  liveChatMessages: ChatMessage[];
  facts: MemoryFact[];
  notes: KnowledgeNote[];
  settings: JarvisSettings;
  systemPrompt: string;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  queuedAction: QueuedMemoryAction | null;
  onConsumeQueuedAction: () => void;
}

const SOURCE_TYPE_META: Record<
  MemoryRetrievalResult['relevantItems'][number]['sourceType'],
  { label: string; colorClass: string; targetTab: MemorySubTab }
> = {
  preference: {
    label: 'Approved Preference',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
    targetTab: 'preferences',
  },
  conversation: {
    label: 'Past Conversation',
    colorClass: 'text-violet-600 dark:text-violet-400',
    targetTab: 'conversations',
  },
  project: {
    label: 'Project Context',
    colorClass: 'text-sky-600 dark:text-sky-400',
    targetTab: 'projects',
  },
  pending_task: {
    label: 'Pending Task',
    colorClass: 'text-amber-600 dark:text-amber-400',
    targetTab: 'pending',
  },
  fact: {
    label: 'Hermes Fact',
    colorClass: 'text-fuchsia-600 dark:text-fuchsia-400',
    targetTab: 'context',
  },
  note: {
    label: 'Knowledge Note',
    colorClass: 'text-cyan-600 dark:text-cyan-400',
    targetTab: 'context',
  },
};

const PREF_CATEGORY_STYLES: Record<
  MemoryPreferenceCategory,
  { label: string; iconBg: string; accentText: string }
> = {
  workflow: {
    label: 'Workflow',
    iconBg: 'from-indigo-500 to-blue-600',
    accentText: 'text-indigo-600 dark:text-indigo-400',
  },
  communication: {
    label: 'Communication',
    iconBg: 'from-emerald-500 to-teal-600',
    accentText: 'text-emerald-600 dark:text-emerald-400',
  },
  schedule: {
    label: 'Schedule',
    iconBg: 'from-amber-500 to-orange-500',
    accentText: 'text-amber-600 dark:text-amber-400',
  },
  technical: {
    label: 'Technical',
    iconBg: 'from-cyan-500 to-sky-600',
    accentText: 'text-cyan-600 dark:text-cyan-400',
  },
  personal: {
    label: 'Personal',
    iconBg: 'from-rose-500 to-pink-600',
    accentText: 'text-rose-600 dark:text-rose-400',
  },
};

const CHANNEL_STYLES: Record<
  ConversationMemoryEntry['channel'],
  { label: string; iconBg: string }
> = {
  chat: { label: 'Chat', iconBg: 'from-sky-500 to-indigo-600' },
  comms: { label: 'Comms', iconBg: 'from-emerald-500 to-teal-600' },
  voice: { label: 'Voice', iconBg: 'from-violet-500 to-fuchsia-600' },
  manual: { label: 'Notes', iconBg: 'from-amber-500 to-orange-600' },
};

export const LongTermMemoryAgentPanel: React.FC<LongTermMemoryAgentPanelProps> = ({
  preferences,
  onUpdatePreferences,
  conversations,
  onUpdateConversations,
  projects,
  onUpdateProjects,
  todos,
  onAddTodo,
  onToggleTodo,
  reminders,
  pendingDrafts,
  commsThreads,
  liveChatMessages,
  facts,
  notes,
  settings,
  systemPrompt,
  onAddHistory,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [subTab, setSubTab] = useState<MemorySubTab>('preferences');

  // Semantic Memory Retrieval state
  const [query, setQuery] = useState('');
  const [isRetrieving, setIsRetrieving] = useState(false);
  const [retrievalError, setRetrievalError] = useState<string | null>(null);
  const [retrievalResult, setRetrievalResult] = useState<MemoryRetrievalResult | null>(null);

  // Distillation state (from live chat, comms threads, or pasted conversation)
  const [isDistilling, setIsDistilling] = useState(false);
  const [distillBanner, setDistillBanner] = useState<string | null>(null);
  const [manualTranscript, setManualTranscript] = useState('');
  const [showManualDistill, setShowManualDistill] = useState(false);
  const [showCommsImport, setShowCommsImport] = useState(false);

  // Preferences state (add, filter, inline edit)
  const [showAddPref, setShowAddPref] = useState(false);
  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');
  const [prefCategory, setPrefCategory] = useState<MemoryPreferenceCategory>('workflow');
  const [prefFilter, setPrefFilter] = useState<PreferenceFilter>('all');
  const [editingPrefId, setEditingPrefId] = useState<string | null>(null);
  const [editPrefKey, setEditPrefKey] = useState('');
  const [editPrefValue, setEditPrefValue] = useState('');
  const [editPrefCategory, setEditPrefCategory] = useState<MemoryPreferenceCategory>('workflow');

  // Conversation recall state
  const [convoFilter, setConvoFilter] = useState('');
  const [expandedConvoId, setExpandedConvoId] = useState<string | null>(null);

  // Project context state (add, edit milestone, log decisions & open questions)
  const [showAddProject, setShowAddProject] = useState(false);
  const [projName, setProjName] = useState('');
  const [projSummary, setProjSummary] = useState('');
  const [projMilestone, setProjMilestone] = useState('');
  const [projStakeholders, setProjStakeholders] = useState('');
  const [decisionInputs, setDecisionInputs] = useState<Record<string, string>>({});
  const [questionInputs, setQuestionInputs] = useState<Record<string, string>>({});
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState('');

  // Pending tasks state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TodoItem['priority']>('high');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [showCompletedTasks, setShowCompletedTasks] = useState(false);

  // Active Brain Context copy confirmation
  const [copiedContext, setCopiedContext] = useState(false);

  const approvedPrefs = useMemo(() => preferences.filter((p) => p.approved), [preferences]);
  const pendingApprovalPrefs = useMemo(() => preferences.filter((p) => !p.approved), [preferences]);
  const openTodos = useMemo(() => todos.filter((t) => !t.completed), [todos]);
  const completedTodos = useMemo(() => todos.filter((t) => t.completed), [todos]);
  const pendingOutboundDrafts = useMemo(
    () => pendingDrafts.filter((d) => d.status === 'pending_approval'),
    [pendingDrafts],
  );
  const activeProjectsCount = useMemo(
    () => projects.filter((p) => p.status === 'active').length,
    [projects],
  );

  const liveMemoryPromptPreview = useMemo(
    () =>
      buildLongTermMemoryPromptBlock({
        preferences,
        projects,
        conversations,
        todos,
        reminders,
      }),
    [preferences, projects, conversations, todos, reminders],
  );

  const filteredPreferences = useMemo(() => {
    const base =
      prefFilter === 'all'
        ? preferences
        : preferences.filter((p) => p.category === prefFilter);
    // Surface pending-approval preferences at the top so user governance is unmistakable
    return [...base].sort((a, b) => Number(a.approved) - Number(b.approved));
  }, [preferences, prefFilter]);

  const filteredConversations = useMemo(() => {
    const q = convoFilter.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        (c.projectTag ?? '').toLowerCase().includes(q) ||
        c.transcriptPreview.toLowerCase().includes(q) ||
        c.keyTakeaways.some((k) => k.toLowerCase().includes(q)),
    );
  }, [conversations, convoFilter]);

  const filteredOpenTodos = useMemo(() => {
    if (priorityFilter === 'all') return openTodos;
    return openTodos.filter((t) => t.priority === priorityFilter);
  }, [openTodos, priorityFilter]);

  const runRetrieval = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q || isRetrieving) return;

    setIsRetrieving(true);
    setRetrievalError(null);
    const startedAt = new Date().toISOString();

    try {
      const corpusText = serializeMemoryCorpusForRetrieval({
        preferences,
        conversations,
        projects,
        todos,
        reminders,
        pendingDrafts,
        commsThreads,
        facts,
        notes,
      });

      const res = await routeMemoryRetrieve({
        settings,
        query: q,
        corpusText,
        systemInstruction: systemPrompt,
      });

      const result: MemoryRetrievalResult = {
        query: q,
        answer: res.answer,
        spokenAnswer: res.spokenAnswer,
        relevantItems: res.relevantItems,
        followUpSuggestions: res.followUpSuggestions,
        retrievedAt: new Date().toISOString(),
      };
      setRetrievalResult(result);

      if (settings.voiceFeedback && res.spokenAnswer) {
        speakText(res.spokenAnswer, settings.voiceProfile);
      }

      onAddHistory({
        id: `hist-mem-${Date.now()}`,
        goal: `Long-Term Memory Retrieval: "${q}"`,
        status: 'success',
        steps: 1,
        startedAt,
        finishedAt: new Date().toISOString(),
        logs: [
          `Matched ${res.relevantItems.length} memory record(s).`,
          res.spokenAnswer || res.answer.slice(0, 180),
        ],
      });
    } catch (err) {
      setRetrievalError(err instanceof Error ? err.message : 'Unable to retrieve memory.');
    } finally {
      setIsRetrieving(false);
    }
  };

  // Handle queued voice / HUD actions from App.tsx
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();

    if (action.kind === 'projects') {
      setSubTab('projects');
    } else if (action.kind === 'pending') {
      setSubTab('pending');
    } else if (action.kind === 'retrieve' && action.query) {
      setQuery(action.query);
      void runRetrieval(action.query);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedAction]);

  const runDistillation = async (
    transcriptText: string,
    channel: ConversationMemoryEntry['channel'],
    participants: string[] = ['Operator', 'Jarvis'],
  ) => {
    if (!transcriptText.trim() || isDistilling) return;
    setIsDistilling(true);
    setDistillBanner(null);
    setRetrievalError(null);

    try {
      const distilled = await routeMemoryDistill({
        settings,
        transcript: transcriptText,
        existingProjects: projects.map((p) => p.name),
        systemInstruction: systemPrompt,
      });

      const nowIso = new Date().toISOString();

      // 1. Archive conversation memory
      const newConvo: ConversationMemoryEntry = {
        id: `cmem-${Date.now()}`,
        title: distilled.title || 'Archived Conversation',
        channel,
        summary: distilled.summary,
        keyTakeaways: distilled.keyTakeaways,
        participants,
        projectTag: distilled.projectTag || undefined,
        transcriptPreview: transcriptText.slice(0, 420),
        recordedAt: nowIso,
      };
      onUpdateConversations((prev) => [newConvo, ...prev]);

      // 2. Queue candidate preferences as UNAPPROVED until user explicitly approves
      if (distilled.candidatePreferences.length > 0) {
        onUpdatePreferences((prev) => [
          ...distilled.candidatePreferences.map((cp, idx) => ({
            id: `pref-dist-${Date.now()}-${idx}`,
            key: cp.key,
            value: cp.value,
            category: cp.category,
            approved: false,
            approvedAt: null,
            source: 'distilled' as const,
            createdAt: nowIso,
          })),
          ...prev,
        ]);
      }

      // 3. Attach project decisions to matching active projects
      if (distilled.projectDecisions.length > 0) {
        onUpdateProjects((prev) =>
          prev.map((proj) => {
            const matched = distilled.projectDecisions.filter(
              (d) =>
                d.projectName.toLowerCase().includes(proj.name.toLowerCase().slice(0, 12)) ||
                proj.name.toLowerCase().includes(d.projectName.toLowerCase().slice(0, 12)),
            );
            if (matched.length === 0) return proj;
            return {
              ...proj,
              decisions: [...matched.map((m) => m.decision), ...proj.decisions],
              updatedAt: nowIso,
            };
          }),
        );
      }

      // 4. Add extracted pending tasks into live Jarvis To-Do list
      distilled.pendingTasks.forEach((pt) => {
        if (pt.title.trim()) {
          onAddTodo(pt.title.trim(), pt.priority);
        }
      });

      setDistillBanner(
        `Archived "${newConvo.title}" · Queued ${distilled.candidatePreferences.length} preference(s) for approval · Logged ${distilled.projectDecisions.length} project decision(s) · Added ${distilled.pendingTasks.length} pending task(s).`,
      );
      setManualTranscript('');
      setShowManualDistill(false);
      setShowCommsImport(false);
    } catch (err) {
      setRetrievalError(err instanceof Error ? err.message : 'Unable to distill conversation.');
    } finally {
      setIsDistilling(false);
    }
  };

  const handleArchiveLiveChat = () => {
    if (liveChatMessages.length === 0) {
      setSubTab('conversations');
      setShowManualDistill(true);
      setDistillBanner(
        'No live Chat Mode turns in the current session yet — paste a transcript below or import a Communication thread to archive and distill it.',
      );
      return;
    }
    const transcript = liveChatMessages
      .slice(-20)
      .map((m) => `${m.role === 'user' ? 'Operator' : 'Jarvis'} (${m.timestamp}): ${m.text}`)
      .join('\n');
    void runDistillation(transcript, 'chat', ['Operator', 'Jarvis']);
  };

  const handleImportCommsThread = (thread: CommConversation) => {
    const transcript = [
      `Channel: ${thread.channel.toUpperCase()} | Contact: ${thread.contactName} | Subject: ${thread.subject}`,
      ...thread.messages.map(
        (m) =>
          `${m.sender === 'user' ? 'Operator' : thread.contactName} (${m.timestamp}): ${m.text}`,
      ),
    ].join('\n');
    void runDistillation(transcript, 'comms', [thread.contactName, 'Operator']);
  };

  const handleAddPreference = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefKey.trim() || !prefValue.trim()) return;
    const nowIso = new Date().toISOString();
    onUpdatePreferences((prev) => [
      {
        id: `pref-${Date.now()}`,
        key: prefKey.trim(),
        value: prefValue.trim(),
        category: prefCategory,
        approved: true,
        approvedAt: nowIso,
        source: 'manual',
        createdAt: nowIso,
      },
      ...prev,
    ]);
    setPrefKey('');
    setPrefValue('');
    setShowAddPref(false);
  };

  const startEditingPreference = (pref: MemoryPreference) => {
    setEditingPrefId(pref.id);
    setEditPrefKey(pref.key);
    setEditPrefValue(pref.value);
    setEditPrefCategory(pref.category);
  };

  const savePreferenceEdit = (id: string) => {
    if (!editPrefKey.trim() || !editPrefValue.trim()) return;
    onUpdatePreferences((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              key: editPrefKey.trim(),
              value: editPrefValue.trim(),
              category: editPrefCategory,
            }
          : p,
      ),
    );
    setEditingPrefId(null);
  };

  const handleAddProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim() || !projSummary.trim()) return;
    onUpdateProjects((prev) => [
      {
        id: `proj-${Date.now()}`,
        name: projName.trim(),
        status: 'active',
        summary: projSummary.trim(),
        currentMilestone: projMilestone.trim() || 'Initial planning & execution',
        decisions: [],
        openQuestions: [],
        stakeholders: projStakeholders
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        tags: [],
        updatedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setProjName('');
    setProjSummary('');
    setProjMilestone('');
    setProjStakeholders('');
    setShowAddProject(false);
  };

  const handleCopyBrainContext = () => {
    const text = liveMemoryPromptPreview || '(No approved long-term memories active yet.)';
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedContext(true);
      window.setTimeout(() => setCopiedContext(false), 1800);
    });
  };

  const totalPendingCount =
    openTodos.length + reminders.length + pendingOutboundDrafts.length;

  const pillarCards: Array<{
    id: MemorySubTab;
    title: string;
    metric: string;
    detail: string;
    icon: React.ReactNode;
    iconBg: string;
    glowBg: string;
    activeBorder: string;
  }> = [
    {
      id: 'preferences',
      title: 'Approved Preferences',
      metric: `${approvedPrefs.length}`,
      detail:
        pendingApprovalPrefs.length > 0
          ? `${pendingApprovalPrefs.length} awaiting sign-off`
          : 'All rules verified',
      icon: <ShieldCheck className="w-4 h-4 text-white" />,
      iconBg: 'from-emerald-500 to-teal-600 shadow-emerald-500/25',
      glowBg: 'from-emerald-500/12 via-teal-400/5 to-transparent',
      activeBorder: 'border-emerald-400/70 dark:border-emerald-500/70',
    },
    {
      id: 'conversations',
      title: 'Past Conversations',
      metric: `${conversations.length}`,
      detail: `${commsThreads.length} comms threads available`,
      icon: <MessageSquareText className="w-4 h-4 text-white" />,
      iconBg: 'from-violet-500 to-purple-600 shadow-violet-500/25',
      glowBg: 'from-violet-500/12 via-fuchsia-400/5 to-transparent',
      activeBorder: 'border-violet-400/70 dark:border-violet-500/70',
    },
    {
      id: 'projects',
      title: 'Project Context',
      metric: `${activeProjectsCount}`,
      detail: `${projects.length} total tracked`,
      icon: <FolderKanban className="w-4 h-4 text-white" />,
      iconBg: 'from-sky-500 to-indigo-600 shadow-sky-500/25',
      glowBg: 'from-sky-500/12 via-indigo-400/5 to-transparent',
      activeBorder: 'border-sky-400/70 dark:border-sky-500/70',
    },
    {
      id: 'pending',
      title: 'Pending Tasks',
      metric: `${totalPendingCount}`,
      detail: `${openTodos.length} to-dos · ${reminders.length} reminders`,
      icon: <ListTodo className="w-4 h-4 text-white" />,
      iconBg: 'from-amber-500 to-orange-600 shadow-amber-500/25',
      glowBg: 'from-amber-500/12 via-orange-400/5 to-transparent',
      activeBorder: 'border-amber-400/70 dark:border-amber-500/70',
    },
    {
      id: 'context',
      title: 'Active Memory Feed',
      metric: `${approvedPrefs.length + activeProjectsCount + openTodos.length}`,
      detail: 'Live context injected',
      icon: <Brain className="w-4 h-4 text-white" />,
      iconBg: 'from-rose-500 to-fuchsia-600 shadow-rose-500/25',
      glowBg: 'from-rose-500/12 via-fuchsia-400/5 to-transparent',
      activeBorder: 'border-rose-400/70 dark:border-rose-500/70',
    },
  ];

  return (
    <section className="space-y-6">
      {/* Chromatic Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight jarvis-gradient-text">
            Long-Term Memory Agent
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Remember user-approved preferences, recall previous conversations, maintain project context, track pending tasks, and retrieve grounded information whenever needed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isDistilling}
            onClick={handleArchiveLiveChat}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 hover:border-violet-400 dark:hover:border-violet-500 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all hover:-translate-y-0.5"
          >
            {isDistilling ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-500" />
            ) : (
              <Archive className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
            )}
            Archive &amp; Distill Live Chat
          </button>
        </div>
      </div>

      {/* Interactive 5-Pillar Overview Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {pillarCards.map((card, idx) => {
          const isSelected = subTab === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSubTab(card.id)}
              style={{ animationDelay: `${idx * 30}ms` }}
              className={`jarvis-module-card animate-tile-rise text-left rounded-2xl border p-4 bg-white/90 dark:bg-[#0B1120]/90 transition-colors ${
                isSelected
                  ? `${card.activeBorder} shadow-md`
                  : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${card.glowBg} ${
                  isSelected ? 'opacity-100' : 'opacity-65'
                }`}
              />
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`w-8 h-8 rounded-xl bg-gradient-to-br ${card.iconBg} shadow-md flex items-center justify-center shrink-0`}
                  >
                    {card.icon}
                  </div>
                  <span className="text-xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {card.metric}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {card.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-tabular">
                    {card.detail}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Contextual Semantic Memory Retrieval Console */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-gradient-to-br from-sky-500/10 via-indigo-500/10 to-fuchsia-500/10 blur-3xl"
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 shadow-md shadow-indigo-500/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Retrieve Relevant Information
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Searches approved preferences, past conversations, project context, and pending tasks with exact citations.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              'What is pending on the Q4 Hardware Prototype?',
              'Summarize my approved communication preferences',
              'What did we decide in recent conversations?',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuery(sample);
                  void runRetrieval(sample);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 hover:border-indigo-400 dark:hover:border-indigo-500 text-[11px] font-medium text-slate-700 dark:text-slate-300 transition-colors"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runRetrieval();
          }}
          className="relative z-10 flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask Jarvis to recall any preference, past conversation, project decision, or pending task..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/70"
            />
          </div>
          <button
            type="submit"
            disabled={!query.trim() || isRetrieving}
            className="jarvis-btn-chromatic px-5 py-2.5 rounded-xl disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {isRetrieving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Retrieving...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Retrieve Memory
              </>
            )}
          </button>
        </form>

        {retrievalError && (
          <p className="relative z-10 text-xs text-rose-600 dark:text-rose-400">
            {retrievalError}
          </p>
        )}

        {retrievalResult && (
          <div className="relative z-10 animate-panel-enter rounded-xl border border-indigo-200/70 dark:border-indigo-900/60 bg-gradient-to-br from-slate-50/90 via-indigo-50/30 to-white dark:from-slate-950/90 dark:via-indigo-950/20 dark:to-[#0B1120] p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Grounded Recall
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{retrievalResult.relevantItems.length} cited records</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {new Date(retrievalResult.retrievedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-line">
                  {retrievalResult.answer}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    speakText(
                      retrievalResult.spokenAnswer || retrievalResult.answer,
                      settings.voiceProfile,
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  Read Aloud
                </button>
                <button
                  type="button"
                  aria-label="Clear retrieval result"
                  onClick={() => setRetrievalResult(null)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {retrievalResult.relevantItems.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0B1120] overflow-hidden">
                {retrievalResult.relevantItems.map((item, idx) => {
                  const meta = SOURCE_TYPE_META[item.sourceType] ?? SOURCE_TYPE_META.fact;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() => setSubTab(meta.targetTab)}
                      className="w-full text-left p-3.5 space-y-1 text-xs hover:bg-slate-50/90 dark:hover:bg-slate-900/70 transition-colors group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-slate-500 dark:text-slate-400">
                          <span className={`${meta.colorClass} font-semibold`}>
                            {meta.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </span>
                        </div>
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform shrink-0" />
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">{item.snippet}</p>
                      <p className="text-slate-500 dark:text-slate-400">Match: {item.reason}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {retrievalResult.followUpSuggestions.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Suggested follow-up recalls
                </p>
                <div className="flex flex-wrap gap-2">
                  {retrievalResult.followUpSuggestions.map((suggestion, idx) => (
                    <button
                      key={`${suggestion}-${idx}`}
                      type="button"
                      onClick={() => {
                        setQuery(suggestion);
                        void runRetrieval(suggestion);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-900 hover:border-indigo-500 text-xs font-medium text-indigo-700 dark:text-indigo-300 transition-colors"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {distillBanner && (
        <div className="animate-panel-enter rounded-xl border border-violet-200 dark:border-violet-900/60 bg-violet-50/70 dark:bg-violet-950/25 px-4 py-3 flex items-center justify-between gap-3 text-xs text-slate-800 dark:text-slate-200">
          <span>{distillBanner}</span>
          <button
            type="button"
            aria-label="Dismiss banner"
            onClick={() => setDistillBanner(null)}
            className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Animated Sub-Tab Content Container */}
      <div key={`memory-tab-${subTab}`} className="animate-panel-enter">
        {/* TAB 1: USER-APPROVED PREFERENCES */}
        {subTab === 'preferences' && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                  User-Approved Preferences
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
                  Only explicitly approved preferences are remembered and injected into Jarvis responses. Candidate preferences distilled from conversations wait for your sign-off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPref((v) => !v)}
                className="jarvis-btn-chromatic px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Preference
              </button>
            </div>

            {/* Category Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'all', label: `All (${preferences.length})` },
                    { id: 'workflow', label: 'Workflow' },
                    { id: 'communication', label: 'Communication' },
                    { id: 'schedule', label: 'Schedule' },
                    { id: 'technical', label: 'Technical' },
                    { id: 'personal', label: 'Personal' },
                  ] as { id: PreferenceFilter; label: string }[]
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPrefFilter(cat.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      prefFilter === cat.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              {pendingApprovalPrefs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const nowIso = new Date().toISOString();
                    onUpdatePreferences((prev) =>
                      prev.map((p) =>
                        p.approved ? p : { ...p, approved: true, approvedAt: nowIso },
                      ),
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 whitespace-nowrap"
                >
                  Approve All Pending ({pendingApprovalPrefs.length})
                </button>
              )}
            </div>

            {showAddPref && (
              <form
                onSubmit={handleAddPreference}
                className="animate-panel-enter rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/90 p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
              >
                <input
                  type="text"
                  required
                  value={prefKey}
                  onChange={(e) => setPrefKey(e.target.value)}
                  placeholder="Preference title (e.g. Meeting Times)"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 md:col-span-2"
                />
                <select
                  value={prefCategory}
                  onChange={(e) => setPrefCategory(e.target.value as MemoryPreferenceCategory)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="workflow">Workflow</option>
                  <option value="communication">Communication</option>
                  <option value="schedule">Schedule</option>
                  <option value="technical">Technical</option>
                  <option value="personal">Personal</option>
                </select>
                <input
                  type="text"
                  required
                  value={prefValue}
                  onChange={(e) => setPrefValue(e.target.value)}
                  placeholder="Rule or preference detail..."
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 md:col-span-3"
                />
                <div className="md:col-span-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddPref(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="jarvis-btn-chromatic px-4 py-1.5 rounded-lg text-white text-xs font-semibold"
                  >
                    Approve &amp; Save
                  </button>
                </div>
              </form>
            )}

            {filteredPreferences.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No preferences in this category yet.
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddPref(true)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Add First Preference
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredPreferences.map((pref) => {
                  const catStyle = PREF_CATEGORY_STYLES[pref.category];
                  const isEditing = editingPrefId === pref.id;

                  return (
                    <div
                      key={pref.id}
                      className={`p-4 transition-colors ${
                        !pref.approved
                          ? 'bg-amber-50/50 dark:bg-amber-950/15'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-900/40'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <input
                              type="text"
                              value={editPrefKey}
                              onChange={(e) => setEditPrefKey(e.target.value)}
                              className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                            />
                            <select
                              value={editPrefCategory}
                              onChange={(e) =>
                                setEditPrefCategory(e.target.value as MemoryPreferenceCategory)
                              }
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                            >
                              <option value="workflow">Workflow</option>
                              <option value="communication">Communication</option>
                              <option value="schedule">Schedule</option>
                              <option value="technical">Technical</option>
                              <option value="personal">Personal</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            value={editPrefValue}
                            onChange={(e) => setEditPrefValue(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingPrefId(null)}
                              className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => savePreferenceEdit(pref.id)}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-xl bg-gradient-to-br ${catStyle.iconBg} flex items-center justify-center shrink-0 mt-0.5 shadow-sm`}
                            >
                              <ShieldCheck className="w-4 h-4 text-white" />
                            </div>
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                                <span
                                  className={
                                    pref.approved
                                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                      : 'text-amber-600 dark:text-amber-400 font-semibold'
                                  }
                                >
                                  {pref.approved ? 'Approved' : 'Awaiting Your Approval'}
                                </span>
                                <span aria-hidden="true" className="text-slate-400">
                                  ·
                                </span>
                                <span className={`${catStyle.accentText} font-medium`}>
                                  {catStyle.label}
                                </span>
                                <span aria-hidden="true" className="text-slate-400">
                                  ·
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  {pref.source === 'manual' ? 'User-Added' : 'Distilled from Chat'}
                                </span>
                              </div>
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {pref.key}
                              </h4>
                              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                {pref.value}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdatePreferences((prev) =>
                                  prev.map((p) =>
                                    p.id === pref.id
                                      ? {
                                          ...p,
                                          approved: !p.approved,
                                          approvedAt: !p.approved
                                            ? new Date().toISOString()
                                            : null,
                                        }
                                      : p,
                                  ),
                                )
                              }
                              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                pref.approved
                                  ? 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-amber-400 text-slate-700 dark:text-slate-200'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              {pref.approved ? 'Revoke' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              aria-label="Edit preference"
                              onClick={() => startEditingPreference(pref)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete preference"
                              onClick={() =>
                                onUpdatePreferences((prev) =>
                                  prev.filter((p) => p.id !== pref.id),
                                )
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PREVIOUS CONVERSATIONS */}
        {subTab === 'conversations' && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                  Previous Conversation Memory
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recall summaries, transcripts, and decisions from past chats, communication threads, and meeting notes.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={convoFilter}
                  onChange={(e) => setConvoFilter(e.target.value)}
                  placeholder="Filter conversations..."
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                {commsThreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCommsImport((v) => !v);
                      setShowManualDistill(false);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-400 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Import from Comms ({commsThreads.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowManualDistill((v) => !v);
                    setShowCommsImport(false);
                  }}
                  className="jarvis-btn-chromatic px-3.5 py-1.5 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Log Conversation
                </button>
              </div>
            </div>

            {showCommsImport && (
              <div className="animate-panel-enter rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/15 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Distill a Communication Agent Thread into Long-Term Memory
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCommsImport(false)}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>
                <div className="divide-y divide-emerald-200/70 dark:divide-emerald-900/40 rounded-lg border border-emerald-200/70 dark:border-emerald-900/40 bg-white dark:bg-slate-900 overflow-hidden">
                  {commsThreads.map((thread) => (
                    <div
                      key={thread.id}
                      className="p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {thread.contactName} — {thread.subject}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                          {thread.channel.toUpperCase()} · {thread.messages.length} messages
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isDistilling}
                        onClick={() => handleImportCommsThread(thread)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {isDistilling ? 'Distilling...' : 'Archive & Distill'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showManualDistill && (
              <div className="animate-panel-enter rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Paste meeting notes or a conversation excerpt — Jarvis will summarize takeaways, attach project decisions, extract pending tasks, and propose candidate preferences for your approval.
                </p>
                <textarea
                  rows={4}
                  value={manualTranscript}
                  onChange={(e) => setManualTranscript(e.target.value)}
                  placeholder="Paste conversation notes or transcript here..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualDistill(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!manualTranscript.trim() || isDistilling}
                    onClick={() => void runDistillation(manualTranscript, 'manual')}
                    className="jarvis-btn-chromatic px-4 py-1.5 rounded-lg disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {isDistilling ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Distill &amp; Archive
                  </button>
                </div>
              </div>
            )}

            {filteredConversations.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No archived conversations match your filter.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredConversations.map((c) => {
                  const chan = CHANNEL_STYLES[c.channel] ?? CHANNEL_STYLES.chat;
                  const isExpanded = expandedConvoId === c.id;
                  return (
                    <div
                      key={c.id}
                      className="p-4 space-y-2.5 hover:bg-slate-50/50 dark:hover:bg-slate-900/35 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl bg-gradient-to-br ${chan.iconBg} flex items-center justify-center shrink-0 mt-0.5 shadow-sm`}
                          >
                            <MessageSquareText className="w-4 h-4 text-white" />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {c.title}
                            </h4>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                              <span>{chan.label}</span>
                              {c.projectTag && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-sky-600 dark:text-sky-400 font-medium">
                                    {c.projectTag}
                                  </span>
                                </>
                              )}
                              {c.participants.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{c.participants.join(', ')}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>
                                {new Date(c.recordedAt).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const q = `Recall details, decisions, and follow-ups from "${c.title}"`;
                              setQuery(q);
                              void runRetrieval(q);
                            }}
                            className="px-3 py-1.5 rounded-lg border border-violet-200 dark:border-violet-800/80 bg-violet-50/70 dark:bg-violet-950/30 hover:border-violet-400 text-xs font-semibold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Recall
                          </button>
                          {c.transcriptPreview && (
                            <button
                              type="button"
                              aria-label="Toggle transcript excerpt"
                              onClick={() => setExpandedConvoId(isExpanded ? null : c.id)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Delete conversation memory"
                            onClick={() =>
                              onUpdateConversations((prev) =>
                                prev.filter((item) => item.id !== c.id),
                              )
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pl-11">
                        {c.summary}
                      </p>

                      {c.keyTakeaways.length > 0 && (
                        <ul className="space-y-1 pt-0.5 pl-11">
                          {c.keyTakeaways.map((t, idx) => (
                            <li key={idx} className="text-xs text-slate-600 dark:text-slate-400">
                              <span className="font-mono-tabular text-violet-500 mr-1.5">—</span>
                              {t}
                            </li>
                          ))}
                        </ul>
                      )}

                      {isExpanded && c.transcriptPreview && (
                        <div className="ml-11 mt-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                          {c.transcriptPreview}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MAINTAINED PROJECT CONTEXT */}
        {subTab === 'projects' && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                  Maintained Project Context
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Track milestones, recorded decisions, open questions, and stakeholders across active initiatives.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddProject((v) => !v)}
                className="jarvis-btn-chromatic px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Project Context
              </button>
            </div>

            {showAddProject && (
              <form
                onSubmit={handleAddProject}
                className="animate-panel-enter rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                <input
                  type="text"
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Project name"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={projMilestone}
                  onChange={(e) => setProjMilestone(e.target.value)}
                  placeholder="Current milestone"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={projSummary}
                  onChange={(e) => setProjSummary(e.target.value)}
                  placeholder="Project summary & scope"
                  className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={projStakeholders}
                  onChange={(e) => setProjStakeholders(e.target.value)}
                  placeholder="Stakeholders (comma-separated, e.g. Elena Vance, Marcus Chen)"
                  className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="md:col-span-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddProject(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="jarvis-btn-chromatic px-4 py-1.5 rounded-lg text-white text-xs font-semibold"
                  >
                    Create Project
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-4">
              {projects.map((proj) => {
                const isEditingMilestone = editingMilestoneId === proj.id;
                return (
                  <div
                    key={proj.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 shadow-sm flex items-center justify-center shrink-0">
                          <FolderKanban className="w-4 h-4 text-white" />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {proj.name}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                            <span
                              className={
                                proj.status === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : proj.status === 'on_hold'
                                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                    : 'text-sky-600 dark:text-sky-400 font-semibold'
                              }
                            >
                              Status: {proj.status.replace('_', ' ')}
                            </span>
                            {proj.stakeholders.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Stakeholders: {proj.stakeholders.join(', ')}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const q = `Give me a complete status recall for "${proj.name}" including milestone, decisions, open questions, and pending tasks.`;
                            setQuery(q);
                            void runRetrieval(q);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/30 hover:border-sky-400 text-xs font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Recall Context
                        </button>
                        <select
                          value={proj.status}
                          onChange={(e) =>
                            onUpdateProjects((prev) =>
                              prev.map((p) =>
                                p.id === proj.id
                                  ? {
                                      ...p,
                                      status: e.target.value as ProjectMemoryContext['status'],
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : p,
                              ),
                            )
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                        >
                          <option value="active">Active</option>
                          <option value="on_hold">On Hold</option>
                          <option value="completed">Completed</option>
                        </select>
                        <button
                          type="button"
                          aria-label="Delete project"
                          onClick={() =>
                            onUpdateProjects((prev) => prev.filter((p) => p.id !== proj.id))
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {proj.summary}
                    </p>

                    {/* Editable Current Milestone */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
                      {isEditingMilestone ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!milestoneDraft.trim()) return;
                            onUpdateProjects((prev) =>
                              prev.map((p) =>
                                p.id === proj.id
                                  ? {
                                      ...p,
                                      currentMilestone: milestoneDraft.trim(),
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : p,
                              ),
                            );
                            setEditingMilestoneId(null);
                          }}
                          className="flex-1 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={milestoneDraft}
                            onChange={(e) => setMilestoneDraft(e.target.value)}
                            className="flex-1 rounded-lg border border-sky-400 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMilestoneId(null)}
                            className="px-2 py-1.5 text-xs text-slate-500"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="text-slate-700 dark:text-slate-300">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              Current Milestone:{' '}
                            </span>
                            {proj.currentMilestone}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMilestoneId(proj.id);
                              setMilestoneDraft(proj.currentMilestone);
                            }}
                            className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" />
                            Update Milestone
                          </button>
                        </>
                      )}
                    </div>

                    {/* Decisions + Open Questions 2-Column Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                      {/* Recorded Decisions */}
                      <div className="space-y-2.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono-tabular">
                          Recorded Decisions ({proj.decisions.length})
                        </p>
                        {proj.decisions.length > 0 ? (
                          <ul className="space-y-1.5">
                            {proj.decisions.map((d, idx) => (
                              <li
                                key={idx}
                                className="text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2"
                              >
                                <span className="font-mono-tabular text-sky-600 dark:text-sky-400 shrink-0">
                                  {idx + 1}.
                                </span>
                                <span>{d}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No decisions logged yet.
                          </p>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const text = (decisionInputs[proj.id] ?? '').trim();
                            if (!text) return;
                            onUpdateProjects((prev) =>
                              prev.map((p) =>
                                p.id === proj.id
                                  ? {
                                      ...p,
                                      decisions: [text, ...p.decisions],
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : p,
                              ),
                            );
                            setDecisionInputs((prev) => ({ ...prev, [proj.id]: '' }));
                          }}
                          className="flex items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={decisionInputs[proj.id] ?? ''}
                            onChange={(e) =>
                              setDecisionInputs((prev) => ({
                                ...prev,
                                [proj.id]: e.target.value,
                              }))
                            }
                            placeholder="Log a new project decision..."
                            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                          >
                            Log Decision
                          </button>
                        </form>
                      </div>

                      {/* Open Questions */}
                      <div className="space-y-2.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono-tabular">
                          Open Questions ({proj.openQuestions.length})
                        </p>
                        {proj.openQuestions.length > 0 ? (
                          <ul className="space-y-1.5">
                            {proj.openQuestions.map((qText, idx) => (
                              <li
                                key={idx}
                                className="text-xs text-slate-700 dark:text-slate-300 flex items-start justify-between gap-2"
                              >
                                <span className="flex items-start gap-1.5">
                                  <HelpCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                                  <span>{qText}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateProjects((prev) =>
                                      prev.map((p) =>
                                        p.id === proj.id
                                          ? {
                                              ...p,
                                              openQuestions: p.openQuestions.filter(
                                                (_, i) => i !== idx,
                                              ),
                                              updatedAt: new Date().toISOString(),
                                            }
                                          : p,
                                      ),
                                    )
                                  }
                                  className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                  Resolve
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No open questions remaining.
                          </p>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const text = (questionInputs[proj.id] ?? '').trim();
                            if (!text) return;
                            onUpdateProjects((prev) =>
                              prev.map((p) =>
                                p.id === proj.id
                                  ? {
                                      ...p,
                                      openQuestions: [text, ...p.openQuestions],
                                      updatedAt: new Date().toISOString(),
                                    }
                                  : p,
                              ),
                            );
                            setQuestionInputs((prev) => ({ ...prev, [proj.id]: '' }));
                          }}
                          className="flex items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={questionInputs[proj.id] ?? ''}
                            onChange={(e) =>
                              setQuestionInputs((prev) => ({
                                ...prev,
                                [proj.id]: e.target.value,
                              }))
                            }
                            placeholder="Track an open question or blocker..."
                            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-500 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                          >
                            Add Question
                          </button>
                        </form>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: REMEMBERED PENDING TASKS */}
        {subTab === 'pending' && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                  Remembered Pending Tasks &amp; Commitments
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {openTodos.length} open to-dos · {reminders.length} reminders ·{' '}
                  {pendingOutboundDrafts.length} pending approvals
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const q =
                    'List my highest-priority pending tasks, upcoming reminders, and any project blockers I should handle first.';
                  setQuery(q);
                  void runRetrieval(q);
                }}
                className="px-3.5 py-2 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 hover:border-amber-400 text-xs font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Prioritize Pending Tasks
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTaskTitle.trim()) return;
                onAddTodo(newTaskTitle.trim(), newTaskPriority);
                setNewTaskTitle('');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Remember a new pending task..."
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TodoItem['priority'])}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="high">High Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="low">Low Priority</option>
              </select>
              <button
                type="submit"
                className="jarvis-btn-chromatic px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Remember Task
              </button>
            </form>

            {/* Priority Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'all', label: `All Priorities (${openTodos.length})` },
                    { id: 'high', label: 'High' },
                    { id: 'medium', label: 'Medium' },
                    { id: 'low', label: 'Low' },
                  ] as { id: PriorityFilter; label: string }[]
                ).map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setPriorityFilter(pf.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      priorityFilter === pf.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {pf.label}
                  </button>
                ))}
              </div>
              {completedTodos.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCompletedTasks((v) => !v)}
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-mono-tabular"
                >
                  {showCompletedTasks ? 'Hide' : 'Show'} Completed ({completedTodos.length})
                </button>
              )}
            </div>

            {filteredOpenTodos.length === 0 &&
            reminders.length === 0 &&
            pendingOutboundDrafts.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-600 dark:text-emerald-400" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No pending tasks or commitments matching this filter.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredOpenTodos.map((todo) => {
                  const priorityColor =
                    todo.priority === 'high'
                      ? 'text-rose-600 dark:text-rose-400'
                      : todo.priority === 'medium'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-sky-600 dark:text-sky-400';
                  return (
                    <div
                      key={todo.id}
                      className="p-3.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {todo.title}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                          To-Do ·{' '}
                          <span className={`${priorityColor} font-semibold capitalize`}>
                            {todo.priority} priority
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleTodo(todo.id)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Complete
                      </button>
                    </div>
                  );
                })}

                {reminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs bg-indigo-50/35 dark:bg-indigo-950/15"
                  >
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {rem.title}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                          Scheduled Reminder · {rem.when}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}

                {pendingOutboundDrafts.map((draft) => (
                  <div
                    key={draft.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs bg-amber-50/45 dark:bg-amber-950/20"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        Pending {draft.channel.toUpperCase()} Approval to {draft.recipientName}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">{draft.subject}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {showCompletedTasks && completedTodos.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Completed Tasks ({completedTodos.length})
                </p>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {completedTodos.map((todo) => (
                    <div
                      key={todo.id}
                      className="p-3 flex items-center justify-between gap-3 text-xs bg-slate-50/60 dark:bg-slate-950/40"
                    >
                      <span className="line-through text-slate-500 dark:text-slate-400">
                        {todo.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleTodo(todo.id)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reopen
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: LIVE INJECTED BRAIN CONTEXT TRANSPARENCY */}
        {subTab === 'context' && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-fuchsia-600 shadow-sm flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
                    Active Memory Context Injected into Jarvis
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Exact user-approved context shared across HUD, Chat Mode, Comms, Vision, Automation, and Multi-Agent workflows.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyBrainContext}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-rose-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedContext ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied Context
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="w-3.5 h-3.5 text-rose-500" />
                    Copy Context
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-[440px] overflow-y-auto leading-relaxed">
              {liveMemoryPromptPreview || '(No approved long-term memories active yet.)'}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
};
