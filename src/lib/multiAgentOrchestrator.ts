import type {
  AndroidDeviceState,
  CalendarReminder,
  CommConversation,
  ConversationMemoryEntry,
  MemoryPreference,
  MultiAgentMissionRun,
  PendingCommDraft,
  ProjectMemoryContext,
  ResearchReport,
  SpecialistAgentId,
  TodoItem,
  VisionCaptureRecord,
} from '../types/jarvis';

export interface SpecialistAgentDescriptor {
  id: SpecialistAgentId;
  name: string;
  shortName: string;
  roleSummary: string;
  capabilities: string[];
  targetAppMode: 'research' | 'comms' | 'android' | 'memory' | 'agent' | 'vision';
}

export const SPECIALIST_ROSTER: SpecialistAgentDescriptor[] = [
  {
    id: 'memory',
    name: 'Memory Agent',
    shortName: 'Memory',
    roleSummary: 'Recalls user-approved preferences, past conversations, project context, and pending tasks.',
    capabilities: ['Approved preferences', 'Conversation recall', 'Project context', 'Pending tasks'],
    targetAppMode: 'memory',
  },
  {
    id: 'research',
    name: 'Research Agent',
    shortName: 'Research',
    roleSummary: 'Searches the live internet, compares multiple sources, and flags outdated or conflicting facts.',
    capabilities: ['Live web search', 'Multi-source comparison', 'Conflict & freshness audit'],
    targetAppMode: 'research',
  },
  {
    id: 'comms',
    name: 'Communication Agent',
    shortName: 'Comms',
    roleSummary: 'Reads and summarizes messages, finds urgent threads, and prepares approval-gated SMS/email replies.',
    capabilities: ['Priority triage', 'Context-aware replies', 'Approval before sending'],
    targetAppMode: 'comms',
  },
  {
    id: 'android',
    name: 'Android Agent',
    shortName: 'Android',
    roleSummary: 'Checks phone state and notifications and plans safe app navigation and settings workflows.',
    capabilities: ['App navigation', 'Phone notifications', 'Approval-gated controls'],
    targetAppMode: 'android',
  },
  {
    id: 'vision',
    name: 'Vision Agent',
    shortName: 'Vision',
    roleSummary: 'Inspects attached images, documents, screenshots, or the live connected Android phone screen.',
    capabilities: ['OCR & documents', 'Scene & object analysis', 'Live phone screen explanation'],
    targetAppMode: 'vision',
  },
  {
    id: 'planning',
    name: 'Planning Agent',
    shortName: 'Planning',
    roleSummary: 'Converts mission goals and upstream specialist outputs into phased schedules, tasks, and reminders.',
    capabilities: ['Phased execution plans', 'Prioritized tasks', 'Risk & blocker tracking'],
    targetAppMode: 'agent',
  },
];

export const ALL_SPECIALIST_IDS: SpecialistAgentId[] = SPECIALIST_ROSTER.map((s) => s.id);

export function getSpecialistDescriptor(id: SpecialistAgentId): SpecialistAgentDescriptor {
  return SPECIALIST_ROSTER.find((s) => s.id === id) ?? SPECIALIST_ROSTER[0];
}

export interface MultiAgentPreset {
  label: string;
  goal: string;
  agents: SpecialistAgentId[];
}

export const MULTI_AGENT_PRESETS: MultiAgentPreset[] = [
  {
    label: 'Project Readiness Briefing',
    goal: 'Recall my active project context and preferences, triage urgent SMS/email threads, research current WebGPU browser support for our optical stack, and build a prioritized execution plan with follow-up tasks.',
    agents: ['memory', 'comms', 'research', 'planning'],
  },
  {
    label: 'Phone & Comms Situation Check',
    goal: 'Inspect what is currently displayed on my connected Android phone, check phone notifications and battery settings, summarize urgent conversations, and prepare an action plan for the next 2 hours.',
    agents: ['vision', 'android', 'comms', 'planning'],
  },
  {
    label: 'Full 6-Agent Executive Sweep',
    goal: 'Run a full cross-specialist executive sweep: pull my approved preferences and pending tasks, inspect my phone screen and Android notifications, review urgent messages and draft a reply awaiting approval, verify the latest industry trends on on-device AI, and assemble a phased daily plan.',
    agents: ['memory', 'vision', 'android', 'comms', 'research', 'planning'],
  },
  {
    label: 'Research & Reply Preparation',
    goal: 'Recall my communication preferences, research current solid-state EV battery commercialization timelines and flag conflicting claims, then prepare an executive email draft for approval.',
    agents: ['memory', 'research', 'comms'],
  },
];

