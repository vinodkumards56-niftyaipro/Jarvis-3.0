import type {
  CalendarReminder,
  CommConversation,
  ConversationMemoryEntry,
  KnowledgeNote,
  MemoryFact,
  MemoryPreference,
  PendingCommDraft,
  ProjectMemoryContext,
  TodoItem,
} from '../types/jarvis';

export const INITIAL_MEMORY_PREFERENCES: MemoryPreference[] = [
  {
    id: 'pref-approval-comms',
    key: 'Outbound Messaging Policy',
    value: 'Always hold drafted SMS and emails for explicit operator approval before sending.',
    category: 'communication',
    approved: true,
    approvedAt: new Date().toISOString(),
    source: 'manual',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'pref-briefing-style',
    key: 'Executive Briefing Format',
    value: 'Lead with urgent deadlines and blockers first, followed by concise bullet summaries.',
    category: 'workflow',
    approved: true,
    approvedAt: new Date().toISOString(),
    source: 'manual',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'pref-focus-hours',
    key: 'Deep Work Window',
    value: 'Prefer Study Protocol between 09:00 and 11:30 on weekdays with minimal interruptions.',
    category: 'schedule',
    approved: true,
    approvedAt: new Date().toISOString(),
    source: 'manual',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'pref-candidate-voice',
    key: 'Voice Readout Length',
    value: 'Keep spoken TTS answers under two concise sentences when multitasking.',
    category: 'personal',
    approved: false,
    approvedAt: null,
    source: 'distilled',
    createdAt: new Date().toISOString(),
  },
];

export const INITIAL_PROJECT_CONTEXTS: ProjectMemoryContext[] = [
  {
    id: 'proj-q4-prototype',
    name: 'Q4 Hardware Prototype & Optical Calibration',
    status: 'active',
    summary:
      'Finalizing thermal margin verification and Bill of Materials sign-off with Orbital Labs ahead of batch fabrication.',
    currentMilestone: 'Complete optical calibration review and send BOM sign-off by 4:00 PM',
    decisions: [
      'Use revised Rev-C PCB thermal margin tolerance across production units.',
      'Hold batch order until Elena Vance receives formal email approval.',
    ],
    openQuestions: [
      'Confirm final fabrication turnaround date after BOM sign-off.',
    ],
    stakeholders: ['Elena Vance', 'Marcus Chen'],
    tags: ['hardware', 'prototype', 'bom', 'optical'],
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'proj-jarvis-assistant',
    name: 'Jarvis Multi-Agent Personal Assistant',
    status: 'active',
    summary:
      'Unified personal assistant platform combining voice biometrics, offline Gemma 4 E2B, Android control, communications, vision OCR, automation, and long-term memory.',
    currentMilestone: 'Consolidate cross-agent memory retrieval and user-approved automation rules',
    decisions: [
      'Require explicit operator approval before sending messages or running sensitive device automations.',
      'Keep offline-first fallback available via on-device Gemma 4 E2B and local Ollama.',
    ],
    openQuestions: [
      'Prioritize additional recurring weekday automations after initial briefing tests.',
    ],
    stakeholders: ['Primary Operator'],
    tags: ['jarvis', 'ai', 'agents', 'memory'],
    updatedAt: new Date().toISOString(),
  },
];

export const INITIAL_CONVERSATION_MEMORIES: ConversationMemoryEntry[] = [
  {
    id: 'cmem-1',
    title: 'Hardware Prototype BOM & Calibration Sync',
    channel: 'comms',
    summary:
      'Elena Vance requested confirmation of the optical calibration results and Rev-C thermal margin before 4:00 PM so Orbital Labs can lock the Q4 batch order.',
    keyTakeaways: [
      'BOM sign-off deadline is today at 4:00 PM.',
      'Optical calibration verification must be checked before approving manufacturing.',
    ],
    participants: ['Elena Vance', 'Operator'],
    projectTag: 'Q4 Hardware Prototype & Optical Calibration',
    transcriptPreview:
      'Elena: Can you confirm whether the optical sensor calibration report is ready before 4:00 PM today? We need sign-off on the BOM before placing the batch order.',
    recordedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  },
  {
    id: 'cmem-2',
    title: 'HUD Walkthrough & Design Alignment',
    channel: 'chat',
    summary:
      'Aligned on clean Stark Obsidian & Alabaster visual hierarchy with single-elevation cards, tabular telemetry numerals, and instant voice-first command delegation.',
    keyTakeaways: [
      'Keep top navigation focused and place agent modes in the workspace switcher.',
      'Preserve owner voice lock biometric verification across HUD voice commands.',
    ],
    participants: ['Marcus Chen', 'Operator', 'Jarvis'],
    projectTag: 'Jarvis Multi-Agent Personal Assistant',
    transcriptPreview:
      'Marcus: Running 10 minutes behind for the design sync, feel free to start with the HUD walkthrough.',
    recordedAt: new Date(Date.now() - 18 * 3600_000).toISOString(),
  },
];

export interface FullMemoryCorpusInput {
  preferences: MemoryPreference[];
  conversations: ConversationMemoryEntry[];
  projects: ProjectMemoryContext[];
  todos: TodoItem[];
  reminders: CalendarReminder[];
  pendingDrafts: PendingCommDraft[];
  commsThreads: CommConversation[];
  facts: MemoryFact[];
  notes: KnowledgeNote[];
}

/**
 * Builds the concise, strictly user-approved Long-Term Memory context block
 * injected into Jarvis's live systemPrompt across HUD, Chat, Comms, and Agents.
 */
