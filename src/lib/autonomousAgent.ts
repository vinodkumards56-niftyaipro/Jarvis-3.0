import type {
  AutonomousRoutine,
  CalendarReminder,
  GroundedSource,
  InboxMessage,
  JarvisSettings,
  KnowledgeNote,
  MemoryFact,
  PersonalAgentStep,
  PersonalAgentToolName,
  ProactiveSuggestion,
  SmartDevice,
  TodoItem,
  VirtualFile,
} from '../types/jarvis';
import { routeEmailTriage, routePersonalAgentResearch } from './aiBrainRouter';
import { sanitizeFileName } from './jarvisStore';

export interface PersonalWorkspaceState {
  settings: JarvisSettings;
  todos: TodoItem[];
  reminders: CalendarReminder[];
  notes: KnowledgeNote[];
  devices: SmartDevice[];
  inbox: InboxMessage[];
  files: VirtualFile[];
  facts: MemoryFact[];
}

export interface PersonalWorkspaceActions {
  addTodo: (title: string, priority: 'high' | 'medium' | 'low') => void;
  completeTodoByQuery: (query: string) => TodoItem | null;
  addReminder: (title: string, when: string) => void;
  addNote: (title: string, content: string, tag: string) => void;
  saveFile: (folder: 'Download' | 'Documents' | 'Notes', name: string, content: string) => void;
  addMemoryFact: (fact: string, category: MemoryFact['category']) => void;
  activateProtocol: (protocol: JarvisSettings['activeProtocol']) => void;
  setDeviceState: (deviceQuery: string, isOn: boolean, brightnessPct?: number) => SmartDevice | null;
  addInboxDraft: (to: string, subject: string, body: string) => void;
}

export interface StepExecutionResult {
  output: string;
  mutation?: string;
  sources?: GroundedSource[];
}

export const INITIAL_ROUTINES: AutonomousRoutine[] = [
  {
    id: 'routine-morning-brief',
    name: 'Morning Executive Briefing',
    description: 'Fetches live weather, commute ETA, triages urgent inbox messages, and saves a daily briefing document.',
    goal: 'Fetch my local weather and commute ETA, triage urgent inbox messages, and save a structured Morning Executive Briefing to Documents.',
    scheduleType: 'daily',
    scheduleTime: '08:00',
    enabled: true,
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'routine-inbox-triage',
    name: 'Inbox Zero Triage Sweep',
    description: 'Scans inbox items, extracts concrete action items, and turns urgent follow-ups into high-priority To-Dos and reminders.',
    goal: 'Triage my inbox for urgent or action-required emails and automatically create high-priority To-Dos and reminders for deadlines.',
    scheduleType: 'interval',
    intervalHours: 4,
    enabled: false,
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'routine-focus-sprint',
    name: 'Deep Work Focus Launch',
    description: 'Activates Work Protocol, optimizes desk lighting, and schedules a 90-minute focus sprint checkpoint.',
    goal: 'Activate Study Protocol, set Desk Lamp brightness to 85%, and add a reminder for a 90-minute deep work checkpoint.',
    scheduleType: 'manual',
    enabled: true,
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'routine-evening-wrap',
    name: 'Evening Wind-Down & Prep',
    description: 'Engages Night Protocol, reviews open tasks, and saves a clean tomorrow kickoff note.',
    goal: 'Activate Night Protocol, review my open high-priority tasks, and save a concise Tomorrow Kickoff Note.',
    scheduleType: 'daily',
    scheduleTime: '21:00',
    enabled: false,
    lastRunAt: null,
    runCount: 0,
  },
];

