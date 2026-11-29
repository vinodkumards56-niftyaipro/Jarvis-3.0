import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft, BellRing, Cpu, Loader2, MapPin, Moon, ShieldAlert, StopCircle, Sun } from 'lucide-react';
import type {
  ActivePanel,
  ActiveRunningTask,
  AgentMissionReport,
  AndroidDeviceState,
  AppMode,
  AttentionAlert,
  AutomationActionKind,
  AutomationRunLog,
  AutomationTask,
  AutonomousRoutine,
  CalendarReminder,
  ChatMessage,
  CommConversation,
  ConditionMonitor,
  ConversationMemoryEntry,
  DeviceLocation,
  GemmaRuntimeState,
  InboxMessage,
  JarvisSettings,
  KnowledgeNote,
  LearnedSkill,
  MemoryFact,
  MemoryPreference,
  MorningBriefingReport,
  MultiAgentMissionRun,
  OfflineVideoJobRecord,
  PendingCommDraft,
  ProactiveActionType,
  ProactiveContextApprovals,
  ProactiveSuggestion,
  ProactiveSweepResult,
  ProjectMemoryContext,
  RecurringReminder,
  ResearchReport,
  SecurityApprovalRequest,
  SecurityAuditEntry,
  SecurityPolicyConfig,
  SmartDevice,
  SpecialistAgentId,
  SuperpowerModal,
  TaskHistoryEntry,
  TodoItem,
  VirtualFile,
  VisionCaptureRecord,
} from './types/jarvis';
import {
  DEFAULT_AGENT_MD,
  DEFAULT_SETTINGS,
  DEFAULT_SOUL_MD,
  DEFAULT_USER_MD,
  INITIAL_DEVICES,
  INITIAL_FILES,
  INITIAL_INBOX,
  INITIAL_SKILLS,
  buildSystemPrompt,
  extractImplicitFact,
  loadPersisted,
  savePersisted,
} from './lib/jarvisStore';
import { getGemmaState, subscribeGemmaState } from './lib/localBrainEngine';
import { getActiveBrainLabel, routeChat, routeChatStream } from './lib/aiBrainRouter';
import {
  formatCoordinates,
  isLocationExpired,
  pickLocationFromDevice,
} from './lib/deviceLocation';
import { JarvisHudPanel } from './components/JarvisHudPanel';
import { ChatAndAgentPanel } from './components/ChatAndAgentPanel';
import { AutonomousAgentPanel } from './components/AutonomousAgentPanel';
import { AndroidControlAgentPanel } from './components/AndroidControlAgentPanel';
import {
  CommunicationAgentPanel,
  type QueuedCommsAction,
} from './components/CommunicationAgentPanel';
import {
  VisionAgentPanel,
  type QueuedVisionAction,
} from './components/VisionAgentPanel';
import {
  AutomationAgentPanel,
  type QueuedAutomationAction,
} from './components/AutomationAgentPanel';
import {
  LongTermMemoryAgentPanel,
  type QueuedMemoryAction,
} from './components/LongTermMemoryAgentPanel';
import {
  ResearchAgentPanel,
  type QueuedResearchAction,
} from './components/ResearchAgentPanel';
import {
  VideoGenerationAgentPanel,
  type QueuedVideoAction,
} from './components/VideoGenerationAgentPanel';
import {
  MultiAgentManagerPanel,
  type QueuedMultiAgentAction,
} from './components/MultiAgentManagerPanel';
import {
  ProactiveIntelligencePanel,
  type QueuedProactiveAction,
} from './components/ProactiveIntelligencePanel';
import {
  SecurityPermissionPanel,
  type QueuedSecurityAction,
} from './components/SecurityPermissionPanel';
import { DEFAULT_PROACTIVE_APPROVALS } from './lib/proactiveIntelligenceEngine';
import {
  DEFAULT_SECURITY_POLICY,
  INITIAL_SECURITY_AUDIT_LOG,
  evaluateActionLocally,
} from './lib/securityPermissionEngine';
import { INITIAL_ANDROID_DEVICE_STATE } from './lib/androidControlEngine';
import { INITIAL_COMM_CONVERSATIONS } from './lib/commsAgentStore';
import {
  INITIAL_CONVERSATION_MEMORIES,
  INITIAL_MEMORY_PREFERENCES,
  INITIAL_PROJECT_CONTEXTS,
  buildLongTermMemoryPromptBlock,
} from './lib/memoryAgentStore';
import {
  INITIAL_ATTENTION_ALERTS,
  INITIAL_AUTOMATION_TASKS,
  INITIAL_CONDITION_MONITORS,
  INITIAL_RECURRING_REMINDERS,
  computeNextReminderAt,
  evaluateConditionMetric,
  isConditionMonitorReady,
  isRecurringReminderDue,
  isScheduledTaskDue,
  type AutomationWorkspaceSnapshot,
} from './lib/automationEngine';
import { speakText } from './lib/voiceEngine';
import {
  INITIAL_ROUTINES,
  buildLocalProactiveSuggestions,
  isRoutineDue,
  type PersonalWorkspaceActions,
  type PersonalWorkspaceState,
} from './lib/autonomousAgent';
import { SuperpowerModals } from './components/SuperpowerModals';
import { OfflineBrainModal } from './components/OfflineBrainModal';
import {
  DeviceLocationModal,
  type LocationPickerTarget,
} from './components/DeviceLocationModal';
import { VoiceLockModal } from './components/VoiceLockModal';
import { ProductivityPanel } from './components/ProductivityPanel';
import { HermesEvolutionPanel } from './components/HermesEvolutionPanel';
import { HistoryPanel, SettingsPanel } from './components/HistoryAndSettingsPanel';
import { WorkspaceAndCloudHub } from './components/WorkspaceAndCloudHub';
import {
  KnowledgeStudioPanel,
  type IndexedStudioDocument,
} from './components/KnowledgeStudioPanel';
import {
  CommandPaletteAndMiniOrb,
  type CommandPaletteItem,
} from './components/CommandPaletteAndMiniOrb';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';
import {
  appendCloudSecurityAudit,
  initFirebaseAuth,
} from './lib/firebaseWorkspace';

const STORAGE_KEYS = {
  settings: 'jarvis_settings_v1',
  soulMd: 'jarvis_soul_md_v1',
  userMd: 'jarvis_user_md_v1',
  agentMd: 'jarvis_agent_md_v1',
  facts: 'jarvis_facts_v1',
  todos: 'jarvis_todos_v1',
  reminders: 'jarvis_reminders_v1',
  notes: 'jarvis_notes_v1',
  devices: 'jarvis_devices_v1',
  inbox: 'jarvis_inbox_v1',
  files: 'jarvis_files_v1',
  skills: 'jarvis_skills_v1',
  history: 'jarvis_history_v1',
  routines: 'jarvis_agent_routines_v1',
  lastReport: 'jarvis_agent_last_report_v1',
  androidDevice: 'jarvis_android_device_v1',
  commConversations: 'jarvis_comms_threads_v1',
  pendingCommDrafts: 'jarvis_comms_drafts_v1',
  visionHistory: 'jarvis_vision_history_v1',
  videoHistory: 'jarvis_video_history_v1',
  automationTasks: 'jarvis_auto_tasks_v1',
  recurringReminders: 'jarvis_auto_reminders_v1',
  conditionMonitors: 'jarvis_auto_monitors_v1',
  attentionAlerts: 'jarvis_auto_alerts_v1',
  automationLogs: 'jarvis_auto_logs_v1',
  chatMessages: 'jarvis_chat_messages_v1',
  memoryPreferences: 'jarvis_ltm_preferences_v1',
  conversationMemories: 'jarvis_ltm_conversations_v1',
  projectContexts: 'jarvis_ltm_projects_v1',
  researchReports: 'jarvis_research_reports_v1',
  multiAgentRuns: 'jarvis_multi_agent_runs_v1',
  proactiveApprovals: 'jarvis_proactive_approvals_v1',
  morningBriefing: 'jarvis_proactive_briefing_v1',
  proactiveSweep: 'jarvis_proactive_sweep_v1',
  securityPolicy: 'jarvis_security_policy_v1',
  securityApprovals: 'jarvis_security_approvals_v1',
  securityAuditLog: 'jarvis_security_audit_v1',
  studioDocuments: 'jarvis_studio_docs_v1',
};

const INITIAL_TODOS: TodoItem[] = [
  {
    id: 'todo-1',
    title: 'Review optical solver calibration results',
    priority: 'high',
    completed: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'todo-2',
    title: 'Prepare weekly executive status summary',
    priority: 'medium',
    completed: false,
    createdAt: new Date().toISOString(),
  },
];

const INITIAL_REMINDERS: CalendarReminder[] = [
  {
    id: 'rem-1',
    title: 'Hardware Prototype Review Sign-off',
    when: 'Today 4:00 PM',
    createdAt: new Date().toISOString(),
  },
];

const INITIAL_NOTES: KnowledgeNote[] = [
  {
    id: 'note-1',
    title: 'Hermes Protocol Notes',
    content: 'Use Study Protocol for quiet research sessions and Cinema Protocol for evening media.',
    tag: 'workflow',
    createdAt: new Date().toISOString(),
  },
];

