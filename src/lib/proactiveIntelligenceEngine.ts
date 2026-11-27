import type {
  AndroidDeviceState,
  AttentionAlert,
  CalendarReminder,
  CommConversation,
  MemoryPreference,
  MorningBriefingReport,
  PendingCommDraft,
  ProactiveContextApprovals,
  ProactiveNotificationAlert,
  ProjectMemoryContext,
  RecurringReminder,
  TodoItem,
} from '../types/jarvis';

export const DEFAULT_PROACTIVE_APPROVALS: ProactiveContextApprovals = {
  tasksAndReminders: true,
  approvedPreferences: true,
  communications: true,
  phoneNotifications: true,
  automationAlerts: true,
};

export interface ProactiveContextScopeMeta {
  key: keyof ProactiveContextApprovals;
  label: string;
  shortLabel: string;
  description: string;
}

export const PROACTIVE_CONTEXT_SCOPES: ProactiveContextScopeMeta[] = [
  {
    key: 'tasksAndReminders',
    label: 'Tasks, Reminders & Active Projects',
    shortLabel: 'Tasks & Projects',
    description:
      'Open to-dos, upcoming calendar & recurring reminders, and active project milestones or open questions.',
  },
  {
    key: 'approvedPreferences',
    label: 'Approved Long-Term Preferences',
    shortLabel: 'Approved Preferences',
    description:
      'Strictly includes Long-Term Memory preferences explicitly marked Approved by you (unapproved items are never sent).',
  },
  {
    key: 'communications',
    label: 'Communications & Pending Drafts',
    shortLabel: 'Communications',
    description:
      'Unread urgent/action-required email & SMS threads and outbound drafts currently waiting for your send approval.',
  },
  {
    key: 'phoneNotifications',
    label: 'Android Phone Notifications & Battery',
    shortLabel: 'Phone Notifications',
    description:
      'Unread Android notifications, DND/connectivity status, and low-battery warnings from your linked device state.',
  },
  {
    key: 'automationAlerts',
    label: 'Automation Attention Alerts',
    shortLabel: 'Automation Alerts',
    description:
      'Unread alerts from scheduled tasks, recurring reminders, and user-approved condition monitors awaiting action.',
  },
];

export interface ProactiveWorkspaceSnapshotInput {
  approvals: ProactiveContextApprovals;
  todos: TodoItem[];
  reminders: CalendarReminder[];
  recurringReminders: RecurringReminder[];
  projectContexts: ProjectMemoryContext[];
  memoryPreferences: MemoryPreference[];
  commConversations: CommConversation[];
  pendingCommDrafts: PendingCommDraft[];
  androidDevice: AndroidDeviceState;
  attentionAlerts: AttentionAlert[];
  activeProtocol: string;
  cityLabel?: string;
}

export function detectDefaultBriefingType(now = new Date()): 'morning' | 'midday' | 'evening' {
  const hour = now.getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'midday';
  return 'evening';
}

