import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellPlus,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ListTodo,
  Loader2,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Sunrise,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AndroidDeviceState,
  AttentionAlert,
  CalendarReminder,
  CommConversation,
  JarvisSettings,
  MemoryPreference,
  MorningBriefingReport,
  PendingCommDraft,
  ProactiveActionType,
  ProactiveContextApprovals,
  ProactiveNotificationAlert,
  ProactiveSweepResult,
  ProjectMemoryContext,
  RecurringReminder,
  TodoItem,
} from '../types/jarvis';
import {
  PROACTIVE_CONTEXT_SCOPES,
  buildApprovedContextPayload,
  buildMorningBriefingMarkdown,
  collectImportantNotifications,
  detectDefaultBriefingType,
} from '../lib/proactiveIntelligenceEngine';
import {
  getActiveBrainLabel,
  routeProactiveAnalyze,
  routeProactiveBriefing,
} from '../lib/aiBrainRouter';

export interface QueuedProactiveAction {
  kind: 'open' | 'briefing' | 'sweep' | 'notifications';
  briefingType?: 'morning' | 'midday' | 'evening';
  nonce: number;
}

interface ProactiveIntelligencePanelProps {
  settings: JarvisSettings;
  systemInstruction: string;
  approvals: ProactiveContextApprovals;
  onChangeApprovals: React.Dispatch<React.SetStateAction<ProactiveContextApprovals>>;
  morningBriefing: MorningBriefingReport | null;
  onChangeMorningBriefing: React.Dispatch<React.SetStateAction<MorningBriefingReport | null>>;
  proactiveSweep: ProactiveSweepResult | null;
  onChangeProactiveSweep: React.Dispatch<React.SetStateAction<ProactiveSweepResult | null>>;
  todos: TodoItem[];
  onToggleTodo: (id: string) => void;
  reminders: CalendarReminder[];
  recurringReminders: RecurringReminder[];
  projectContexts: ProjectMemoryContext[];
  memoryPreferences: MemoryPreference[];
  commConversations: CommConversation[];
  pendingCommDrafts: PendingCommDraft[];
  androidDevice: AndroidDeviceState;
  attentionAlerts: AttentionAlert[];
  onSaveReminder: (title: string, when: string) => void;
  onSaveBriefingNote: (title: string, markdown: string) => void;
  onExecuteAction: (actionType: ProactiveActionType, payload: string) => void;
  speakText: (text: string) => void;
  queuedAction: QueuedProactiveAction | null;
  onConsumeQueuedAction: () => void;
}

type ProactiveSubTab = 'briefing' | 'tasks' | 'notifications' | 'actions';

