import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AttentionAlert,
  AutomationActionKind,
  AutomationConditionMetric,
  AutomationRunLog,
  AutomationScheduleKind,
  AutomationTask,
  ConditionMonitor,
  JarvisSettings,
  RecurringReminder,
  ReminderRecurrence,
} from '../types/jarvis';
import {
  computeNextReminderAt,
  evaluateConditionMetric,
  formatActionKindLabel,
  formatConditionMetricLabel,
  formatRecurrenceSummary,
  formatScheduleSummary,
  type AutomationWorkspaceSnapshot,
} from '../lib/automationEngine';
import { routeAutomationParseRule, type ParsedAutomationRule } from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

export interface QueuedAutomationAction {
  kind: 'open' | 'attention' | 'compose';
  instruction?: string;
  nonce: number;
}

type AutoSubTab = 'attention' | 'tasks' | 'reminders' | 'monitors' | 'logs';

interface AutomationAgentPanelProps {
  tasks: AutomationTask[];
  onUpdateTasks: (updater: (prev: AutomationTask[]) => AutomationTask[]) => void;
  reminders: RecurringReminder[];
  onUpdateReminders: (updater: (prev: RecurringReminder[]) => RecurringReminder[]) => void;
  monitors: ConditionMonitor[];
  onUpdateMonitors: (updater: (prev: ConditionMonitor[]) => ConditionMonitor[]) => void;
  alerts: AttentionAlert[];
  onUpdateAlerts: (updater: (prev: AttentionAlert[]) => AttentionAlert[]) => void;
  logs: AutomationRunLog[];
  onClearLogs: () => void;
  workspaceSnapshot: AutomationWorkspaceSnapshot;
  settings: JarvisSettings;
  systemPrompt: string;
  onRunScheduledTaskNow: (task: AutomationTask) => void;
  onTriggerReminderNow: (rem: RecurringReminder) => void;
  onEvaluateMonitorsNow: () => number;
  onApproveAlertAction: (alert: AttentionAlert) => void;
  queuedAction: QueuedAutomationAction | null;
  onConsumeQueuedAction: () => void;
}