export function buildLongTermMemoryPromptBlock(input: {
  preferences: MemoryPreference[];
  projects: ProjectMemoryContext[];
  conversations: ConversationMemoryEntry[];
  todos: TodoItem[];
  reminders: CalendarReminder[];
}): string {
  const approvedPrefs = input.preferences.filter((p) => p.approved);
  const activeProjects = input.projects.filter((p) => p.status === 'active');
  const openTodos = input.todos.filter((t) => !t.completed);
  const recentConvos = input.conversations.slice(0, 4);

  const sections: string[] = [];

  if (approvedPrefs.length > 0) {
    sections.push(
      `USER-APPROVED PREFERENCES:\n${approvedPrefs
        .slice(0, 12)
        .map((p) => `- [${p.category}] ${p.key}: ${p.value}`)
        .join('\n')}`,
    );
  }

  if (activeProjects.length > 0) {
    sections.push(
      `ACTIVE PROJECT CONTEXT:\n${activeProjects
        .slice(0, 5)
        .map(
          (p) =>
            `- ${p.name} (Milestone: ${p.currentMilestone})${
              p.decisions.length > 0 ? ` | Key decision: ${p.decisions[0]}` : ''
            }`,
        )
        .join('\n')}`,
    );
  }

  if (openTodos.length > 0 || input.reminders.length > 0) {
    const taskLines = openTodos
      .slice(0, 8)
      .map((t) => `- [Pending ${t.priority}] ${t.title}`);
    const remLines = input.reminders
      .slice(0, 4)
      .map((r) => `- [Reminder ${r.when}] ${r.title}`);
    sections.push(`PENDING TASKS & REMINDERS:\n${[...taskLines, ...remLines].join('\n')}`);
  }

  if (recentConvos.length > 0) {
    sections.push(
      `RECENT CONVERSATION MEMORY:\n${recentConvos
        .map((c) => `- ${c.title}: ${c.summary}`)
        .join('\n')}`,
    );
  }

  return sections.join('\n\n');
}

/**
 * Serializes the full searchable Long-Term Memory corpus for Gemini semantic retrieval.
 * Unapproved preferences are explicitly excluded so unapproved guesses never leak into recall.
 */
export function serializeMemoryCorpusForRetrieval(corpus: FullMemoryCorpusInput): string {
  const approvedPrefs = corpus.preferences.filter((p) => p.approved);
  const openTodos = corpus.todos.filter((t) => !t.completed);
  const pendingOutbound = corpus.pendingDrafts.filter((d) => d.status === 'pending_approval');

  const parts: string[] = [];

  parts.push(
    '=== USER-APPROVED PREFERENCES ===\n' +
      (approvedPrefs.length > 0
        ? approvedPrefs
            .map((p) => `[preference | id:${p.id}] ${p.key} (${p.category}): ${p.value}`)
            .join('\n')
        : '(None)'),
  );

  parts.push(
    '=== PROJECT CONTEXTS ===\n' +
      (corpus.projects.length > 0
        ? corpus.projects
            .map(
              (p) =>
                `[project | id:${p.id}] ${p.name} (${p.status}) — ${p.summary} | Milestone: ${p.currentMilestone} | Decisions: ${p.decisions.join('; ') || 'None'} | Open Questions: ${p.openQuestions.join('; ') || 'None'} | Stakeholders: ${p.stakeholders.join(', ') || 'None'}`,
            )
            .join('\n')
        : '(None)'),
  );

  parts.push(
    '=== PREVIOUS CONVERSATIONS ===\n' +
      (corpus.conversations.length > 0
        ? corpus.conversations
            .slice(0, 12)
            .map(
              (c) =>
                `[conversation | id:${c.id}] ${c.title} (${c.channel}${c.projectTag ? `, project: ${c.projectTag}` : ''}) — ${c.summary} | Takeaways: ${c.keyTakeaways.join('; ')} | Preview: ${c.transcriptPreview.slice(0, 220)}`,
            )
            .join('\n')
        : '(None)'),
  );

  parts.push(
    '=== PENDING TASKS, REMINDERS & APPROVALS ===\n' +
      ([
        ...openTodos.map((t) => `[pending_task | id:${t.id}] To-Do (${t.priority}): ${t.title}`),
        ...corpus.reminders.map((r) => `[pending_task | id:${r.id}] Reminder (${r.when}): ${r.title}`),
        ...pendingOutbound.map(
          (d) =>
            `[pending_task | id:${d.id}] Pending ${d.channel.toUpperCase()} approval to ${d.recipientName}: ${d.subject}`,
        ),
      ].join('\n') || '(None)'),
  );

  if (corpus.facts.length > 0) {
    parts.push(
      '=== HERMES MEMORY FACTS ===\n' +
        corpus.facts
          .slice(0, 20)
          .map((f) => `[fact | id:${f.id}] (${f.category}) ${f.fact}`)
          .join('\n'),
    );
  }

  if (corpus.notes.length > 0) {
    parts.push(
      '=== KNOWLEDGE NOTES ===\n' +
        corpus.notes
          .slice(0, 10)
          .map((n) => `[note | id:${n.id}] ${n.title} (${n.tag}): ${n.content.slice(0, 260)}`)
          .join('\n'),
    );
  }

  if (corpus.commsThreads.length > 0) {
    parts.push(
      '=== RECENT COMMUNICATION THREADS ===\n' +
        corpus.commsThreads
          .slice(0, 6)
          .map((c) => {
            const latest = c.messages[c.messages.length - 1];
            return `[conversation | id:${c.id}] ${c.channel.toUpperCase()} with ${c.contactName} (${c.subject}) — ${c.aiSummary || latest?.text.slice(0, 180) || ''}`;
          })
          .join('\n'),
    );
  }

  return parts.join('\n\n');
}