export const ProactiveIntelligencePanel: React.FC<ProactiveIntelligencePanelProps> = ({
  settings,
  systemInstruction,
  approvals,
  onChangeApprovals,
  morningBriefing,
  onChangeMorningBriefing,
  proactiveSweep,
  onChangeProactiveSweep,
  todos,
  onToggleTodo,
  reminders,
  recurringReminders,
  projectContexts,
  memoryPreferences,
  commConversations,
  pendingCommDrafts,
  androidDevice,
  attentionAlerts,
  onSaveReminder,
  onSaveBriefingNote,
  onExecuteAction,
  speakText,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [subTab, setSubTab] = useState<ProactiveSubTab>('briefing');
  const [briefingType, setBriefingType] = useState<'morning' | 'midday' | 'evening'>(() =>
    detectDefaultBriefingType(),
  );
  const [isGeneratingBriefing, setIsGeneratingBriefing] = useState(false);
  const [isRunningSweep, setIsRunningSweep] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedBriefing, setCopiedBriefing] = useState(false);
  const [savedBriefingReminderKeys, setSavedBriefingReminderKeys] = useState<Record<string, boolean>>({});
  const [dismissedNotifIds, setDismissedNotifIds] = useState<Record<string, boolean>>({});
  const [severityFilter, setSeverityFilter] = useState<'all' | 'urgent' | 'important' | 'info'>('all');
  const [completedBriefingActions, setCompletedBriefingActions] = useState<Record<string, boolean>>({});

  const lastNonceRef = useRef<number>(0);

  const snapshotInput = useMemo(
    () => ({
      approvals,
      todos,
      reminders,
      recurringReminders,
      projectContexts,
      memoryPreferences,
      commConversations,
      pendingCommDrafts,
      androidDevice,
      attentionAlerts,
      activeProtocol: settings.activeProtocol,
      cityLabel: settings.deviceLocation?.city,
    }),
    [
      approvals,
      todos,
      reminders,
      recurringReminders,
      projectContexts,
      memoryPreferences,
      commConversations,
      pendingCommDrafts,
      androidDevice,
      attentionAlerts,
      settings.activeProtocol,
      settings.deviceLocation?.city,
    ],
  );

  const liveNotifications = useMemo(
    () =>
      collectImportantNotifications(snapshotInput).filter((n) => !dismissedNotifIds[n.id]),
    [snapshotInput, dismissedNotifIds],
  );

  const filteredNotifications = useMemo(
    () =>
      severityFilter === 'all'
        ? liveNotifications
        : liveNotifications.filter((n) => n.severity === severityFilter),
    [liveNotifications, severityFilter],
  );

  const openTodos = useMemo(() => todos.filter((t) => !t.completed), [todos]);
  const highPriorityOpenTodos = useMemo(
    () => openTodos.filter((t) => t.priority === 'high'),
    [openTodos],
  );
  const pendingDrafts = useMemo(
    () => pendingCommDrafts.filter((d) => d.status === 'pending_approval'),
    [pendingCommDrafts],
  );
  const approvedPreferencesCount = useMemo(
    () => memoryPreferences.filter((p) => p.approved).length,
    [memoryPreferences],
  );
  const urgentNotificationsCount = useMemo(
    () => liveNotifications.filter((n) => n.severity === 'urgent').length,
    [liveNotifications],
  );
  const activeProjectOpenQuestions = useMemo(
    () =>
      projectContexts
        .filter((p) => p.status === 'active')
        .flatMap((p) =>
          p.openQuestions.map((q) => ({ projectName: p.name, milestone: p.currentMilestone, question: q })),
        ),
    [projectContexts],
  );

  const grantedScopeCount = useMemo(
    () => Object.values(approvals).filter(Boolean).length,
    [approvals],
  );

  const scopeItemCounts: Record<keyof ProactiveContextApprovals, number> = useMemo(
    () => ({
      tasksAndReminders: openTodos.length + reminders.length + activeProjectOpenQuestions.length,
      approvedPreferences: approvedPreferencesCount,
      communications:
        commConversations.filter((c) => c.unread || c.importance === 'urgent' || c.importance === 'action_required')
          .length + pendingDrafts.length,
      phoneNotifications: androidDevice.notifications.filter((n) => !n.read).length,
      automationAlerts: attentionAlerts.filter((a) => a.status === 'unread').length,
    }),
    [
      openTodos.length,
      reminders.length,
      activeProjectOpenQuestions.length,
      approvedPreferencesCount,
      commConversations,
      pendingDrafts.length,
      androidDevice.notifications,
      attentionAlerts,
    ],
  );

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const handleGenerateBriefing = async (
    targetType: 'morning' | 'midday' | 'evening' = briefingType,
  ) => {
    if (isGeneratingBriefing) return;
    setErrorMsg(null);
    setBriefingType(targetType);
    setIsGeneratingBriefing(true);
    try {
      const { approvedContextScopes, approvedContextText } =
        buildApprovedContextPayload(snapshotInput);
      const report = await routeProactiveBriefing({
        settings,
        briefingType: targetType,
        localTimeText: new Date().toLocaleString([], {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        approvedContextScopes,
        approvedContextText,
        systemInstruction,
      });
      onChangeMorningBriefing(report);
      setSavedBriefingReminderKeys({});
      setCompletedBriefingActions({});
      showNotice(
        `${targetType.charAt(0).toUpperCase() + targetType.slice(1)} briefing ready from ${approvedContextScopes.length} approved context scopes.`,
      );
      if (settings.voiceFeedback && report.spokenBriefing) {
        speakText(report.spokenBriefing);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate briefing.');
    } finally {
      setIsGeneratingBriefing(false);
    }
  };

  const handleRunProactiveSweep = async () => {
    if (isRunningSweep) return;
    setErrorMsg(null);
    setIsRunningSweep(true);
    try {
      const { approvedContextScopes, approvedContextText } =
        buildApprovedContextPayload(snapshotInput);
      const sweep = await routeProactiveAnalyze({
        settings,
        localTimeText: new Date().toLocaleString([], {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        approvedContextScopes,
        approvedContextText,
        systemInstruction,
      });
      onChangeProactiveSweep(sweep);
      showNotice(
        `Proactive sweep complete: ${sweep.usefulReminders.length} reminders and ${sweep.nextActions.length} next actions identified.`,
      );
      if (settings.voiceFeedback && sweep.spokenDigest) {
        speakText(sweep.spokenDigest);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Proactive intelligence sweep failed.');
    } finally {
      setIsRunningSweep(false);
    }
  };

  const queuedHandlersRef = useRef({
    onConsumeQueuedAction,
    handleGenerateBriefing,
    handleRunProactiveSweep,
  });
  queuedHandlersRef.current = {
    onConsumeQueuedAction,
    handleGenerateBriefing,
    handleRunProactiveSweep,
  };

  useEffect(() => {
    if (!queuedAction || queuedAction.nonce === lastNonceRef.current) return;
    lastNonceRef.current = queuedAction.nonce;
    queuedHandlersRef.current.onConsumeQueuedAction();

    if (queuedAction.kind === 'briefing') {
      setSubTab('briefing');
      const target = queuedAction.briefingType ?? detectDefaultBriefingType();
      void queuedHandlersRef.current.handleGenerateBriefing(target);
    } else if (queuedAction.kind === 'sweep') {
      setSubTab('actions');
      void queuedHandlersRef.current.handleRunProactiveSweep();
    } else if (queuedAction.kind === 'notifications') {
      setSubTab('notifications');
    }
  }, [queuedAction]);

  const handleCopyBriefing = async () => {
    if (!morningBriefing) return;
    try {
      await navigator.clipboard.writeText(buildMorningBriefingMarkdown(morningBriefing));
      setCopiedBriefing(true);
      showNotice('Briefing copied as Markdown.');
      window.setTimeout(() => setCopiedBriefing(false), 2000);
    } catch {
      setErrorMsg('Clipboard access is unavailable in this browser context.');
    }
  };

  const handleDownloadBriefing = () => {
    if (!morningBriefing) return;
    const md = buildMorningBriefingMarkdown(morningBriefing);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-${morningBriefing.briefingType}-briefing-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('Briefing exported as Markdown.');
  };

  const handleSaveBriefingToNotes = () => {
    if (!morningBriefing) return;
    const title = `${morningBriefing.briefingType.charAt(0).toUpperCase() + morningBriefing.briefingType.slice(1)} Briefing · ${new Date(morningBriefing.generatedAt).toLocaleDateString()}`;
    onSaveBriefingNote(title, buildMorningBriefingMarkdown(morningBriefing));
    showNotice('Briefing saved to Jarvis Notes.');
  };

  const handleSaveSweepReminder = (reminderId: string, title: string, when: string) => {
    onSaveReminder(title, when);
    onChangeProactiveSweep((prev) =>
      prev
        ? {
            ...prev,
            usefulReminders: prev.usefulReminders.map((r) =>
              r.id === reminderId ? { ...r, saved: true } : r,
            ),
          }
        : prev,
    );
    showNotice(`Reminder scheduled: ${title} (${when})`);
  };

  const handleDismissSweepReminder = (reminderId: string) => {
    onChangeProactiveSweep((prev) =>
      prev
        ? {
            ...prev,
            usefulReminders: prev.usefulReminders.filter((r) => r.id !== reminderId),
          }
        : prev,
    );
  };

  const handleRunSweepAction = (
    actionId: string,
    actionType: ProactiveActionType,
    actionPayload: string,
    title: string,
  ) => {
    onExecuteAction(actionType, actionPayload);
    onChangeProactiveSweep((prev) =>
      prev
        ? {
            ...prev,
            nextActions: prev.nextActions.map((a) =>
              a.id === actionId ? { ...a, completed: true } : a,
            ),
          }
        : prev,
    );
    showNotice(`Executed: ${title}`);
  };

  const severityTone = (severity: ProactiveNotificationAlert['severity']) => {
    if (severity === 'urgent') return 'text-rose-600 dark:text-rose-400';
    if (severity === 'important') return 'text-amber-600 dark:text-amber-400';
    return 'text-cyan-600 dark:text-cyan-400';
  };

  const priorityTone = (priority: 'high' | 'medium' | 'low') => {
    if (priority === 'high') return 'text-rose-600 dark:text-rose-400';
    if (priority === 'medium') return 'text-amber-600 dark:text-amber-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Proactive Intelligence Agent</span>
              <span className="text-slate-400 dark:text-slate-600">·</span>
              <span className="text-slate-500 dark:text-slate-400 normal-case tracking-normal">
                {getActiveBrainLabel(settings)}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Daily Briefings, Pending Tasks &amp; Approved-Context Actions
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Monitors only the context scopes you approve to surface pending tasks, schedule useful
              reminders, alert you to urgent notifications, and prepare executive briefings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleGenerateBriefing(briefingType)}
              disabled={isGeneratingBriefing}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white px-4 py-2 text-sm font-medium transition-colors"
            >
              {isGeneratingBriefing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sunrise className="w-4 h-4" />
              )}
              <span>Prepare {briefingType.charAt(0).toUpperCase() + briefingType.slice(1)} Briefing</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunProactiveSweep()}
              disabled={isRunningSweep}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 disabled:opacity-60 text-slate-800 dark:text-slate-200 px-3.5 py-2 text-sm font-medium transition-colors"
            >
              {isRunningSweep ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>Run Proactive Sweep</span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-5 pt-5 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Open Pending Tasks</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {openTodos.length}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {highPriorityOpenTodos.length} high priority · {pendingDrafts.length} drafts
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Important Notifications</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {liveNotifications.length}
              </span>
              <span
                className={`text-xs ${
                  urgentNotificationsCount > 0
                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {urgentNotificationsCount > 0 ? `${urgentNotificationsCount} urgent` : 'No urgent alerts'}
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Active Reminders</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {reminders.length + recurringReminders.filter((r) => r.enabled).length}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {reminders.length} scheduled · {recurringReminders.filter((r) => r.enabled).length} recurring
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Approved Context Scopes</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {grantedScopeCount}/5
              </span>
              <span className="text-xs text-emerald-600 dark:text-emerald-400">
                Strict opt-in enforced
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Status / Error Banner */}
      {errorMsg && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="rounded-lg border border-cyan-300/80 dark:border-cyan-900/70 bg-cyan-50/70 dark:bg-cyan-950/30 px-4 py-2.5 flex items-center gap-2 text-sm text-cyan-900 dark:text-cyan-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            { id: 'briefing', label: 'Morning Briefing', icon: Sunrise },
            {
              id: 'tasks',
              label: `Pending Tasks & Reminders (${openTodos.length})`,
              icon: ListTodo,
            },
            {
              id: 'notifications',
              label: `Important Notifications (${liveNotifications.length})`,
              icon: Bell,
            },
            {
              id: 'actions',
              label: `Next Actions & Approved Context (${grantedScopeCount}/5)`,
              icon: ShieldCheck,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? 'border-cyan-500 text-cyan-600 dark:text-cyan-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MORNING / MIDDAY / EVENING BRIEFING */}
      {subTab === 'briefing' && (
        <div className="space-y-5">
          {/* Briefing Controls Bar */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                Briefing Window
              </span>
              {(
                [
                  { id: 'morning', label: 'Morning', icon: Sunrise },
                  { id: 'midday', label: 'Midday', icon: Sun },
                  { id: 'evening', label: 'Evening', icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = briefingType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBriefingType(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                      active
                        ? 'border-cyan-500/70 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {morningBriefing && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => speakText(morningBriefing.spokenBriefing || morningBriefing.executiveOverview)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Read Aloud</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyBriefing()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedBriefing ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedBriefing ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBriefing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export .md</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveBriefingToNotes}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save to Notes</span>
                </button>
              </div>
            )}
          </div>

          {!morningBriefing ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1018] p-10 text-center space-y-3">
              <Sunrise className="w-8 h-8 text-cyan-500 mx-auto" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No Briefing Prepared Yet
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Generate a personalized executive briefing combining your open tasks, active project
                milestones, urgent notifications, and approved long-term preferences.
              </p>
              <button
                type="button"
                onClick={() => void handleGenerateBriefing(briefingType)}
                disabled={isGeneratingBriefing}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white px-4 py-2 text-sm font-medium transition-colors"
              >
                {isGeneratingBriefing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>Prepare {briefingType.charAt(0).toUpperCase() + briefingType.slice(1)} Briefing Now</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Executive Overview Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {morningBriefing.briefingType.toUpperCase()} BRIEFING ·{' '}
                      {new Date(morningBriefing.generatedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · Scopes: {morningBriefing.approvedContextScopes.join(', ') || 'Baseline'}
                    </div>
                    <h3 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100">
                      {morningBriefing.headline}
                    </h3>
                    <p className="text-sm font-medium text-cyan-700 dark:text-cyan-400">
                      {morningBriefing.greeting}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onExecuteAction('activate_protocol', morningBriefing.recommendedProtocol);
                      showNotice(`Activated ${morningBriefing.recommendedProtocol.toUpperCase()} protocol.`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-50/70 dark:bg-cyan-950/30 hover:bg-cyan-100/70 dark:hover:bg-cyan-900/40 px-3 py-1.5 text-xs font-medium text-cyan-800 dark:text-cyan-300 shrink-0"
                  >
                    <span>Apply Protocol: {morningBriefing.recommendedProtocol.toUpperCase()}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {morningBriefing.executiveOverview}
                </p>
              </div>

              {/* Top Priorities + Alerts & Pending Digest Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Top Priorities
                  </h4>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {morningBriefing.topPriorities.map((item, idx) => (
                      <div key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {idx + 1}. {item.title}
                          </span>
                          <span className="text-xs font-mono-tabular text-cyan-600 dark:text-cyan-400 shrink-0">
                            {item.dueOrWindow}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {item.whyItMatters}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-2.5">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Pending Tasks Digest
                    </h4>
                    <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                      {morningBriefing.pendingTasksDigest.map((line, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-2.5">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Important Alerts Summary
                    </h4>
                    <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                      {morningBriefing.importantAlertsSummary.map((line, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Bell className="w-4 h-4 mt-0.5 shrink-0 text-amber-500" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* Useful Reminders from Briefing */}
              {morningBriefing.usefulReminders.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Useful Reminders Recommended for Today
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      One-click save to Jarvis Reminders
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {morningBriefing.usefulReminders.map((rem, idx) => {
                      const key = `${rem.title}-${rem.when}-${idx}`;
                      const saved = Boolean(savedBriefingReminderKeys[key]);
                      return (
                        <div
                          key={key}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {rem.title}
                            </div>
                            <div className="text-xs text-cyan-600 dark:text-cyan-400 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{rem.when}</span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {rem.reason}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={saved}
                            onClick={() => {
                              onSaveReminder(rem.title, rem.when);
                              setSavedBriefingReminderKeys((prev) => ({ ...prev, [key]: true }));
                              showNotice(`Reminder added: ${rem.title} (${rem.when})`);
                            }}
                            className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors ${
                              saved
                                ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500/60'
                            }`}
                          >
                            {saved ? <Check className="w-3.5 h-3.5" /> : <BellPlus className="w-3.5 h-3.5" />}
                            <span>{saved ? 'Saved' : 'Save'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Suggested Next Actions from Briefing */}
              {morningBriefing.suggestedNextActions.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Suggested Next Actions (Approved Context)
                  </h4>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {morningBriefing.suggestedNextActions.map((act, idx) => {
                      const key = `brief-act-${idx}`;
                      const done = Boolean(completedBriefingActions[key]);
                      return (
                        <div
                          key={key}
                          className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className={`font-semibold uppercase ${priorityTone(act.priority)}`}>
                                {act.priority}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-slate-500 dark:text-slate-400">
                                Approved Context: {act.approvedContextUsed.join(', ') || 'Workspace'}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {act.title}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {act.rationale}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onExecuteAction(act.actionType, act.actionPayload);
                              setCompletedBriefingActions((prev) => ({ ...prev, [key]: true }));
                              showNotice(`Triggered: ${act.actionLabel}`);
                            }}
                            className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                              done
                                ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                                : 'border-cyan-500/50 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/40'
                            }`}
                          >
                            <span>{done ? 'Executed' : act.actionLabel}</span>
                            {done ? <Check className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PENDING TASKS & USEFUL REMINDERS */}
      {subTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Live Pending Tasks Audit */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Open Pending Tasks ({openTodos.length})
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Live workspace queue
                </span>
              </div>

              {openTodos.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  All tasks in your queue are complete.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {openTodos.map((todo) => (
                    <div
                      key={todo.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {todo.title}
                        </div>
                        <div className="text-xs flex items-center gap-2 mt-0.5">
                          <span className={`uppercase font-medium ${priorityTone(todo.priority)}`}>
                            {todo.priority} priority
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                            Added {new Date(todo.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onSaveReminder(todo.title, 'Today 5:00 PM');
                            showNotice(`Reminder added for "${todo.title}".`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <BellPlus className="w-3.5 h-3.5" />
                          <span>Remind</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onToggleTodo(todo.id);
                            showNotice(`Marked done: ${todo.title}`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Done</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Pending Drafts & Active Project Open Questions */}
            {(pendingDrafts.length > 0 || activeProjectOpenQuestions.length > 0) && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Other Pending Commitments
                </h3>
                {pendingDrafts.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Outbound Drafts Awaiting Send Approval ({pendingDrafts.length})
                    </div>
                    {pendingDrafts.map((d) => (
                      <div
                        key={d.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {d.recipientName} · {d.subject || d.channel.toUpperCase()}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                            {d.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onExecuteAction('open_comms', `Approve or edit draft to ${d.recipientName}`)
                          }
                          className="shrink-0 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                        >
                          <span>Review</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {activeProjectOpenQuestions.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Active Project Open Questions ({activeProjectOpenQuestions.length})
                    </div>
                    {activeProjectOpenQuestions.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">
                            {item.projectName} · {item.milestone}
                          </div>
                          <div className="text-sm text-slate-800 dark:text-slate-200">
                            {item.question}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onExecuteAction('open_memory', `Review project context for ${item.projectName}`)
                          }
                          className="shrink-0 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                        >
                          <span>Memory</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: AI Useful Reminder Suggestions & Task Insights */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Useful Reminder Suggestions
                </h3>
                <button
                  type="button"
                  onClick={() => void handleRunProactiveSweep()}
                  disabled={isRunningSweep}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline disabled:opacity-50"
                >
                  {isRunningSweep ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Refresh Sweep</span>
                </button>
              </div>

              {!proactiveSweep ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-5 text-center space-y-2.5">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Run a Proactive Sweep to detect unscheduled deadlines, follow-ups, and practical
                    reminders from your approved context.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleRunProactiveSweep()}
                    disabled={isRunningSweep}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-3 py-1.5 text-xs font-medium"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Analyze Pending Tasks &amp; Reminders</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {proactiveSweep.usefulReminders.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      All suggested reminders from this sweep have been processed.
                    </p>
                  ) : (
                    proactiveSweep.usefulReminders.map((rem) => (
                      <div
                        key={rem.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {rem.title}
                            </div>
                            <div className="text-xs text-cyan-600 dark:text-cyan-400 mt-0.5">
                              {rem.when} · {rem.contextSource}
                            </div>
                          </div>
                          {!rem.saved && (
                            <button
                              type="button"
                              onClick={() => handleDismissSweepReminder(rem.id)}
                              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                              aria-label="Dismiss reminder suggestion"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{rem.reason}</p>
                        <button
                          type="button"
                          disabled={rem.saved}
                          onClick={() => handleSaveSweepReminder(rem.id, rem.title, rem.when)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors ${
                            rem.saved
                              ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-cyan-500/50 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/40'
                          }`}
                        >
                          {rem.saved ? <Check className="w-3.5 h-3.5" /> : <BellPlus className="w-3.5 h-3.5" />}
                          <span>{rem.saved ? 'Saved to Reminders' : 'Save to Reminders'}</span>
                        </button>
                      </div>
                    ))
                  )}

                  {proactiveSweep.pendingTaskInsights.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        AI Task Prioritization Insights
                      </div>
                      {proactiveSweep.pendingTaskInsights.map((ins, i) => (
                        <div key={i} className="text-xs space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className={`font-semibold uppercase ${priorityTone(ins.urgency)}`}>
                              {ins.urgency}
                            </span>
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {ins.taskTitle}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400">{ins.recommendation}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: IMPORTANT NOTIFICATIONS RADAR */}
      {subTab === 'notifications' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['all', 'urgent', 'important', 'info'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setSeverityFilter(level)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                    severityFilter === level
                      ? 'border-cyan-500/70 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {level.charAt(0).toUpperCase() + level.slice(1)}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Aggregating only enabled scopes ({grantedScopeCount}/5 active)
            </div>
          </div>

          {filteredNotifications.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1018] p-10 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No Unread Important Notifications
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                All notifications within your currently approved context scopes are clear.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredNotifications.map((alert) => (
                <div
                  key={alert.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold uppercase ${severityTone(alert.severity)}`}>
                        {alert.severity}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {alert.source}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                        {alert.timestamp}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{alert.detail}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onExecuteAction(alert.actionType, alert.actionPayload)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-50/70 dark:bg-cyan-950/30 hover:bg-cyan-100 dark:hover:bg-cyan-900/40 px-3 py-1.5 text-xs font-medium text-cyan-800 dark:text-cyan-300"
                    >
                      <span>{alert.actionLabel}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDismissedNotifIds((prev) => ({ ...prev, [alert.id]: true }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Ack</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SUGGESTED NEXT ACTIONS & USER-APPROVED CONTEXT CONTROLS */}
      {subTab === 'actions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Suggested Next Actions */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Suggested Next Actions Based on Approved Context
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Every suggestion cites the exact approved scopes used to derive it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunProactiveSweep()}
                  disabled={isRunningSweep}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white px-3 py-1.5 text-xs font-medium shrink-0"
                >
                  {isRunningSweep ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Generate Actions</span>
                </button>
              </div>

              {!proactiveSweep ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Run a Proactive Sweep to generate prioritized next actions grounded exclusively
                    in the context scopes you approve on the right.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    {proactiveSweep.headline} · Scopes:{' '}
                    {proactiveSweep.approvedContextScopes.join(', ') || 'None'}
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {proactiveSweep.nextActions.map((act) => (
                      <div
                        key={act.id}
                        className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className={`font-semibold uppercase ${priorityTone(act.priority)}`}>
                              {act.priority}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              Approved Context: {act.approvedContextUsed.join(', ')}
                            </span>
                          </div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {act.title}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {act.rationale}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleRunSweepAction(
                              act.id,
                              act.actionType,
                              act.actionPayload,
                              act.title,
                            )
                          }
                          className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                            act.completed
                              ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-cyan-500/50 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/40'
                          }`}
                        >
                          <span>{act.completed ? 'Executed' : act.actionLabel}</span>
                          {act.completed ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Approved Context Scope Toggles */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>User-Approved Context Scopes</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Toggle any domain off to immediately exclude its data from live notification
                  alerts, proactive sweeps, and morning briefings.
                </p>
              </div>

              <div className="space-y-2.5">
                {PROACTIVE_CONTEXT_SCOPES.map((scope) => {
                  const enabled = approvals[scope.key];
                  const count = scopeItemCounts[scope.key];
                  return (
                    <div
                      key={scope.key}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {scope.label}
                          </span>
                        </div>
                        <div className="text-xs font-mono-tabular">
                          <span
                            className={
                              enabled
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-slate-500 dark:text-slate-500'
                            }
                          >
                            {enabled ? 'Approved' : 'Excluded'}
                          </span>
                          <span className="text-slate-400 dark:text-slate-600"> · </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {count} live {count === 1 ? 'item' : 'items'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {scope.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() =>
                          onChangeApprovals((prev) => ({
                            ...prev,
                            [scope.key]: !prev[scope.key],
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          enabled ? 'bg-cyan-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