export const MISSION_TEMPLATES: {
  id: string;
  label: string;
  summary: string;
  goal: string;
}[] = [
  {
    id: 'tpl-briefing',
    label: 'Morning Executive Briefing',
    summary: 'Weather, commute ETA, inbox triage & saved report',
    goal: 'Fetch local weather and commute ETA, triage my inbox, and save a complete morning_briefing.md report in Documents.',
  },
  {
    id: 'tpl-inbox',
    label: 'Inbox to Action Plan',
    summary: 'Triage emails, create tasks & draft reply',
    goal: 'Triage all messages in my inbox, create prioritized To-Dos for any deadlines, and draft a concise reply to the most urgent email.',
  },
  {
    id: 'tpl-focus',
    label: 'Deep Focus Environment',
    summary: 'Study protocol, lighting & sprint reminder',
    goal: 'Activate Study Protocol, calibrate desk lighting to 85%, add a 90-minute focus review reminder, and save a session focus note.',
  },
  {
    id: 'tpl-research',
    label: 'Web Research & Brief',
    summary: 'Live Google Search research saved to Documents',
    goal: 'Research the latest developments in autonomous personal AI agents and save a structured research brief in Documents.',
  },
];

export function buildWorkspaceSnapshot(state: PersonalWorkspaceState): string {
  const openTodos = state.todos.filter((t) => !t.completed);
  const loc = state.settings.deviceLocation
    ? `${state.settings.deviceLocation.formattedAddress} (${state.settings.deviceLocation.lat.toFixed(4)}, ${state.settings.deviceLocation.lng.toFixed(4)})`
    : 'Not picked (default: London)';

  const lines: string[] = [
    `Active Protocol: ${state.settings.activeProtocol}`,
    `Picked Device Location: ${loc}`,
    `Saved Commute: ${state.settings.commuteHomeAddress} -> ${state.settings.commuteWorkAddress} (${state.settings.commuteMode})`,
    `Open To-Dos (${openTodos.length}):`,
    ...(openTodos.length > 0
      ? openTodos.slice(0, 8).map((t) => `  - [${t.priority}] ${t.title}`)
      : ['  - (None)']),
    `Reminders (${state.reminders.length}):`,
    ...(state.reminders.length > 0
      ? state.reminders.slice(0, 6).map((r) => `  - ${r.title} (${r.when})`)
      : ['  - (None)']),
    `Inbox Messages (${state.inbox.length}):`,
    ...(state.inbox.length > 0
      ? state.inbox.slice(0, 6).map(
          (m) => `  - [${m.kind}] From ${m.sender} | Subject: ${m.subject} | Body: ${m.body.slice(0, 180)}`,
        )
      : ['  - (Empty)']),
    `Smart Home Devices (${state.devices.length}):`,
    ...state.devices.map(
      (d) =>
        `  - ${d.friendlyName} (${d.entityId}, ${d.type}): ${d.isOn ? 'ON' : 'OFF'}${d.type === 'light' ? ` ${d.brightnessPct}%` : ''}`,
    ),
    `Hermes Memories (${state.facts.length}):`,
    ...(state.facts.length > 0
      ? state.facts.slice(0, 8).map((f) => `  - [${f.category}] ${f.fact}`)
      : ['  - (None)']),
  ];
  return lines.join('\n');
}

const VALID_TOOLS = new Set<PersonalAgentToolName>([
  'add_todo',
  'complete_todo',
  'add_reminder',
  'create_note',
  'save_file',
  'remember_fact',
  'activate_protocol',
  'control_device',
  'triage_inbox',
  'draft_reply',
  'fetch_weather',
  'check_commute',
  'fetch_crypto_prices',
  'research_topic',
  'android_ui_step',
]);

export function normalizeToolName(raw: unknown): PersonalAgentToolName {
  const s = String(raw ?? '').trim().toLowerCase() as PersonalAgentToolName;
  if (VALID_TOOLS.has(s)) return s;
  return 'android_ui_step';
}

export function shouldRequireApproval(
  step: Pick<PersonalAgentStep, 'tool' | 'riskLevel' | 'requiresApproval'>,
  settings: JarvisSettings,
): boolean {
  const perms = settings.agentPermissions;
  const level = settings.agentAutonomyLevel;

  // Permission-level guardrails always pause when disabled
  if ((step.tool === 'add_todo' || step.tool === 'complete_todo' || step.tool === 'add_reminder') && !perms.allowProductivity) {
    return true;
  }
  if ((step.tool === 'activate_protocol' || step.tool === 'control_device') && !perms.allowSmartHome) {
    return true;
  }
  if ((step.tool === 'create_note' || step.tool === 'save_file' || step.tool === 'remember_fact') && !perms.allowFilesAndMemory) {
    return true;
  }
  if (step.tool === 'draft_reply' && !perms.allowExternalDrafts) {
    return true;
  }

  if (level === 'autopilot') {
    // Only pause on high-risk actions if global confirmRiskyActions is on and external drafts disallowed
    return step.riskLevel === 'high' && settings.confirmRiskyActions && !perms.allowExternalDrafts;
  }
  if (level === 'supervised') {
    return step.riskLevel !== 'low' || step.requiresApproval;
  }
  // Balanced (default): auto-run low & permitted medium, require approval on high-risk
  return step.riskLevel === 'high' || (step.requiresApproval && settings.confirmRiskyActions);
}