export const AutomationAgentPanel: React.FC<AutomationAgentPanelProps> = ({
  tasks,
  onUpdateTasks,
  reminders,
  onUpdateReminders,
  monitors,
  onUpdateMonitors,
  alerts,
  onUpdateAlerts,
  logs,
  onClearLogs,
  workspaceSnapshot,
  settings,
  systemPrompt,
  onRunScheduledTaskNow,
  onTriggerReminderNow,
  onEvaluateMonitorsNow,
  onApproveAlertAction,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const unreadAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'unread'),
    [alerts],
  );

  const [subTab, setSubTab] = useState<AutoSubTab>(
    unreadAlerts.length > 0 ? 'attention' : 'tasks',
  );

  // AI Natural-Language Rule Composer
  const [nlInput, setNlInput] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedDraft, setParsedDraft] = useState<ParsedAutomationRule | null>(null);

  // Manual Creation Drawers
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskSchedule, setNewTaskSchedule] = useState<AutomationScheduleKind>('daily');
  const [newTaskTime, setNewTaskTime] = useState('09:00');
  const [newTaskInterval, setNewTaskInterval] = useState(60);
  const [newTaskActionKind, setNewTaskActionKind] = useState<AutomationActionKind>(
    'autonomous_agent_workflow',
  );
  const [newTaskPayload, setNewTaskPayload] = useState('');
  const [newTaskRequireApproval, setNewTaskRequireApproval] = useState(true);

  const [showNewReminder, setShowNewReminder] = useState(false);
  const [newRemTitle, setNewRemTitle] = useState('');
  const [newRemNotes, setNewRemNotes] = useState('');
  const [newRemRecurrence, setNewRemRecurrence] = useState<ReminderRecurrence>('daily');
  const [newRemTime, setNewRemTime] = useState('10:00');
  const [newRemInterval, setNewRemInterval] = useState(60);
  const [newRemSpoken, setNewRemSpoken] = useState(true);

  const [showNewMonitor, setShowNewMonitor] = useState(false);
  const [newMonName, setNewMonName] = useState('');
  const [newMonMetric, setNewMonMetric] = useState<AutomationConditionMetric>('phone_battery_below');
  const [newMonThreshold, setNewMonThreshold] = useState(25);
  const [newMonActionKind, setNewMonActionKind] = useState<AutomationActionKind>('android_workflow');
  const [newMonPayload, setNewMonPayload] = useState('Enable Battery Saver and dim brightness to 30%.');
  const [newMonCooldown, setNewMonCooldown] = useState(30);
  const [newMonApproved, setNewMonApproved] = useState(true);
  const [newMonRequireApproval, setNewMonRequireApproval] = useState(true);

  const [evalBanner, setEvalBanner] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  // Handle queued voice / HUD actions from App.tsx
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();

    if (action.kind === 'attention') {
      setSubTab('attention');
    } else if (action.kind === 'compose' && action.instruction) {
      setNlInput(action.instruction);
      void handleParseRule(action.instruction);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedAction]);

  const handleParseRule = async (overrideText?: string) => {
    const query = (overrideText ?? nlInput).trim();
    if (!query || isParsing) return;
    setIsParsing(true);
    setParseError(null);
    setParsedDraft(null);
    try {
      const parsed = await routeAutomationParseRule({
        settings,
        instruction: query,
        systemInstruction: systemPrompt,
      });
      setParsedDraft(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to interpret automation rule.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleCommitParsedRule = (approveMonitorImmediately: boolean) => {
    if (!parsedDraft) return;
    const nowIso = new Date().toISOString();

    if (parsedDraft.ruleType === 'scheduled_task') {
      const task: AutomationTask = {
        id: `auto-task-${Date.now()}`,
        name: parsedDraft.name || 'Scheduled Workflow',
        description: parsedDraft.description || parsedDraft.summary,
        scheduleKind: parsedDraft.scheduleKind,
        timeOfDay: parsedDraft.timeOfDay || '09:00',
        intervalMinutes: Math.max(1, parsedDraft.intervalMinutes || 60),
        runAtIso:
          parsedDraft.scheduleKind === 'once'
            ? new Date(Date.now() + 10 * 60_000).toISOString()
            : undefined,
        actionKind: parsedDraft.actionKind,
        actionPayload: parsedDraft.actionPayload || parsedDraft.name,
        enabled: true,
        requireApprovalBeforeRun: parsedDraft.requireApprovalBeforeRun,
        lastRunAt: null,
        runCount: 0,
        createdAt: nowIso,
      };
      onUpdateTasks((prev) => [task, ...prev]);
      setSubTab('tasks');
    } else if (parsedDraft.ruleType === 'recurring_reminder') {
      const rem: RecurringReminder = {
        id: `rec-rem-${Date.now()}`,
        title: parsedDraft.name || 'Recurring Reminder',
        notes: parsedDraft.description || parsedDraft.actionPayload || '',
        recurrence: parsedDraft.recurrence,
        timeOfDay: parsedDraft.timeOfDay || '09:00',
        dayOfWeek: parsedDraft.dayOfWeek ?? 1,
        intervalMinutes: Math.max(1, parsedDraft.intervalMinutes || 60),
        enabled: true,
        spokenAlert: true,
        nextFireAt: computeNextReminderAt(
          parsedDraft.recurrence,
          parsedDraft.timeOfDay || '09:00',
          new Date(),
          parsedDraft.intervalMinutes || 60,
          parsedDraft.dayOfWeek ?? 1,
        ),
        lastTriggeredAt: null,
        triggerCount: 0,
        createdAt: nowIso,
      };
      onUpdateReminders((prev) => [rem, ...prev]);
      setSubTab('reminders');
    } else {
      const monitor: ConditionMonitor = {
        id: `cond-${Date.now()}`,
        name: parsedDraft.name || 'Condition Monitor',
        description: parsedDraft.description || parsedDraft.summary,
        metric: parsedDraft.metric,
        threshold: Number.isFinite(parsedDraft.threshold) ? parsedDraft.threshold : 1,
        approvedByUser: approveMonitorImmediately,
        approvedAt: approveMonitorImmediately ? nowIso : null,
        cooldownMinutes: 30,
        actionKind: parsedDraft.actionKind,
        actionPayload: parsedDraft.actionPayload || parsedDraft.name,
        requireApprovalBeforeRun: parsedDraft.requireApprovalBeforeRun,
        lastCheckedAt: null,
        lastTriggeredAt: null,
        triggerCount: 0,
        createdAt: nowIso,
      };
      onUpdateMonitors((prev) => [monitor, ...prev]);
      setSubTab('monitors');
    }

    setParsedDraft(null);
    setNlInput('');
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim() || !newTaskPayload.trim()) return;
    const task: AutomationTask = {
      id: `auto-task-${Date.now()}`,
      name: newTaskName.trim(),
      description: `${formatScheduleSummary(newTaskSchedule, newTaskTime, newTaskInterval)} — ${formatActionKindLabel(newTaskActionKind)}`,
      scheduleKind: newTaskSchedule,
      timeOfDay: newTaskTime,
      intervalMinutes: Math.max(1, newTaskInterval),
      runAtIso:
        newTaskSchedule === 'once'
          ? new Date(Date.now() + 5 * 60_000).toISOString()
          : undefined,
      actionKind: newTaskActionKind,
      actionPayload: newTaskPayload.trim(),
      enabled: true,
      requireApprovalBeforeRun: newTaskRequireApproval,
      lastRunAt: null,
      runCount: 0,
      createdAt: new Date().toISOString(),
    };
    onUpdateTasks((prev) => [task, ...prev]);
    setNewTaskName('');
    setNewTaskPayload('');
    setShowNewTask(false);
  };

  const handleCreateReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRemTitle.trim()) return;
    const rem: RecurringReminder = {
      id: `rec-rem-${Date.now()}`,
      title: newRemTitle.trim(),
      notes: newRemNotes.trim(),
      recurrence: newRemRecurrence,
      timeOfDay: newRemTime,
      intervalMinutes: Math.max(1, newRemInterval),
      enabled: true,
      spokenAlert: newRemSpoken,
      nextFireAt: computeNextReminderAt(
        newRemRecurrence,
        newRemTime,
        new Date(),
        Math.max(1, newRemInterval),
      ),
      lastTriggeredAt: null,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    };
    onUpdateReminders((prev) => [rem, ...prev]);
    setNewRemTitle('');
    setNewRemNotes('');
    setShowNewReminder(false);
  };

  const handleCreateMonitor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMonName.trim() || !newMonPayload.trim()) return;
    const nowIso = new Date().toISOString();
    const monitor: ConditionMonitor = {
      id: `cond-${Date.now()}`,
      name: newMonName.trim(),
      description: `${formatConditionMetricLabel(newMonMetric)} (${newMonThreshold}) -> ${formatActionKindLabel(newMonActionKind)}`,
      metric: newMonMetric,
      threshold: newMonThreshold,
      approvedByUser: newMonApproved,
      approvedAt: newMonApproved ? nowIso : null,
      cooldownMinutes: Math.max(1, newMonCooldown),
      actionKind: newMonActionKind,
      actionPayload: newMonPayload.trim(),
      requireApprovalBeforeRun: newMonRequireApproval,
      lastCheckedAt: null,
      lastTriggeredAt: null,
      triggerCount: 0,
      createdAt: nowIso,
    };
    onUpdateMonitors((prev) => [monitor, ...prev]);
    setNewMonName('');
    setShowNewMonitor(false);
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
    } catch {
      // Ignore denied errors
    }
  };

  const approvedMonitorCount = monitors.filter((m) => m.approvedByUser).length;
  const activeTaskCount = tasks.filter((t) => t.enabled).length;
  const activeReminderCount = reminders.filter((r) => r.enabled).length;

  return (
    <section className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Automation Agent
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Execute scheduled workflows, manage recurring reminders, monitor user-approved workspace and phone conditions, and notify you whenever an action requires attention.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
          <span>{activeTaskCount} active schedules</span>
          <span aria-hidden="true">·</span>
          <span>{activeReminderCount} reminders</span>
          <span aria-hidden="true">·</span>
          <span>{approvedMonitorCount} approved monitors</span>
          <span aria-hidden="true">·</span>
          <span className={unreadAlerts.length > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
            {unreadAlerts.length} needs attention
          </span>
        </div>
      </div>

      {/* Natural-Language Automation Rule Composer */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create Automation from Plain English
          </h3>
          {notifPerm === 'default' && (
            <button
              type="button"
              onClick={() => void handleRequestBrowserNotifications()}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Enable Desktop Alerts
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleParseRule();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={nlInput}
            onChange={(e) => setNlInput(e.target.value)}
            placeholder='e.g. "Every weekday at 08:30 run morning briefing" or "When phone battery drops below 20%, turn on Battery Saver"'
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            disabled={!nlInput.trim() || isParsing}
            className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            {isParsing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Drafting Rule...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Compile Rule
              </>
            )}
          </button>
        </form>

        {parseError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{parseError}</p>
        )}

        {parsedDraft && (
          <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {parsedDraft.name}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">
                  <span className="capitalize">{parsedDraft.ruleType.replace('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {parsedDraft.ruleType === 'scheduled_task'
                      ? formatScheduleSummary(
                          parsedDraft.scheduleKind,
                          parsedDraft.timeOfDay,
                          parsedDraft.intervalMinutes,
                        )
                      : parsedDraft.ruleType === 'recurring_reminder'
                        ? `${parsedDraft.recurrence} (${parsedDraft.timeOfDay})`
                        : `${formatConditionMetricLabel(parsedDraft.metric)}: ${parsedDraft.threshold}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatActionKindLabel(parsedDraft.actionKind)}</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                  {parsedDraft.summary || parsedDraft.description}
                </p>
              </div>
              <button
                type="button"
                aria-label="Discard compiled rule"
                onClick={() => setParsedDraft(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCommitParsedRule(true)}
                className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                {parsedDraft.ruleType === 'condition_monitor'
                  ? 'Approve & Activate Monitor'
                  : 'Create & Enable'}
              </button>
              {parsedDraft.ruleType === 'condition_monitor' && (
                <button
                  type="button"
                  onClick={() => handleCommitParsedRule(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium whitespace-nowrap"
                >
                  Save Unapproved (Paused)
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
          {(
            [
              {
                id: 'attention',
                label:
                  unreadAlerts.length > 0
                    ? `Needs Attention (${unreadAlerts.length})`
                    : 'Needs Attention',
              },
              { id: 'tasks', label: `Scheduled Tasks (${tasks.length})` },
              { id: 'reminders', label: `Recurring Reminders (${reminders.length})` },
              { id: 'monitors', label: `Condition Monitors (${monitors.length})` },
              { id: 'logs', label: `Run Log (${logs.length})` },
            ] as { id: AutoSubTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 font-mono-tabular ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'monitors' && (
          <button
            type="button"
            onClick={() => {
              const count = onEvaluateMonitorsNow();
              setEvalBanner(
                count > 0
                  ? `Evaluated approved monitors: ${count} condition(s) matched and raised actions.`
                  : 'Evaluated all approved monitors: no new conditions triggered (or within cooldown).',
              );
              window.setTimeout(() => setEvalBanner(null), 4500);
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Evaluate Monitors Now
          </button>
        )}
      </div>

      {evalBanner && (
        <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/20 px-4 py-2.5 text-xs text-slate-800 dark:text-slate-200">
          {evalBanner}
        </div>
      )}

      {/* TAB 1: NEEDS ATTENTION CENTER */}
      {subTab === 'attention' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Attention Queue & Actionable Alerts
            </h3>
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateAlerts((prev) =>
                    prev.map((a) => (a.status === 'unread' ? { ...a, status: 'acknowledged' } : a)),
                  )
                }
                className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Mark All Acknowledged
              </button>
            )}
          </div>

          {alerts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-600 dark:text-emerald-400" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                All clear — no actions currently need your attention
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                When a scheduled workflow requires approval, a recurring reminder fires, or a user-approved condition monitor matches, it will appear here immediately.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                    alert.status === 'unread'
                      ? 'bg-amber-50/40 dark:bg-amber-950/15'
                      : 'bg-white dark:bg-[#0B1120]'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                      <span
                        className={
                          alert.severity === 'attention_required'
                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                            : alert.severity === 'warning'
                              ? 'font-semibold text-rose-700 dark:text-rose-400'
                              : 'font-medium text-sky-700 dark:text-sky-400'
                        }
                      >
                        {alert.severity === 'attention_required'
                          ? 'Action Required'
                          : alert.severity === 'warning'
                            ? 'Warning'
                            : 'Notice'}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 capitalize">
                        {alert.sourceType.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {new Date(alert.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 capitalize">
                        Status: {alert.status}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </h4>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {alert.message}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {alert.status === 'unread' && alert.pendingAction && (
                      <button
                        type="button"
                        onClick={() => onApproveAlertAction(alert)}
                        className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Approve & Execute
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        speakText(`${alert.title}. ${alert.message}`, settings.voiceProfile)
                      }
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Read
                    </button>
                    {alert.status === 'unread' && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAlerts((prev) =>
                            prev.map((a) =>
                              a.id === alert.id ? { ...a, status: 'acknowledged' } : a,
                            ),
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Remove alert"
                      onClick={() =>
                        onUpdateAlerts((prev) => prev.filter((a) => a.id !== alert.id))
                      }
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SCHEDULED TASKS */}
      {subTab === 'tasks' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Scheduled Tasks & Workflow Triggers
            </h3>
            <button
              type="button"
              onClick={() => setShowNewTask((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Scheduled Task
            </button>
          </div>

          {showNewTask && (
            <form
              onSubmit={handleCreateTask}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={newTaskName}
                onChange={(e) => setNewTaskName(e.target.value)}
                placeholder="Task name (e.g. Evening Research Digest)"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <select
                  value={newTaskSchedule}
                  onChange={(e) => setNewTaskSchedule(e.target.value as AutomationScheduleKind)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 flex-1"
                >
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays</option>
                  <option value="interval">Every N Minutes</option>
                  <option value="once">One-Time (5m)</option>
                </select>
                {newTaskSchedule === 'interval' ? (
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={newTaskInterval}
                    onChange={(e) => setNewTaskInterval(Number(e.target.value))}
                    className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                  />
                ) : (
                  <input
                    type="time"
                    value={newTaskTime}
                    onChange={(e) => setNewTaskTime(e.target.value)}
                    className="w-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                  />
                )}
              </div>

              <select
                value={newTaskActionKind}
                onChange={(e) => setNewTaskActionKind(e.target.value as AutomationActionKind)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="autonomous_agent_workflow">Autonomous Agent Workflow</option>
                <option value="android_workflow">Android Control Workflow</option>
                <option value="comms_triage_workflow">Communication Triage</option>
                <option value="protocol_change">Hardware Protocol (study/work/night/cinema/nominal)</option>
                <option value="create_todo">Create To-Do Task</option>
                <option value="attention_alert">Attention Notification</option>
              </select>

              <input
                type="text"
                required
                value={newTaskPayload}
                onChange={(e) => setNewTaskPayload(e.target.value)}
                placeholder="Workflow goal, protocol name, or task title..."
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />

              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newTaskRequireApproval}
                    onChange={(e) => setNewTaskRequireApproval(e.target.checked)}
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  Notify & ask approval in Attention Queue before executing
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewTask(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                  >
                    Save Task
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {task.name}
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    <span className={task.enabled ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
                      {task.enabled ? 'Scheduled' : 'Paused'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatScheduleSummary(
                        task.scheduleKind,
                        task.timeOfDay,
                        task.intervalMinutes,
                        task.runAtIso,
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatActionKindLabel(task.actionKind)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.requireApprovalBeforeRun ? 'Approval Gate On' : 'Auto-Execute'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.runCount} runs</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {task.actionPayload}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRunScheduledTaskNow(task)}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTasks((prev) =>
                        prev.map((t) => (t.id === task.id ? { ...t, enabled: !t.enabled } : t)),
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {task.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {task.enabled ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete scheduled task"
                    onClick={() => onUpdateTasks((prev) => prev.filter((t) => t.id !== task.id))}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: RECURRING REMINDERS */}
      {subTab === 'reminders' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recurring Reminders
            </h3>
            <button
              type="button"
              onClick={() => setShowNewReminder((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Recurring Reminder
            </button>
          </div>

          {showNewReminder && (
            <form
              onSubmit={handleCreateReminder}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={newRemTitle}
                onChange={(e) => setNewRemTitle(e.target.value)}
                placeholder="Reminder title (e.g. Evening Medication & Sleep Prep)"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <select
                  value={newRemRecurrence}
                  onChange={(e) => setNewRemRecurrence(e.target.value as ReminderRecurrence)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 flex-1"
                >
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays (Mon–Fri)</option>
                  <option value="weekly">Weekly</option>
                  <option value="hourly">Hourly</option>
                  <option value="interval_minutes">Every N Minutes</option>
                </select>
                {newRemRecurrence === 'interval_minutes' ? (
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={newRemInterval}
                    onChange={(e) => setNewRemInterval(Number(e.target.value))}
                    className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                  />
                ) : (
                  <input
                    type="time"
                    value={newRemTime}
                    onChange={(e) => setNewRemTime(e.target.value)}
                    className="w-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                  />
                )}
              </div>

              <input
                type="text"
                value={newRemNotes}
                onChange={(e) => setNewRemNotes(e.target.value)}
                placeholder="Optional note or checklist detail..."
                className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />

              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRemSpoken}
                    onChange={(e) => setNewRemSpoken(e.target.checked)}
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  Announce aloud with Jarvis voice when triggered
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewReminder(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                  >
                    Create Reminder
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {reminders.map((rem) => (
              <div
                key={rem.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {rem.title}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    <span className={rem.enabled ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
                      {rem.enabled ? 'Active' : 'Paused'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRecurrenceSummary(rem)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Next:{' '}
                      {new Date(rem.nextFireAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{rem.spokenAlert ? 'Voice On' : 'Silent'}</span>
                  </div>
                  {rem.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{rem.notes}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTriggerReminderNow(rem)}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Trigger Now
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateReminders((prev) =>
                        prev.map((r) =>
                          r.id === rem.id
                            ? { ...r, nextFireAt: new Date(Date.now() + 15 * 60_000).toISOString() }
                            : r,
                        ),
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Snooze 15m
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateReminders((prev) =>
                        prev.map((r) => (r.id === rem.id ? { ...r, enabled: !r.enabled } : r)),
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    {rem.enabled ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete recurring reminder"
                    onClick={() =>
                      onUpdateReminders((prev) => prev.filter((r) => r.id !== rem.id))
                    }
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: USER-APPROVED CONDITION MONITORS */}
      {subTab === 'monitors' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                User-Approved Condition Monitors
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only monitors you explicitly approve are actively evaluated. Unapproved monitors stay paused until you grant permission.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewMonitor((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Condition Monitor
            </button>
          </div>

          {showNewMonitor && (
            <form
              onSubmit={handleCreateMonitor}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={newMonName}
                onChange={(e) => setNewMonName(e.target.value)}
                placeholder="Monitor name (e.g. High-Priority Task Overload Alert)"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <select
                  value={newMonMetric}
                  onChange={(e) => setNewMonMetric(e.target.value as AutomationConditionMetric)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 flex-1"
                >
                  <option value="phone_battery_below">Phone Battery &lt;= %</option>
                  <option value="unread_urgent_comms">Unread Urgent Comms &gt;= Count</option>
                  <option value="pending_comms_approvals">Pending Comms Drafts &gt;= Count</option>
                  <option value="open_high_priority_todos">High-Priority Open Tasks &gt;= Count</option>
                  <option value="unread_phone_notifications">Unread Phone Notifications &gt;= Count</option>
                  <option value="lights_on_late_hour">Smart Lights On Past Hour (24h)</option>
                </select>
                <input
                  type="number"
                  value={newMonThreshold}
                  onChange={(e) => setNewMonThreshold(Number(e.target.value))}
                  className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                  aria-label="Threshold"
                />
              </div>

              <select
                value={newMonActionKind}
                onChange={(e) => setNewMonActionKind(e.target.value as AutomationActionKind)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="android_workflow">Android Control Workflow</option>
                <option value="autonomous_agent_workflow">Autonomous Agent Workflow</option>
                <option value="comms_triage_workflow">Communication Triage</option>
                <option value="protocol_change">Hardware Protocol</option>
                <option value="attention_alert">Attention Notification</option>
                <option value="create_todo">Create To-Do Task</option>
              </select>

              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newMonPayload}
                  onChange={(e) => setNewMonPayload(e.target.value)}
                  placeholder="Workflow or alert payload..."
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={newMonCooldown}
                  onChange={(e) => setNewMonCooldown(Number(e.target.value))}
                  title="Cooldown minutes"
                  className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono-tabular"
                />
              </div>

              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newMonApproved}
                      onChange={(e) => setNewMonApproved(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600"
                    />
                    Approve this condition monitor immediately
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newMonRequireApproval}
                      onChange={(e) => setNewMonRequireApproval(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600"
                    />
                    Ask confirmation in Attention Queue before running workflow
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewMonitor(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                  >
                    Save Monitor
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {monitors.map((mon) => {
              const live = evaluateConditionMetric(mon.metric, mon.threshold, workspaceSnapshot);
              return (
                <div
                  key={mon.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {mon.name}
                    </h4>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                      <span
                        className={
                          mon.approvedByUser
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                        }
                      >
                        {mon.approvedByUser ? 'Approved & Monitoring' : 'Awaiting Your Approval'}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span
                        className={
                          live.triggered
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        Live: {live.comparisonText} ({live.triggered ? 'Matched' : 'Nominal'})
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatActionKindLabel(mon.actionKind)}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Cooldown {mon.cooldownMinutes}m
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {mon.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMonitors((prev) =>
                          prev.map((m) =>
                            m.id === mon.id
                              ? {
                                  ...m,
                                  approvedByUser: !m.approvedByUser,
                                  approvedAt: !m.approvedByUser ? new Date().toISOString() : null,
                                }
                              : m,
                          ),
                        )
                      }
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        mon.approvedByUser
                          ? 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500'
                          : 'bg-sky-600 hover:bg-sky-500 text-white'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {mon.approvedByUser ? 'Pause Approval' : 'Approve Monitor'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete condition monitor"
                      onClick={() =>
                        onUpdateMonitors((prev) => prev.filter((m) => m.id !== mon.id))
                      }
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: EXECUTION & RUN LOG */}
      {subTab === 'logs' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Automation Execution Log
            </h3>
            {logs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                className="text-xs text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Log
              </button>
            )}
          </div>

          {logs.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Activity className="w-5 h-5 mx-auto text-slate-400" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No automation executions recorded yet. Run a scheduled task, trigger a reminder, or evaluate your approved monitors to see live execution records.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Time</th>
                    <th className="py-2.5 px-3 font-medium">Source</th>
                    <th className="py-2.5 px-3 font-medium">Workflow</th>
                    <th className="py-2.5 px-3 font-medium">Outcome</th>
                    <th className="py-2.5 px-3 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-3 font-mono-tabular text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {log.sourceName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {log.actionKind === 'reminder_alert'
                          ? 'Recurring Reminder'
                          : formatActionKindLabel(log.actionKind)}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                        <span
                          className={
                            log.outcome === 'executed'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : log.outcome === 'awaiting_attention'
                                ? 'text-amber-600 dark:text-amber-400 font-medium'
                                : 'text-rose-600 dark:text-rose-400 font-medium'
                          }
                        >
                          {log.outcome === 'executed'
                            ? 'Executed'
                            : log.outcome === 'awaiting_attention'
                              ? 'Needs Attention'
                              : 'Failed'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {log.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
