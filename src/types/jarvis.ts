export type AppMode =
  | 'jarvis'
  | 'chat'
  | 'agent'
  | 'android'
  | 'comms'
  | 'vision'
  | 'automation'
  | 'memory'
  | 'research'
  | 'multi_agent'
  | 'proactive'
  | 'security'
  | 'workspace_cloud'
  | 'knowledge_studio'
  | 'video';

export type JarvisHudStyle = 'arcReactor' | 'jarvis';
export type HologramTheme = 'cyan' | 'gold' | 'purple';

export type VoiceProfileId = 'paul' | 'friday' | 'stark' | 'kip' | 'cortana';

export type ActivePanel =
  | 'workspace'
  | 'productivity'
  | 'hermes'
  | 'history'
  | 'settings';

export type SuperpowerModal =
  | null
  | 'optical'
  | 'polyglot'
  | 'brainDump'
  | 'airspace'
  | 'networkAudit'
  | 'charging'
  | 'airGestures'
  | 'codeBlack';

export type SuperpowerModalId = SuperpowerModal;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'error';
  text: string;
  timestamp: string;
  step?: number;
}

export interface AgentStep {
  action: string;
  target: string;
  reasoning: string;
  status: 'pending' | 'running' | 'done' | 'failed';
}

export interface TaskHistoryEntry {
  id: string;
  goal: string;
  status: 'success' | 'failed' | 'cancelled';
  steps: number;
  startedAt: string;
  finishedAt: string;
  logs: string[];
}

export interface LearnedSkill {
  id: string;
  goal: string;
  createdAt: string;
  steps: { action: string; target: string; reasoning: string }[];
}

export interface MemoryFact {
  id: string;
  fact: string;
  category: 'personal' | 'preference' | 'work' | 'habit';
  createdAt: string;
}

export interface TodoItem {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
  createdAt: string;
}

export interface CalendarReminder {
  id: string;
  title: string;
  when: string;
  createdAt: string;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
  tag: string;
  createdAt: string;
}

export interface SmartDevice {
  entityId: string;
  friendlyName: string;
  type: 'light' | 'switch' | 'scene';
  isOn: boolean;
  brightnessPct: number;
}

export interface VirtualFile {
  id: string;
  folder: 'Download' | 'Documents' | 'Notes';
  name: string;
  content: string;
  updatedAt: string;
}

export interface InboxMessage {
  id: string;
  kind: 'email' | 'sms';
  sender: string;
  subject: string;
  body: string;
  timestamp: string;
}

export type BrainProvider = 'gemma-local' | 'ollama' | 'gemini-cloud';

export type LocalGemmaModelId =
  | 'onnx-community/gemma-4-E2B-it-ONNX'
  | 'onnx-community/gemma-4-E4B-it-ONNX'
  | 'onnx-community/gemma-3n-E2B-it-ONNX'
  | 'onnx-community/gemma-3-1b-it-ONNX-GQA'
  | 'onnx-community/gemma-3-270m-it-ONNX';

export interface GemmaRuntimeState {
  status: 'idle' | 'downloading' | 'loading' | 'ready' | 'error';
  loadedModelId: LocalGemmaModelId | null;
  downloadingModelId: LocalGemmaModelId | null;
  progress: number;
  currentFile: string;
  loadedBytes: number;
  totalBytes: number;
  device: 'webgpu' | 'wasm' | null;
  webgpuSupported: boolean;
  cachedModelIds: LocalGemmaModelId[];
  error: string | null;
}

export interface DeviceLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  city: string;
  accuracyMeters?: number;
  source: 'gps' | 'map-pin' | 'search';
  placeId?: string;
  updatedAt: string;
}

export type VoiceLockSensitivity = 'relaxed' | 'balanced' | 'strict';