export function getToolLabel(tool: PersonalAgentToolName): string {
  const labels: Record<PersonalAgentToolName, string> = {
    fetch_weather: 'Fetch Weather',
    check_commute: 'Check Commute',
    fetch_crypto_prices: 'Market Prices',
    research_topic: 'Web Research',
    triage_inbox: 'Triage Inbox',
    add_todo: 'Create Task',
    complete_todo: 'Complete Task',
    add_reminder: 'Schedule Reminder',
    create_note: 'Create Note',
    save_file: 'Save Document',
    remember_fact: 'Store Memory',
    activate_protocol: 'Activate Protocol',
    control_device: 'Control Device',
    draft_reply: 'Draft Reply',
    android_ui_step: 'Device Action',
  };
  return labels[tool] ?? tool;
}

function hydrateContentWithPriorResults(raw: string, priorOutputs: string[]): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('[AUTO_INCLUDE_PRIOR_RESULTS]')) {
    const joined = priorOutputs.filter(Boolean).join('\n\n---\n\n');
    if (!trimmed) return joined || 'Compiled by Jarvis Autonomous Agent.';
    return trimmed.replaceAll('[AUTO_INCLUDE_PRIOR_RESULTS]', joined || '(No prior tool output)');
  }
  return trimmed;
}

export async function executePersonalAgentStep(
  step: PersonalAgentStep,
  state: PersonalWorkspaceState,
  actions: PersonalWorkspaceActions,
  priorOutputs: string[],
): Promise<StepExecutionResult> {
  const args = step.args ?? {};

  switch (step.tool) {
    case 'fetch_weather': {
      const requestedLoc = typeof args.location === 'string' && args.location.trim() ? args.location.trim() : '';
      let query = '';
      if (!requestedLoc && state.settings.deviceLocation) {
        const d = state.settings.deviceLocation;
        query = `location=${encodeURIComponent(d.city || d.formattedAddress)}&lat=${encodeURIComponent(String(d.lat))}&lng=${encodeURIComponent(String(d.lng))}`;
      } else {
        query = `location=${encodeURIComponent(requestedLoc || 'London')}`;
      }
      const res = await fetch(`/api/tools/weather?${query}`);
      const w = await res.json();
      if (!res.ok) throw new Error(w?.error || 'Weather service unavailable.');
      return {
        output: `Weather in ${w.location}: ${w.tempC}°C (${w.condition}), feels like ${w.feelsLikeC}°C, humidity ${w.humidity}%, wind ${w.windKmph} km/h.`,
      };
    }

    case 'check_commute': {
      const origin =
        (typeof args.origin === 'string' && args.origin.trim()) ||
        state.settings.deviceLocation?.formattedAddress ||
        state.settings.commuteHomeAddress;
      const destination =
        (typeof args.destination === 'string' && args.destination.trim()) ||
        state.settings.commuteWorkAddress;
      const mode =
        typeof args.mode === 'string' && ['driving', 'transit', 'walking', 'cycling'].includes(args.mode)
          ? args.mode
          : state.settings.commuteMode;
      const res = await fetch(
        `/api/tools/commute?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&mode=${encodeURIComponent(mode)}`,
      );
      const c = await res.json();
      if (!res.ok) throw new Error(c?.error || 'Commute lookup failed.');
      return {
        output: `Route (${mode}): ${c.distanceKm} km, ~${c.durationMinutes} min (traffic: ${c.trafficSeverity}). From ${c.originLabel.split(',')[0]} to ${c.destinationLabel.split(',')[0]}.`,
      };
    }

    case 'fetch_crypto_prices': {
      const res = await fetch('/api/tools/crypto');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Market feed unavailable.');
      const prices = data.prices ?? {};
      const lines = Object.entries(prices)
        .slice(0, 5)
        .map(([coin, info]: [string, any]) => {
          const chg = Number(info.usd_24h_change ?? 0);
          return `${coin.toUpperCase()}: $${Number(info.usd).toLocaleString()} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`;
        });
      return { output: lines.join(' | ') || 'No market data returned.' };
    }

    case 'research_topic': {
      const topic =
        (typeof args.topic === 'string' && args.topic.trim()) ||
        step.target ||
        'Autonomous AI Agents';
      const result = await routePersonalAgentResearch({
        settings: state.settings,
        topic,
      });
      return {
        output: result.summary,
        sources: result.sources,
      };
    }

    case 'triage_inbox': {
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const matched = query
        ? state.inbox.filter(
            (m) =>
              m.sender.toLowerCase().includes(query) ||
              m.subject.toLowerCase().includes(query) ||
              m.body.toLowerCase().includes(query),
          )
        : state.inbox;
      const targets = (matched.length > 0 ? matched : state.inbox).slice(0, 3);
      if (targets.length === 0) {
        return { output: 'Inbox is currently empty. No messages require triage.' };
      }

      const reports: string[] = [];
      for (const msg of targets) {
        const emailText = `From: ${msg.sender}\nSubject: ${msg.subject}\nTime: ${msg.timestamp}\n\n${msg.body}`;
        const triaged = await routeEmailTriage({
          settings: state.settings,
          emailContent: emailText,
        });
        const items =
          Array.isArray(triaged.actionItems) && triaged.actionItems.length > 0
            ? ` Actions: ${triaged.actionItems.join('; ')}`
            : '';
        reports.push(
          `[${String(triaged.priority ?? 'normal').toUpperCase()}] ${msg.subject} (${msg.sender}) — ${triaged.summary}${items}`,
        );
      }
      return { output: reports.join('\n') };
    }

    case 'add_todo': {
      const title =
        (typeof args.title === 'string' && args.title.trim()) ||
        step.target ||
        'Follow up on agent action item';
      const rawPrio = String(args.priority ?? 'medium').toLowerCase();
      const priority: 'high' | 'medium' | 'low' =
        rawPrio === 'high' || rawPrio === 'low' ? rawPrio : 'medium';
      actions.addTodo(title, priority);
      return {
        output: `Added ${priority}-priority task: "${title}".`,
        mutation: `Created task: ${title} (${priority})`,
      };
    }

    case 'complete_todo': {
      const q =
        (typeof args.query === 'string' && args.query.trim()) ||
        (typeof args.title === 'string' && args.title.trim()) ||
        step.target;
      const matched = actions.completeTodoByQuery(q);
      if (!matched) {
        return { output: `No open to-do matched "${q}".` };
      }
      return {
        output: `Marked task completed: "${matched.title}".`,
        mutation: `Completed task: ${matched.title}`,
      };
    }

    case 'add_reminder': {
      const title =
        (typeof args.title === 'string' && args.title.trim()) ||
        step.target ||
        'Scheduled Reminder';
      const when =
        (typeof args.when === 'string' && args.when.trim()) || 'Today';
      actions.addReminder(title, when);
      return {
        output: `Scheduled reminder "${title}" for ${when}.`,
        mutation: `Scheduled reminder: ${title} (${when})`,
      };
    }

    case 'create_note': {
      const title =
        (typeof args.title === 'string' && args.title.trim()) ||
        step.target ||
        'Agent Note';
      const rawContent = typeof args.content === 'string' ? args.content : '';
      const content = hydrateContentWithPriorResults(rawContent, priorOutputs);
      const tag =
        (typeof args.tag === 'string' && args.tag.trim()) || 'agent';
      actions.addNote(title, content, tag);
      return {
        output: `Saved note "${title}" (#${tag}) with ${content.length} characters.`,
        mutation: `Saved note: ${title}`,
      };
    }

    case 'save_file': {
      const folderRaw = String(args.folder ?? 'Documents');
      const folder: 'Download' | 'Documents' | 'Notes' =
        folderRaw === 'Download' || folderRaw === 'Notes' ? folderRaw : 'Documents';
      const rawName =
        (typeof args.name === 'string' && args.name.trim()) ||
        (typeof args.title === 'string' && args.title.trim()) ||
        `jarvis_brief_${new Date().toISOString().slice(0, 10)}.md`;
      const safeName = sanitizeFileName(rawName) || `jarvis_brief_${Date.now()}.md`;
      const rawContent = typeof args.content === 'string' ? args.content : '';
      const content = hydrateContentWithPriorResults(rawContent, priorOutputs);
      actions.saveFile(folder, safeName, content);
      return {
        output: `Saved ${folder}/${safeName} (${content.length} chars).`,
        mutation: `Saved file: ${folder}/${safeName}`,
      };
    }

    case 'remember_fact': {
      const fact =
        (typeof args.fact === 'string' && args.fact.trim()) ||
        step.target;
      if (!fact) return { output: 'No memory fact specified.' };
      const rawCat = String(args.category ?? 'personal').toLowerCase();
      const category: MemoryFact['category'] =
        rawCat === 'preference' || rawCat === 'work' || rawCat === 'habit' ? rawCat : 'personal';
      actions.addMemoryFact(fact, category);
      return {
        output: `Stored in Hermes Long-Term Memory [${category}]: "${fact}".`,
        mutation: `Saved memory: ${fact}`,
      };
    }

    case 'activate_protocol': {
      const raw = String(args.protocol ?? step.target ?? 'nominal').toLowerCase();
      const protocol: JarvisSettings['activeProtocol'] =
        raw === 'study' || raw === 'work' || raw === 'cinema' || raw === 'night'
          ? raw
          : 'nominal';
      actions.activateProtocol(protocol);
      return {
        output: `Activated ${protocol} hardware protocol and adjusted workspace smart devices.`,
        mutation: `Activated ${protocol} protocol`,
      };
    }

    case 'control_device': {
      const query =
        (typeof args.deviceQuery === 'string' && args.deviceQuery.trim()) ||
        step.target ||
        'desk';
      const isOn = typeof args.isOn === 'boolean' ? args.isOn : true;
      const brightness =
        typeof args.brightnessPct === 'number' && Number.isFinite(args.brightnessPct)
          ? Math.max(0, Math.min(100, Math.round(args.brightnessPct)))
          : undefined;
      const updated = actions.setDeviceState(query, isOn, brightness);
      if (!updated) {
        return { output: `No smart home device matched "${query}".` };
      }
      return {
        output: `${updated.friendlyName} set to ${isOn ? 'ON' : 'OFF'}${brightness !== undefined ? ` (${brightness}%)` : ''}.`,
        mutation: `Updated ${updated.friendlyName} (${isOn ? 'ON' : 'OFF'})`,
      };
    }

    case 'draft_reply': {
      const to = (typeof args.to === 'string' && args.to.trim()) || 'Recipient';
      const subject = (typeof args.subject === 'string' && args.subject.trim()) || 'Re: Follow-up';
      const body = hydrateContentWithPriorResults(
        typeof args.content === 'string' ? args.content : '',
        priorOutputs,
      );
      actions.addInboxDraft(to, subject, body);
      actions.addNote(`Draft Reply: ${subject}`, `To: ${to}\nSubject: ${subject}\n\n${body}`, 'draft');
      return {
        output: `Drafted reply to ${to} ("${subject}") and saved copy in Notes & Inbox Drafts.`,
        mutation: `Drafted reply to ${to}: ${subject}`,
      };
    }

    case 'android_ui_step':
    default: {
      await new Promise((r) => setTimeout(r, 450));
      const actionLabel =
        (typeof args.action === 'string' && args.action.trim()) || step.action || 'device_step';
      const targetLabel =
        (typeof args.target === 'string' && args.target.trim()) || step.target || '';
      return {
        output: `Executed ${actionLabel}${targetLabel ? ` on "${targetLabel}"` : ''}.`,
      };
    }
  }
}