export function buildOrchestratorWorkspaceSummary(input: {
  preferences: MemoryPreference[];
  projects: ProjectMemoryContext[];
  conversations: ConversationMemoryEntry[];
  todos: TodoItem[];
  reminders: CalendarReminder[];
  commConversations: CommConversation[];
  pendingDrafts: PendingCommDraft[];
  androidDevice: AndroidDeviceState;
  visionHistory: VisionCaptureRecord[];
  researchReports: ResearchReport[];
}): string {
  const approvedPrefs = input.preferences.filter((p) => p.approved);
  const openTodos = input.todos.filter((t) => !t.completed);
  const unreadComms = input.commConversations.filter((c) => c.unread);
  const unreadNotifs = input.androidDevice.notifications.filter((n) => !n.read);

  return [
    `Approved Preferences (${approvedPrefs.length}): ${approvedPrefs
      .slice(0, 5)
      .map((p) => `${p.key}=${p.value}`)
      .join(' | ') || 'None'}`,
    `Active Projects (${input.projects.filter((p) => p.status === 'active').length}): ${input.projects
      .filter((p) => p.status === 'active')
      .map((p) => `${p.name} (Milestone: ${p.currentMilestone})`)
      .join(' | ') || 'None'}`,
    `Open Tasks (${openTodos.length}): ${openTodos
      .slice(0, 6)
      .map((t) => `[${t.priority}] ${t.title}`)
      .join(' ; ') || 'None'}`,
    `Upcoming Reminders (${input.reminders.length}): ${input.reminders
      .slice(0, 4)
      .map((r) => `${r.title} (${r.when})`)
      .join(' ; ') || 'None'}`,
    `Comms Threads (${input.commConversations.length} total, ${unreadComms.length} unread, ${input.pendingDrafts.length} drafts awaiting approval): ${input.commConversations
      .slice(0, 5)
      .map((c) => `${c.contactName} [${c.channel}] "${c.subject}"`)
      .join(' | ')}`,
    `Android Phone: ${input.androidDevice.deviceName}, Battery ${input.androidDevice.batteryPct}%, Active App=${input.androidDevice.currentAppId ?? 'home'}, Unread Notifications=${unreadNotifs.length}, DND=${input.androidDevice.phoneSettings.doNotDisturb ? 'ON' : 'OFF'}`,
    `Recent Vision Captures: ${input.visionHistory.length} | Past Conversations Archived: ${input.conversations.length} | Saved Research Reports: ${input.researchReports.length}`,
  ].join('\n');
}

export function buildMultiAgentMissionMarkdown(run: MultiAgentMissionRun): string {
  const lines: string[] = [];
  lines.push(`# ${run.missionTitle}`);
  lines.push('');
  lines.push(
    `**Status:** ${run.status} | **Started:** ${new Date(run.startedAt).toLocaleString()} | **Specialists:** ${run.assignments.map((a) => getSpecialistDescriptor(a.agent).name).join(', ')}`,
  );
  lines.push(`**Mission Goal:** ${run.goal}`);
  lines.push('');

  if (run.synthesis) {
    lines.push(`## Unified Executive Briefing — ${run.synthesis.headline}`);
    lines.push(run.synthesis.unifiedBriefing);
    lines.push('');

    if (run.synthesis.keyDeliverables.length > 0) {
      lines.push('## Combined Deliverables');
      run.synthesis.keyDeliverables.forEach((d) => {
        lines.push(`- **${getSpecialistDescriptor(d.agent).name} (${d.title}):** ${d.outcome}`);
      });
      lines.push('');
    }

    if (run.synthesis.pendingApprovals.length > 0) {
      lines.push('## Actions Awaiting Operator Approval');
      run.synthesis.pendingApprovals.forEach((p) => {
        lines.push(`- **${getSpecialistDescriptor(p.agent).name} — ${p.actionLabel}:** ${p.detail}`);
      });
      lines.push('');
    }
  }

  lines.push('## Specialist Execution Trace');
  run.assignments.forEach((a, i) => {
    lines.push(`### ${i + 1}. ${getSpecialistDescriptor(a.agent).name} — ${a.title} [${a.status}]`);
    lines.push(`- **Assignment:** ${a.instruction}`);
    if (a.summary) lines.push(`- **Output:** ${a.summary}`);
    if (a.highlights && a.highlights.length > 0) {
      a.highlights.forEach((h) => lines.push(`  - ${h}`));
    }
    if (a.error) lines.push(`- **Error:** ${a.error}`);
    lines.push('');
  });

  if (run.synthesis?.recommendedNextSteps && run.synthesis.recommendedNextSteps.length > 0) {
    lines.push('## Recommended Next Steps');
    run.synthesis.recommendedNextSteps.forEach((s) => lines.push(`- ${s}`));
    lines.push('');
  }

  return lines.join('\n');
}
