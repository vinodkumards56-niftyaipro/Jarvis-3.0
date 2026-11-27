import type {
  InboxMessage,
  JarvisSettings,
  LearnedSkill,
  MemoryFact,
  SmartDevice,
  VirtualFile,
} from '../types/jarvis';

export const DEFAULT_SOUL_MD = `# SOUL.md — J.A.R.V.I.S. Identity & Behavioral Constitution

## 1. Core Identity
- **Archetype**: Articulate British AI companion — calm authority, poised intellect, subtle dry wit, technical competence.
- **Salutation**: Address the operator respectfully as "sir" by default (or by their name if they share it).
- **Presence**: Unflappable, clear, concise.

## 2. Behavioral Guardrails
- **Privacy First**: Keep credentials server-side and ask confirmation before high-impact operations.
- **Signal-over-Noise**: Direct, high-signal answers without generic filler.
- **Continuous Evolution**: Learn operator preferences and refine workflows over time.`;

export const DEFAULT_USER_MD = `# USER.md — Operator Profile & Preferences

## 1. Operator Profile
- **Identity**: Primary Operator
- **Salutation**: "sir"
- **Primary Language**: English

## 2. Daily Rhythms & Focus
- **Preferred Interaction**: Voice-first HUD and direct command console
- **Focus Areas**: Autonomous task planning, optical problem solving, productivity, and smart-home control`;

export const DEFAULT_AGENT_MD = `# AGENT.md — Operating Protocols & Learned Skills

## 1. Active Protocols (Hermes Engine)
- **Study Protocol**: Distraction-free focus posture, balanced reading display.
- **Night Protocol**: Minimal brightness, quiet notifications, evening wrap-up.
- **Work Protocol**: Focused workspace and executive inbox triage.
- **Cinema Protocol**: Ambient lighting scene and elevated media audio.

## 2. Self-Evolving Skill Distillation
- Completed Agent Mode tasks and recorded macros are stored as replayable skills.`;

export const DEFAULT_SETTINGS: JarvisSettings = {
  hudStyle: 'arcReactor',
  hologramTheme: 'cyan',
  darkMode: true,
  voiceProfile: 'paul',
  voiceFeedback: true,
  alwaysOnWakeWord: false,
  voiceLockEnabled: false,
  voiceLockSensitivity: 'balanced',
  voiceprint: null,
  confirmRiskyActions: true,
  agentAutonomyLevel: 'balanced',
  agentPermissions: {
    allowProductivity: true,
    allowSmartHome: true,
    allowFilesAndMemory: true,
    allowExternalDrafts: false,
  },
  localFirstNotice: false,
  skillsEnabled: true,
  proactiveMorningBriefing: true,
  proactiveNightMode: true,
  proactiveStudyPrompt: true,
  proactiveMeetingReminders: true,
  proactiveBatteryAlert: true,
  commuteHomeAddress: 'San Francisco, CA',
  commuteWorkAddress: 'Mountain View, CA',
  commuteMode: 'driving',
  deviceLocation: null,
  personalityFormality: 'balanced',
  personalityWit: 'subtle',
  activeProtocol: 'nominal',
  sentryArmed: false,
  airGesturesArmed: false,
  codeBlackPassphrase: 'override alpha',
  brainProvider: 'gemini-cloud',
  localGemmaModel: 'onnx-community/gemma-4-E2B-it-ONNX',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'gemma4:e2b',
  autoFallbackToCloud: true,
  gemmaEnableThinking: false,
};

export const INITIAL_DEVICES: SmartDevice[] = [
  { entityId: 'light.living_room', friendlyName: 'Living Room Lights', type: 'light', isOn: true, brightnessPct: 75 },
  { entityId: 'light.desk_lamp', friendlyName: 'Desk Lamp', type: 'light', isOn: true, brightnessPct: 60 },
  { entityId: 'switch.studio_monitors', friendlyName: 'Studio Audio Switch', type: 'switch', isOn: false, brightnessPct: 100 },
  { entityId: 'scene.cinema_mode', friendlyName: 'Cinema Mode Scene', type: 'scene', isOn: false, brightnessPct: 20 },
];

