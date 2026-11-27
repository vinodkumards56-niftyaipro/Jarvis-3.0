import type {
  AndroidDeviceState,
  AttentionAlert,
  AutomationActionKind,
  AutomationConditionMetric,
  AutomationScheduleKind,
  AutomationTask,
  CommConversation,
  ConditionMonitor,
  PendingCommDraft,
  RecurringReminder,
  ReminderRecurrence,
  SmartDevice,
  TodoItem,
} from '../types/jarvis';

export interface AutomationWorkspaceSnapshot {
  androidDevice: AndroidDeviceState;
  commConversations: CommConversation[];
  pendingCommDrafts: PendingCommDraft[];
  todos: TodoItem[];
  devices: SmartDevice[];
  now: Date;
}

export function computeNextReminderAt(
  recurrence: ReminderRecurrence,
  timeOfDay: string,
  from: Date = new Date(),
  intervalMinutes = 60,
  dayOfWeek = 1,
): string {
  const [hhRaw, mmRaw] = (timeOfDay || '09:00').split(':');
  const hh = Number.isFinite(Number(hhRaw)) ? Math.min(23, Math.max(0, Number(hhRaw))) : 9;
  const mm = Number.isFinite(Number(mmRaw)) ? Math.min(59, Math.max(0, Number(mmRaw))) : 0;

  if (recurrence === 'hourly') {
    const next = new Date(from.getTime() + 60 * 60_000);
    return next.toISOString();
  }
  if (recurrence === 'interval_minutes') {
    const mins = Math.max(1, intervalMinutes || 30);
    return new Date(from.getTime() + mins * 60_000).toISOString();
  }

  const candidate = new Date(from);
  candidate.setHours(hh, mm, 0, 0);

  if (recurrence === 'weekly') {
    const targetDow = Math.min(6, Math.max(0, dayOfWeek));
    let delta = (targetDow - candidate.getDay() + 7) % 7;
    if (delta === 0 && candidate.getTime() <= from.getTime()) {
      delta = 7;
    }
    candidate.setDate(candidate.getDate() + delta);
    return candidate.toISOString();
  }

  if (candidate.getTime() <= from.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  if (recurrence === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  }
  return candidate.toISOString();
}

export const INITIAL_AUTOMATION_TASKS: AutomationTask[] = [
  {
    id: 'auto-task-morning',
    name: 'Weekday Morning Executive Briefing',
    description: 'Runs weather, open priority tasks, and communication triage every weekday at 08:30.',
    scheduleKind: 'weekdays',
    timeOfDay: '08:30',
    actionKind: 'autonomous_agent_workflow',
    actionPayload: 'Check local weather, review high-priority tasks, and prepare my morning executive briefing.',
    enabled: true,
    requireApprovalBeforeRun: false,
    lastRunAt: null,
    runCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'auto-task-inbox-sweep',
    name: 'Midday Priority Inbox Sweep',
    description: 'Scans SMS and email conversations for urgent threads and summarizes pending follow-ups.',
    scheduleKind: 'daily',
    timeOfDay: '13:00',
    actionKind: 'comms_triage_workflow',
    actionPayload: 'Scan all SMS and email threads and highlight urgent or action-required conversations.',
    enabled: true,
    requireApprovalBeforeRun: false,
    lastRunAt: null,
    runCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'auto-task-night-winddown',
    name: 'Night Protocol & Phone DND',
    description: 'Switches workspace lighting to Night Protocol and asks approval before enabling phone Do Not Disturb.',
    scheduleKind: 'daily',
    timeOfDay: '22:30',
    actionKind: 'android_workflow',
    actionPayload: 'Enable Do Not Disturb and lower screen brightness to 25%.',
    enabled: false,
    requireApprovalBeforeRun: true,
    lastRunAt: null,
    runCount: 0,
    createdAt: new Date().toISOString(),
  },
];

export const INITIAL_RECURRING_REMINDERS: RecurringReminder[] = [
  {
    id: 'rec-rem-standup',
    title: 'Daily Priority & Prototype Review Check-In',
    notes: 'Confirm top 3 tasks and inspect pending approvals before end of afternoon.',
    recurrence: 'weekdays',
    timeOfDay: '15:30',
    enabled: true,
    spokenAlert: true,
    nextFireAt: computeNextReminderAt('weekdays', '15:30'),
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rec-rem-hydration',
    title: 'Posture & Hydration Break',
    notes: 'Step away from screen for 2 minutes and hydrate.',
    recurrence: 'interval_minutes',
    timeOfDay: '10:00',
    intervalMinutes: 90,
    enabled: true,
    spokenAlert: false,
    nextFireAt: computeNextReminderAt('interval_minutes', '10:00', new Date(), 90),
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
];

export const INITIAL_CONDITION_MONITORS: ConditionMonitor[] = [
  {
    id: 'cond-urgent-comms',
    name: 'Urgent Unread Conversations Alert',
    description: 'Monitors Communication Agent for urgent or action-required unread threads and alerts you immediately.',
    metric: 'unread_urgent_comms',
    threshold: 1,
    approvedByUser: true,
    approvedAt: new Date().toISOString(),
    cooldownMinutes: 30,
    actionKind: 'comms_triage_workflow',
    actionPayload: 'Prioritize urgent unread SMS and email threads for immediate review.',
    requireApprovalBeforeRun: true,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cond-low-battery',
    name: 'Low Phone Battery Protection',
    description: 'When connected Android battery drops to or below 25%, trigger Android Battery Saver workflow.',
    metric: 'phone_battery_below',
    threshold: 25,
    approvedByUser: false,
    approvedAt: null,
    cooldownMinutes: 45,
    actionKind: 'android_workflow',
    actionPayload: 'Turn on Battery Saver and set screen brightness to 30%.',
    requireApprovalBeforeRun: true,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cond-pending-drafts',
    name: 'Pending Outbound Drafts Queue Watch',
    description: 'Notifies you when drafted SMS or email replies are waiting for your send approval.',
    metric: 'pending_comms_approvals',
    threshold: 1,
    approvedByUser: true,
    approvedAt: new Date().toISOString(),
    cooldownMinutes: 20,
    actionKind: 'attention_alert',
    actionPayload: 'You have drafted messages waiting for explicit send approval in Communication Agent.',
    requireApprovalBeforeRun: false,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'cond-late-lights',
    name: 'Late-Night Workspace Lights Check',
    description: 'If smart home lights remain on at or after 22:00, propose switching to Night Protocol.',
    metric: 'lights_on_late_hour',
    threshold: 22,
    approvedByUser: false,
    approvedAt: null,
    cooldownMinutes: 60,
    actionKind: 'protocol_change',
    actionPayload: 'night',
    requireApprovalBeforeRun: true,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    triggerCount: 0,
    createdAt: new Date().toISOString(),
  },
];

export const INITIAL_ATTENTION_ALERTS: AttentionAlert[] = [];

export function evaluateConditionMetric(
  metric: AutomationConditionMetric,
  threshold: number,
  snapshot: AutomationWorkspaceSnapshot,
): { currentValue: number; unit: string; comparisonText: string; triggered: boolean } {
  switch (metric) {
    case 'phone_battery_below': {
      const val = snapshot.androidDevice.batteryPct;
      return {
        currentValue: val,
        unit: '%',
        comparisonText: `${val}% <= ${threshold}%`,
        triggered: val <= threshold,
      };
    }
    case 'unread_urgent_comms': {
      const val = snapshot.commConversations.filter(
        (c) => c.unread && (c.importance === 'urgent' || c.importance === 'action_required'),
      ).length;
      return {
        currentValue: val,
        unit: 'threads',
        comparisonText: `${val} >= ${threshold} urgent unread`,
        triggered: val >= threshold,
      };
    }
    case 'pending_comms_approvals': {
      const val = snapshot.pendingCommDrafts.filter((d) => d.status === 'pending_approval').length;
      return {
        currentValue: val,
        unit: 'drafts',
        comparisonText: `${val} >= ${threshold} awaiting approval`,
        triggered: val >= threshold,
      };
    }
    case 'open_high_priority_todos': {
      const val = snapshot.todos.filter((t) => !t.completed && t.priority === 'high').length;
      return {
        currentValue: val,
        unit: 'tasks',
        comparisonText: `${val} >= ${threshold} high-priority open`,
        triggered: val >= threshold,
      };
    }
    case 'unread_phone_notifications': {
      const val = snapshot.androidDevice.notifications.filter((n) => !n.read).length;
      return {
        currentValue: val,
        unit: 'notifications',
        comparisonText: `${val} >= ${threshold} unread on phone`,
        triggered: val >= threshold,
      };
    }
    case 'lights_on_late_hour': {
      const hour = snapshot.now.getHours();
      const lightsOn = snapshot.devices.filter((d) => d.type === 'light' && d.isOn).length;
      const triggered = hour >= threshold && lightsOn > 0;
      return {
        currentValue: lightsOn,
        unit: 'lights',
        comparisonText: `${lightsOn} light(s) on at ${String(hour).padStart(2, '0')}:00 (limit ${String(threshold).padStart(2, '0')}:00)`,
        triggered,
      };
    }
  }
}

export function isScheduledTaskDue(task: AutomationTask, now: Date): boolean {
  if (!task.enabled) return false;

  if (task.scheduleKind === 'once') {
    if (!task.runAtIso) return false;
    if (task.lastRunAt) return false;
    const target = new Date(task.runAtIso).getTime();
    return Number.isFinite(target) && now.getTime() >= target;
  }

  if (task.scheduleKind === 'interval') {
    const mins = Math.max(1, task.intervalMinutes ?? 60);
    if (!task.lastRunAt) return false;
    const elapsedMs = now.getTime() - new Date(task.lastRunAt).getTime();
    return elapsedMs >= mins * 60_000;
  }

  // daily or weekdays
  if (task.scheduleKind === 'weekdays') {
    const day = now.getDay();
    if (day === 0 || day === 6) return false;
  }
  if (!task.timeOfDay) return false;
  const [hh, mm] = task.timeOfDay.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return false;

  const scheduledToday = new Date(now);
  scheduledToday.setHours(hh, mm, 0, 0);
  if (now.getTime() < scheduledToday.getTime()) return false;

  if (task.lastRunAt) {
    const last = new Date(task.lastRunAt);
    if (
      last.getFullYear() === now.getFullYear() &&
      last.getMonth() === now.getMonth() &&
      last.getDate() === now.getDate()
    ) {
      return false;
    }
  }
  // Only auto-trigger within a 15-minute window of scheduled time so opening the app hours later doesn't spam stale jobs
  const diffMin = (now.getTime() - scheduledToday.getTime()) / 60_000;
  return diffMin >= 0 && diffMin <= 15;
}

export function isRecurringReminderDue(rem: RecurringReminder, now: Date): boolean {
  if (!rem.enabled) return false;
  const fireTs = new Date(rem.nextFireAt).getTime();
  return Number.isFinite(fireTs) && now.getTime() >= fireTs;
}

export function isConditionMonitorReady(monitor: ConditionMonitor, now: Date): boolean {
  if (!monitor.approvedByUser) return false;
  if (!monitor.lastTriggeredAt) return true;
  const elapsedMin = (now.getTime() - new Date(monitor.lastTriggeredAt).getTime()) / 60_000;
  return elapsedMin >= Math.max(1, monitor.cooldownMinutes);
}

export function formatScheduleSummary(
  kind: AutomationScheduleKind,
  timeOfDay?: string,
  intervalMinutes?: number,
  runAtIso?: string,
): string {
  switch (kind) {
    case 'daily':
      return `Daily at ${timeOfDay || '09:00'}`;
    case 'weekdays':
      return `Weekdays at ${timeOfDay || '09:00'}`;
    case 'interval':
      return `Every ${intervalMinutes || 60} min`;
    case 'once':
      return runAtIso
        ? `Once · ${new Date(runAtIso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
        : 'One-time schedule';
  }
}

export function formatRecurrenceSummary(rem: RecurringReminder): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (rem.recurrence) {
    case 'daily':
      return `Daily at ${rem.timeOfDay}`;
    case 'weekdays':
      return `Mon–Fri at ${rem.timeOfDay}`;
    case 'weekly':
      return `Every ${days[rem.dayOfWeek ?? 1]} at ${rem.timeOfDay}`;
    case 'hourly':
      return 'Every hour';
    case 'interval_minutes':
      return `Every ${rem.intervalMinutes ?? 60} min`;
  }
}

export function formatActionKindLabel(kind: AutomationActionKind): string {
  switch (kind) {
    case 'autonomous_agent_workflow':
      return 'Autonomous Agent Workflow';
    case 'android_workflow':
      return 'Android Control Workflow';
    case 'comms_triage_workflow':
      return 'Communication Triage';
    case 'protocol_change':
      return 'Hardware Protocol';
    case 'create_todo':
      return 'Create To-Do Task';
    case 'attention_alert':
      return 'Attention Notification';
  }
}

export function formatConditionMetricLabel(metric: AutomationConditionMetric): string {
  switch (metric) {
    case 'phone_battery_below':
      return 'Phone Battery <= Threshold (%)';
    case 'unread_urgent_comms':
      return 'Urgent Unread Messages >= Count';
    case 'pending_comms_approvals':
      return 'Pending Comms Drafts >= Count';
    case 'open_high_priority_todos':
      return 'High-Priority Open Tasks >= Count';
    case 'unread_phone_notifications':
      return 'Unread Phone Notifications >= Count';
    case 'lights_on_late_hour':
      return 'Smart Lights On Past Hour (24h)';
  }
}