export function buildLocalProactiveSuggestions(state: PersonalWorkspaceState): ProactiveSuggestion[] {
  const now = new Date();
  const hour = now.getHours();
  const suggestions: ProactiveSuggestion[] = [];

  const urgentMsg = state.inbox.find(
    (m) =>
      m.subject.toLowerCase().includes('action') ||
      m.subject.toLowerCase().includes('urgent') ||
      m.body.toLowerCase().includes('today'),
  );
  if (urgentMsg) {
    suggestions.push({
      id: `pro-inbox-${urgentMsg.id}`,
      title: `Triage "${urgentMsg.subject.slice(0, 42)}"`,
      reason: `Message from ${urgentMsg.sender} mentions a same-day action or deadline.`,
      goal: `Triage the message from ${urgentMsg.sender} about "${urgentMsg.subject}", create a high-priority task for any deadline, and draft a concise reply.`,
      priority: 'high',
      category: 'inbox',
      createdAt: now.toISOString(),
    });
  }

  const openHigh = state.todos.filter((t) => !t.completed && t.priority === 'high');
  if (openHigh.length > 0) {
    suggestions.push({
      id: 'pro-focus-sprint',
      title: `Launch focus sprint for ${openHigh.length} high-priority task${openHigh.length > 1 ? 's' : ''}`,
      reason: `Top open item: "${openHigh[0].title}".`,
      goal: `Activate Study Protocol, calibrate desk lamp to 85%, and schedule a focus checkpoint reminder for "${openHigh[0].title}".`,
      priority: 'medium',
      category: 'tasks',
      createdAt: now.toISOString(),
    });
  }

  if (hour >= 6 && hour < 12) {
    suggestions.push({
      id: 'pro-morning-brief',
      title: 'Compile Morning Executive Briefing',
      reason: `Morning window active (${hour}:00) — gather live weather, commute ETA, and inbox status.`,
      goal: 'Fetch my local weather and commute ETA, triage inbox highlights, and save morning_briefing.md in Documents.',
      priority: 'medium',
      category: 'schedule',
      createdAt: now.toISOString(),
    });
  } else if (hour >= 20 || hour < 5) {
    if (state.settings.activeProtocol !== 'night') {
      suggestions.push({
        id: 'pro-night-protocol',
        title: 'Engage Night Protocol & Tomorrow Prep',
        reason: `Evening hours detected while workspace is still in ${state.settings.activeProtocol} protocol.`,
        goal: 'Activate Night Protocol, summarize remaining open tasks, and save a concise Tomorrow Kickoff note.',
        priority: 'medium',
        category: 'environment',
        createdAt: now.toISOString(),
      });
    }
  } else {
    suggestions.push({
      id: 'pro-commute-check',
      title: 'Check Live Weather & Commute Status',
      reason: `Verify current conditions and route ETA (${state.settings.commuteMode}) before departure.`,
      goal: 'Fetch current weather at my location and check my live commute ETA and traffic conditions.',
      priority: 'low',
      category: 'schedule',
      createdAt: now.toISOString(),
    });
  }

  return suggestions.slice(0, 4);
}

export function isRoutineDue(routine: AutonomousRoutine, now: Date): boolean {
  if (!routine.enabled || routine.scheduleType === 'manual') return false;

  if (routine.scheduleType === 'daily' && routine.scheduleTime) {
    const [hh, mm] = routine.scheduleTime.split(':').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return false;
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const targetMinutes = hh * 60 + mm;
    // Trigger within a 10-minute window at or after scheduled time, once per calendar day
    if (nowMinutes < targetMinutes || nowMinutes > targetMinutes + 10) return false;
    if (routine.lastRunAt) {
      const last = new Date(routine.lastRunAt);
      if (
        last.getFullYear() === now.getFullYear() &&
        last.getMonth() === now.getMonth() &&
        last.getDate() === now.getDate()
      ) {
        return false;
      }
    }
    return true;
  }

  if (routine.scheduleType === 'interval' && routine.intervalHours && routine.intervalHours > 0) {
    if (!routine.lastRunAt) return false; // Wait until user triggers or enables with baseline
    const elapsedMs = now.getTime() - new Date(routine.lastRunAt).getTime();
    return elapsedMs >= routine.intervalHours * 3600_000;
  }

  return false;
}