export interface VoiceprintProfile {
  ownerName: string;
  enrolledAt: string;
  sampleCount: number;
  /** L2-normalized centroid of enrolled 13-dim MFCC vectors */
  mfccCentroid: number[];
  /** Individual enrolled sample MFCC vectors for multi-template matching */
  mfccSamples: number[][];
  /** L2-normalized centroid of 6-band spectral timbre + centroid/rolloff/flatness */
  timbreCentroid: number[];
  /** Fundamental frequency (pitch) statistics in Hz */
  meanPitchHz: number;
  pitchStdHz: number;
}

export type AgentAutonomyLevel = 'supervised' | 'balanced' | 'autopilot';

export interface AgentPermissions {
  allowProductivity: boolean;
  allowSmartHome: boolean;
  allowFilesAndMemory: boolean;
  allowExternalDrafts: boolean;
}

export type PersonalAgentToolName =
  | 'add_todo'
  | 'complete_todo'
  | 'add_reminder'
  | 'create_note'
  | 'save_file'
  | 'remember_fact'
  | 'activate_protocol'
  | 'control_device'
  | 'triage_inbox'
  | 'draft_reply'
  | 'fetch_weather'
  | 'check_commute'
  | 'fetch_crypto_prices'
  | 'research_topic'
  | 'android_ui_step';

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface PersonalAgentStep {
  id: string;
  tool: PersonalAgentToolName;
  action: string;
  target: string;
  args: Record<string, unknown>;
  reasoning: string;
  riskLevel: 'low' | 'medium' | 'high';
  requiresApproval: boolean;
  status: 'pending' | 'awaiting_approval' | 'running' | 'done' | 'skipped' | 'failed';
  output?: string;
  sources?: GroundedSource[];
  durationMs?: number;
}

export interface AutonomousRoutine {
  id: string;
  name: string;
  description: string;
  goal: string;
  scheduleType: 'daily' | 'interval' | 'manual';
  scheduleTime?: string; // HH:MM 24h for daily
  intervalHours?: number; // for interval
  enabled: boolean;
  lastRunAt: string | null;
  runCount: number;
}

export interface ProactiveSuggestion {
  id: string;
  title: string;
  reason: string;
  goal: string;
  priority: 'high' | 'medium' | 'low';
  category: 'inbox' | 'tasks' | 'schedule' | 'environment' | 'research';
  createdAt: string;
}

export interface AgentMissionReport {
  id: string;
  goal: string;
  summaryMarkdown: string;
  spokenSummary: string;
  mutations: string[];
  sources: GroundedSource[];
  stepsCompleted: number;
  totalSteps: number;
  completedAt: string;
}

export type AndroidBridgeMode = 'virtual-console' | 'webview-bridge' | 'companion-http';

export interface AndroidUiNode {
  id: string;
  label: string;
  role: 'button' | 'input' | 'list-item' | 'toggle' | 'tab';
  value?: string;
  checked?: boolean;
  nextScreen?: string;
  risk?: 'low' | 'medium' | 'high';
}

export interface AndroidAppDefinition {
  id: string;
  name: string;
  packageName: string;
  category: 'Communication' | 'Media' | 'Productivity' | 'System' | 'Navigation';
  screens: Record<string, { title: string; subtitle: string; nodes: AndroidUiNode[] }>;
  defaultScreen: string;
}

export interface AndroidNotification {
  id: string;
  appId: string;
  appName: string;
  sender: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  priority: 'high' | 'normal' | 'low';
  canReply: boolean;
  repliedText?: string;
}

export interface AndroidPhoneSettings {
  wifi: boolean;
  bluetooth: boolean;
  doNotDisturb: boolean;
  airplaneMode: boolean;
  flashlight: boolean;
  locationGps: boolean;
  batterySaver: boolean;
  autoRotate: boolean;
  hotspot: boolean;
  brightnessPct: number;
  mediaVolumePct: number;
  ringVolumePct: number;
  screenTimeoutSec: 15 | 30 | 60 | 120 | 300;
}