export function collectImportantNotifications(
  input: ProactiveWorkspaceSnapshotInput,
): ProactiveNotificationAlert[] {
  const alerts: ProactiveNotificationAlert[] = [];
  const {
    approvals,
    todos,
    commConversations,
    pendingCommDrafts,
    androidDevice,
    attentionAlerts,
  } = input;

  if (approvals.communications) {
    commConversations
      .filter(
        (c) =>
          c.unread ||
          c.importance === 'urgent' ||
          c.importance === 'action_required',
      )
      .forEach((c) => {
        const lastMsg = c.messages[c.messages.length - 1];
        const isUrgent = c.importance === 'urgent';
        alerts.push({
          id: `notif-comm-${c.id}`,
          source: 'comms',
          severity: isUrgent ? 'urgent' : c.importance === 'action_required' ? 'important' : 'info',
          title: `${c.contactName}: ${c.subject}`,
          detail:
            c.aiSummary ||
            c.importanceReason ||
            (lastMsg ? lastMsg.text.slice(0, 140) : 'Unread conversation awaiting review.'),
          timestamp: c.lastUpdated,
          actionLabel: 'Review in Comms',
          actionType: 'open_comms',
          actionPayload: `Review and draft reply for ${c.contactName} (${c.subject})`,
        });
      });

    pendingCommDrafts
      .filter((d) => d.status === 'pending_approval')
      .forEach((d) => {
        alerts.push({
          id: `notif-draft-${d.id}`,
          source: 'comms',
          severity: 'important',
          title: `Draft awaiting send approval: ${d.recipientName}`,
          detail: `${d.channel.toUpperCase()} · "${d.subject || d.body.slice(0, 80)}"`,
          timestamp: d.createdAt,
          actionLabel: 'Approve or Edit Draft',
          actionType: 'open_comms',
          actionPayload: `Review pending ${d.channel} draft for ${d.recipientName}`,
        });
      });
  }

  if (approvals.phoneNotifications) {
    androidDevice.notifications
      .filter((n) => !n.read)
      .forEach((n) => {
        alerts.push({
          id: `notif-android-${n.id}`,
          source: 'android',
          severity: n.priority === 'high' ? 'urgent' : 'important',
          title: `${n.appName} · ${n.title}`,
          detail: `${n.sender}: ${n.body}`,
          timestamp: n.timestamp,
          actionLabel: 'Open Android Agent',
          actionType: 'open_android',
          actionPayload: `Inspect ${n.appName} notification from ${n.sender}`,
        });
      });

    if (androidDevice.batteryPct <= 25) {
      alerts.push({
        id: 'notif-android-battery',
        source: 'android',
        severity: androidDevice.batteryPct <= 15 ? 'urgent' : 'important',
        title: `Phone Battery Low (${androidDevice.batteryPct}%)`,
        detail: androidDevice.phoneSettings.batterySaver
          ? 'Battery Saver is already active on your Android device.'
          : 'Consider enabling Battery Saver or connecting a charger.',
        timestamp: new Date().toISOString(),
        actionLabel: 'Manage Phone Settings',
        actionType: 'open_android',
        actionPayload: 'Enable battery saver and check device status',
      });
    }
  }

  if (approvals.automationAlerts) {
    attentionAlerts
      .filter((a) => a.status === 'unread')
      .forEach((a) => {
        alerts.push({
          id: `notif-auto-${a.id}`,
          source: 'automation',
          severity:
            a.severity === 'attention_required'
              ? 'urgent'
              : a.severity === 'warning'
                ? 'important'
                : 'info',
          title: a.title,
          detail: a.message,
          timestamp: a.createdAt,
          actionLabel: 'Delegate or Review',
          actionType: 'open_multi_agent',
          actionPayload: `Resolve automation alert: ${a.title} — ${a.message}`,
        });
      });
  }

  if (approvals.tasksAndReminders) {
    todos
      .filter((t) => !t.completed && t.priority === 'high')
      .forEach((t) => {
        alerts.push({
          id: `notif-todo-${t.id}`,
          source: 'tasks',
          severity: 'important',
          title: `High-Priority Task: ${t.title}`,
          detail: 'Open high-priority commitment in your task queue.',
          timestamp: t.createdAt,
          actionLabel: 'Add Reminder',
          actionType: 'create_reminder',
          actionPayload: `${t.title} | Today 4:00 PM`,
        });
      });
  }

  const rank: Record<ProactiveNotificationAlert['severity'], number> = {
    urgent: 0,
    important: 1,
    info: 2,
  };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function buildApprovedContextPayload(input: ProactiveWorkspaceSnapshotInput): {
  approvedContextScopes: string[];
  approvedContextText: string;
} {
  const {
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
    activeProtocol,
    cityLabel,
  } = input;

  const approvedContextScopes: string[] = [];
  const sections: string[] = [];

  sections.push(
    `OPERATOR ENVIRONMENT: Active Jarvis Protocol=${activeProtocol}${cityLabel ? `, Location=${cityLabel}` : ''}`,
  );

  if (approvals.tasksAndReminders) {
    approvedContextScopes.push('Tasks & Projects');
    const openTodos = todos.filter((t) => !t.completed);
    const todoLines = openTodos.length
      ? openTodos.map((t) => `- [${t.priority.toUpperCase()}] ${t.title}`).join('\n')
      : '- None';
    const remLines = reminders.length
      ? reminders.map((r) => `- ${r.title} (${r.when})`).join('\n')
      : '- None';
    const recLines = recurringReminders
      .filter((r) => r.enabled)
      .map((r) => `- ${r.title} (${r.recurrence} at ${r.timeOfDay})`)
      .join('\n');
    const activeProjects = projectContexts.filter((p) => p.status === 'active');
    const projLines = activeProjects.length
      ? activeProjects
          .map(
            (p) =>
              `- ${p.name} (Milestone: ${p.currentMilestone})${
                p.openQuestions.length ? ` | Open Questions: ${p.openQuestions.join('; ')}` : ''
              }`,
          )
          .join('\n')
      : '- None';

    sections.push(
      `[SCOPE: Tasks & Projects]\nOpen To-Dos (${openTodos.length}):\n${todoLines}\nScheduled Reminders (${reminders.length}):\n${remLines}${
        recLines ? `\nActive Recurring Reminders:\n${recLines}` : ''
      }\nActive Projects (${activeProjects.length}):\n${projLines}`,
    );
  }

  if (approvals.approvedPreferences) {
    approvedContextScopes.push('Approved Preferences');
    // Strictly include ONLY explicitly approved preferences
    const approvedPrefs = memoryPreferences.filter((p) => p.approved === true);
    const prefLines = approvedPrefs.length
      ? approvedPrefs.map((p) => `- [${p.category}] ${p.key}: ${p.value}`).join('\n')
      : '- No approved preferences saved yet.';
    sections.push(`[SCOPE: Approved Preferences]\n${prefLines}`);
  }

  if (approvals.communications) {
    approvedContextScopes.push('Communications');
    const keyThreads = commConversations.filter(
      (c) => c.unread || c.importance === 'urgent' || c.importance === 'action_required',
    );
    const threadLines = keyThreads.length
      ? keyThreads
          .map((c) => {
            const last = c.messages[c.messages.length - 1];
            return `- [${c.importance.toUpperCase()} · ${c.channel.toUpperCase()}${c.unread ? ' · UNREAD' : ''}] ${c.contactName} — ${c.subject}: ${c.aiSummary || last?.text.slice(0, 120) || ''}`;
          })
          .join('\n')
      : '- No unread or urgent threads.';
    const waitingDrafts = pendingCommDrafts.filter((d) => d.status === 'pending_approval');
    const draftLines = waitingDrafts.length
      ? waitingDrafts
          .map((d) => `- Pending ${d.channel.toUpperCase()} draft to ${d.recipientName}: ${d.subject || d.body.slice(0, 80)}`)
          .join('\n')
      : '- None';
    sections.push(
      `[SCOPE: Communications]\nPriority Threads (${keyThreads.length}):\n${threadLines}\nDrafts Awaiting Approval (${waitingDrafts.length}):\n${draftLines}`,
    );
  }

  if (approvals.phoneNotifications) {
    approvedContextScopes.push('Phone Notifications');
    const unreadNotifs = androidDevice.notifications.filter((n) => !n.read);
    const notifLines = unreadNotifs.length
      ? unreadNotifs
          .map((n) => `- [${n.priority.toUpperCase()}] ${n.appName} (${n.sender}): ${n.title} — ${n.body}`)
          .join('\n')
      : '- No unread Android notifications.';
    sections.push(
      `[SCOPE: Phone Notifications]\nDevice Battery: ${androidDevice.batteryPct}% | DND: ${androidDevice.phoneSettings.doNotDisturb ? 'ON' : 'OFF'} | Battery Saver: ${androidDevice.phoneSettings.batterySaver ? 'ON' : 'OFF'}\nUnread Notifications (${unreadNotifs.length}):\n${notifLines}`,
    );
  }

  if (approvals.automationAlerts) {
    approvedContextScopes.push('Automation Alerts');
    const unreadAlerts = attentionAlerts.filter((a) => a.status === 'unread');
    const alertLines = unreadAlerts.length
      ? unreadAlerts
          .map((a) => `- [${a.severity.toUpperCase()}] ${a.title}: ${a.message}`)
          .join('\n')
      : '- No unread automation alerts.';
    sections.push(`[SCOPE: Automation Alerts]\nUnread Alerts (${unreadAlerts.length}):\n${alertLines}`);
  }

  return {
    approvedContextScopes,
    approvedContextText: sections.join('\n\n'),
  };
}

export function buildMorningBriefingMarkdown(briefing: MorningBriefingReport): string {
  const titleLabel =
    briefing.briefingType === 'morning'
      ? 'Morning Briefing'
      : briefing.briefingType === 'midday'
        ? 'Midday Briefing'
        : 'Evening Briefing';

  const lines: string[] = [
    `# Jarvis ${titleLabel} — ${briefing.headline}`,
    '',
    `> ${briefing.greeting}`,
    '',
    `**Generated:** ${new Date(briefing.generatedAt).toLocaleString()}  `,
    `**Recommended Protocol:** ${briefing.recommendedProtocol.toUpperCase()}  `,
    `**Approved Context Scopes:** ${briefing.approvedContextScopes.join(', ') || 'Baseline'}`,
    '',
    '## Executive Overview',
    briefing.executiveOverview,
    '',
    '## Top Priorities',
    ...briefing.topPriorities.map(
      (p, i) => `${i + 1}. **${p.title}** (${p.dueOrWindow}) — ${p.whyItMatters}`,
    ),
    '',
    '## Pending Tasks Digest',
    ...briefing.pendingTasksDigest.map((t) => `- ${t}`),
    '',
    '## Important Notifications & Alerts',
    ...briefing.importantAlertsSummary.map((a) => `- ${a}`),
    '',
    '## Useful Reminders',
    ...briefing.usefulReminders.map((r) => `- **${r.title}** (${r.when}) — ${r.reason}`),
    '',
    '## Suggested Next Actions',
    ...briefing.suggestedNextActions.map(
      (a) =>
        `- **[${a.priority.toUpperCase()}] ${a.title}** (${a.actionLabel}) — ${a.rationale} *(Approved Context: ${a.approvedContextUsed.join(', ')})*`,
    ),
  ];

  return lines.join('\n');
}