export default function App() {
  const [activePanel, setActivePanel] = useState<ActivePanel>('workspace');
  const [appMode, setAppMode] = useState<AppMode>('jarvis');
  const [activeModal, setActiveModal] = useState<SuperpowerModal>(null);
  const [brainModalOpen, setBrainModalOpen] = useState(false);
  const [voiceLockModalOpen, setVoiceLockModalOpen] = useState(false);
  const [locationPickerTarget, setLocationPickerTarget] = useState<LocationPickerTarget | null>(
    null,
  );
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [gemmaState, setGemmaState] = useState<GemmaRuntimeState>(() => getGemmaState());

  useEffect(() => subscribeGemmaState(setGemmaState), []);

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const [settings, setSettings] = useState<JarvisSettings>(() => {
    const saved = loadPersisted<Partial<JarvisSettings>>(STORAGE_KEYS.settings, {});
    const merged: JarvisSettings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      agentPermissions: {
        ...DEFAULT_SETTINGS.agentPermissions,
        ...(saved.agentPermissions ?? {}),
      },
    };
    if (isLocationExpired(merged.deviceLocation)) {
      merged.deviceLocation = null;
    }
    return merged;
  });
  const [soulMd, setSoulMd] = useState<string>(() =>
    loadPersisted(STORAGE_KEYS.soulMd, DEFAULT_SOUL_MD),
  );
  const [userMd, setUserMd] = useState<string>(() =>
    loadPersisted(STORAGE_KEYS.userMd, DEFAULT_USER_MD),
  );
  const [agentMd, setAgentMd] = useState<string>(() =>
    loadPersisted(STORAGE_KEYS.agentMd, DEFAULT_AGENT_MD),
  );
  const [facts, setFacts] = useState<MemoryFact[]>(() =>
    loadPersisted(STORAGE_KEYS.facts, []),
  );
  const [todos, setTodos] = useState<TodoItem[]>(() =>
    loadPersisted(STORAGE_KEYS.todos, INITIAL_TODOS),
  );
  const [reminders, setReminders] = useState<CalendarReminder[]>(() =>
    loadPersisted(STORAGE_KEYS.reminders, INITIAL_REMINDERS),
  );
  const [notes, setNotes] = useState<KnowledgeNote[]>(() =>
    loadPersisted(STORAGE_KEYS.notes, INITIAL_NOTES),
  );
  const [devices, setDevices] = useState<SmartDevice[]>(() =>
    loadPersisted(STORAGE_KEYS.devices, INITIAL_DEVICES),
  );
  const [inbox, setInbox] = useState<InboxMessage[]>(() =>
    loadPersisted(STORAGE_KEYS.inbox, INITIAL_INBOX),
  );
  const [files, setFiles] = useState<VirtualFile[]>(() =>
    loadPersisted(STORAGE_KEYS.files, INITIAL_FILES),
  );
  const [skills, setSkills] = useState<LearnedSkill[]>(() =>
    loadPersisted(STORAGE_KEYS.skills, INITIAL_SKILLS),
  );
  const [history, setHistory] = useState<TaskHistoryEntry[]>(() =>
    loadPersisted(STORAGE_KEYS.history, []),
  );
  const [routines, setRoutines] = useState<AutonomousRoutine[]>(() =>
    loadPersisted(STORAGE_KEYS.routines, INITIAL_ROUTINES),
  );
  const [lastMissionReport, setLastMissionReport] = useState<AgentMissionReport | null>(() =>
    loadPersisted(STORAGE_KEYS.lastReport, null),
  );
  const [proactiveSuggestions, setProactiveSuggestions] = useState<ProactiveSuggestion[]>(() =>
    buildLocalProactiveSuggestions({
      settings,
      todos,
      reminders,
      notes,
      devices,
      inbox,
      files,
      facts,
    }),
  );
  const [queuedAgentGoal, setQueuedAgentGoal] = useState<{
    goal: string;
    routineId?: string;
    nonce: number;
  } | null>(null);
  const [androidDevice, setAndroidDevice] = useState<AndroidDeviceState>(() => {
    const saved = loadPersisted<Partial<AndroidDeviceState>>(STORAGE_KEYS.androidDevice, {});
    return {
      ...INITIAL_ANDROID_DEVICE_STATE,
      ...saved,
      phoneSettings: {
        ...INITIAL_ANDROID_DEVICE_STATE.phoneSettings,
        ...(saved.phoneSettings ?? {}),
      },
      notifications: Array.isArray(saved.notifications)
        ? saved.notifications
        : INITIAL_ANDROID_DEVICE_STATE.notifications,
    };
  });
  const [queuedAndroidGoal, setQueuedAndroidGoal] = useState<{
    goal: string;
    nonce: number;
  } | null>(null);
  const [commConversations, setCommConversations] = useState<CommConversation[]>(() =>
    loadPersisted(STORAGE_KEYS.commConversations, INITIAL_COMM_CONVERSATIONS),
  );
  const [pendingCommDrafts, setPendingCommDrafts] = useState<PendingCommDraft[]>(() =>
    loadPersisted(STORAGE_KEYS.pendingCommDrafts, []),
  );
  const [queuedCommsAction, setQueuedCommsAction] = useState<QueuedCommsAction | null>(null);
  const [visionHistory, setVisionHistory] = useState<VisionCaptureRecord[]>(() =>
    loadPersisted(STORAGE_KEYS.visionHistory, []),
  );
  const [queuedVisionAction, setQueuedVisionAction] = useState<QueuedVisionAction | null>(null);
  const [videoHistory, setVideoHistory] = useState<OfflineVideoJobRecord[]>(() =>
    loadPersisted(STORAGE_KEYS.videoHistory, []),
  );
  const [queuedVideoAction, setQueuedVideoAction] = useState<QueuedVideoAction | null>(null);
  const [automationTasks, setAutomationTasks] = useState<AutomationTask[]>(() =>
    loadPersisted(STORAGE_KEYS.automationTasks, INITIAL_AUTOMATION_TASKS),
  );
  const [recurringReminders, setRecurringReminders] = useState<RecurringReminder[]>(() =>
    loadPersisted(STORAGE_KEYS.recurringReminders, INITIAL_RECURRING_REMINDERS),
  );
  const [conditionMonitors, setConditionMonitors] = useState<ConditionMonitor[]>(() =>
    loadPersisted(STORAGE_KEYS.conditionMonitors, INITIAL_CONDITION_MONITORS),
  );
  const [attentionAlerts, setAttentionAlerts] = useState<AttentionAlert[]>(() =>
    loadPersisted(STORAGE_KEYS.attentionAlerts, INITIAL_ATTENTION_ALERTS),
  );
  const [automationLogs, setAutomationLogs] = useState<AutomationRunLog[]>(() =>
    loadPersisted(STORAGE_KEYS.automationLogs, []),
  );
  const [queuedAutomationAction, setQueuedAutomationAction] =
    useState<QueuedAutomationAction | null>(null);
  const [memoryPreferences, setMemoryPreferences] = useState<MemoryPreference[]>(() =>
    loadPersisted(STORAGE_KEYS.memoryPreferences, INITIAL_MEMORY_PREFERENCES),
  );
  const [conversationMemories, setConversationMemories] = useState<ConversationMemoryEntry[]>(() =>
    loadPersisted(STORAGE_KEYS.conversationMemories, INITIAL_CONVERSATION_MEMORIES),
  );
  const [projectContexts, setProjectContexts] = useState<ProjectMemoryContext[]>(() =>
    loadPersisted(STORAGE_KEYS.projectContexts, INITIAL_PROJECT_CONTEXTS),
  );
  const [queuedMemoryAction, setQueuedMemoryAction] = useState<QueuedMemoryAction | null>(null);
  const [researchReports, setResearchReports] = useState<ResearchReport[]>(() =>
    loadPersisted(STORAGE_KEYS.researchReports, []),
  );
  const [queuedResearchAction, setQueuedResearchAction] = useState<QueuedResearchAction | null>(
    null,
  );
  const [multiAgentRuns, setMultiAgentRuns] = useState<MultiAgentMissionRun[]>(() =>
    loadPersisted(STORAGE_KEYS.multiAgentRuns, []),
  );
  const [queuedMultiAgentAction, setQueuedMultiAgentAction] =
    useState<QueuedMultiAgentAction | null>(null);
  const [proactiveApprovals, setProactiveApprovals] = useState<ProactiveContextApprovals>(() => ({
    ...DEFAULT_PROACTIVE_APPROVALS,
    ...loadPersisted<Partial<ProactiveContextApprovals>>(STORAGE_KEYS.proactiveApprovals, {}),
  }));
  const [morningBriefing, setMorningBriefing] = useState<MorningBriefingReport | null>(() =>
    loadPersisted(STORAGE_KEYS.morningBriefing, null),
  );
  const [proactiveSweep, setProactiveSweep] = useState<ProactiveSweepResult | null>(() =>
    loadPersisted(STORAGE_KEYS.proactiveSweep, null),
  );
  const [queuedProactiveAction, setQueuedProactiveAction] =
    useState<QueuedProactiveAction | null>(null);
  const [securityPolicy, setSecurityPolicy] = useState<SecurityPolicyConfig>(() => {
    const saved = loadPersisted<Partial<SecurityPolicyConfig>>(STORAGE_KEYS.securityPolicy, {});
    return {
      ...DEFAULT_SECURITY_POLICY,
      ...saved,
      domains: {
        ...DEFAULT_SECURITY_POLICY.domains,
        ...(saved.domains ?? {}),
      },
    };
  });
  const [securityApprovals, setSecurityApprovals] = useState<SecurityApprovalRequest[]>(() =>
    loadPersisted(STORAGE_KEYS.securityApprovals, []),
  );
  const [securityAuditLog, setSecurityAuditLog] = useState<SecurityAuditEntry[]>(() =>
    loadPersisted(STORAGE_KEYS.securityAuditLog, INITIAL_SECURITY_AUDIT_LOG),
  );
  const [queuedSecurityAction, setQueuedSecurityAction] =
    useState<QueuedSecurityAction | null>(null);
  const [runningTasksMap, setRunningTasksMap] = useState<Record<string, ActiveRunningTask>>({});
  const [globalCancelNonce, setGlobalCancelNonce] = useState(0);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [studioDocuments, setStudioDocuments] = useState<IndexedStudioDocument[]>(() =>
    loadPersisted(STORAGE_KEYS.studioDocuments, []),
  );

  useEffect(() => {
    const unsubscribe = initFirebaseAuth((user, token) => {
      setFirebaseUser(user);
      setWorkspaceToken(token);
    });
    return () => unsubscribe();
  }, []);

  // Live HUD & Chat state
  const [lastReply, setLastReply] = useState<string>(
    'Good day, sir. All JARVIS subsystems are online — voice HUD, autonomous agent, optical solver, polyglot translator, airspace radar, smart home, and Hermes memory are ready at your command.',
  );
  const [isHudThinking, setIsHudThinking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadPersisted(STORAGE_KEYS.chatMessages, []),
  );
  const [isStreaming, setIsStreaming] = useState(false);

  // Sync dark mode and hologram accent palette on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    root.dataset.jarvisTheme = settings.hologramTheme;
    savePersisted(STORAGE_KEYS.settings, settings);
  }, [settings]);

  useEffect(() => savePersisted(STORAGE_KEYS.soulMd, soulMd), [soulMd]);
  useEffect(() => savePersisted(STORAGE_KEYS.userMd, userMd), [userMd]);
  useEffect(() => savePersisted(STORAGE_KEYS.agentMd, agentMd), [agentMd]);
  useEffect(() => savePersisted(STORAGE_KEYS.facts, facts), [facts]);
  useEffect(() => savePersisted(STORAGE_KEYS.todos, todos), [todos]);
  useEffect(() => savePersisted(STORAGE_KEYS.reminders, reminders), [reminders]);
  useEffect(() => savePersisted(STORAGE_KEYS.notes, notes), [notes]);
  useEffect(() => savePersisted(STORAGE_KEYS.devices, devices), [devices]);
  useEffect(() => savePersisted(STORAGE_KEYS.inbox, inbox), [inbox]);
  useEffect(() => savePersisted(STORAGE_KEYS.files, files), [files]);
  useEffect(() => savePersisted(STORAGE_KEYS.skills, skills), [skills]);
  useEffect(() => savePersisted(STORAGE_KEYS.history, history), [history]);
  useEffect(() => savePersisted(STORAGE_KEYS.routines, routines), [routines]);
  useEffect(() => savePersisted(STORAGE_KEYS.lastReport, lastMissionReport), [lastMissionReport]);
  useEffect(() => savePersisted(STORAGE_KEYS.androidDevice, androidDevice), [androidDevice]);
  useEffect(
    () => savePersisted(STORAGE_KEYS.commConversations, commConversations),
    [commConversations],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.pendingCommDrafts, pendingCommDrafts),
    [pendingCommDrafts],
  );
  useEffect(() => savePersisted(STORAGE_KEYS.visionHistory, visionHistory), [visionHistory]);
  useEffect(() => savePersisted(STORAGE_KEYS.videoHistory, videoHistory), [videoHistory]);
  useEffect(() => savePersisted(STORAGE_KEYS.automationTasks, automationTasks), [automationTasks]);
  useEffect(
    () => savePersisted(STORAGE_KEYS.recurringReminders, recurringReminders),
    [recurringReminders],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.conditionMonitors, conditionMonitors),
    [conditionMonitors],
  );
  useEffect(() => savePersisted(STORAGE_KEYS.attentionAlerts, attentionAlerts), [attentionAlerts]);
  useEffect(() => savePersisted(STORAGE_KEYS.automationLogs, automationLogs), [automationLogs]);
  useEffect(
    () => savePersisted(STORAGE_KEYS.chatMessages, messages.slice(-40)),
    [messages],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.memoryPreferences, memoryPreferences),
    [memoryPreferences],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.conversationMemories, conversationMemories),
    [conversationMemories],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.projectContexts, projectContexts),
    [projectContexts],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.researchReports, researchReports),
    [researchReports],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.multiAgentRuns, multiAgentRuns),
    [multiAgentRuns],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.proactiveApprovals, proactiveApprovals),
    [proactiveApprovals],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.morningBriefing, morningBriefing),
    [morningBriefing],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.proactiveSweep, proactiveSweep),
    [proactiveSweep],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.securityPolicy, securityPolicy),
    [securityPolicy],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.securityApprovals, securityApprovals),
    [securityApprovals],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.securityAuditLog, securityAuditLog.slice(0, 200)),
    [securityAuditLog],
  );
  useEffect(
    () => savePersisted(STORAGE_KEYS.studioDocuments, studioDocuments),
    [studioDocuments],
  );

  const appendSecurityAudit = useCallback(
    (entry: Omit<SecurityAuditEntry, 'id' | 'timestamp'>) => {
      const id = `sec-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setSecurityAuditLog((prev) =>
        [
          {
            ...entry,
            id,
            timestamp: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 200),
      );
      if (
        firebaseUser &&
        (entry.outcome === 'allowed' ||
          entry.outcome === 'blocked' ||
          entry.outcome === 'approved' ||
          entry.outcome === 'denied' ||
          entry.outcome === 'cancelled')
      ) {
        void appendCloudSecurityAudit(firebaseUser.uid, {
          id,
          sourceAgent: entry.sourceAgent,
          action: entry.action,
          outcome: entry.outcome,
          riskLevel: entry.riskLevel,
        }).catch(() => {
          // Keep local audit resilient if offline
        });
      }
    },
    [firebaseUser],
  );

  const enqueueSecurityApproval = useCallback(
    (req: Omit<SecurityApprovalRequest, 'id' | 'createdAt' | 'status'>) => {
      const id = `sec-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setSecurityApprovals((prev) => [
        {
          ...req,
          id,
          createdAt: new Date().toISOString(),
          status: 'pending',
        },
        ...prev,
      ]);
      appendSecurityAudit({
        sourceAgent: req.sourceAgent,
        domain: req.domain,
        action: req.actionSummary,
        target: req.target,
        riskLevel: req.riskLevel,
        outcome: 'pending_approval',
        reason: `${req.policyRule}: Held in Approval Queue pending explicit operator confirmation.`,
      });
    },
    [appendSecurityAudit],
  );

  const handleRunningTaskSlot = useCallback(
    (slotKey: string, task: ActiveRunningTask | null) => {
      setRunningTasksMap((prev) => {
        if (!task) {
          if (!(slotKey in prev)) return prev;
          const next = { ...prev };
          delete next[slotKey];
          return next;
        }
        const existing = prev[slotKey];
        if (
          existing &&
          existing.title === task.title &&
          existing.status === task.status &&
          existing.agent === task.agent
        ) {
          return prev;
        }
        return { ...prev, [slotKey]: task };
      });
    },
    [],
  );

  const handleAutonomousRunningChange = useCallback(
    (task: ActiveRunningTask | null) => handleRunningTaskSlot('autonomous', task),
    [handleRunningTaskSlot],
  );
  const handleAndroidRunningChange = useCallback(
    (task: ActiveRunningTask | null) => handleRunningTaskSlot('android', task),
    [handleRunningTaskSlot],
  );
  const handleMultiAgentRunningChange = useCallback(
    (task: ActiveRunningTask | null) => handleRunningTaskSlot('multi_agent', task),
    [handleRunningTaskSlot],
  );

  const activeRunningTasksList = useMemo(
    () => Object.values(runningTasksMap),
    [runningTasksMap],
  );

  const handleCancelAllRunningTasks = useCallback(() => {
    const running = Object.values(runningTasksMap);
    setGlobalCancelNonce((n) => n + 1);
    setIsStreaming(false);
    setIsHudThinking(false);
    setRunningTasksMap({});
    appendSecurityAudit({
      sourceAgent: 'Security Agent',
      domain: 'system',
      action:
        running.length > 0
          ? `Immediate Kill Switch cancelled ${running.length} running task(s)`
          : 'Immediate Kill Switch broadcast',
      target: running.map((t) => `${t.agent}: ${t.title}`).join('; ') || 'All Agents',
      riskLevel: running.length > 0 ? 'high' : 'low',
      outcome: 'cancelled',
      reason: 'Operator triggered immediate cancellation of running tasks.',
    });
  }, [runningTasksMap, appendSecurityAudit]);

  const handleCancelSingleTask = useCallback(
    (taskId: string) => {
      const target = Object.values(runningTasksMap).find((t) => t.id === taskId);
      setGlobalCancelNonce((n) => n + 1);
      setRunningTasksMap((prev) => {
        const next: Record<string, ActiveRunningTask> = {};
        Object.entries(prev).forEach(([k, v]) => {
          if (v.id !== taskId) next[k] = v;
        });
        return next;
      });
      if (target) {
        appendSecurityAudit({
          sourceAgent: target.agent,
          domain: 'automation_workflows',
          action: `Cancelled running task: ${target.title}`,
          target: target.agent,
          riskLevel: 'medium',
          outcome: 'cancelled',
          reason: 'Task terminated immediately by operator via Security Agent.',
        });
      }
    },
    [runningTasksMap, appendSecurityAudit],
  );

  // Lightweight background scheduler for enabled Autopilot Routines
  useEffect(() => {
    const checkDue = () => {
      if (queuedAgentGoal) return;
      const now = new Date();
      const due = routines.find((r) => isRoutineDue(r, now));
      if (due) {
        setActivePanel('workspace');
        setAppMode('agent');
        setQueuedAgentGoal({ goal: due.goal, routineId: due.id, nonce: Date.now() });
      }
    };
    const timer = window.setInterval(checkDue, 30_000);
    return () => window.clearInterval(timer);
  }, [routines, queuedAgentGoal]);

  const dispatchBrowserNotification = useCallback((title: string, body: string) => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore blocked notifications in sandboxed frames
      }
    }
  }, []);

  const pushAutomationLog = useCallback((entry: Omit<AutomationRunLog, 'id' | 'timestamp'>) => {
    setAutomationLogs((prev) =>
      [
        {
          ...entry,
          id: `alog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 60),
    );
  }, []);

  const pushAttentionAlert = useCallback(
    (alert: Omit<AttentionAlert, 'id' | 'createdAt' | 'status'>) => {
      setAttentionAlerts((prev) =>
        [
          {
            ...alert,
            id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            createdAt: new Date().toISOString(),
            status: 'unread' as const,
          },
          ...prev,
        ].slice(0, 40),
      );
      dispatchBrowserNotification(`Jarvis · ${alert.title}`, alert.message);
    },
    [dispatchBrowserNotification],
  );

  const executeAutomationAction = useCallback(
    (
      actionKind: AutomationActionKind,
      actionPayload: string,
      sourceName: string,
      sourceType: AutomationRunLog['sourceType'],
    ) => {
      // A5: Enforce Security & Permission Agent policy & Emergency Lockdown on Automation workflows
      const securityCheck = evaluateActionLocally({
        actionText: `${sourceName}: ${actionKind} ${actionPayload}`,
        target: sourceName,
        domainOverride: 'automation_workflows',
        policy: securityPolicy,
      });

      if (securityCheck.verdict === 'block') {
        appendSecurityAudit({
          sourceAgent: 'Automation Agent',
          domain: 'automation_workflows',
          action: `Blocked automation (${sourceName}): ${actionPayload}`,
          target: sourceName,
          riskLevel: securityCheck.riskLevel,
          outcome: 'blocked',
          reason: `${securityCheck.policyRuleTriggered}: ${securityCheck.reason}`,
        });
        pushAutomationLog({
          sourceType,
          sourceName,
          actionKind,
          outcome: 'failed',
          detail: `Blocked by Security Policy (${securityCheck.policyRuleTriggered}).`,
        });
        return;
      }

      if (
        securityCheck.verdict === 'require_approval' &&
        sourceType !== 'attention_approval'
      ) {
        enqueueSecurityApproval({
          title: `Automation: ${sourceName}`,
          actionSummary: `${actionKind}: ${actionPayload}`,
          sourceAgent: 'Automation Agent',
          domain: 'automation_workflows',
          riskLevel: securityCheck.riskLevel,
          target: sourceName,
          policyRule: securityCheck.policyRuleTriggered,
          aiAssessment: securityCheck.reason,
          actionType: 'custom_command',
          actionPayload,
        });
        pushAttentionAlert({
          severity: 'attention_required',
          sourceType: sourceType === 'condition_monitor' ? 'condition_monitor' : 'scheduled_task',
          sourceId: sourceName,
          title: `Security Approval Needed: ${sourceName}`,
          message: `Held by Security Policy (${securityCheck.policyRuleTriggered}). Approve to run: ${actionPayload}`,
          pendingAction: { actionKind, actionPayload },
        });
        pushAutomationLog({
          sourceType,
          sourceName,
          actionKind,
          outcome: 'awaiting_attention',
          detail: `Held for Security Approval (${securityCheck.policyRuleTriggered}).`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      if (actionKind === 'autonomous_agent_workflow') {
        setActivePanel('workspace');
        setAppMode('agent');
        setQueuedAgentGoal({ goal: actionPayload, nonce: Date.now() });
      } else if (actionKind === 'android_workflow') {
        setActivePanel('workspace');
        setAppMode('android');
        setQueuedAndroidGoal({ goal: actionPayload, nonce: Date.now() });
      } else if (actionKind === 'comms_triage_workflow') {
        setActivePanel('workspace');
        setAppMode('comms');
        setQueuedCommsAction({ kind: 'analyze', nonce: Date.now() });
      } else if (actionKind === 'protocol_change') {
        const lowerP = actionPayload.trim().toLowerCase();
        const proto: JarvisSettings['activeProtocol'] =
          lowerP === 'study' ||
          lowerP === 'night' ||
          lowerP === 'work' ||
          lowerP === 'cinema' ||
          lowerP === 'nominal'
            ? lowerP
            : 'nominal';
        activateProtocol(proto);
      } else if (actionKind === 'create_todo') {
        setTodos((prev) => [
          {
            id: `todo-auto-${Date.now()}`,
            title: actionPayload,
            priority: 'high',
            completed: false,
            createdAt: nowIso,
          },
          ...prev,
        ]);
      } else if (actionKind === 'attention_alert') {
        pushAttentionAlert({
          severity: 'attention_required',
          sourceType: sourceType === 'attention_approval' ? 'scheduled_task' : sourceType,
          sourceId: sourceName,
          title: sourceName,
          message: actionPayload,
        });
      }

      appendSecurityAudit({
        sourceAgent: 'Automation Agent',
        domain: 'automation_workflows',
        action: `Executed ${actionKind}: ${actionPayload}`,
        target: sourceName,
        riskLevel: 'low',
        outcome: sourceType === 'attention_approval' ? 'approved' : 'allowed',
        reason: 'Automation workflow verified against Security Policy.',
      });

      pushAutomationLog({
        sourceType,
        sourceName,
        actionKind,
        outcome: 'executed',
        detail: actionPayload,
      });

      setHistory((prev) => [
        {
          id: `hist-auto-${Date.now()}`,
          goal: `Automation (${sourceName}): ${actionPayload}`,
          status: 'success',
          steps: 1,
          startedAt: nowIso,
          finishedAt: new Date().toISOString(),
          logs: [`Triggered ${actionKind}: ${actionPayload}`],
        },
        ...prev,
      ]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      appendSecurityAudit,
      enqueueSecurityApproval,
      pushAttentionAlert,
      pushAutomationLog,
      securityPolicy,
    ],
  );

  const handleRunScheduledTask = useCallback(
    (task: AutomationTask, manual = false) => {
      const nowIso = new Date().toISOString();
      setAutomationTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, lastRunAt: nowIso, runCount: t.runCount + 1 } : t,
        ),
      );

      if (task.requireApprovalBeforeRun && !manual) {
        pushAttentionAlert({
          severity: 'attention_required',
          sourceType: 'scheduled_task',
          sourceId: task.id,
          title: `Scheduled Workflow Ready: ${task.name}`,
          message: `Scheduled trigger fired. Approve to run: ${task.actionPayload}`,
          pendingAction: {
            actionKind: task.actionKind,
            actionPayload: task.actionPayload,
          },
        });
        pushAutomationLog({
          sourceType: 'scheduled_task',
          sourceName: task.name,
          actionKind: task.actionKind,
          outcome: 'awaiting_attention',
          detail: 'Paused in Attention Queue awaiting operator approval.',
        });
        if (settings.voiceFeedback) {
          speakText(
            `Attention required, sir. Scheduled task ${task.name} is awaiting your approval.`,
            settings.voiceProfile,
          );
        }
        return;
      }

      executeAutomationAction(task.actionKind, task.actionPayload, task.name, 'scheduled_task');
    },
    [executeAutomationAction, pushAttentionAlert, pushAutomationLog, settings.voiceFeedback, settings.voiceProfile],
  );

  const handleTriggerReminder = useCallback(
    (rem: RecurringReminder) => {
      const now = new Date();
      const nextFire = computeNextReminderAt(
        rem.recurrence,
        rem.timeOfDay,
        now,
        rem.intervalMinutes ?? 60,
        rem.dayOfWeek ?? 1,
      );
      setRecurringReminders((prev) =>
        prev.map((r) =>
          r.id === rem.id
            ? {
                ...r,
                lastTriggeredAt: now.toISOString(),
                nextFireAt: nextFire,
                triggerCount: r.triggerCount + 1,
              }
            : r,
        ),
      );

      pushAttentionAlert({
        severity: 'info',
        sourceType: 'recurring_reminder',
        sourceId: rem.id,
        title: `Reminder: ${rem.title}`,
        message: rem.notes || 'Scheduled recurring reminder triggered.',
      });

      pushAutomationLog({
        sourceType: 'recurring_reminder',
        sourceName: rem.title,
        actionKind: 'reminder_alert',
        outcome: 'executed',
        detail: rem.notes || `Next fire scheduled for ${new Date(nextFire).toLocaleString()}`,
      });

      if (rem.spokenAlert && settings.voiceFeedback) {
        speakText(`Reminder, sir: ${rem.title}. ${rem.notes || ''}`, settings.voiceProfile);
      }
    },
    [pushAttentionAlert, pushAutomationLog, settings.voiceFeedback, settings.voiceProfile],
  );

  const automationSnapshot: AutomationWorkspaceSnapshot = useMemo(
    () => ({
      androidDevice,
      commConversations,
      pendingCommDrafts,
      todos,
      devices,
      now: new Date(),
    }),
    [androidDevice, commConversations, pendingCommDrafts, todos, devices],
  );

  const evaluateApprovedMonitors = useCallback(
    (ignoreCooldown = false): number => {
      const now = new Date();
      const snapshot: AutomationWorkspaceSnapshot = {
        androidDevice,
        commConversations,
        pendingCommDrafts,
        todos,
        devices,
        now,
      };
      let triggeredCount = 0;

      conditionMonitors.forEach((mon) => {
        if (!mon.approvedByUser) return;
        if (!ignoreCooldown && !isConditionMonitorReady(mon, now)) return;

        const evalRes = evaluateConditionMetric(mon.metric, mon.threshold, snapshot);
        if (!evalRes.triggered) return;

        triggeredCount += 1;
        setConditionMonitors((prev) =>
          prev.map((m) =>
            m.id === mon.id
              ? {
                  ...m,
                  lastCheckedAt: now.toISOString(),
                  lastTriggeredAt: now.toISOString(),
                  triggerCount: m.triggerCount + 1,
                }
              : m,
          ),
        );

        if (mon.requireApprovalBeforeRun) {
          pushAttentionAlert({
            severity: 'attention_required',
            sourceType: 'condition_monitor',
            sourceId: mon.id,
            title: `Condition Matched: ${mon.name}`,
            message: `${evalRes.comparisonText}. Ready to run: ${mon.actionPayload}`,
            pendingAction: {
              actionKind: mon.actionKind,
              actionPayload: mon.actionPayload,
            },
          });
          pushAutomationLog({
            sourceType: 'condition_monitor',
            sourceName: mon.name,
            actionKind: mon.actionKind,
            outcome: 'awaiting_attention',
            detail: `Condition matched (${evalRes.comparisonText}); queued for your approval.`,
          });
          if (settings.voiceFeedback) {
            speakText(
              `Condition alert, sir: ${mon.name} matched and needs your attention.`,
              settings.voiceProfile,
            );
          }
        } else {
          executeAutomationAction(mon.actionKind, mon.actionPayload, mon.name, 'condition_monitor');
        }
      });

      return triggeredCount;
    },
    [
      androidDevice,
      commConversations,
      conditionMonitors,
      devices,
      executeAutomationAction,
      pendingCommDrafts,
      pushAttentionAlert,
      pushAutomationLog,
      settings.voiceFeedback,
      settings.voiceProfile,
      todos,
    ],
  );

  // Live 15-second background Automation Agent loop (scheduled tasks, recurring reminders, approved monitors)
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      automationTasks.forEach((task) => {
        if (isScheduledTaskDue(task, now)) {
          handleRunScheduledTask(task, false);
        }
      });
      recurringReminders.forEach((rem) => {
        if (isRecurringReminderDue(rem, now)) {
          handleTriggerReminder(rem);
        }
      });
      evaluateApprovedMonitors(false);
    };
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [
    automationTasks,
    recurringReminders,
    handleRunScheduledTask,
    handleTriggerReminder,
    evaluateApprovedMonitors,
  ]);

  const longTermMemoryBlock = useMemo(
    () =>
      buildLongTermMemoryPromptBlock({
        preferences: memoryPreferences,
        projects: projectContexts,
        conversations: conversationMemories,
        todos,
        reminders,
      }),
    [memoryPreferences, projectContexts, conversationMemories, todos, reminders],
  );

  const systemPrompt = useMemo(
    () => buildSystemPrompt(soulMd, userMd, agentMd, facts, settings, longTermMemoryBlock),
    [soulMd, userMd, agentMd, facts, settings, longTermMemoryBlock],
  );

  const updateSettings = (patch: Partial<JarvisSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const activateProtocol = (protocol: JarvisSettings['activeProtocol']) => {
    updateSettings({ activeProtocol: protocol });
    setDevices((prev) =>
      prev.map((d) => {
        if (protocol === 'study') {
          if (d.entityId === 'light.desk_lamp') return { ...d, isOn: true, brightnessPct: 85 };
          if (d.entityId === 'light.living_room') return { ...d, isOn: false };
          if (d.entityId === 'scene.cinema_mode') return { ...d, isOn: false };
        } else if (protocol === 'night') {
          if (d.type === 'light') return { ...d, isOn: true, brightnessPct: 20 };
          if (d.entityId === 'switch.studio_monitors') return { ...d, isOn: false };
        } else if (protocol === 'cinema') {
          if (d.type === 'light') return { ...d, isOn: false };
          if (d.entityId === 'scene.cinema_mode') return { ...d, isOn: true };
          if (d.entityId === 'switch.studio_monitors') return { ...d, isOn: true };
        } else if (protocol === 'work') {
          if (d.type === 'light') return { ...d, isOn: true, brightnessPct: 95 };
          if (d.entityId === 'scene.cinema_mode') return { ...d, isOn: false };
        } else {
          if (d.entityId === 'light.living_room') return { ...d, isOn: true, brightnessPct: 75 };
          if (d.entityId === 'light.desk_lamp') return { ...d, isOn: true, brightnessPct: 60 };
          if (d.entityId === 'scene.cinema_mode') return { ...d, isOn: false };
        }
        return d;
      }),
    );
  };

  const addMemoryFact = (fact: string, category: MemoryFact['category']) => {
    setFacts((prev) => [
      { id: `fact-${Date.now()}`, fact, category, createdAt: new Date().toISOString() },
      ...prev,
    ]);
  };

  const personalWorkspaceState: PersonalWorkspaceState = useMemo(
    () => ({
      settings,
      todos,
      reminders,
      notes,
      devices,
      inbox,
      files,
      facts,
    }),
    [settings, todos, reminders, notes, devices, inbox, files, facts],
  );

  const personalWorkspaceActions: PersonalWorkspaceActions = useMemo(
    () => ({
      addTodo: (title, priority) =>
        setTodos((prev) => [
          {
            id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            priority,
            completed: false,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]),
      completeTodoByQuery: (query) => {
        const q = query.trim().toLowerCase();
        const found = todos.find((t) => !t.completed && t.title.toLowerCase().includes(q));
        if (!found) return null;
        setTodos((prev) =>
          prev.map((t) => (t.id === found.id ? { ...t, completed: true } : t)),
        );
        return found;
      },
      addReminder: (title, when) =>
        setReminders((prev) => [
          {
            id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            when,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]),
      addNote: (title, content, tag) =>
        setNotes((prev) => [
          {
            id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            content,
            tag,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]),
      saveFile: (folder, name, content) => {
        setFiles((prev) => {
          const idx = prev.findIndex((f) => f.folder === folder && f.name === name);
          const now = new Date().toISOString();
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], content, updatedAt: now };
            return copy;
          }
          return [
            { id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, folder, name, content, updatedAt: now },
            ...prev,
          ];
        });
      },
      addMemoryFact,
      activateProtocol,
      setDeviceState: (deviceQuery, isOn, brightnessPct) => {
        const q = deviceQuery.trim().toLowerCase();
        const match = devices.find(
          (d) =>
            d.friendlyName.toLowerCase().includes(q) ||
            d.entityId.toLowerCase().includes(q),
        );
        if (!match) return null;
        setDevices((prev) =>
          prev.map((d) =>
            d.entityId === match.entityId
              ? { ...d, isOn, brightnessPct: brightnessPct ?? d.brightnessPct }
              : d,
          ),
        );
        return { ...match, isOn, brightnessPct: brightnessPct ?? match.brightnessPct };
      },
      addInboxDraft: (to, subject, body) =>
        setInbox((prev) => [
          {
            id: `draft-${Date.now()}`,
            kind: 'email',
            sender: `Draft to ${to}`,
            subject: `[Draft] ${subject}`,
            body,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
          ...prev,
        ]),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todos, devices],
  );

  // Voice & Command Bar intelligent router preserving all JARVIS capabilities
  const handleRunCommand = async (rawCommand: string): Promise<string> => {
    const cmd = rawCommand.trim();
    const lower = cmd.toLowerCase();
    setIsHudThinking(true);

    try {
      // 0A. Immediate Task Cancellation & Security Agent Emergency Commands (always permitted)
      if (
        lower === 'cancel all tasks' ||
        lower === 'stop all tasks' ||
        lower === 'emergency stop' ||
        lower === 'abort running tasks' ||
        lower === 'cancel running tasks'
      ) {
        handleCancelAllRunningTasks();
        const reply =
          'Immediate kill signal executed, sir. All active agent tasks have been cancelled and logged in Security Action History.';
        setLastReply(reply);
        return reply;
      }

      if (lower.includes('engage lockdown') || lower === 'emergency lockdown') {
        setSecurityPolicy((prev) => ({ ...prev, emergencyLockdown: true }));
        handleCancelAllRunningTasks();
        appendSecurityAudit({
          sourceAgent: 'Voice HUD',
          domain: 'system',
          action: 'Engaged Emergency Lockdown via Voice Command',
          target: 'Global Policy Matrix',
          riskLevel: 'critical',
          outcome: 'blocked',
          reason: 'Operator engaged Emergency Lockdown.',
        });
        const reply =
          'Emergency Lockdown is now ENGAGED, sir. Outbound messages, transactions, Android controls, and automations are blocked.';
        setLastReply(reply);
        return reply;
      }

      if (lower.includes('disengage lockdown') || lower.includes('disable lockdown')) {
        setSecurityPolicy((prev) => ({ ...prev, emergencyLockdown: false }));
        appendSecurityAudit({
          sourceAgent: 'Voice HUD',
          domain: 'system',
          action: 'Disengaged Emergency Lockdown via Voice Command',
          target: 'Global Policy Matrix',
          riskLevel: 'medium',
          outcome: 'allowed',
          reason: 'Operator disengaged Emergency Lockdown.',
        });
        const reply = 'Emergency Lockdown disengaged, sir. Standard security policies are active.';
        setLastReply(reply);
        return reply;
      }

      // 0B. Pre-Action Security Guard for unauthorized financial transactions or direct outbound messaging
      const preCheck = evaluateActionLocally({
        actionDescription: cmd,
        policy: securityPolicy,
        conversations: commConversations,
      });
      if (
        (preCheck.isTransactionThreat || preCheck.isMessageThreat) &&
        preCheck.verdict !== 'allow'
      ) {
        setActivePanel('workspace');
        setAppMode('security');
        if (preCheck.verdict === 'block') {
          appendSecurityAudit({
            sourceAgent: 'Voice HUD',
            domain: preCheck.domain,
            action: cmd,
            target: preCheck.isTransactionThreat ? 'Financial Transaction' : 'Outbound Message',
            riskLevel: preCheck.riskLevel,
            outcome: 'blocked',
            reason: `${preCheck.policyRuleTriggered}: ${preCheck.reason}`,
          });
          setQueuedSecurityAction({ kind: 'history', nonce: Date.now() });
          const reply = `**Security Agent Blocked Action** (${preCheck.policyRuleTriggered}): ${preCheck.reason}`;
          setLastReply(reply);
          return reply;
        }

        enqueueSecurityApproval({
          title: cmd.slice(0, 72),
          actionSummary: cmd,
          sourceAgent: 'Voice HUD',
          domain: preCheck.domain,
          riskLevel: preCheck.riskLevel,
          target: preCheck.isTransactionThreat ? 'Financial Transaction' : 'Outbound Message',
          policyRule: preCheck.policyRuleTriggered,
          aiAssessment: preCheck.reason,
          actionType: 'custom_command',
          actionPayload: cmd,
        });
        setQueuedSecurityAction({ kind: 'approvals', nonce: Date.now() });
        const reply = `**Approval Required** (${preCheck.policyRuleTriggered}): Held in the Security Approval Queue for your explicit confirmation, sir.`;
        setLastReply(reply);
        return reply;
      }

      // 1. Implicit memory capture
      const extracted = extractImplicitFact(cmd);
      if (extracted) {
        addMemoryFact(extracted.fact, extracted.category);
        const reply = `Noted and saved to Hermes long-term memory, sir: **"${extracted.fact}"**.`;
        setLastReply(reply);
        return reply;
      }

      // 1B. Direct Autonomous Personal Agent Delegation from Voice / HUD
      const agentTrigger = cmd.match(/^(?:agent|autonomously|autopilot|run autonomous(?:\s+agent)?)\s*[:,-]?\s*(.+)$/i);
      if (agentTrigger && agentTrigger[1].trim().length >= 3) {
        const missionGoal = agentTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('agent');
        setQueuedAgentGoal({ goal: missionGoal, nonce: Date.now() });
        const reply = `Launching Autonomous Personal Agent for: **"${missionGoal}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (lower === 'open agent' || lower === 'autonomous agent' || lower === 'agent mode') {
        setActivePanel('workspace');
        setAppMode('agent');
        const reply = 'Autonomous Personal Agent cockpit is open, sir.';
        setLastReply(reply);
        return reply;
      }

      // 1C. Direct Android Control Agent Delegation from Voice / HUD
      const androidTrigger = cmd.match(/^(?:android|phone|mobile)\s*[:,-]\s*(.+)$/i);
      if (androidTrigger && androidTrigger[1].trim().length >= 3) {
        const androidGoal = androidTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('android');
        setQueuedAndroidGoal({ goal: androidGoal, nonce: Date.now() });
        const reply = `Routing to Android Control Agent: **"${androidGoal}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open android agent' ||
        lower === 'android agent' ||
        lower === 'android control'
      ) {
        setActivePanel('workspace');
        setAppMode('android');
        const reply = 'Android Control Agent is open, sir. You can launch apps, read notifications, manage phone settings, or run multi-step Android workflows.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('read notifications') ||
        lower.includes('read my notifications') ||
        lower.includes('check notifications') ||
        lower.includes('do not disturb') ||
        lower.includes('airplane mode') ||
        lower.includes('flashlight') ||
        lower.includes('screen brightness')
      ) {
        setActivePanel('workspace');
        setAppMode('android');
        setQueuedAndroidGoal({ goal: cmd, nonce: Date.now() });
        const reply = `Executing Android Control workflow for **"${cmd}"**, sir.`;
        setLastReply(reply);
        return reply;
      }

      // 1D. Direct Communication Agent Delegation from Voice / HUD
      const commsTrigger = cmd.match(/^(?:comms|communication|messages?)\s*[:,-]\s*(.+)$/i);
      if (commsTrigger && commsTrigger[1].trim().length >= 3) {
        const commsQuery = commsTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('comms');
        setQueuedCommsAction({ kind: 'draft', query: commsQuery, nonce: Date.now() });
        const reply = `Opening Communication Agent to handle **"${commsQuery}"** — any outbound message will wait for your approval before sending, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open communication agent' ||
        lower === 'communication agent' ||
        lower === 'comms agent' ||
        lower === 'open comms' ||
        lower === 'open comms agent'
      ) {
        setActivePanel('workspace');
        setAppMode('comms');
        setQueuedCommsAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Communication Agent is open, sir. I can read and summarize threads, find important conversations, and prepare SMS or email replies awaiting your approval.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('summarize my messages') ||
        lower.includes('summarize messages') ||
        lower.includes('read and summarize') ||
        lower.includes('find important conversations') ||
        lower.includes('important conversations') ||
        lower.includes('important messages')
      ) {
        setActivePanel('workspace');
        setAppMode('comms');
        setQueuedCommsAction({ kind: 'analyze', nonce: Date.now() });
        const reply =
          'Scanning and ranking your SMS and email conversations for priority and summaries now, sir.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.startsWith('draft email') ||
        lower.startsWith('draft an email') ||
        lower.startsWith('draft sms') ||
        lower.startsWith('draft text') ||
        lower.startsWith('draft reply') ||
        lower.startsWith('draft a reply') ||
        lower.startsWith('reply to ')
      ) {
        setActivePanel('workspace');
        setAppMode('comms');
        setQueuedCommsAction({ kind: 'draft', query: cmd, nonce: Date.now() });
        const reply = `Preparing a context-aware draft for **"${cmd}"** in the Communication Agent — it will hold for your explicit approval before sending, sir.`;
        setLastReply(reply);
        return reply;
      }

      // 1E. Direct Vision Agent Delegation from Voice / HUD
      const visionTrigger = cmd.match(/^(?:vision|ocr|inspect)\s*[:,-]\s*(.+)$/i);
      if (visionTrigger && visionTrigger[1].trim().length >= 3) {
        const visionPrompt = visionTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({ kind: 'open', prompt: visionPrompt, nonce: Date.now() });
        const reply = `Vision Agent is ready with focus **"${visionPrompt}"** — capture a camera frame, upload a document, or inspect your phone screen, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open vision agent' ||
        lower === 'vision agent' ||
        lower === 'open vision'
      ) {
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Vision Agent is open, sir. I can understand camera images, read documents with OCR, identify objects and text, analyze screenshots, and explain your phone screen.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('what is on my phone') ||
        lower.includes("what's on my phone") ||
        lower.includes('explain my phone') ||
        lower.includes('explain phone screen') ||
        lower.includes('displayed on the phone') ||
        lower.includes('inspect phone screen')
      ) {
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({ kind: 'phone_screen', prompt: cmd, nonce: Date.now() });
        const reply = 'Capturing and explaining what is currently displayed on your phone, sir.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('read document') ||
        lower.includes('scan document') ||
        lower.includes('document ocr') ||
        lower.includes('extract text') ||
        lower === 'ocr'
      ) {
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({ kind: 'document_ocr', nonce: Date.now() });
        const reply =
          'Document OCR mode is ready in the Vision Agent, sir. Upload, paste, or photograph any document to extract verbatim text and structured fields.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('understand screenshot') ||
        lower.includes('analyze screenshot') ||
        lower.includes('explain screenshot') ||
        lower.includes('capture screen')
      ) {
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({ kind: 'screenshot', nonce: Date.now() });
        const reply =
          'Screenshot analysis mode is open in Vision Agent, sir. Press Ctrl+V to paste a screenshot, upload one, or click Capture Screen.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('identify objects') ||
        lower.includes('identify text') ||
        lower.includes('open camera')
      ) {
        setActivePanel('workspace');
        setAppMode('vision');
        setQueuedVisionAction({
          kind: lower.includes('open camera') ? 'camera' : 'objects_text',
          nonce: Date.now(),
        });
        const reply = lower.includes('open camera')
          ? 'Opening live camera in Vision Agent, sir.'
          : 'Objects & Text identification mode is ready in Vision Agent, sir.';
        setLastReply(reply);
        return reply;
      }

      // 1F. Direct Automation Agent Delegation from Voice / HUD
      const autoTrigger = cmd.match(
        /^(?:automation|automate|schedule|monitor|remind me every)\s*[:,-]?\s*(.+)$/i,
      );
      if (autoTrigger && autoTrigger[1].trim().length >= 4) {
        setActivePanel('workspace');
        setAppMode('automation');
        setQueuedAutomationAction({ kind: 'compose', instruction: cmd, nonce: Date.now() });
        const reply = `Compiling your automation rule for **"${cmd}"** in the Automation Agent, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open automation agent' ||
        lower === 'automation agent' ||
        lower === 'open automation' ||
        lower === 'automation'
      ) {
        setActivePanel('workspace');
        setAppMode('automation');
        setQueuedAutomationAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Automation Agent is open, sir. Manage scheduled workflows, recurring reminders, user-approved condition monitors, and attention alerts here.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('needs attention') ||
        lower.includes('attention alerts') ||
        lower.includes('attention queue')
      ) {
        setActivePanel('workspace');
        setAppMode('automation');
        setQueuedAutomationAction({ kind: 'attention', nonce: Date.now() });
        const count = attentionAlerts.filter((a) => a.status === 'unread').length;
        const reply =
          count > 0
            ? `Opening the Attention Center — you have ${count} item${count === 1 ? '' : 's'} needing your attention, sir.`
            : 'Opening the Attention Center — all alerts are currently clear, sir.';
        setLastReply(reply);
        return reply;
      }

      // 1G. Direct Long-Term Memory Agent Delegation from Voice / HUD
      const memoryRetrieveTrigger = cmd.match(
        /^(?:memory|recall|what do you remember about)\s*[:,-]?\s*(.+)$/i,
      );
      if (memoryRetrieveTrigger && memoryRetrieveTrigger[1].trim().length >= 2) {
        const memQuery = memoryRetrieveTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('memory');
        setQueuedMemoryAction({ kind: 'retrieve', query: memQuery, nonce: Date.now() });
        const reply = `Retrieving relevant long-term memories for **"${memQuery}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open memory agent' ||
        lower === 'memory agent' ||
        lower === 'long-term memory' ||
        lower === 'long term memory' ||
        lower === 'open memory'
      ) {
        setActivePanel('workspace');
        setAppMode('memory');
        setQueuedMemoryAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Long-Term Memory Agent is open, sir. Review user-approved preferences, recall past conversations, inspect project context, track pending tasks, or run semantic retrieval.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('project context') || lower.includes('my projects')) {
        setActivePanel('workspace');
        setAppMode('memory');
        setQueuedMemoryAction({ kind: 'projects', nonce: Date.now() });
        const reply = 'Opening your Long-Term Project Context ledger, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('pending tasks') || lower.includes('remembered tasks')) {
        setActivePanel('workspace');
        setAppMode('memory');
        setQueuedMemoryAction({ kind: 'pending', nonce: Date.now() });
        const reply = 'Showing your remembered pending tasks, reminders, and drafts, sir.';
        setLastReply(reply);
        return reply;
      }

      // 1H. Direct Research Agent Delegation from Voice / HUD
      const researchInvestigateTrigger = cmd.match(
        /^(?:research|search the internet(?: for)?|search the web(?: for)?|prepare (?:a )?report(?: on)?|deep research)\s*[:,-]?\s*(.+)$/i,
      );
      if (researchInvestigateTrigger && researchInvestigateTrigger[1].trim().length >= 3) {
        const resQuery = researchInvestigateTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('research');
        setQueuedResearchAction({ kind: 'investigate', query: resQuery, nonce: Date.now() });
        const reply = `Launching live web research and report synthesis for **"${resQuery}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      const researchCompareTrigger = cmd.match(
        /^(?:compare sources(?: on)?|compare information(?: on)?)\s*[:,-]?\s*(.+)$/i,
      );
      if (researchCompareTrigger && researchCompareTrigger[1].trim().length >= 3) {
        const resQuery = researchCompareTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('research');
        setQueuedResearchAction({ kind: 'compare', query: resQuery, nonce: Date.now() });
        const reply = `Comparing multiple live sources on **"${resQuery}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      const researchAuditTrigger = cmd.match(
        /^(?:fact[\s-]?check|check conflicts(?: on)?|audit outdated(?: info(?: on)?)?)\s*[:,-]?\s*(.+)$/i,
      );
      if (researchAuditTrigger && researchAuditTrigger[1].trim().length >= 3) {
        const resQuery = researchAuditTrigger[1].trim();
        setActivePanel('workspace');
        setAppMode('research');
        setQueuedResearchAction({ kind: 'audit', query: resQuery, nonce: Date.now() });
        const reply = `Running a cross-source conflict and outdated-information audit on **"${resQuery}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      const researchSummarizeTrigger = cmd.match(
        /^(?:summarize (?:website|webpage|url|document|article))\s*[:,-]?\s*(.*)$/i,
      );
      if (researchSummarizeTrigger) {
        const rest = researchSummarizeTrigger[1].trim();
        const foundUrls = rest.match(/https?:\/\/[^\s,]+/gi) ?? [];
        setActivePanel('workspace');
        setAppMode('research');
        setQueuedResearchAction({
          kind: 'summarize',
          urls: foundUrls,
          query: rest,
          nonce: Date.now(),
        });
        const reply =
          foundUrls.length > 0
            ? `Reading and summarizing ${foundUrls.length} website(s) in the Research Agent, sir.`
            : 'Opening the Website & Document Summarizer in the Research Agent, sir.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open research agent' ||
        lower === 'research agent' ||
        lower === 'open research'
      ) {
        setActivePanel('workspace');
        setAppMode('research');
        setQueuedResearchAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Research Agent is open, sir. Search the live web, compare multiple sources, summarize websites or documents, prepare reports, and flag outdated or conflicting claims.';
        setLastReply(reply);
        return reply;
      }

      // 1I. Direct Multi-Agent Manager / Central Orchestrator Delegation from Voice / HUD (with A5 Security Gating)
      const orchestrateTrigger = cmd.match(
        /^(?:orchestrate|coordinate|multi[\s-]?agent|assign agents(?: to)?|delegate(?: to)? agents)\s*[:,-]?\s*(.+)$/i,
      );
      if (orchestrateTrigger && orchestrateTrigger[1].trim().length >= 3) {
        const missionGoal = orchestrateTrigger[1].trim();
        const maSecurity = evaluateActionLocally({
          actionText: `Multi-Agent Orchestration: ${missionGoal}`,
          target: 'Multi-Agent Manager',
          domainOverride: 'automation_workflows',
          policy: securityPolicy,
        });
        if (maSecurity.verdict === 'block') {
          appendSecurityAudit({
            sourceAgent: 'Multi-Agent Manager',
            domain: 'automation_workflows',
            action: `Blocked multi-agent mission: ${missionGoal}`,
            target: 'Central Orchestrator',
            riskLevel: maSecurity.riskLevel,
            outcome: 'blocked',
            reason: `${maSecurity.policyRuleTriggered}: ${maSecurity.reason}`,
          });
          const reply = `Multi-Agent mission blocked by Security Policy (**${maSecurity.policyRuleTriggered}**): ${maSecurity.reason}`;
          setLastReply(reply);
          return reply;
        }
        if (maSecurity.verdict === 'require_approval') {
          enqueueSecurityApproval({
            title: `Multi-Agent Mission: ${missionGoal.slice(0, 64)}`,
            actionSummary: `Orchestrate specialists for "${missionGoal}"`,
            sourceAgent: 'Multi-Agent Manager',
            domain: 'automation_workflows',
            riskLevel: maSecurity.riskLevel,
            target: 'Multi-Agent Manager',
            policyRule: maSecurity.policyRuleTriggered,
            aiAssessment: maSecurity.reason,
            actionType: 'open_multi_agent',
            actionPayload: missionGoal,
          });
          setActivePanel('workspace');
          setAppMode('security');
          setQueuedSecurityAction({ kind: 'approvals', nonce: Date.now() });
          const reply = `Multi-Agent mission held in Security Approvals (${maSecurity.policyRuleTriggered}). Approve it to launch specialists, sir.`;
          setLastReply(reply);
          return reply;
        }
        setActivePanel('workspace');
        setAppMode('multi_agent');
        setQueuedMultiAgentAction({ kind: 'orchestrate', goal: missionGoal, nonce: Date.now() });
        const reply = `Launching Central Jarvis Multi-Agent Orchestrator for **"${missionGoal}"**, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower === 'open multi-agent' ||
        lower === 'open multi agent' ||
        lower === 'multi-agent manager' ||
        lower === 'multi agent manager' ||
        lower === 'open orchestrator' ||
        lower === 'orchestrator'
      ) {
        setActivePanel('workspace');
        setAppMode('multi_agent');
        setQueuedMultiAgentAction({ kind: 'open', nonce: Date.now() });
        const reply =
          'Multi-Agent Manager is open, sir. Delegate missions across Research, Communication, Android, Memory, Planning, and Vision specialists and combine their results here.';
        setLastReply(reply);
        return reply;
      }

      // 1I-b. Direct Google Workspace & Cloud Hub + Knowledge Studio shortcuts
      if (
        lower.includes('google workspace') ||
        lower.includes('open gmail') ||
        lower.includes('check gmail') ||
        lower.includes('google calendar') ||
        lower.includes('google drive') ||
        lower.includes('cloud sync')
      ) {
        setActivePanel('workspace');
        setAppMode('workspace_cloud');
        const reply =
          'Google Workspace & Cloud Sync Hub is open, sir. Sign in with Google to access live Gmail, Calendar, Drive, Docs, and Firestore multi-device sync.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('knowledge studio') ||
        lower.includes('voice memo') ||
        lower.includes('upload pdf') ||
        lower.includes('upload document')
      ) {
        setActivePanel('workspace');
        setAppMode('knowledge_studio');
        const reply =
          'Personal Knowledge Studio is open, sir. Upload PDFs, text files, or record voice memos to extract summaries, action items, and searchable memories.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('video generation') ||
        lower.includes('video agent') ||
        lower.includes('action video') ||
        lower.includes('text to video') ||
        lower.includes('image to video') ||
        lower.includes('generate video') ||
        lower.includes('create video')
      ) {
        const isImgMode = lower.includes('image to video') || lower.includes('animate image');
        setActivePanel('workspace');
        setAppMode('video');
        setQueuedVideoAction({
          kind: isImgMode ? 'image_to_video' : 'text_to_video',
          prompt: trimmed,
          nonce: Date.now(),
        });
        const reply = isImgMode
          ? 'Offline Video Generation Agent is open in Image-to-Video mode, sir. Upload or paste reference frames and press Render Offline Video.'
          : 'Offline Video Generation Agent is open in Text-to-Video mode, sir. Customize your action beats and render directly on this device.';
        setLastReply(reply);
        return reply;
      }

      // 1J. Direct Proactive Intelligence Agent Delegation from Voice / HUD
      if (
        lower.includes('morning briefing') ||
        lower.includes('midday briefing') ||
        lower.includes('evening briefing') ||
        lower.includes('daily briefing') ||
        lower.includes('prepare briefing') ||
        lower.includes('prepare my briefing')
      ) {
        const briefingType = lower.includes('evening')
          ? 'evening'
          : lower.includes('midday') || lower.includes('afternoon')
            ? 'midday'
            : 'morning';
        setActivePanel('workspace');
        setAppMode('proactive');
        setQueuedProactiveAction({ kind: 'briefing', briefingType, nonce: Date.now() });
        const reply = `Preparing your **${briefingType} executive briefing** from your approved context scopes, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('proactive scan') ||
        lower.includes('proactive sweep') ||
        lower.includes('what should i do next') ||
        lower.includes('suggest next actions') ||
        lower.includes('check pending tasks')
      ) {
        setActivePanel('workspace');
        setAppMode('proactive');
        setQueuedProactiveAction({ kind: 'sweep', nonce: Date.now() });
        const reply =
          'Running a Proactive Intelligence sweep over your approved context to surface pending tasks, useful reminders, and next actions, sir.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('important notifications') ||
        lower.includes('alert me to notifications') ||
        lower === 'open proactive' ||
        lower === 'open proactive agent' ||
        lower === 'proactive intelligence' ||
        lower === 'proactive agent'
      ) {
        setActivePanel('workspace');
        setAppMode('proactive');
        setQueuedProactiveAction({
          kind: lower.includes('notification') ? 'notifications' : 'open',
          nonce: Date.now(),
        });
        const reply =
          'Proactive Intelligence Agent is open, sir. Review pending tasks, useful reminders, important notifications, morning briefings, and approved-context next actions here.';
        setLastReply(reply);
        return reply;
      }

      // 1K. Direct Security and Permission Agent Delegation from Voice / HUD
      if (
        lower.includes('security agent') ||
        lower.includes('permission agent') ||
        lower === 'open security' ||
        lower === 'check permissions' ||
        lower.includes('security approval') ||
        lower.includes('action history') ||
        lower.includes('security audit')
      ) {
        const kind = lower.includes('approval')
          ? 'approvals'
          : lower.includes('history') || lower.includes('audit')
            ? 'history'
            : 'open';
        setActivePanel('workspace');
        setAppMode('security');
        setQueuedSecurityAction({ kind, nonce: Date.now() });
        const reply =
          'Security and Permission Agent is open, sir. Inspect permissions, review pending approvals, monitor active tasks, or audit action history here.';
        setLastReply(reply);
        return reply;
      }

      // 2. Superpower modal triggers
      if (lower.includes('optical') || lower.includes('jarvis eye') || lower.includes('scan equation')) {
        setActiveModal('optical');
        const reply = 'Optical HUD Solver is now open, sir. Upload an image or capture via camera.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('polyglot') || lower.includes('open translator')) {
        setActiveModal('polyglot');
        const reply = 'Polyglot Diplomat translator is ready, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('brain dump') || lower.includes('decouple')) {
        setActiveModal('brainDump');
        const reply = 'Multi-Task Decoupler opened, sir. Share your overlapping tasks and I will organize them in parallel.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('airspace') || lower.includes('radar') || lower.includes('iss')) {
        setActiveModal('airspace');
        const reply = 'Engaging Overhead Airspace & ISS Radar, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('network audit') || lower.includes('security scan')) {
        setActiveModal('networkAudit');
        const reply = 'Running Network Security Posture Audit, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('charging') || lower.includes('power telemetry') || lower.includes('battery status')) {
        setActiveModal('charging');
        const reply = 'Displaying Arc Reactor Power Telemetry, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('air gesture')) {
        setActiveModal('airGestures');
        const reply = 'Zero-Touch Air Gestures panel is open, sir.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('code black') || lower.includes('lockdown')) {
        setActiveModal('codeBlack');
        const reply = 'Code Black hardware isolation engaged.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('offline brain') ||
        lower.includes('download gemma') ||
        lower.includes('model manager') ||
        lower.includes('select model')
      ) {
        setBrainModalOpen(true);
        const reply = 'Offline Brain & Model Manager is open, sir. You can download Gemma 4 E2B or select Gemma and Ollama models there.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('switch to gemma') || lower.includes('use gemma')) {
        updateSettings({ brainProvider: 'gemma-local' });
        if (gemmaState.status !== 'ready') setBrainModalOpen(true);
        const reply =
          gemmaState.status === 'ready'
            ? 'Switched active brain to On-Device Gemma, sir.'
            : 'Switched to On-Device Gemma 4 E2B, sir. Tap Download & Load in the Model Manager to initialize offline weights.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('switch to ollama') || lower.includes('use ollama')) {
        updateSettings({ brainProvider: 'ollama' });
        const reply = `Switched active brain to local Ollama (${settings.ollamaModel}), sir.`;
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('switch to gemini') || lower.includes('use gemini')) {
        updateSettings({ brainProvider: 'gemini-cloud' });
        const reply = 'Switched active brain to Gemini Cloud, sir.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('pick location') ||
        lower.includes('open location') ||
        lower.includes('set my location') ||
        lower.includes('change location')
      ) {
        setLocationPickerTarget('device');
        const reply = 'Device Location Picker is open, sir. Tap Use My Device Location (GPS), search a place, or drop a pin on the map.';
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('use my location') ||
        lower.includes('detect my location') ||
        lower.includes('where am i') ||
        lower === 'my location'
      ) {
        const loc = await pickLocationFromDevice();
        updateSettings({ deviceLocation: loc });
        const reply = `**Device Location Locked**: ${loc.formattedAddress} (${formatCoordinates(loc.lat, loc.lng)}${loc.accuracyMeters ? `, ±${loc.accuracyMeters} m` : ''}). Weather and briefings will now use this location, sir.`;
        setLastReply(reply);
        return reply;
      }
      if (
        lower.includes('voice lock') ||
        lower.includes('enroll my voice') ||
        lower.includes('train my voice') ||
        lower.includes('my voice only') ||
        lower.includes('voiceprint')
      ) {
        setVoiceLockModalOpen(true);
        const reply = settings.voiceprint
          ? 'Owner Voice Recognition settings are open, sir. You can test your voiceprint, adjust strictness, or re-enroll there.'
          : 'Owner Voice Recognition setup is open, sir. Record the 3 short phrases so I respond exclusively to your voice.';
        setLastReply(reply);
        return reply;
      }

      // 3. Hardware Protocol activation
      if (lower.includes('study protocol') || lower.includes('study mode')) {
        activateProtocol('study');
        const reply = 'Study Protocol activated, sir. Desk lighting set to 85% and distractions minimized.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('night protocol') || lower.includes('night mode')) {
        activateProtocol('night');
        const reply = 'Night Protocol engaged, sir. Ambient lighting dimmed to 20% and monitors muted.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('work protocol') || lower.includes('work mode')) {
        activateProtocol('work');
        const reply = 'Work Protocol active, sir. Studio lighting calibrated to 95% for focused output.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('cinema protocol') || lower.includes('cinema mode')) {
        activateProtocol('cinema');
        const reply = 'Cinema Protocol active, sir. Lights dimmed, Cinema Scene and Studio Monitors engaged.';
        setLastReply(reply);
        return reply;
      }
      if (lower.includes('nominal protocol')) {
        activateProtocol('nominal');
        const reply = 'Returned all workspace systems to Nominal Protocol, sir.';
        setLastReply(reply);
        return reply;
      }

      // 4. Smart Home voice controls
      if (lower.includes('turn on') || lower.includes('turn off') || lower.includes('switch')) {
        const turnOn = lower.includes('turn on') || lower.includes('enable');
        const target = devices.find(
          (d) =>
            lower.includes(d.friendlyName.toLowerCase()) ||
            (lower.includes('living room') && d.entityId.includes('living_room')) ||
            (lower.includes('desk') && d.entityId.includes('desk')) ||
            (lower.includes('monitor') && d.entityId.includes('monitor')),
        );
        if (target) {
          setDevices((prev) =>
            prev.map((d) => (d.entityId === target.entityId ? { ...d, isOn: turnOn } : d)),
          );
          const reply = `${target.friendlyName} turned ${turnOn ? 'on' : 'off'}, sir.`;
          setLastReply(reply);
          return reply;
        }
      }

      // 5. Morning briefing
      if (lower.includes('morning briefing') || lower.includes('daily briefing')) {
        const openTodos = todos.filter((t) => !t.completed);
        let weatherLine = '';
        try {
          const wQuery = settings.deviceLocation
            ? `location=${encodeURIComponent(settings.deviceLocation.city || settings.deviceLocation.formattedAddress)}&lat=${encodeURIComponent(String(settings.deviceLocation.lat))}&lng=${encodeURIComponent(String(settings.deviceLocation.lng))}`
            : 'location=London';
          const wRes = await fetch(`/api/tools/weather?${wQuery}`);
          if (wRes.ok) {
            const w = await wRes.json();
            weatherLine = `- **Weather (${w.location})**: ${w.tempC}°C, ${w.condition} (Humidity ${w.humidity}%)\n`;
          }
        } catch {
          // Weather is optional for briefing
        }
        const reply = `**Morning Briefing — Protocol: ${settings.activeProtocol}**\n\n${weatherLine}- **Open To-Dos**: ${openTodos.length} (${openTodos.slice(0, 2).map((t) => t.title).join('; ') || 'All clear'})\n- **Scheduled Reminders**: ${reminders.length} (${reminders[0] ? `${reminders[0].title} — ${reminders[0].when}` : 'None'})\n- **Inbox**: ${inbox.length} items ready for executive triage\n- **Hermes Memory**: ${facts.length} long-term facts · ${skills.length} memorized skill(s)`;
        setLastReply(reply);
        return reply;
      }

      // 6. Live Crypto query
      if (lower.includes('bitcoin') || lower.includes('ethereum') || lower.includes('crypto')) {
        const res = await fetch('/api/tools/crypto');
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Crypto service unavailable.');
        const p = data.prices ?? {};
        const lines = Object.entries(p)
          .slice(0, 4)
          .map(([coin, info]: [string, any]) => {
            const chg = Number(info.usd_24h_change ?? 0);
            return `- **${coin.toUpperCase()}**: $${Number(info.usd).toLocaleString()} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`;
          });
        const reply = `**Live Crypto Market Snapshot**\n\n${lines.join('\n')}`;
        setLastReply(reply);
        return reply;
      }

      // 7. Live Weather query (device location or explicit city)
      if (
        lower === 'weather' ||
        lower.includes('weather here') ||
        lower.includes('my weather') ||
        lower.includes('local weather')
      ) {
        const loc = settings.deviceLocation ?? (await pickLocationFromDevice());
        if (!settings.deviceLocation) {
          updateSettings({ deviceLocation: loc });
        }
        const res = await fetch(
          `/api/tools/weather?location=${encodeURIComponent(loc.city || loc.formattedAddress)}&lat=${encodeURIComponent(String(loc.lat))}&lng=${encodeURIComponent(String(loc.lng))}`,
        );
        const w = await res.json();
        if (!res.ok) throw new Error(w?.error || 'Weather lookup failed.');
        const reply = `**Weather in ${w.location}**: ${w.tempC}°C (${w.condition}), feels like ${w.feelsLikeC}°C, humidity ${w.humidity}%, wind ${w.windKmph} km/h.`;
        setLastReply(reply);
        return reply;
      }
      const weatherMatch = lower.match(/weather\s+(?:in\s+)?([a-z\s,]{2,40})/i);
      if (weatherMatch) {
        const city = weatherMatch[1].trim();
        const res = await fetch(`/api/tools/weather?location=${encodeURIComponent(city)}`);
        const w = await res.json();
        if (!res.ok) throw new Error(w?.error || 'Weather lookup failed.');
        const reply = `**Weather in ${w.location}**: ${w.tempC}°C (${w.condition}), feels like ${w.feelsLikeC}°C, humidity ${w.humidity}%, wind ${w.windKmph} km/h.`;
        setLastReply(reply);
        return reply;
      }

      // 8. Wikipedia research query
      const wikiMatch = lower.match(/^(?:wiki|wikipedia|research)\s+(.+)/i);
      if (wikiMatch) {
        const topic = wikiMatch[1].trim();
        const res = await fetch(`/api/tools/wiki?q=${encodeURIComponent(topic)}`);
        const d = await res.json();
        if (!res.ok) throw new Error(d?.error || 'Wikipedia lookup failed.');
        const reply = `**${d.title}**\n\n${d.extract}`;
        setLastReply(reply);
        return reply;
      }

      // 9. Active AI Brain (On-Device Gemma 4 E2B, Local Ollama, or Gemini Cloud)
      const text = await routeChat({
        settings,
        message: cmd,
        history: messages.slice(-8).map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.text,
        })),
        systemInstruction: systemPrompt,
      });
      const reply = text || 'Command received, sir.';
      setLastReply(reply);
      return reply;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process command.';
      const errReply = `Unable to complete request: ${msg}`;
      setLastReply(errReply);
      return errReply;
    } finally {
      setIsHudThinking(false);
    }
  };

  // Streaming Chat Mode handler
  const handleSendChat = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;

    const extracted = extractImplicitFact(trimmed);
    if (extracted) {
      addMemoryFact(extracted.fact, extracted.category);
    }

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: now,
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholderMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      timestamp: now,
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderMsg]);
    setIsStreaming(true);

    try {
      let accumulated = '';
      await routeChatStream({
        settings,
        message: trimmed,
        history: messages.slice(-14).map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.text,
        })),
        systemInstruction: systemPrompt,
        onToken: (token) => {
          accumulated += token;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: accumulated } : m)),
          );
        },
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Streaming failed.';
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, role: 'error', text: errMsg } : m)),
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const navItems: { id: ActivePanel; label: string }[] = [
    { id: 'workspace', label: 'Workspace' },
    { id: 'productivity', label: 'Productivity' },
    { id: 'hermes', label: 'Hermes' },
    { id: 'history', label: 'History' },
    { id: 'settings', label: 'Settings' },
  ];

  const handleConfirmPickedLocation = (
    loc: DeviceLocation,
    target: LocationPickerTarget,
  ) => {
    if (target === 'commuteHome' || target === 'commuteOrigin') {
      updateSettings({
        commuteHomeAddress: loc.formattedAddress,
        deviceLocation: loc,
      });
    } else if (target === 'commuteWork' || target === 'commuteDest') {
      updateSettings({
        commuteWorkAddress: loc.formattedAddress,
      });
    } else {
      updateSettings({ deviceLocation: loc });
    }
  };

  const handleApproveSecurityRequest = useCallback(
    (requestId: string) => {
      const req = securityApprovals.find((r) => r.id === requestId);
      setSecurityApprovals((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'approved' } : r)),
      );
      if (req) {
        appendSecurityAudit({
          sourceAgent: req.sourceAgent,
          domain: req.domain,
          action: `Approved: ${req.actionSummary}`,
          target: req.target,
          riskLevel: req.riskLevel,
          outcome: 'approved',
          reason: `Operator explicitly approved sensitive request (${req.policyRule}).`,
        });
        if (req.domain === 'outbound_messages') {
          setActivePanel('workspace');
          setAppMode('comms');
          setQueuedCommsAction({ kind: 'open', nonce: Date.now() });
        } else if (req.domain === 'android_control') {
          setActivePanel('workspace');
          setAppMode('android');
          if (req.actionPayload) {
            setQueuedAndroidGoal({ goal: req.actionPayload, nonce: Date.now() });
          }
        } else if (req.actionType === 'open_multi_agent' && req.actionPayload) {
          setActivePanel('workspace');
          setAppMode('multi_agent');
          setQueuedMultiAgentAction({
            kind: 'orchestrate',
            goal: req.actionPayload,
            nonce: Date.now(),
          });
        }
      }
    },
    [securityApprovals, appendSecurityAudit],
  );

  const handleDenySecurityRequest = useCallback(
    (requestId: string) => {
      const req = securityApprovals.find((r) => r.id === requestId);
      setSecurityApprovals((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'denied' } : r)),
      );
      if (req) {
        appendSecurityAudit({
          sourceAgent: req.sourceAgent,
          domain: req.domain,
          action: `Denied: ${req.actionSummary}`,
          target: req.target,
          riskLevel: req.riskLevel,
          outcome: 'denied',
          reason: `Operator explicitly denied sensitive activity (${req.policyRule}).`,
        });
      }
    },
    [securityApprovals, appendSecurityAudit],
  );

  const commandPaletteItems: CommandPaletteItem[] = useMemo(
    () => [
      { id: 'mode-jarvis', label: 'JARVIS HUD (Home)', group: 'Agents', keywords: 'hud voice orb home main', action: () => { setActivePanel('workspace'); setAppMode('jarvis'); } },
      { id: 'mode-chat', label: 'Chat Mode', group: 'Agents', keywords: 'chat conversation stream messages', action: () => { setActivePanel('workspace'); setAppMode('chat'); } },
      { id: 'mode-agent', label: 'Agent Mode (Autonomous)', group: 'Agents', keywords: 'autonomous agent plan routines', action: () => { setActivePanel('workspace'); setAppMode('agent'); } },
      { id: 'mode-android', label: 'Android Control Agent', group: 'Agents', keywords: 'phone mobile android notifications settings', action: () => { setActivePanel('workspace'); setAppMode('android'); } },
      { id: 'mode-comms', label: 'Communication Agent', group: 'Agents', keywords: 'email sms inbox drafts triage', action: () => { setActivePanel('workspace'); setAppMode('comms'); } },
      { id: 'mode-vision', label: 'Vision & Screen Agent', group: 'Agents', keywords: 'camera ocr screenshot document scan', action: () => { setActivePanel('workspace'); setAppMode('vision'); } },
      { id: 'mode-automation', label: 'Automation Agent', group: 'Agents', keywords: 'schedule tasks recurring reminders monitors', action: () => { setActivePanel('workspace'); setAppMode('automation'); } },
      { id: 'mode-memory', label: 'Long-Term Memory Agent', group: 'Agents', keywords: 'memory preferences projects recall', action: () => { setActivePanel('workspace'); setAppMode('memory'); } },
      { id: 'mode-research', label: 'Research & Web Agent', group: 'Agents', keywords: 'web search sources citations summarize', action: () => { setActivePanel('workspace'); setAppMode('research'); } },
      { id: 'mode-multi-agent', label: 'Multi-Agent Orchestrator', group: 'Agents', keywords: 'orchestrate delegate specialists parallel', action: () => { setActivePanel('workspace'); setAppMode('multi_agent'); } },
      { id: 'mode-proactive', label: 'Proactive Intelligence', group: 'Agents', keywords: 'morning briefing alerts next actions', action: () => { setActivePanel('workspace'); setAppMode('proactive'); } },
      { id: 'mode-security', label: 'Security & Permission Agent', group: 'Agents', keywords: 'permissions approvals lockdown kill switch audit', action: () => { setActivePanel('workspace'); setAppMode('security'); } },
      { id: 'mode-workspace-cloud', label: 'Google Workspace & Cloud Sync', group: 'Agents', keywords: 'gmail calendar drive docs firebase sync google', action: () => { setActivePanel('workspace'); setAppMode('workspace_cloud'); } },
      { id: 'mode-knowledge-studio', label: 'Knowledge Studio (PDF & Voice Memos)', group: 'Agents', keywords: 'pdf audio voice memo transcribe upload document', action: () => { setActivePanel('workspace'); setAppMode('knowledge_studio'); } },
      { id: 'mode-video', label: 'Video Generation Agent (Offline)', group: 'Agents', keywords: 'video generation offline text to video image to video action clip storyboard', action: () => { setActivePanel('workspace'); setAppMode('video'); } },
      { id: 'sp-optical', label: 'Optical Solver', group: 'Superpowers', keywords: 'camera math equation solver image', action: () => setActiveModal('optical') },
      { id: 'sp-polyglot', label: 'Polyglot Diplomat Translator', group: 'Superpowers', keywords: 'translate language speech voice', action: () => setActiveModal('polyglot') },
      { id: 'sp-braindump', label: 'Brain Dump Decoupler', group: 'Superpowers', keywords: 'brain dump decouple tasks todos', action: () => setActiveModal('brainDump') },
      { id: 'sp-airspace', label: 'Airspace & ISS Radar', group: 'Superpowers', keywords: 'flights aircraft iss radar overhead', action: () => setActiveModal('airspace') },
      { id: 'sp-network', label: 'Network Security Audit', group: 'Superpowers', keywords: 'network wifi security scan audit', action: () => setActiveModal('networkAudit') },
      { id: 'sp-charging', label: 'Arc Reactor Power Telemetry', group: 'Superpowers', keywords: 'battery charging power telemetry', action: () => setActiveModal('charging') },
      { id: 'sp-gestures', label: 'Zero-Touch Air Gestures', group: 'Superpowers', keywords: 'hand camera gestures media', action: () => setActiveModal('airGestures') },
      { id: 'sp-codeblack', label: 'Code Black Isolation', group: 'Superpowers', keywords: 'lockout screen privacy code black', action: () => setActiveModal('codeBlack') },
      { id: 'proto-nominal', label: 'Activate Nominal Protocol', group: 'Protocols', keywords: 'protocol normal default lights', action: () => activateProtocol('nominal') },
      { id: 'proto-study', label: 'Activate Study Protocol', group: 'Protocols', keywords: 'protocol study focus desk lamp', action: () => activateProtocol('study') },
      { id: 'proto-work', label: 'Activate Work Protocol', group: 'Protocols', keywords: 'protocol work output lighting', action: () => activateProtocol('work') },
      { id: 'proto-cinema', label: 'Activate Cinema Protocol', group: 'Protocols', keywords: 'protocol cinema movie dark lights', action: () => activateProtocol('cinema') },
      { id: 'proto-night', label: 'Activate Night Protocol', group: 'Protocols', keywords: 'protocol night sleep dim', action: () => activateProtocol('night') },
      { id: 'tab-prod', label: 'Productivity & Smart Home', group: 'Workspace', keywords: 'todos reminders notes smart home files commute', action: () => setActivePanel('productivity') },
      { id: 'tab-hermes', label: 'Hermes Memory & Personality', group: 'Workspace', keywords: 'soul user agent markdown skills facts', action: () => setActivePanel('hermes') },
      { id: 'tab-history', label: 'Task Execution History', group: 'Workspace', keywords: 'history logs runs audit', action: () => setActivePanel('history') },
      { id: 'tab-settings', label: 'Settings, Backup & PWA Install', group: 'Workspace', keywords: 'settings backup export import neural voice pwa install', action: () => setActivePanel('settings') },
      { id: 'util-brain', label: 'Offline Brain & Gemma Model Manager', group: 'Workspace', keywords: 'gemma ollama gemini model download', action: () => setBrainModalOpen(true) },
      { id: 'util-loc', label: 'Device GPS & Map Location Picker', group: 'Workspace', keywords: 'gps location map weather commute', action: () => setLocationPickerTarget('device') },
      { id: 'util-vlock', label: 'Owner Voice Lock Biometrics', group: 'Workspace', keywords: 'voiceprint enroll biometrics voice lock', action: () => setVoiceLockModalOpen(true) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <div className="jarvis-aurora-canvas min-h-screen flex flex-col bg-slate-50/90 dark:bg-[#050814] text-slate-900 dark:text-slate-100 transition-colors">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#060A16]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setActivePanel('workspace');
              setAppMode('jarvis');
            }}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <img
              src="/images/jarvis_logo.png"
              alt="Jarvis"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover ring-2 ring-sky-400/50 dark:ring-indigo-400/50 transition-transform duration-200 group-hover:scale-105"
            />
            <span className="font-display jarvis-gradient-text">Jarvis</span>
          </button>

          {/* Zone 2: 5 Clean Single-Line Text Navigation Links */}
          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
            {navItems.map((item) => {
              const active = activePanel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'workspace') {
                      setAppMode('jarvis');
                    }
                    setActivePanel(item.id);
                  }}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => updateSettings({ darkMode: !settings.darkMode })}
              aria-label={settings.darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0B1120] text-slate-700 dark:text-slate-200 hover:border-indigo-400/70 dark:hover:border-indigo-500/60 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-150 hover:-translate-y-0.5"
            >
              {settings.darkMode ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-indigo-500" />
              )}
              {settings.darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="jarvis-panel-unified flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {activePanel === 'workspace' && (
          <div key={`workspace-${appMode}`} className="space-y-6 animate-panel-enter">
            {/* Workspace Context Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              {appMode === 'jarvis' ? (
                <div className="inline-flex items-center gap-3 text-xs font-semibold tracking-wider uppercase text-indigo-600 dark:text-sky-400">
                  <span>JARVIS HUD</span>
                  <PWAInstallButton compact />
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAppMode('jarvis')}
                    className="px-3.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-white/90 dark:bg-slate-900/90 text-xs font-medium text-slate-800 dark:text-slate-100 hover:border-indigo-500 hover:-translate-y-0.5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-150"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-indigo-500 dark:text-sky-400" />
                    Back to JARVIS HUD
                  </button>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    /
                  </span>
                  <span className="text-xs font-semibold jarvis-gradient-text">
                    {
                      (
                        {
                          jarvis: 'JARVIS HUD',
                          chat: 'Chat Mode',
                          agent: 'Agent Mode',
                          android: 'Android Agent',
                          comms: 'Comms Agent',
                          vision: 'Vision Agent',
                          automation: 'Automation',
                          memory: 'Memory',
                          research: 'Research',
                          multi_agent: 'Multi-Agent',
                          proactive: 'Proactive',
                          security: 'Security',
                          workspace_cloud: 'Workspace & Cloud',
                          knowledge_studio: 'Knowledge Studio',
                          video: 'Video Generation',
                        } as Record<AppMode, string>
                      )[appMode]
                    }
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                {activeRunningTasksList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCancelAllRunningTasks}
                    className="px-3 py-1.5 rounded-lg border border-rose-400 dark:border-rose-800 bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors font-mono-tabular"
                    title="Immediately cancel all currently running agent tasks"
                  >
                    <StopCircle className="w-3.5 h-3.5 shrink-0" />
                    Stop {activeRunningTasksList.length} Running
                  </button>
                )}

                {(securityPolicy.emergencyLockdown ||
                  securityApprovals.some((r) => r.status === 'pending')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppMode('security');
                      setQueuedSecurityAction({
                        kind: securityPolicy.emergencyLockdown ? 'open' : 'approvals',
                        nonce: Date.now(),
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:border-rose-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors font-mono-tabular"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    {securityPolicy.emergencyLockdown
                      ? 'Lockdown Active'
                      : `${securityApprovals.filter((r) => r.status === 'pending').length} Security Approval`}
                  </button>
                )}

                {attentionAlerts.some((a) => a.status === 'unread') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppMode('automation');
                      setQueuedAutomationAction({ kind: 'attention', nonce: Date.now() });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:border-amber-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors font-mono-tabular"
                  >
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    {attentionAlerts.filter((a) => a.status === 'unread').length} Needs Attention
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setLocationPickerTarget('device')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors max-w-[190px]"
                  title={
                    settings.deviceLocation
                      ? settings.deviceLocation.formattedAddress
                      : 'Pick location from your device GPS or map'
                  }
                >
                  <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="truncate">
                    {settings.deviceLocation
                      ? settings.deviceLocation.city || settings.deviceLocation.formattedAddress
                      : 'Pick Location'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setBrainModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {gemmaState.status === 'downloading' || gemmaState.status === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5 text-sky-500" />
                  )}
                  <span className="font-mono-tabular">
                    {gemmaState.status === 'downloading'
                      ? `Downloading Gemma (${gemmaState.progress}%)`
                      : `Brain: ${getActiveBrainLabel(settings)}`}
                  </span>
                </button>

                <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  <span className="capitalize">Protocol: {settings.activeProtocol}</span>
                  <span aria-hidden="true">·</span>
                  <span>{todos.filter((t) => !t.completed).length} open tasks</span>
                  <span aria-hidden="true">·</span>
                  <span>{skills.length} skills</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {memoryPreferences.filter((p) => p.approved).length +
                      facts.length +
                      conversationMemories.length}{' '}
                    memories
                  </span>
                </div>
              </div>
            </div>

            {appMode === 'jarvis' && (
              <JarvisHudPanel
                settings={settings}
                onUpdateSettings={updateSettings}
                onActivateProtocol={activateProtocol}
                onOpenModal={setActiveModal}
                onOpenVoiceLock={() => setVoiceLockModalOpen(true)}
                onRunCommand={handleRunCommand}
                lastReply={lastReply}
                isThinking={isHudThinking}
                onNavigateTab={(tab) => setActivePanel(tab)}
                onSelectMode={setAppMode}
              />
            )}

            {appMode === 'chat' && (
              <ChatAndAgentPanel
                mode="chat"
                messages={messages}
                onClearMessages={() => setMessages([])}
                onSendChat={handleSendChat}
                isStreaming={isStreaming}
                systemPrompt={systemPrompt}
                settings={settings}
                skills={skills}
                onSaveSkill={(skill) =>
                  setSkills((prev) => {
                    const exists = prev.some(
                      (s) => s.goal.toLowerCase() === skill.goal.toLowerCase(),
                    );
                    return exists ? prev : [skill, ...prev];
                  })
                }
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
              />
            )}

            {appMode === 'agent' && (
              <AutonomousAgentPanel
                workspaceState={personalWorkspaceState}
                workspaceActions={personalWorkspaceActions}
                systemPrompt={systemPrompt}
                onUpdateSettings={updateSettings}
                skills={skills}
                onSaveSkill={(skill) =>
                  setSkills((prev) => {
                    const exists = prev.some(
                      (s) => s.goal.toLowerCase() === skill.goal.toLowerCase(),
                    );
                    return exists ? prev : [skill, ...prev];
                  })
                }
                onDeleteSkill={(id) => setSkills((prev) => prev.filter((s) => s.id !== id))}
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                routines={routines}
                onToggleRoutine={(id) =>
                  setRoutines((prev) =>
                    prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
                  )
                }
                onAddRoutine={(routine) =>
                  setRoutines((prev) => [
                    {
                      ...routine,
                      id: `routine-${Date.now()}`,
                      lastRunAt: null,
                      runCount: 0,
                    },
                    ...prev,
                  ])
                }
                onDeleteRoutine={(id) => setRoutines((prev) => prev.filter((r) => r.id !== id))}
                onMarkRoutineRan={(id) =>
                  setRoutines((prev) =>
                    prev.map((r) =>
                      r.id === id
                        ? { ...r, lastRunAt: new Date().toISOString(), runCount: r.runCount + 1 }
                        : r,
                    ),
                  )
                }
                proactiveSuggestions={proactiveSuggestions}
                onSetProactiveSuggestions={setProactiveSuggestions}
                onDismissSuggestion={(id) =>
                  setProactiveSuggestions((prev) => prev.filter((s) => s.id !== id))
                }
                lastMissionReport={lastMissionReport}
                onSetLastMissionReport={setLastMissionReport}
                queuedGoal={queuedAgentGoal}
                onConsumeQueuedGoal={() => setQueuedAgentGoal(null)}
                globalCancelNonce={globalCancelNonce}
                onRunningTaskChange={handleAutonomousRunningChange}
              />
            )}

            {appMode === 'android' && (
              <AndroidControlAgentPanel
                device={androidDevice}
                onUpdateDevice={setAndroidDevice}
                settings={settings}
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                onSaveSkill={(skill) =>
                  setSkills((prev) => {
                    const exists = prev.some(
                      (s) => s.goal.toLowerCase() === skill.goal.toLowerCase(),
                    );
                    return exists ? prev : [skill, ...prev];
                  })
                }
                queuedGoal={queuedAndroidGoal}
                onConsumeQueuedGoal={() => setQueuedAndroidGoal(null)}
                globalCancelNonce={globalCancelNonce}
                onRunningTaskChange={handleAndroidRunningChange}
              />
            )}

            {appMode === 'comms' && (
              <CommunicationAgentPanel
                conversations={commConversations}
                onUpdateConversations={setCommConversations}
                pendingDrafts={pendingCommDrafts}
                onUpdateDrafts={setPendingCommDrafts}
                settings={settings}
                systemPrompt={systemPrompt}
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                queuedAction={queuedCommsAction}
                onConsumeQueuedAction={() => setQueuedCommsAction(null)}
                securityPolicy={securityPolicy}
                onSecurityAudit={appendSecurityAudit}
              />
            )}

            {appMode === 'vision' && (
              <VisionAgentPanel
                androidDevice={androidDevice}
                settings={settings}
                systemPrompt={systemPrompt}
                visionHistory={visionHistory}
                onUpdateVisionHistory={setVisionHistory}
                onSaveNote={(title, content, tag) =>
                  setNotes((prev) => [
                    {
                      id: `note-${Date.now()}`,
                      title,
                      content,
                      tag,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                onDelegateAndroidGoal={(goal) => {
                  setAppMode('android');
                  setQueuedAndroidGoal({ goal, nonce: Date.now() });
                }}
                queuedAction={queuedVisionAction}
                onConsumeQueuedAction={() => setQueuedVisionAction(null)}
              />
            )}

            {appMode === 'automation' && (
              <AutomationAgentPanel
                tasks={automationTasks}
                onUpdateTasks={setAutomationTasks}
                reminders={recurringReminders}
                onUpdateReminders={setRecurringReminders}
                monitors={conditionMonitors}
                onUpdateMonitors={setConditionMonitors}
                alerts={attentionAlerts}
                onUpdateAlerts={setAttentionAlerts}
                logs={automationLogs}
                onClearLogs={() => setAutomationLogs([])}
                workspaceSnapshot={automationSnapshot}
                settings={settings}
                systemPrompt={systemPrompt}
                onRunScheduledTaskNow={(task) => handleRunScheduledTask(task, true)}
                onTriggerReminderNow={(rem) => handleTriggerReminder(rem)}
                onEvaluateMonitorsNow={() => evaluateApprovedMonitors(true)}
                onApproveAlertAction={(alert) => {
                  setAttentionAlerts((prev) =>
                    prev.map((a) => (a.id === alert.id ? { ...a, status: 'executed' } : a)),
                  );
                  if (alert.pendingAction) {
                    executeAutomationAction(
                      alert.pendingAction.actionKind,
                      alert.pendingAction.actionPayload,
                      alert.title,
                      'attention_approval',
                    );
                  }
                }}
                queuedAction={queuedAutomationAction}
                onConsumeQueuedAction={() => setQueuedAutomationAction(null)}
              />
            )}

            {appMode === 'memory' && (
              <LongTermMemoryAgentPanel
                preferences={memoryPreferences}
                onUpdatePreferences={setMemoryPreferences}
                conversations={conversationMemories}
                onUpdateConversations={setConversationMemories}
                projects={projectContexts}
                onUpdateProjects={setProjectContexts}
                todos={todos}
                onAddTodo={(title, priority) =>
                  setTodos((prev) => [
                    {
                      id: `todo-mem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                      title,
                      priority,
                      completed: false,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onToggleTodo={(id) =>
                  setTodos((prev) =>
                    prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
                  )
                }
                reminders={reminders}
                pendingDrafts={pendingCommDrafts}
                commsThreads={commConversations}
                liveChatMessages={messages}
                facts={facts}
                notes={notes}
                settings={settings}
                systemPrompt={systemPrompt}
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                queuedAction={queuedMemoryAction}
                onConsumeQueuedAction={() => setQueuedMemoryAction(null)}
              />
            )}

            {appMode === 'research' && (
              <ResearchAgentPanel
                reports={researchReports}
                onUpdateReports={setResearchReports}
                settings={settings}
                systemPrompt={systemPrompt}
                onSaveToNotes={(title, content, tag) =>
                  setNotes((prev) => [
                    {
                      id: `note-res-${Date.now()}`,
                      title,
                      content,
                      tag,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onSaveToFiles={(folder, name, content) =>
                  setFiles((prev) => {
                    const idx = prev.findIndex((f) => f.folder === folder && f.name === name);
                    const now = new Date().toISOString();
                    if (idx >= 0) {
                      const copy = [...prev];
                      copy[idx] = { ...copy[idx], content, updatedAt: now };
                      return copy;
                    }
                    return [
                      {
                        id: `file-res-${Date.now()}`,
                        folder,
                        name,
                        content,
                        updatedAt: now,
                      },
                      ...prev,
                    ];
                  })
                }
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                queuedAction={queuedResearchAction}
                onConsumeQueuedAction={() => setQueuedResearchAction(null)}
              />
            )}

            {appMode === 'multi_agent' && (
              <MultiAgentManagerPanel
                runs={multiAgentRuns}
                onUpdateRuns={setMultiAgentRuns}
                preferences={memoryPreferences}
                projects={projectContexts}
                conversations={conversationMemories}
                liveChatMessages={messages}
                todos={todos}
                reminders={reminders}
                facts={facts}
                notes={notes}
                commConversations={commConversations}
                onUpdateCommConversations={setCommConversations}
                pendingDrafts={pendingCommDrafts}
                onUpdatePendingDrafts={setPendingCommDrafts}
                androidDevice={androidDevice}
                visionHistory={visionHistory}
                onUpdateVisionHistory={setVisionHistory}
                researchReports={researchReports}
                onUpdateResearchReports={setResearchReports}
                onAddTodo={(title, priority) =>
                  setTodos((prev) => [
                    {
                      id: `todo-ma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                      title,
                      priority,
                      completed: false,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onAddReminder={(title, when) =>
                  setReminders((prev) => [
                    {
                      id: `rem-ma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                      title,
                      when,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onActivateProtocol={activateProtocol}
                onSaveToNotes={(title, content, tag) =>
                  setNotes((prev) => [
                    {
                      id: `note-ma-${Date.now()}`,
                      title,
                      content,
                      tag,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onSaveToFiles={(folder, name, content) =>
                  setFiles((prev) => {
                    const idx = prev.findIndex((f) => f.folder === folder && f.name === name);
                    const now = new Date().toISOString();
                    if (idx >= 0) {
                      const copy = [...prev];
                      copy[idx] = { ...copy[idx], content, updatedAt: now };
                      return copy;
                    }
                    return [
                      {
                        id: `file-ma-${Date.now()}`,
                        folder,
                        name,
                        content,
                        updatedAt: now,
                      },
                      ...prev,
                    ];
                  })
                }
                onOpenSpecialist={(agent: SpecialistAgentId, payload) => {
                  if (agent === 'research') {
                    setAppMode('research');
                    setQueuedResearchAction({ kind: 'open', nonce: Date.now() });
                  } else if (agent === 'comms') {
                    setAppMode('comms');
                    setQueuedCommsAction({ kind: 'open', nonce: Date.now() });
                  } else if (agent === 'android') {
                    setAppMode('android');
                    if (payload?.goal) {
                      setQueuedAndroidGoal({ goal: payload.goal, nonce: Date.now() });
                    }
                  } else if (agent === 'memory') {
                    setAppMode('memory');
                    setQueuedMemoryAction({ kind: 'open', nonce: Date.now() });
                  } else if (agent === 'vision') {
                    setAppMode('vision');
                    setQueuedVisionAction({ kind: 'open', nonce: Date.now() });
                  } else if (agent === 'planning') {
                    setAppMode('agent');
                    if (payload?.goal) {
                      setQueuedAgentGoal({ goal: payload.goal, nonce: Date.now() });
                    }
                  }
                }}
                settings={settings}
                systemPrompt={systemPrompt}
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                queuedAction={queuedMultiAgentAction}
                onConsumeQueuedAction={() => setQueuedMultiAgentAction(null)}
                globalCancelNonce={globalCancelNonce}
                onRunningTaskChange={handleMultiAgentRunningChange}
              />
            )}

            {appMode === 'proactive' && (
              <ProactiveIntelligencePanel
                settings={settings}
                systemInstruction={systemPrompt}
                approvals={proactiveApprovals}
                onChangeApprovals={setProactiveApprovals}
                morningBriefing={morningBriefing}
                onChangeMorningBriefing={setMorningBriefing}
                proactiveSweep={proactiveSweep}
                onChangeProactiveSweep={setProactiveSweep}
                todos={todos}
                onToggleTodo={(id) =>
                  setTodos((prev) =>
                    prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
                  )
                }
                reminders={reminders}
                recurringReminders={recurringReminders}
                projectContexts={projectContexts}
                memoryPreferences={memoryPreferences}
                commConversations={commConversations}
                pendingCommDrafts={pendingCommDrafts}
                androidDevice={androidDevice}
                attentionAlerts={attentionAlerts}
                onSaveReminder={(title, when) =>
                  setReminders((prev) => [
                    {
                      id: `rem-pro-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                      title,
                      when,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onSaveBriefingNote={(title, markdown) =>
                  setNotes((prev) => [
                    {
                      id: `note-pro-${Date.now()}`,
                      title,
                      content: markdown,
                      tag: 'briefing',
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onExecuteAction={(actionType: ProactiveActionType, payload: string) => {
                  const cleanPayload = (payload || '').trim();
                  if (actionType === 'open_comms') {
                    setAppMode('comms');
                    setQueuedCommsAction({ kind: 'open', nonce: Date.now() });
                  } else if (actionType === 'open_android') {
                    setAppMode('android');
                    if (cleanPayload) {
                      setQueuedAndroidGoal({ goal: cleanPayload, nonce: Date.now() });
                    }
                  } else if (actionType === 'open_research') {
                    setAppMode('research');
                    setQueuedResearchAction(
                      cleanPayload
                        ? { kind: 'search', query: cleanPayload, nonce: Date.now() }
                        : { kind: 'open', nonce: Date.now() },
                    );
                  } else if (actionType === 'open_memory') {
                    setAppMode('memory');
                    setQueuedMemoryAction(
                      cleanPayload
                        ? { kind: 'retrieve', query: cleanPayload, nonce: Date.now() }
                        : { kind: 'open', nonce: Date.now() },
                    );
                  } else if (actionType === 'open_multi_agent') {
                    setAppMode('multi_agent');
                    setQueuedMultiAgentAction(
                      cleanPayload
                        ? { kind: 'orchestrate', goal: cleanPayload, nonce: Date.now() }
                        : { kind: 'open', nonce: Date.now() },
                    );
                  } else if (actionType === 'create_reminder') {
                    const [titlePart, whenPart] = cleanPayload.split('|').map((s) => s.trim());
                    setReminders((prev) => [
                      {
                        id: `rem-act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        title: titlePart || 'Follow up on priority item',
                        when: whenPart || 'Today',
                        createdAt: new Date().toISOString(),
                      },
                      ...prev,
                    ]);
                  } else if (actionType === 'create_todo') {
                    setTodos((prev) => [
                      {
                        id: `todo-act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        title: cleanPayload || 'Review proactive action item',
                        priority: 'high',
                        completed: false,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev,
                    ]);
                  } else if (actionType === 'activate_protocol') {
                    const lowerProto = cleanPayload.toLowerCase();
                    const validProtos = ['nominal', 'study', 'work', 'night', 'cinema'] as const;
                    const matched =
                      validProtos.find((p) => lowerProto.includes(p)) ?? 'work';
                    activateProtocol(matched);
                  }
                }}
                speakText={(text) => speakText(text, settings.voiceProfile)}
                queuedAction={queuedProactiveAction}
                onConsumeQueuedAction={() => setQueuedProactiveAction(null)}
              />
            )}

            {appMode === 'security' && (
              <SecurityPermissionPanel
                settings={settings}
                systemInstruction={systemPrompt}
                policy={securityPolicy}
                onChangePolicy={setSecurityPolicy}
                approvals={securityApprovals}
                onApproveRequest={handleApproveSecurityRequest}
                onDenyRequest={handleDenySecurityRequest}
                onEnqueueApproval={enqueueSecurityApproval}
                auditLog={securityAuditLog}
                onAppendAudit={appendSecurityAudit}
                onClearAuditLog={() => setSecurityAuditLog(INITIAL_SECURITY_AUDIT_LOG)}
                activeRunningTasks={activeRunningTasksList}
                onCancelTask={handleCancelSingleTask}
                onCancelAllTasks={handleCancelAllRunningTasks}
                commConversations={commConversations}
                pendingCommDrafts={pendingCommDrafts}
                attentionAlerts={attentionAlerts}
                onJumpToComms={() => {
                  setAppMode('comms');
                  setQueuedCommsAction({ kind: 'open', nonce: Date.now() });
                }}
                onJumpToAutomation={() => {
                  setAppMode('automation');
                  setQueuedAutomationAction({ kind: 'attention', nonce: Date.now() });
                }}
                speakText={(text) => speakText(text, settings.voiceProfile)}
                queuedAction={queuedSecurityAction}
                onConsumeQueuedAction={() => setQueuedSecurityAction(null)}
              />
            )}

            {appMode === 'workspace_cloud' && (
              <WorkspaceAndCloudHub
                user={firebaseUser}
                accessToken={workspaceToken}
                onAuthUpdated={(user, token) => {
                  setFirebaseUser(user);
                  setWorkspaceToken(token);
                }}
                themeMode={settings.darkMode ? 'dark' : 'light'}
                preferences={memoryPreferences}
                projects={projectContexts}
                todos={todos}
                onImportEmailToMemory={(email) => {
                  setConversationMemories((prev) => [
                    {
                      id: `conv-gmail-${Date.now()}`,
                      title: email.subject,
                      channel: 'comms',
                      summary: email.snippet,
                      keyTakeaways: [`From: ${email.from}`, `Date: ${email.date}`],
                      participants: [email.from],
                      transcriptPreview: email.snippet,
                      recordedAt: new Date().toISOString(),
                    },
                    ...prev,
                  ]);
                  setNotes((prev) => [
                    {
                      id: `note-gmail-${Date.now()}`,
                      title: `Gmail: ${email.subject}`,
                      content: `From: ${email.from}\nDate: ${email.date}\n\n${email.snippet}`,
                      tag: 'gmail',
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ]);
                }}
                onImportCalendarToReminders={(events) => {
                  const now = new Date().toISOString();
                  setReminders((prev) => [
                    ...events.map((ev) => ({
                      id: `rem-gcal-${ev.id}-${Date.now()}`,
                      title: ev.summary,
                      when: ev.start,
                      createdAt: now,
                    })),
                    ...prev,
                  ]);
                }}
                onImportGoogleDocToStudio={(doc) => {
                  const now = new Date().toISOString();
                  setStudioDocuments((prev) => [
                    {
                      id: `studio-gdoc-${Date.now()}`,
                      fileName: `${doc.title}.gdoc`,
                      sourceKind: 'google_doc',
                      title: doc.title,
                      summary: doc.text.slice(0, 320),
                      keyTakeaways: ['Imported directly from Google Docs'],
                      tags: ['google-docs', 'workspace'],
                      actionItems: [],
                      searchableExcerpt: doc.text.slice(0, 2000),
                      ingestedAt: now,
                    },
                    ...prev,
                  ]);
                  setNotes((prev) => [
                    {
                      id: `note-gdoc-${Date.now()}`,
                      title: doc.title,
                      content: doc.text.slice(0, 3000),
                      tag: 'google-docs',
                      createdAt: now,
                    },
                    ...prev,
                  ]);
                  setAppMode('knowledge_studio');
                }}
              />
            )}

            {appMode === 'knowledge_studio' && (
              <KnowledgeStudioPanel
                documents={studioDocuments}
                onAddDocument={(doc) => setStudioDocuments((prev) => [doc, ...prev])}
                onDeleteDocument={(id) =>
                  setStudioDocuments((prev) => prev.filter((d) => d.id !== id))
                }
                onSaveToNotes={(title, content, tag) =>
                  setNotes((prev) => [
                    {
                      id: `note-studio-${Date.now()}`,
                      title,
                      content,
                      tag,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onAddTodo={(title, priority) =>
                  setTodos((prev) => [
                    {
                      id: `todo-studio-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                      title,
                      priority,
                      completed: false,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onAskMemory={(query) => {
                  setAppMode('memory');
                  setQueuedMemoryAction({ kind: 'retrieve', query, nonce: Date.now() });
                }}
                systemPrompt={systemPrompt}
              />
            )}

            {appMode === 'video' && (
              <VideoGenerationAgentPanel
                videoHistory={videoHistory}
                onUpdateVideoHistory={setVideoHistory}
                settings={settings}
                onSaveToNotes={(title, content, tag) =>
                  setNotes((prev) => [
                    {
                      id: `note-vid-${Date.now()}`,
                      title,
                      content,
                      tag,
                      createdAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onSaveToFiles={(folder, name, content) =>
                  setFiles((prev) => [
                    {
                      id: `file-vid-${Date.now()}`,
                      folder,
                      name,
                      content,
                      updatedAt: new Date().toISOString(),
                    },
                    ...prev,
                  ])
                }
                onAddHistory={(entry) => setHistory((prev) => [entry, ...prev])}
                queuedAction={queuedVideoAction}
                onConsumeQueuedAction={() => setQueuedVideoAction(null)}
              />
            )}
          </div>
        )}

        {activePanel === 'productivity' && (
          <div key="panel-productivity" className="animate-panel-enter">
          <ProductivityPanel
            todos={todos}
            onAddTodo={(title, priority) =>
              setTodos((prev) => [
                {
                  id: `todo-${Date.now()}`,
                  title,
                  priority,
                  completed: false,
                  createdAt: new Date().toISOString(),
                },
                ...prev,
              ])
            }
            onToggleTodo={(id) =>
              setTodos((prev) =>
                prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
              )
            }
            onDeleteTodo={(id) => setTodos((prev) => prev.filter((t) => t.id !== id))}
            reminders={reminders}
            onAddReminder={(title, when) =>
              setReminders((prev) => [
                { id: `rem-${Date.now()}`, title, when, createdAt: new Date().toISOString() },
                ...prev,
              ])
            }
            onDeleteReminder={(id) => setReminders((prev) => prev.filter((r) => r.id !== id))}
            notes={notes}
            onAddNote={(title, content, tag) =>
              setNotes((prev) => [
                {
                  id: `note-${Date.now()}`,
                  title,
                  content,
                  tag,
                  createdAt: new Date().toISOString(),
                },
                ...prev,
              ])
            }
            onDeleteNote={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
            devices={devices}
            onToggleDevice={(entityId) =>
              setDevices((prev) =>
                prev.map((d) => (d.entityId === entityId ? { ...d, isOn: !d.isOn } : d)),
              )
            }
            onSetBrightness={(entityId, pct) =>
              setDevices((prev) =>
                prev.map((d) => (d.entityId === entityId ? { ...d, brightnessPct: pct } : d)),
              )
            }
            inbox={inbox}
            onAddInboxMessage={(msg) =>
              setInbox((prev) => [
                {
                  ...msg,
                  id: `msg-${Date.now()}`,
                  timestamp: new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                },
                ...prev,
              ])
            }
            files={files}
            onSaveFile={(folder, name, content) => {
              setFiles((prev) => {
                const idx = prev.findIndex((f) => f.folder === folder && f.name === name);
                const now = new Date().toISOString();
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = { ...copy[idx], content, updatedAt: now };
                  return copy;
                }
                return [
                  { id: `file-${Date.now()}`, folder, name, content, updatedAt: now },
                  ...prev,
                ];
              });
              return null;
            }}
            onDeleteFile={(id) => setFiles((prev) => prev.filter((f) => f.id !== id))}
            settings={settings}
            onUpdateSettings={updateSettings}
            onActivateProtocol={activateProtocol}
            onOpenLocationPicker={(target) => setLocationPickerTarget(target)}
          />
          </div>
        )}

        {activePanel === 'hermes' && (
          <div key="panel-hermes" className="animate-panel-enter">
          <HermesEvolutionPanel
            soulMd={soulMd}
            userMd={userMd}
            agentMd={agentMd}
            onUpdateDocs={(docs) => {
              if (docs.soulMd !== undefined) setSoulMd(docs.soulMd);
              if (docs.userMd !== undefined) setUserMd(docs.userMd);
              if (docs.agentMd !== undefined) setAgentMd(docs.agentMd);
            }}
            facts={facts}
            onAddFact={addMemoryFact}
            onDeleteFact={(id) => setFacts((prev) => prev.filter((f) => f.id !== id))}
            skills={skills}
            onAddSkill={(skill) => setSkills((prev) => [skill, ...prev])}
            onDeleteSkill={(id) => setSkills((prev) => prev.filter((s) => s.id !== id))}
            settings={settings}
            onUpdateSettings={updateSettings}
          />
          </div>
        )}

        {activePanel === 'history' && (
          <div key="panel-history" className="animate-panel-enter">
            <HistoryPanel history={history} onClearHistory={() => setHistory([])} />
          </div>
        )}

        {activePanel === 'settings' && (
          <div key="panel-settings" className="animate-panel-enter">
          <SettingsPanel
            settings={settings}
            onUpdateSettings={updateSettings}
            gemmaState={gemmaState}
            onOpenBrainModal={() => setBrainModalOpen(true)}
            onOpenLocationPicker={(target) => setLocationPickerTarget(target)}
            onOpenVoiceLock={() => setVoiceLockModalOpen(true)}
            onResetAllData={() => {
              Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
              setSettings(DEFAULT_SETTINGS);
              setSoulMd(DEFAULT_SOUL_MD);
              setUserMd(DEFAULT_USER_MD);
              setAgentMd(DEFAULT_AGENT_MD);
              setFacts([]);
              setTodos(INITIAL_TODOS);
              setReminders(INITIAL_REMINDERS);
              setNotes(INITIAL_NOTES);
              setDevices(INITIAL_DEVICES);
              setInbox(INITIAL_INBOX);
              setFiles(INITIAL_FILES);
              setSkills(INITIAL_SKILLS);
              setHistory([]);
              setRoutines(INITIAL_ROUTINES);
              setLastMissionReport(null);
              setAndroidDevice(INITIAL_ANDROID_DEVICE_STATE);
              setCommConversations(INITIAL_COMM_CONVERSATIONS);
              setPendingCommDrafts([]);
              setVisionHistory([]);
              setAutomationTasks(INITIAL_AUTOMATION_TASKS);
              setRecurringReminders(INITIAL_RECURRING_REMINDERS);
              setConditionMonitors(INITIAL_CONDITION_MONITORS);
              setAttentionAlerts(INITIAL_ATTENTION_ALERTS);
              setAutomationLogs([]);
              setMessages([]);
              setMemoryPreferences(INITIAL_MEMORY_PREFERENCES);
              setConversationMemories(INITIAL_CONVERSATION_MEMORIES);
              setProjectContexts(INITIAL_PROJECT_CONTEXTS);
              setResearchReports([]);
              setMultiAgentRuns([]);
              setProactiveApprovals(DEFAULT_PROACTIVE_APPROVALS);
              setMorningBriefing(null);
              setProactiveSweep(null);
              setSecurityPolicy(DEFAULT_SECURITY_POLICY);
              setSecurityApprovals([]);
              setSecurityAuditLog(INITIAL_SECURITY_AUDIT_LOG);
              setRunningTasksMap({});
              setStudioDocuments([]);
            }}
          />
          </div>
        )}
      </main>

      {/* Owner Voice Recognition (Voice Lock) Modal */}
      <VoiceLockModal
        open={voiceLockModalOpen}
        settings={settings}
        onUpdateSettings={updateSettings}
        onClose={() => setVoiceLockModalOpen(false)}
      />

      {/* Device GPS & Interactive Map Location Picker Modal */}
      <DeviceLocationModal
        open={locationPickerTarget !== null}
        target={locationPickerTarget ?? 'device'}
        currentLocation={settings.deviceLocation}
        onClose={() => setLocationPickerTarget(null)}
        onConfirmLocation={handleConfirmPickedLocation}
        onClearDeviceLocation={() => updateSettings({ deviceLocation: null })}
      />

      {/* Offline Brain & Model Manager Modal (Gemma 4 E2B, Gemma variants & Ollama) */}
      <OfflineBrainModal
        open={brainModalOpen}
        onClose={() => setBrainModalOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        gemmaState={gemmaState}
      />

      {/* All 8 JARVIS Superpower Modals */}
      <SuperpowerModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        settings={settings}
        onApplyBrainDump={({ todos: newTodos, reminders: newReminders, notes: newNotes }) => {
          const now = new Date().toISOString();
          if (newTodos.length > 0) {
            setTodos((prev) => [
              ...newTodos.map((t, i) => ({
                id: `todo-bd-${Date.now()}-${i}`,
                title: t.title,
                priority: t.priority,
                completed: false,
                createdAt: now,
              })),
              ...prev,
            ]);
          }
          if (newReminders.length > 0) {
            setReminders((prev) => [
              ...newReminders.map((r, i) => ({
                id: `rem-bd-${Date.now()}-${i}`,
                title: r.title,
                when: r.when,
                createdAt: now,
              })),
              ...prev,
            ]);
          }
          if (newNotes.length > 0) {
            setNotes((prev) => [
              ...newNotes.map((n, i) => ({
                id: `note-bd-${Date.now()}-${i}`,
                title: n.title,
                content: n.content,
                tag: n.tag,
                createdAt: now,
              })),
              ...prev,
            ]);
          }
        }}
        onTriggerMediaAction={(action) => {
          setLastReply(`Air Gesture executed: **${action}**, sir.`);
        }}
      />

      {/* Global Ctrl/Cmd+K Command Palette, Floating Mini-Jarvis Voice Orb & Unified Approvals Drawer (B2 & B6) */}
      <CommandPaletteAndMiniOrb
        items={commandPaletteItems}
        onQuickVoiceOrTextCommand={(cmdText) => {
          void handleRunCommand(cmdText).then((reply) => {
            if (settings.voiceFeedback && reply) {
              speakText(reply, settings.voiceProfile);
            }
          });
        }}
        showMiniOrb={!(activePanel === 'workspace' && appMode === 'jarvis')}
        securityPolicy={securityPolicy}
        onToggleLockdown={() => {
          const next = !securityPolicy.emergencyLockdown;
          setSecurityPolicy((prev) => ({ ...prev, emergencyLockdown: next }));
          if (next) handleCancelAllRunningTasks();
          appendSecurityAudit({
            sourceAgent: 'Security Drawer',
            domain: 'system',
            action: next ? 'Engaged Emergency Lockdown' : 'Disengaged Emergency Lockdown',
            target: 'Global Policy Matrix',
            riskLevel: next ? 'critical' : 'medium',
            outcome: next ? 'blocked' : 'allowed',
            reason: next
              ? 'Operator engaged Emergency Lockdown from Live Approvals Drawer.'
              : 'Operator disengaged Emergency Lockdown from Live Approvals Drawer.',
          });
        }}
        securityApprovals={securityApprovals}
        onApproveSecurityRequest={handleApproveSecurityRequest}
        onDenySecurityRequest={handleDenySecurityRequest}
        attentionAlerts={attentionAlerts}
        onDismissAlert={(id) =>
          setAttentionAlerts((prev) =>
            prev.map((a) => (a.id === id ? { ...a, status: 'dismissed' } : a)),
          )
        }
        onApproveAlert={(alert) => {
          setAttentionAlerts((prev) =>
            prev.map((a) => (a.id === alert.id ? { ...a, status: 'executed' } : a)),
          );
          if (alert.pendingAction) {
            executeAutomationAction(
              alert.pendingAction.actionKind,
              alert.pendingAction.actionPayload,
              alert.title,
              'attention_approval',
            );
          }
        }}
        activeRunningTasks={activeRunningTasksList}
        onCancelTask={handleCancelSingleTask}
        onCancelAllTasks={handleCancelAllRunningTasks}
        pendingDrafts={pendingCommDrafts}
        onJumpToMode={(mode) => {
          setActivePanel('workspace');
          setAppMode(mode);
        }}
        onOpenModal={setActiveModal}
      />

      {/* PWA Offline Resilience Banner (B5) */}
      <OfflineIndicator />
    </div>
  );
}