export interface AndroidDeviceState {
  currentAppId: string | null; // null = Home Screen
  currentScreenId: string;
  navStack: { appId: string | null; screenId: string }[];
  recentsOpen: boolean;
  scrollPosition: number;
  fieldValues: Record<string, string>; // key: `${appId}:${screenId}:${nodeId}`
  notifications: AndroidNotification[];
  phoneSettings: AndroidPhoneSettings;
  batteryPct: number;
  lastActionNote: string;
  bridgeMode: AndroidBridgeMode;
  companionBridgeUrl: string;
  requireScreenApproval: boolean;
  requireSettingsApproval: boolean;
}

export type AndroidActionTool =
  | 'open_app'
  | 'navigate_screen'
  | 'tap_element'
  | 'type_text'
  | 'scroll_screen'
  | 'press_back'
  | 'press_home'
  | 'open_recents'
  | 'read_notifications'
  | 'dismiss_notification'
  | 'reply_notification'
  | 'set_phone_setting'
  | 'read_device_status';

export interface AndroidWorkflowStep {
  id: string;
  tool: AndroidActionTool;
  target: string;
  reasoning: string;
  args: Record<string, unknown>;
  riskLevel: 'low' | 'medium' | 'high';
  requiresApproval: boolean;
  status: 'pending' | 'awaiting_approval' | 'running' | 'done' | 'skipped' | 'failed';
  output?: string;
  durationMs?: number;
}

export type CommChannel = 'email' | 'sms';
export type CommImportance = 'urgent' | 'important' | 'action_required' | 'normal' | 'low';
export type CommDraftTone = 'executive' | 'friendly' | 'concise' | 'diplomatic';

export interface CommMessageTurn {
  id: string;
  sender: 'contact' | 'me';
  senderName: string;
  text: string;
  timestamp: string;
}

export interface CommConversation {
  id: string;
  channel: CommChannel;
  contactName: string;
  contactAddress: string; // email or phone number
  subject: string;
  unread: boolean;
  importance: CommImportance;
  importanceReason: string;
  aiSummary?: string;
  actionItems?: string[];
  lastUpdated: string;
  messages: CommMessageTurn[];
}

export interface PendingCommDraft {
  id: string;
  conversationId: string | null; // null for brand-new outbound compose
  channel: CommChannel;
  recipientName: string;
  recipientAddress: string;
  subject: string;
  body: string;
  tone: CommDraftTone;
  contextUsed: string[];
  alternatives: { label: string; body: string }[];
  createdAt: string;
  status: 'pending_approval' | 'sent' | 'rejected';
}

export type VisionMode =
  | 'camera'
  | 'document_ocr'
  | 'objects_text'
  | 'screenshot'
  | 'phone_screen';

export type VisionSourceKind =
  | 'camera'
  | 'upload'
  | 'paste'
  | 'screen_capture'
  | 'android_phone';