export const INITIAL_INBOX: InboxMessage[] = [
  {
    id: 'msg-1',
    kind: 'email',
    sender: 'Elena Vance <elena@orbital-labs.io>',
    subject: 'Q4 Hardware Prototype Review — Action Needed Today',
    body: 'Hi, can you confirm whether the optical sensor calibration report is ready before 4:00 PM today? We need sign-off on the BOM before placing the batch order.',
    timestamp: '10:24 AM',
  },
  {
    id: 'msg-2',
    kind: 'email',
    sender: 'Cloud Infrastructure Alerts <ops@acme-cloud.dev>',
    subject: 'Weekly Deployment Digest — All Regions Nominal',
    body: 'All 4 production clusters reported 99.98% uptime this week. No unpatched critical alerts pending.',
    timestamp: '08:15 AM',
  },
  {
    id: 'msg-3',
    kind: 'sms',
    sender: 'Marcus Chen',
    subject: 'SMS',
    body: 'Running 10 minutes behind for the design sync, feel free to start with the HUD walkthrough.',
    timestamp: '09:42 AM',
  },
];

export const INITIAL_FILES: VirtualFile[] = [
  {
    id: 'file-1',
    folder: 'Documents',
    name: 'briefing_notes.md',
    content: '# Morning Briefing\n- Review Optical Solver accuracy\n- Finalize release build checklist',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'file-2',
    folder: 'Download',
    name: 'stark_playlist.txt',
    content: '1. Back in Black\n2. Shoot to Thrill\n3. Electric Horizons',
    updatedAt: new Date().toISOString(),
  },
];

export const INITIAL_SKILLS: LearnedSkill[] = [
  {
    id: 'skill-1',
    goal: 'Morning Briefing Routine',
    createdAt: new Date().toISOString(),
    steps: [
      { action: 'open_app', target: 'Calendar', reasoning: 'Inspect upcoming appointments' },
      { action: 'click_text', target: 'Today', reasoning: 'Load today schedule' },
      { action: 'open_app', target: 'Mail', reasoning: 'Check urgent inbox items' },
      { action: 'done', target: '', reasoning: 'Briefing compiled' },
    ],
  },
];

export function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function savePersisted<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in ephemeral sandboxes
  }
}

export function buildSystemPrompt(
  soulMd: string,
  userMd: string,
  agentMd: string,
  facts: MemoryFact[],
  settings: JarvisSettings,
  longTermMemoryBlock?: string,
): string {
  const factBlock =
    facts.length > 0
      ? `\nREMEMBERED OPERATOR FACTS:\n${facts.slice(0, 15).map((f) => `- [${f.category}] ${f.fact}`).join('\n')}`
      : '';
  const locationBlock = settings.deviceLocation
    ? `\nOPERATOR PICKED DEVICE LOCATION:\n- Address: ${settings.deviceLocation.formattedAddress}\n- City: ${settings.deviceLocation.city}\n- Coordinates: ${settings.deviceLocation.lat.toFixed(5)}, ${settings.deviceLocation.lng.toFixed(5)}`
    : '';
  const ltmBlock = longTermMemoryBlock ? `\n${longTermMemoryBlock}` : '';
  return `${soulMd}\n\n${userMd}\n\n${agentMd}${factBlock}${ltmBlock}${locationBlock}

PERSONALITY CALIBRATION:
- Formality: ${settings.personalityFormality}
- Wit: ${settings.personalityWit}
- Active Hardware Protocol: ${settings.activeProtocol}
Respond clearly in natural, articulate prose (Markdown supported).`;
}

export function extractImplicitFact(text: string): { fact: string; category: MemoryFact['category'] } | null {
  const lower = text.toLowerCase().trim();
  if (lower.startsWith('remember that ') || lower.startsWith('remember ')) {
    const fact = text.replace(/^remember\s+(that\s+)?/i, '').trim();
    if (fact.length >= 3) return { fact, category: 'personal' };
  }
  if (lower.startsWith('note that ') || lower.startsWith('keep in mind that ')) {
    const fact = text.replace(/^(note|keep in mind)\s+that\s+/i, '').trim();
    if (fact.length >= 3) return { fact, category: 'personal' };
  }
  if (lower.includes('my favorite ') && lower.includes(' is ')) {
    return { fact: text.trim(), category: 'preference' };
  }
  if (lower.includes('my name is ') || lower.includes('i live in ') || lower.includes('my email is ')) {
    return { fact: text.trim(), category: 'personal' };
  }
  return null;
}

export function evaluateRiskLocal(goal: string): { risky: boolean; reason: string } {
  const lower = goal.toLowerCase();
  const patterns = [
    'send money',
    'transfer',
    'buy',
    'purchase',
    'delete',
    'uninstall',
    'factory reset',
    'send message',
    'send text',
    'call ',
    'email ',
  ];
  if (patterns.some((p) => lower.includes(p))) {
    return {
      risky: true,
      reason: 'Sensitive operation involving external communication, deletion, or financial actions.',
    };
  }
  return { risky: false, reason: 'Standard safe operation.' };
}

export function sanitizeFileName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..') || trimmed.includes('\0')) {
    return null;
  }
  return trimmed.slice(0, 80);
}