export interface VisionDetectedObject {
  name: string;
  category: string;
  location: string;
  details: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface VisionExtractedField {
  label: string;
  value: string;
}

export interface VisionUiElement {
  element: string;
  purpose: string;
  suggestedAction: string;
}

export interface VisionAnalysisResult {
  title: string;
  sceneType: 'camera_photo' | 'document' | 'screenshot' | 'phone_screen' | 'diagram' | 'other';
  overview: string;
  spokenSummary: string;
  extractedText: string;
  detectedObjects: VisionDetectedObject[];
  keyFields: VisionExtractedField[];
  uiElements: VisionUiElement[];
  suggestedNextSteps: string[];
}

export interface VisionFollowUpTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface VisionCaptureRecord {
  id: string;
  mode: VisionMode;
  source: VisionSourceKind;
  sourceLabel: string;
  thumbnailDataUrl: string;
  createdAt: string;
  prompt: string;
  analysis: VisionAnalysisResult;
}

export type AutomationScheduleKind = 'once' | 'daily' | 'weekdays' | 'interval';

export type AutomationActionKind =
  | 'autonomous_agent_workflow'
  | 'android_workflow'
  | 'comms_triage_workflow'
  | 'protocol_change'
  | 'create_todo'
  | 'attention_alert';

export type AutomationConditionMetric =
  | 'phone_battery_below'
  | 'unread_urgent_comms'
  | 'pending_comms_approvals'
  | 'open_high_priority_todos'
  | 'unread_phone_notifications'
  | 'lights_on_late_hour';

export interface AutomationTask {
  id: string;
  name: string;
  description: string;
  scheduleKind: AutomationScheduleKind;
  timeOfDay?: string; // HH:MM (24h)
  runAtIso?: string; // for 'once'
  intervalMinutes?: number; // for 'interval'
  actionKind: AutomationActionKind;
  actionPayload: string; // workflow goal, protocol name, todo title, or alert text
  enabled: boolean;
  requireApprovalBeforeRun: boolean;
  lastRunAt: string | null;
  runCount: number;
  createdAt: string;
}

export type ReminderRecurrence = 'daily' | 'weekdays' | 'weekly' | 'hourly' | 'interval_minutes';

export interface RecurringReminder {
  id: string;
  title: string;
  notes: string;
  recurrence: ReminderRecurrence;
  timeOfDay: string; // HH:MM
  dayOfWeek?: number; // 0-6 for weekly
  intervalMinutes?: number; // for interval_minutes
  enabled: boolean;
  spokenAlert: boolean;
  nextFireAt: string; // ISO
  lastTriggeredAt: string | null;
  triggerCount: number;
  createdAt: string;
}

export interface ConditionMonitor {
  id: string;
  name: string;
  description: string;
  metric: AutomationConditionMetric;
  threshold: number;
  approvedByUser: boolean; // Must be explicitly approved before monitoring/firing
  approvedAt: string | null;
  cooldownMinutes: number;
  actionKind: AutomationActionKind;
  actionPayload: string;
  requireApprovalBeforeRun: boolean;
  lastCheckedAt: string | null;
  lastTriggeredAt: string | null;
  triggerCount: number;
  createdAt: string;
}

export interface AttentionAlert {
  id: string;
  severity: 'attention_required' | 'warning' | 'info';
  sourceType: 'scheduled_task' | 'recurring_reminder' | 'condition_monitor';
  sourceId: string;
  title: string;
  message: string;
  createdAt: string;
  status: 'unread' | 'acknowledged' | 'executed' | 'dismissed';
  pendingAction?: {
    actionKind: AutomationActionKind;
    actionPayload: string;
  };
}

export type AutomationAttentionAlert = AttentionAlert;

export interface AutomationRunLog {
  id: string;
  sourceType: 'scheduled_task' | 'recurring_reminder' | 'condition_monitor' | 'attention_approval';
  sourceName: string;
  actionKind: AutomationActionKind | 'reminder_alert';
  outcome: 'executed' | 'awaiting_attention' | 'failed';
  detail: string;
  timestamp: string;
}

export type MemoryPreferenceCategory =
  | 'communication'
  | 'schedule'
  | 'workflow'
  | 'personal'
  | 'technical';

export interface MemoryPreference {
  id: string;
  key: string;
  value: string;
  category: MemoryPreferenceCategory;
  approved: boolean;
  approvedAt: string | null;
  source: 'manual' | 'distilled';
  createdAt: string;
}

export interface ConversationMemoryEntry {
  id: string;
  title: string;
  channel: 'chat' | 'hud' | 'comms' | 'manual';
  summary: string;
  keyTakeaways: string[];
  participants: string[];
  projectTag?: string;
  transcriptPreview: string;
  recordedAt: string;
}

export interface ProjectMemoryContext {
  id: string;
  name: string;
  status: 'active' | 'on_hold' | 'completed';
  summary: string;
  currentMilestone: string;
  decisions: string[];
  openQuestions: string[];
  stakeholders: string[];
  tags: string[];
  updatedAt: string;
}

export interface MemoryRetrievalMatch {
  sourceType: 'preference' | 'conversation' | 'project' | 'pending_task' | 'fact' | 'note';
  id: string;
  title: string;
  snippet: string;
  reason: string;
}

export interface MemoryRetrievalResult {
  query: string;
  answer: string;
  spokenAnswer: string;
  relevantItems: MemoryRetrievalMatch[];
  followUpSuggestions: string[];
  retrievedAt: string;
}

export type ResearchReportFormat =
  | 'executive_brief'
  | 'comparative_analysis'
  | 'technical_deep_dive'
  | 'fact_check_audit';

export interface ResearchSourceItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  sourceType: 'web' | 'url' | 'document';
  publishedOrFreshness: string;
  summary: string;
}

export interface ResearchKeyFinding {
  claim: string;
  confidence: 'high' | 'medium' | 'low';
  supportingSources: string[];
}

export interface ResearchComparisonPosition {
  sourceTitle: string;
  stance: string;
  dateOrFreshness: string;
}

export interface ResearchComparisonRow {
  criterion: string;
  consensus: 'aligned' | 'mixed' | 'conflicting';
  positions: ResearchComparisonPosition[];
  verdict: string;
}

export interface ResearchAuditFlag {
  kind: 'conflict' | 'outdated' | 'unverified';
  severity: 'high' | 'medium' | 'low';
  topic: string;
  detail: string;
  sourcesInvolved: string[];
  recommendation: string;
}

export interface ResearchReportSection {
  heading: string;
  body: string;
  bullets: string[];
}

export interface ResearchReport {
  id: string;
  query: string;
  reportFormat: ResearchReportFormat;
  title: string;
  executiveSummary: string;
  spokenBriefing: string;
  searchQueriesUsed: string[];
  keyFindings: ResearchKeyFinding[];
  sourceComparisons: ResearchComparisonRow[];
  conflictsAndOutdated: ResearchAuditFlag[];
  reportSections: ResearchReportSection[];
  sources: ResearchSourceItem[];
  followUpQuestions: string[];
  createdAt: string;
}

export interface ResearchSummaryResult {
  id: string;
  title: string;
  executiveSummary: string;
  spokenSummary: string;
  keyTakeaways: string[];
  structuredFacts: Array<{ label: string; value: string; freshness: string }>;
  outdatedOrConflictingNotes: ResearchAuditFlag[];
  sources: ResearchSourceItem[];
  recommendedFollowUps: string[];
  createdAt: string;
}

export type SpecialistAgentId =
  | 'research'
  | 'comms'
  | 'android'
  | 'memory'
  | 'planning'
  | 'vision';

export type MultiAgentTaskStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'awaiting_approval'
  | 'failed';

export interface PlanningAgentOutput {
  planTitle: string;
  summary: string;
  recommendedProtocol: 'nominal' | 'study' | 'work' | 'night' | 'cinema';
  phases: Array<{ phase: string; timeframe: string; objectives: string[] }>;
  actionableTodos: Array<{ title: string; priority: 'high' | 'medium' | 'low'; rationale: string }>;
  suggestedReminders: Array<{ title: string; when: string }>;
  risksAndBlockers: string[];
}

export interface MultiAgentAssignment {
  id: string;
  agent: SpecialistAgentId;
  title: string;
  instruction: string;
  dependsOn: string[];
  modeHint: string;
  requiresApproval: boolean;
  status: MultiAgentTaskStatus;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  summary?: string;
  highlights?: string[];
  error?: string;
  approvalPayload?: {
    actionLabel: string;
    detail: string;
    targetGoal?: string;
    planningOutput?: PlanningAgentOutput;
    applied?: boolean;
  };
}

export interface MultiAgentSynthesis {
  headline: string;
  unifiedBriefing: string;
  spokenSummary: string;
  keyDeliverables: Array<{ agent: SpecialistAgentId; title: string; outcome: string }>;
  pendingApprovals: Array<{ agent: SpecialistAgentId; actionLabel: string; detail: string }>;
  recommendedNextSteps: string[];
}

export interface MultiAgentMissionRun {
  id: string;
  goal: string;
  missionTitle: string;
  strategySummary: string;
  enabledAgents: SpecialistAgentId[];
  assignments: MultiAgentAssignment[];
  synthesis: MultiAgentSynthesis | null;
  status: 'planning' | 'running' | 'completed' | 'partial_error' | 'failed';
  startedAt: string;
  finishedAt?: string;
}

export interface ProactiveContextApprovals {
  tasksAndReminders: boolean;
  approvedPreferences: boolean;
  communications: boolean;
  phoneNotifications: boolean;
  automationAlerts: boolean;
}

export type ProactiveActionType =
  | 'open_comms'
  | 'open_android'
  | 'open_research'
  | 'open_memory'
  | 'open_multi_agent'
  | 'create_reminder'
  | 'create_todo'
  | 'activate_protocol';

export interface ProactiveNotificationAlert {
  id: string;
  source: 'comms' | 'android' | 'automation' | 'tasks';
  severity: 'urgent' | 'important' | 'info';
  title: string;
  detail: string;
  timestamp: string;
  actionLabel: string;
  actionType: ProactiveActionType;
  actionPayload: string;
}

export interface ProactiveReminderSuggestion {
  id: string;
  title: string;
  when: string;
  reason: string;
  contextSource: string;
  saved?: boolean;
}

export interface ProactiveNextAction {
  id: string;
  title: string;
  rationale: string;
  priority: 'high' | 'medium' | 'low';
  approvedContextUsed: string[];
  actionLabel: string;
  actionType: ProactiveActionType;
  actionPayload: string;
  completed?: boolean;
}

export interface MorningBriefingReport {
  id: string;
  briefingType: 'morning' | 'midday' | 'evening';
  greeting: string;
  headline: string;
  executiveOverview: string;
  spokenBriefing: string;
  recommendedProtocol: 'nominal' | 'study' | 'work' | 'night' | 'cinema';
  topPriorities: Array<{ title: string; dueOrWindow: string; whyItMatters: string }>;
  pendingTasksDigest: string[];
  importantAlertsSummary: string[];
  usefulReminders: Array<{ title: string; when: string; reason: string }>;
  suggestedNextActions: Array<{
    title: string;
    rationale: string;
    priority: 'high' | 'medium' | 'low';
    approvedContextUsed: string[];
    actionLabel: string;
    actionType: ProactiveActionType;
    actionPayload: string;
  }>;
  approvedContextScopes: string[];
  generatedAt: string;
}

export interface ProactiveSweepResult {
  id: string;
  headline: string;
  spokenDigest: string;
  pendingTaskInsights: Array<{
    taskTitle: string;
    urgency: 'high' | 'medium' | 'low';
    recommendation: string;
  }>;
  usefulReminders: ProactiveReminderSuggestion[];
  importantNotificationHighlights: Array<{
    title: string;
    severity: 'urgent' | 'important' | 'info';
    source: 'comms' | 'android' | 'automation' | 'tasks';
    summary: string;
  }>;
  nextActions: ProactiveNextAction[];
  approvedContextScopes: string[];
  analyzedAt: string;
}

export type SecurityPermissionMode = 'allow' | 'ask_approval' | 'block';

export type SecurityDomain =
  | 'outbound_messages'
  | 'financial_transactions'
  | 'android_control'
  | 'smart_home_control'
  | 'automation_workflows'
  | 'files_and_memory'
  | 'external_research';

export type SecurityRiskLevel = 'critical' | 'high' | 'medium' | 'low';

export type SecurityDecisionVerdict = 'allow' | 'require_approval' | 'block';

export interface SecurityPolicyConfig {
  emergencyLockdown: boolean;
  blockUnauthorizedTransactions: boolean;
  blockUnverifiedRecipients: boolean;
  requireApprovalForBulkMessages: boolean;
  maxTransactionThresholdUsd: number;
  trustedContacts: string[];
  domains: Record<SecurityDomain, SecurityPermissionMode>;
}

export interface SecurityEvaluationResult {
  verdict: SecurityDecisionVerdict;
  riskLevel: SecurityRiskLevel;
  domain: SecurityDomain;
  isMessageThreat: boolean;
  isTransactionThreat: boolean;
  policyRuleTriggered: string;
  reason: string;
  spokenAlert: string;
  recommendedMitigation: string;
}

export interface SecurityApprovalRequest {
  id: string;
  title: string;
  actionSummary: string;
  sourceAgent: string;
  domain: SecurityDomain;
  riskLevel: SecurityRiskLevel;
  target: string;
  policyRule: string;
  aiAssessment?: string;
  actionType?: ProactiveActionType | 'custom_command';
  actionPayload?: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'denied' | 'cancelled';
}

export interface SecurityAuditEntry {
  id: string;
  timestamp: string;
  sourceAgent: string;
  domain: SecurityDomain | 'system';
  action: string;
  target: string;
  riskLevel: SecurityRiskLevel;
  outcome: 'allowed' | 'approved' | 'blocked' | 'denied' | 'cancelled' | 'pending_approval';
  reason: string;
}

export interface ActiveRunningTask {
  id: string;
  agent: string;
  title: string;
  startedAt: string;
  status: 'running' | 'awaiting_approval';
}

export interface JarvisSettings {
  hudStyle: JarvisHudStyle;
  hologramTheme: HologramTheme;
  darkMode: boolean;
  voiceProfile: VoiceProfileId;
  voiceFeedback: boolean;
  alwaysOnWakeWord: boolean;
  voiceLockEnabled: boolean;
  voiceLockSensitivity: VoiceLockSensitivity;
  voiceprint: VoiceprintProfile | null;
  confirmRiskyActions: boolean;
  agentAutonomyLevel: AgentAutonomyLevel;
  agentPermissions: AgentPermissions;
  localFirstNotice: boolean;
  skillsEnabled: boolean;
  proactiveMorningBriefing: boolean;
  proactiveNightMode: boolean;
  proactiveStudyPrompt: boolean;
  proactiveMeetingReminders: boolean;
  proactiveBatteryAlert: boolean;
  commuteHomeAddress: string;
  commuteWorkAddress: string;
  commuteMode: 'driving' | 'transit' | 'walking' | 'cycling';
  deviceLocation: DeviceLocation | null;
  personalityFormality: 'formal' | 'balanced' | 'casual';
  personalityWit: 'subtle' | 'dry' | 'high';
  activeProtocol: 'nominal' | 'study' | 'night' | 'work' | 'cinema';
  sentryArmed: boolean;
  airGesturesArmed: boolean;
  codeBlackPassphrase: string;
  brainProvider: BrainProvider;
  localGemmaModel: LocalGemmaModelId;
  ollamaBaseUrl: string;
  ollamaModel: string;
  autoFallbackToCloud: boolean;
  gemmaEnableThinking: boolean;
}

export type VideoGenerationMode = 'text_to_video' | 'image_to_video';

export type VideoActionStyle =
  | 'kinetic_action'
  | 'cinematic_chase'
  | 'cyber_pulse'
  | 'tactical_hud'
  | 'epic_reveal';

export type VideoAspectRatio = '16:9' | '9:16' | '1:1';

export type VideoCameraMove =
  | 'push_in'
  | 'whip_pan'
  | 'impact_shake'
  | 'orbital_sweep'
  | 'slow_zoom';

export interface VideoStoryboardBeat {
  id: string;
  title: string;
  caption: string;
  cameraMove: VideoCameraMove;
  intensity: number; // 0.25 - 1.0
  accentHex: string;
}

export interface OfflineVideoJobRecord {
  id: string;
  createdAt: string;
  mode: VideoGenerationMode;
  title: string;
  prompt: string;
  style: VideoActionStyle;
  aspectRatio: VideoAspectRatio;
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  thumbnailDataUrl: string;
  sourceImageCount: number;
  beats: VideoStoryboardBeat[];
  includeAudio: boolean;
  hasBlobInIndexedDb: boolean;
  status: 'completed' | 'failed';
  errorMessage?: string;
}
