import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Battery,
  Bell,
  Bluetooth,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Flashlight,
  Home,
  Layers,
  Loader2,
  MapPin,
  Moon,
  Pause,
  Plane,
  Play,
  Plus,
  Radio,
  RotateCw,
  Send,
  Settings2,
  ShieldCheck,
  SkipForward,
  Smartphone,
  Square,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  XCircle,
} from 'lucide-react';
import type {
  ActiveRunningTask,
  AndroidBridgeMode,
  AndroidDeviceState,
  AndroidPhoneSettings,
  AndroidWorkflowStep,
  JarvisSettings,
  LearnedSkill,
  TaskHistoryEntry,
} from '../types/jarvis';
import {
  ANDROID_APPS,
  ANDROID_WORKFLOW_TEMPLATES,
  buildAndroidDeviceSnapshot,
  executeAndroidStep,
  getAndroidToolLabel,
  getCurrentScreen,
  normalizeAndroidTool,
  shouldApproveAndroidStep,
} from '../lib/androidControlEngine';
import { routeAndroidAgentPlan } from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

type AndroidSubTab = 'workflows' | 'apps' | 'notifications' | 'settings';

interface AndroidControlAgentPanelProps {
  device: AndroidDeviceState;
  onUpdateDevice: (updater: (prev: AndroidDeviceState) => AndroidDeviceState) => void;
  settings: JarvisSettings;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  onSaveSkill: (skill: LearnedSkill) => void;
  queuedGoal: { goal: string; nonce: number } | null;
  onConsumeQueuedGoal: () => void;
  globalCancelNonce?: number;
  onRunningTaskChange?: (task: ActiveRunningTask | null) => void;
}

export const AndroidControlAgentPanel: React.FC<AndroidControlAgentPanelProps> = ({
  device,
  onUpdateDevice,
  settings,
  onAddHistory,
  onSaveSkill,
  queuedGoal,
  onConsumeQueuedGoal,
  globalCancelNonce = 0,
  onRunningTaskChange,
}) => {
  const [subTab, setSubTab] = useState<AndroidSubTab>('workflows');
  const [goalInput, setGoalInput] = useState('');
  const [workflowState, setWorkflowState] = useState<
    'idle' | 'planning' | 'running' | 'paused' | 'awaiting_approval'
  >('idle');
  const [activeWorkflowTitle, setActiveWorkflowTitle] = useState('');
  const [steps, setSteps] = useState<AndroidWorkflowStep[]>([]);
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  // Notifications sub-tab state
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [showSimNotif, setShowSimNotif] = useState(false);
  const [simAppId, setSimAppId] = useState('messages');
  const [simSender, setSimSender] = useState('');
  const [simBody, setSimBody] = useState('');

  // Bridge probe state
  const [bridgeProbeStatus, setBridgeProbeStatus] = useState<string | null>(null);
  const [isProbingBridge, setIsProbingBridge] = useState(false);

  // Live clock for Android status bar
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockLabel(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Refs for fresh state during async multi-step loops
  const deviceRef = useRef(device);
  deviceRef.current = device;
  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);
  const approvalResolverRef = useRef<((decision: 'approve' | 'skip' | 'cancel') => void) | null>(
    null,
  );

  const waitForApproval = (): Promise<'approve' | 'skip' | 'cancel'> =>
    new Promise((resolve) => {
      approvalResolverRef.current = resolve;
    });

  const resolveApproval = (decision: 'approve' | 'skip' | 'cancel') => {
    const fn = approvalResolverRef.current;
    approvalResolverRef.current = null;
    if (fn) fn(decision);
  };

  const lastGlobalCancelRef = useRef(globalCancelNonce);
  useEffect(() => {
    if (globalCancelNonce !== lastGlobalCancelRef.current) {
      lastGlobalCancelRef.current = globalCancelNonce;
      if (workflowState !== 'idle') {
        cancelledRef.current = true;
        pausedRef.current = false;
        resolveApproval('cancel');
      }
    }
  }, [globalCancelNonce, workflowState]);

  useEffect(() => {
    if (!onRunningTaskChange) return;
    if (workflowState === 'idle') {
      onRunningTaskChange(null);
    } else {
      onRunningTaskChange({
        id: 'task-android-agent',
        agent: 'Android Control Agent',
        title: activeWorkflowTitle || 'Running Android workflow',
        startedAt: new Date().toISOString(),
        status: workflowState === 'awaiting_approval' ? 'awaiting_approval' : 'running',
      });
    }
    return () => onRunningTaskChange(null);
  }, [workflowState, activeWorkflowTitle, onRunningTaskChange]);

  const runAndroidWorkflow = async (rawGoal: string) => {
    const goal = rawGoal.trim();
    if (!goal || workflowState !== 'idle') return;

    setSubTab('workflows');
    setGoalInput('');
    setWorkflowError(null);
    setWorkflowState('planning');
    setSteps([]);
    setActiveWorkflowTitle(goal);
    pausedRef.current = false;
    cancelledRef.current = false;

    const startedAt = new Date().toISOString();
    const runLogs: string[] = [
      `[${new Date().toLocaleTimeString()}] Planning Android workflow: "${goal}"`,
    ];
    setLogs([...runLogs]);

    try {
      const snapshot = buildAndroidDeviceSnapshot(deviceRef.current);
      const plan = await routeAndroidAgentPlan({
        settings,
        goal,
        deviceSnapshot: snapshot,
        requireScreenApproval: deviceRef.current.requireScreenApproval,
      });

      const rawSteps = Array.isArray(plan.steps) ? plan.steps : [];
      if (rawSteps.length === 0) {
        throw new Error('No Android workflow steps were returned for this request.');
      }

      if (plan.workflowTitle) setActiveWorkflowTitle(plan.workflowTitle);

      const plannedSteps: AndroidWorkflowStep[] = rawSteps.slice(0, 8).map((s, idx) => {
        const tool = normalizeAndroidTool(s.tool);
        const rawRisk = String(s.riskLevel ?? 'low').toLowerCase();
        const riskLevel: 'low' | 'medium' | 'high' =
          rawRisk === 'high' || rawRisk === 'medium' ? rawRisk : 'low';
        const args = s.args && typeof s.args === 'object' ? s.args : {};
        return {
          id: `astep-${Date.now()}-${idx}`,
          tool,
          target: String(s.target ?? ''),
          reasoning: String(s.reasoning ?? ''),
          args,
          riskLevel,
          requiresApproval: shouldApproveAndroidStep(
            { tool, riskLevel, requiresApproval: Boolean(s.requiresApproval), args },
            deviceRef.current,
          ),
          status: 'pending',
        };
      });

      setSteps([...plannedSteps]);
      setWorkflowState('running');
      runLogs.push(`Planned ${plannedSteps.length} Android step(s).`);
      setLogs([...runLogs]);

      const working = plannedSteps.map((s) => ({ ...s }));
      let completedCount = 0;

      for (let i = 0; i < working.length; i++) {
        while (pausedRef.current && !cancelledRef.current) {
          await new Promise((r) => setTimeout(r, 200));
        }

        if (cancelledRef.current) {
          runLogs.push('Android workflow cancelled by operator.');
          setLogs([...runLogs]);
          setWorkflowState('idle');
          onAddHistory({
            id: `hist-${Date.now()}`,
            goal: `[Android] ${goal}`,
            status: 'cancelled',
            steps: completedCount,
            startedAt,
            finishedAt: new Date().toISOString(),
            logs: runLogs,
          });
          return;
        }

        if (working[i].requiresApproval) {
          working[i] = { ...working[i], status: 'awaiting_approval' };
          setSteps([...working]);
          setWorkflowState('awaiting_approval');
          runLogs.push(
            `Step ${i + 1} (${getAndroidToolLabel(working[i].tool)}) paused for screen interaction approval.`,
          );
          setLogs([...runLogs]);

          const decision = await waitForApproval();
          if (decision === 'cancel') {
            cancelledRef.current = true;
            working[i] = { ...working[i], status: 'skipped', output: 'Aborted by operator.' };
            setSteps([...working]);
            runLogs.push('Workflow aborted at approval checkpoint.');
            setLogs([...runLogs]);
            setWorkflowState('idle');
            onAddHistory({
              id: `hist-${Date.now()}`,
              goal: `[Android] ${goal}`,
              status: 'cancelled',
              steps: completedCount,
              startedAt,
              finishedAt: new Date().toISOString(),
              logs: runLogs,
            });
            return;
          }
          if (decision === 'skip') {
            working[i] = { ...working[i], status: 'skipped', output: 'Skipped by operator.' };
            setSteps([...working]);
            setWorkflowState('running');
            runLogs.push(`Step ${i + 1} skipped by operator.`);
            setLogs([...runLogs]);
            continue;
          }
          setWorkflowState('running');
          runLogs.push(`Step ${i + 1} approved by operator.`);
          setLogs([...runLogs]);
        }

        const t0 = performance.now();
        working[i] = { ...working[i], status: 'running' };
        setSteps([...working]);

        try {
          const result = await executeAndroidStep(working[i], deviceRef.current, onUpdateDevice);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          working[i] = {
            ...working[i],
            status: 'done',
            output: result.output,
            durationMs,
          };
          completedCount++;
          setSteps([...working]);
          setExpandedStepId(working[i].id);
          runLogs.push(`Step ${i + 1} (${getAndroidToolLabel(working[i].tool)}) completed in ${durationMs} ms.`);
          setLogs([...runLogs]);
          // Allow React state ref to settle before next step reads foreground screen
          await new Promise((r) => setTimeout(r, 80));
        } catch (stepErr) {
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const msg = stepErr instanceof Error ? stepErr.message : 'Android action failed.';
          working[i] = {
            ...working[i],
            status: 'failed',
            output: msg,
            durationMs,
          };
          setSteps([...working]);
          setExpandedStepId(working[i].id);
          runLogs.push(`Step ${i + 1} failed: ${msg}`);
          setLogs([...runLogs]);
        }
      }

      runLogs.push(`Android workflow finished (${completedCount}/${working.length} steps succeeded).`);
      setLogs([...runLogs]);
      setWorkflowState('idle');

      if (settings.skillsEnabled && working.length > 0) {
        onSaveSkill({
          id: `skill-android-${Date.now()}`,
          goal: `[Android] ${goal}`,
          createdAt: new Date().toISOString(),
          steps: working.map((s) => ({
            action: s.tool,
            target: s.target,
            reasoning: s.reasoning,
          })),
        });
      }

      onAddHistory({
        id: `hist-${Date.now()}`,
        goal: `[Android] ${goal}`,
        status: completedCount > 0 ? 'success' : 'failed',
        steps: completedCount,
        startedAt,
        finishedAt: new Date().toISOString(),
        logs: runLogs,
      });

      if (settings.voiceFeedback && plan.spokenSummary) {
        speakText(plan.spokenSummary, settings.voiceProfile);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to execute Android workflow.';
      setWorkflowError(msg);
      runLogs.push(`Error: ${msg}`);
      setLogs([...runLogs]);
      setWorkflowState('idle');
    }
  };

  // Auto-run queued Android voice/HUD requests
  useEffect(() => {
    if (!queuedGoal || workflowState !== 'idle') return;
    const { goal } = queuedGoal;
    onConsumeQueuedGoal();
    void runAndroidWorkflow(goal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedGoal, workflowState]);

  const handleManualAction = async (
    tool: AndroidWorkflowStep['tool'],
    args: Record<string, unknown>,
    target: string,
  ) => {
    await executeAndroidStep(
      {
        id: `manual-${Date.now()}`,
        tool,
        target,
        reasoning: 'Manual operator interaction',
        args,
        riskLevel: 'low',
        requiresApproval: false,
        status: 'running',
      },
      deviceRef.current,
      onUpdateDevice,
    );
  };

  const handleProbeBridge = async () => {
    setIsProbingBridge(true);
    setBridgeProbeStatus(null);
    try {
      const res = await fetch(
        `/api/android-bridge/status?baseUrl=${encodeURIComponent(device.companionBridgeUrl)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.connected) {
        setBridgeProbeStatus(`Connected to local Android Companion Bridge at ${data.endpoint}.`);
      } else {
        setBridgeProbeStatus(
          data.error || 'Companion bridge not detected on localhost. Interactive Console remains active.',
        );
      }
    } catch {
      setBridgeProbeStatus('Companion bridge unavailable. Interactive Console remains active.');
    } finally {
      setIsProbingBridge(false);
    }
  };

  const handleAddSimulatedNotification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!simSender.trim() || !simBody.trim()) return;
    const app = ANDROID_APPS.find((a) => a.id === simAppId) ?? ANDROID_APPS[1];
    onUpdateDevice((prev) => ({
      ...prev,
      notifications: [
        {
          id: `notif-${Date.now()}`,
          appId: app.id,
          appName: app.name,
          sender: simSender.trim(),
          title: simSender.trim(),
          body: simBody.trim(),
          timestamp: 'Just now',
          read: false,
          priority: 'high',
          canReply: app.category === 'Communication',
        },
        ...prev.notifications,
      ],
      lastActionNote: `Received new ${app.name} notification from ${simSender.trim()}`,
    }));
    setSimSender('');
    setSimBody('');
    setShowSimNotif(false);
  };

  const screen = getCurrentScreen(device);
  const unreadNotifs = device.notifications.filter((n) => !n.read);
  const filteredNotifs =
    notifFilter === 'unread' ? unreadNotifs : device.notifications;
  const awaitingStep = steps.find((s) => s.status === 'awaiting_approval') ?? null;
  const activeStep = steps.find((s) => s.status === 'running') ?? awaitingStep;

  const highlightedTargetText = (
    (activeStep?.args?.targetText as string | undefined) ||
    (activeStep?.args?.fieldLabel as string | undefined) ||
    activeStep?.target ||
    ''
  ).toLowerCase();

  const updatePhoneSetting = <K extends keyof AndroidPhoneSettings>(
    key: K,
    value: AndroidPhoneSettings[K],
  ) => {
    onUpdateDevice((prev) => {
      const next: AndroidPhoneSettings = { ...prev.phoneSettings, [key]: value };
      if (key === 'airplaneMode' && value === true) {
        next.wifi = false;
        next.bluetooth = false;
        next.hotspot = false;
      }
      return {
        ...prev,
        phoneSettings: next,
        lastActionNote: `Updated ${key} to ${String(value)}`,
      };
    });
  };

  const subTabs: { id: AndroidSubTab; label: string; count?: number }[] = [
    { id: 'workflows', label: 'Workflow Runner' },
    { id: 'apps', label: 'Apps & Screen', count: ANDROID_APPS.length },
    { id: 'notifications', label: 'Notifications', count: unreadNotifs.length },
    { id: 'settings', label: 'Phone Settings' },
  ];

  const toggleTiles: {
    key: keyof Pick<
      AndroidPhoneSettings,
      | 'wifi'
      | 'bluetooth'
      | 'doNotDisturb'
      | 'airplaneMode'
      | 'flashlight'
      | 'locationGps'
      | 'batterySaver'
      | 'autoRotate'
      | 'hotspot'
    >;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { key: 'wifi', label: 'Wi-Fi', icon: <Wifi className="w-4 h-4" /> },
    { key: 'bluetooth', label: 'Bluetooth', icon: <Bluetooth className="w-4 h-4" /> },
    { key: 'doNotDisturb', label: 'Do Not Disturb', icon: <Moon className="w-4 h-4" /> },
    { key: 'airplaneMode', label: 'Airplane Mode', icon: <Plane className="w-4 h-4" /> },
    { key: 'flashlight', label: 'Flashlight', icon: <Flashlight className="w-4 h-4" /> },
    { key: 'locationGps', label: 'Location GPS', icon: <MapPin className="w-4 h-4" /> },
    { key: 'batterySaver', label: 'Battery Saver', icon: <Battery className="w-4 h-4" /> },
    { key: 'autoRotate', label: 'Auto-Rotate', icon: <RotateCw className="w-4 h-4" /> },
    { key: 'hotspot', label: 'Mobile Hotspot', icon: <Radio className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      {/* Cockpit Header & Sub-Tabs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Android Control Agent
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>Foreground: {screen.app ? screen.app.name : 'Home Screen'}</span>
            <span aria-hidden="true">·</span>
            <span>{unreadNotifs.length} unread notifications</span>
            <span aria-hidden="true">·</span>
            <span>Battery {device.batteryPct}%</span>
            <span aria-hidden="true">·</span>
            <span>
              Screen Approval: {device.requireScreenApproval ? 'Required' : 'Auto'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
          {subTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                subTab === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main 12-Column Split: Left 8 Cols Controls + Right 4 Cols Live Android Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* SUB-TAB 1: WORKFLOW RUNNER */}
          {subTab === 'workflows' && (
            <>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
                {/* Guardrail Toggles + Pause/Cancel Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevice((prev) => ({
                          ...prev,
                          requireScreenApproval: !prev.requireScreenApproval,
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        device.requireScreenApproval
                          ? 'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Approve Screen Taps: {device.requireScreenApproval ? 'On' : 'Off'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevice((prev) => ({
                          ...prev,
                          requireSettingsApproval: !prev.requireSettingsApproval,
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        device.requireSettingsApproval
                          ? 'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      Approve Settings: {device.requireSettingsApproval ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {workflowState === 'running' && (
                      <button
                        type="button"
                        onClick={() => {
                          pausedRef.current = true;
                          setWorkflowState('paused');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </button>
                    )}
                    {workflowState === 'paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          pausedRef.current = false;
                          setWorkflowState('running');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    {(workflowState === 'running' ||
                      workflowState === 'paused' ||
                      workflowState === 'awaiting_approval') && (
                      <button
                        type="button"
                        onClick={() => {
                          cancelledRef.current = true;
                          pausedRef.current = false;
                          resolveApproval('cancel');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Abort
                      </button>
                    )}
                  </div>
                </div>

                {/* Multi-Step Android Workflow Goal Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAndroidWorkflow(goalInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    placeholder='Command Android Agent (e.g. "Read unread notifications, enable DND, and lower brightness to 25%")'
                    className="flex-1 h-12 px-4 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-slate-50/50 dark:bg-[#070B16] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/70"
                  />
                  <button
                    type="submit"
                    disabled={workflowState !== 'idle' || !goalInput.trim()}
                    className="h-12 px-5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {workflowState === 'planning' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    {workflowState === 'planning' ? 'Planning' : 'Run Workflow'}
                  </button>
                </form>

                {/* Approved Screen Interaction Checkpoint */}
                {awaitingStep && (
                  <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/30 space-y-3">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                          Screen Interaction Approval Required — {getAndroidToolLabel(awaitingStep.tool)}
                        </h3>
                        <p className="text-xs text-amber-900 dark:text-amber-300">
                          {awaitingStep.reasoning || `Target: ${awaitingStep.target}`}
                        </p>
                        {Object.keys(awaitingStep.args).length > 0 && (
                          <div className="mt-1.5 p-2.5 rounded-lg bg-white/80 dark:bg-[#070B16]/80 border border-amber-200 dark:border-amber-800/60 font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
                            {JSON.stringify(awaitingStep.args)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => resolveApproval('cancel')}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap"
                      >
                        Abort Workflow
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveApproval('skip')}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        Skip Step
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveApproval('approve')}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve Interaction
                      </button>
                    </div>
                  </div>
                )}

                {workflowError && (
                  <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
                    {workflowError}
                  </div>
                )}

                {/* Live Step Trace */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium truncate">
                      Workflow Trace {activeWorkflowTitle ? `— ${activeWorkflowTitle}` : ''}
                    </span>
                    <span className="font-mono-tabular shrink-0">
                      {steps.filter((s) => s.status === 'done').length}/{steps.length} steps
                    </span>
                  </div>

                  {steps.length === 0 ? (
                    <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        Ready for multi-step Android execution
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        Type an Android workflow above or launch a preset below. Screen taps, typing, and replies pause for your approval while live transitions appear in the device viewport on the right.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      {steps.map((s, idx) => {
                        const isOpen = expandedStepId === s.id;
                        return (
                          <div key={s.id} className="bg-white dark:bg-[#070B16]/70">
                            <button
                              type="button"
                              onClick={() => setExpandedStepId(isOpen ? null : s.id)}
                              className="w-full text-left px-4 py-3 flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-900/50 transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                {s.status === 'done' ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                ) : s.status === 'running' ? (
                                  <Loader2 className="w-4 h-4 text-sky-600 dark:text-sky-400 animate-spin shrink-0 mt-0.5" />
                                ) : s.status === 'awaiting_approval' ? (
                                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                ) : s.status === 'failed' ? (
                                  <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                                ) : s.status === 'skipped' ? (
                                  <SkipForward className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                                ) : (
                                  <Circle className="w-4 h-4 text-slate-300 dark:text-slate-700 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                    <span className="font-mono-tabular text-xs text-sky-600 dark:text-sky-400 mr-2">
                                      {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    {getAndroidToolLabel(s.tool)}
                                    {s.target && (
                                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                                        {' '}
                                        · {s.target}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {s.reasoning}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-slate-400 font-mono-tabular shrink-0">
                                {s.durationMs !== undefined && <span>{s.durationMs} ms</span>}
                                <span className="capitalize">{s.status.replace('_', ' ')}</span>
                                {s.output &&
                                  (isOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  ))}
                              </div>
                            </button>
                            {isOpen && s.output && (
                              <div className="px-11 pb-3.5">
                                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                  {s.output}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {logs.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Android Action Log
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800 font-mono-tabular text-xs text-slate-600 dark:text-slate-400 space-y-1 max-h-32 overflow-y-auto">
                      {logs.map((l, i) => (
                        <div key={i}>{l}</div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Multi-Step Android Workflow Presets */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Multi-Step Android Workflows
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    End-to-end automation spanning apps, notifications, screen controls, and phone settings
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ANDROID_WORKFLOW_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={workflowState !== 'idle'}
                      onClick={() => void runAndroidWorkflow(tpl.goal)}
                      className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] hover:border-sky-500/60 transition-colors disabled:opacity-40 group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {tpl.label}
                        </span>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-sky-500 shrink-0" />
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {tpl.summary}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* SUB-TAB 2: APPS & SCREEN INSPECTOR */}
          {subTab === 'apps' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Installed Android Apps ({ANDROID_APPS.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Open any app directly and inspect its interactive accessibility elements
                    </p>
                  </div>
                  {device.currentAppId && (
                    <button
                      type="button"
                      onClick={() => void handleManualAction('press_home', {}, 'Home Screen')}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Home className="w-3.5 h-3.5" />
                      Return Home
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {ANDROID_APPS.map((app) => {
                    const isActive = device.currentAppId === app.id;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => void handleManualAction('open_app', { app: app.id }, app.name)}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          isActive
                            ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] hover:border-sky-500/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {app.name}
                          </span>
                          <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
                            {isActive ? 'Open' : app.category}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {app.packageName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accessibility UI Node Tree */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Active Screen Accessibility Nodes — {screen.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tap any visible control or edit input fields directly on the foreground Android screen
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {screen.nodes.map((node) => {
                    const fieldKey = `${device.currentAppId ?? 'home'}:${device.currentScreenId}:${node.id}`;
                    const currentVal = device.fieldValues[fieldKey] ?? node.value ?? '';
                    return (
                      <div
                        key={node.id}
                        className="p-3.5 bg-white dark:bg-[#070B16]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {node.label}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-400">
                            role: {node.role} · risk: {node.risk ?? 'low'}
                            {node.nextScreen ? ` · navigates to ${node.nextScreen}` : ''}
                          </div>
                        </div>

                        {node.role === 'input' ? (
                          <div className="flex items-center gap-2 sm:w-64">
                            <input
                              type="text"
                              value={currentVal}
                              onChange={(e) => {
                                const val = e.target.value;
                                onUpdateDevice((prev) => ({
                                  ...prev,
                                  fieldValues: { ...prev.fieldValues, [fieldKey]: val },
                                  lastActionNote: `Edited "${node.label}"`,
                                }));
                              }}
                              placeholder={`Type ${node.label}...`}
                              className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void handleManualAction(
                                'tap_element',
                                { targetText: node.label },
                                node.label,
                              )
                            }
                            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            Tap
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Optional Device Bridge Pairing */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Execution Bridge Mode
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Runs interactively in the browser console by default, or bridges to Native Android WebView / localhost ADB Companion
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800 w-fit">
                  {(
                    [
                      { id: 'virtual-console', label: 'Interactive Console' },
                      { id: 'webview-bridge', label: 'Native WebView' },
                      { id: 'companion-http', label: 'Localhost ADB Bridge' },
                    ] as { id: AndroidBridgeMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateDevice((prev) => ({ ...prev, bridgeMode: opt.id }))
                      }
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        device.bridgeMode === opt.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {device.bridgeMode === 'companion-http' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={device.companionBridgeUrl}
                      onChange={(e) =>
                        onUpdateDevice((prev) => ({
                          ...prev,
                          companionBridgeUrl: e.target.value,
                        }))
                      }
                      placeholder="http://127.0.0.1:8765"
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070B16] text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={isProbingBridge}
                      onClick={() => void handleProbeBridge()}
                      className="h-9 px-3.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                    >
                      {isProbingBridge && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Test Bridge
                    </button>
                  </div>
                )}

                {bridgeProbeStatus && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">{bridgeProbeStatus}</p>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 3: NOTIFICATIONS READER */}
          {subTab === 'notifications' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Android Notification Reader
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Read alerts aloud, dismiss items, send approved inline replies, or test incoming notifications
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={unreadNotifs.length === 0}
                    onClick={() => {
                      const speech = unreadNotifs
                        .map((n) => `From ${n.sender} on ${n.appName}: ${n.body}`)
                        .join('. ');
                      speakText(
                        `You have ${unreadNotifs.length} unread Android notifications, sir. ${speech}`,
                        settings.voiceProfile,
                      );
                      onUpdateDevice((prev) => ({
                        ...prev,
                        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
                        lastActionNote: `Read ${unreadNotifs.length} unread notification(s) aloud`,
                      }));
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Read Unread ({unreadNotifs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSimNotif((v) => !v)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Simulate Alert
                  </button>
                  <button
                    type="button"
                    disabled={device.notifications.length === 0}
                    onClick={() =>
                      onUpdateDevice((prev) => ({
                        ...prev,
                        notifications: [],
                        lastActionNote: 'Cleared Android notification shade',
                      }))
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 disabled:opacity-40 whitespace-nowrap"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              {showSimNotif && (
                <form
                  onSubmit={handleAddSimulatedNotification}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070B16] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={simAppId}
                      onChange={(e) => setSimAppId(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-800 dark:text-slate-200"
                    >
                      {ANDROID_APPS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={simSender}
                      onChange={(e) => setSimSender(e.target.value)}
                      placeholder="Sender or title (e.g. Alex Rivera)"
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={simBody}
                      onChange={(e) => setSimBody(e.target.value)}
                      placeholder="Notification message body..."
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="h-9 px-4 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
                    >
                      Push Alert
                    </button>
                  </div>
                </form>
              )}

              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800 w-fit">
                {(
                  [
                    { id: 'all', label: `All (${device.notifications.length})` },
                    { id: 'unread', label: `Unread (${unreadNotifs.length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setNotifFilter(f.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      notifFilter === f.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredNotifs.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                  <Bell className="w-5 h-5 text-slate-400 mx-auto" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    No notifications in this view
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All caught up, or push a test alert above to verify notification workflows.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredNotifs.map((n) => (
                    <div
                      key={n.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                            <span className="font-medium text-sky-600 dark:text-sky-400">
                              {n.appName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{n.timestamp}</span>
                            <span aria-hidden="true">·</span>
                            <span>{n.read ? 'Read' : 'Unread'}</span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {n.body}
                          </p>
                          {n.repliedText && (
                            <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                              Replied: "{n.repliedText}"
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateDevice((prev) => ({
                                  ...prev,
                                  notifications: prev.notifications.map((item) =>
                                    item.id === n.id ? { ...item, read: true } : item,
                                  ),
                                }))
                              }
                              className="px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Mark Read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDevice((prev) => ({
                                ...prev,
                                notifications: prev.notifications.filter((item) => item.id !== n.id),
                                lastActionNote: `Dismissed ${n.appName} alert`,
                              }))
                            }
                            aria-label={`Dismiss notification from ${n.sender}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {n.canReply && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const text = (replyDrafts[n.id] ?? '').trim();
                            if (!text) return;
                            onUpdateDevice((prev) => ({
                              ...prev,
                              notifications: prev.notifications.map((item) =>
                                item.id === n.id
                                  ? { ...item, read: true, repliedText: text }
                                  : item,
                              ),
                              lastActionNote: `Replied to ${n.sender} via ${n.appName}`,
                            }));
                            setReplyDrafts((prev) => ({ ...prev, [n.id]: '' }));
                          }}
                          className="flex items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={replyDrafts[n.id] ?? ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [n.id]: e.target.value }))
                            }
                            placeholder={`Quick reply to ${n.sender}...`}
                            className="flex-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            disabled={!(replyDrafts[n.id] ?? '').trim()}
                            className="h-8 px-3 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
                          >
                            <Send className="w-3 h-3" />
                            Reply
                          </button>
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 4: PHONE SETTINGS */}
          {subTab === 'settings' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-6">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Supported Android Phone Settings
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage radio toggles, display brightness, audio levels, and screen timeout directly or via multi-step workflows
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {toggleTiles.map((tile) => {
                  const isOn = device.phoneSettings[tile.key];
                  return (
                    <button
                      key={tile.key}
                      type="button"
                      onClick={() => updatePhoneSetting(tile.key, !isOn)}
                      className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                        isOn
                          ? 'border-sky-500/70 bg-sky-50/70 dark:bg-sky-950/30 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={isOn ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}>
                          {tile.icon}
                        </span>
                        <span className="text-xs font-medium truncate">{tile.label}</span>
                      </div>
                      <span
                        className={`text-[11px] font-mono-tabular font-semibold shrink-0 ${
                          isOn ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                        }`}
                      >
                        {isOn ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Precision Sliders */}
              <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                {(
                  [
                    {
                      key: 'brightnessPct' as const,
                      label: 'Screen Brightness',
                      icon: <Sun className="w-4 h-4 text-amber-500" />,
                    },
                    {
                      key: 'mediaVolumePct' as const,
                      label: 'Media Volume',
                      icon: <Volume2 className="w-4 h-4 text-sky-500" />,
                    },
                    {
                      key: 'ringVolumePct' as const,
                      label: 'Ring & Notification Volume',
                      icon:
                        device.phoneSettings.ringVolumePct === 0 ? (
                          <VolumeX className="w-4 h-4 text-slate-400" />
                        ) : (
                          <Bell className="w-4 h-4 text-sky-500" />
                        ),
                    },
                  ] as const
                ).map((sl) => (
                  <div key={sl.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                        {sl.icon}
                        {sl.label}
                      </span>
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                        {device.phoneSettings[sl.key]}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={device.phoneSettings[sl.key]}
                      onChange={(e) => updatePhoneSetting(sl.key, Number(e.target.value))}
                      className="w-full accent-sky-600"
                    />
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Screen Timeout
                  </span>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
                    {([15, 30, 60, 120, 300] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => updatePhoneSetting('screenTimeoutSec', sec)}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono-tabular transition-colors whitespace-nowrap ${
                          device.phoneSettings.screenTimeoutSec === sec
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sec < 60 ? `${sec}s` : `${sec / 60}m`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: LIVE INTERACTIVE ANDROID DEVICE VIEWPORT */}
        <div className="lg:col-span-4 space-y-3">
          <div className="rounded-[28px] border-2 border-slate-300 dark:border-slate-700 bg-slate-950 p-3 shadow-sm">
            {/* Inner Phone Screen with live brightness overlay */}
            <div className="relative rounded-[20px] overflow-hidden bg-slate-900 text-slate-100 border border-slate-800 flex flex-col min-h-[520px]">
              {/* Brightness simulation layer (never blocks interaction) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-200 z-20"
                style={{
                  opacity: Math.max(0, Math.min(0.65, (100 - device.phoneSettings.brightnessPct) / 145)),
                }}
              />

              {/* Android Status Bar */}
              <div className="px-4 py-2.5 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between text-[11px] font-mono-tabular text-slate-300">
                <span>{clockLabel}</span>
                <div className="flex items-center gap-2">
                  {device.phoneSettings.airplaneMode && <Plane className="w-3 h-3 text-amber-400" />}
                  {device.phoneSettings.wifi && <Wifi className="w-3 h-3 text-sky-400" />}
                  {device.phoneSettings.bluetooth && <Bluetooth className="w-3 h-3 text-sky-400" />}
                  {device.phoneSettings.doNotDisturb && <Moon className="w-3 h-3 text-amber-400" />}
                  {device.phoneSettings.locationGps && <MapPin className="w-3 h-3 text-emerald-400" />}
                  {device.phoneSettings.flashlight && <Flashlight className="w-3 h-3 text-amber-300" />}
                  <span>{device.batteryPct}%</span>
                </div>
              </div>

              {/* Phone Screen Content */}
              <div className="flex-1 p-4 flex flex-col justify-between gap-4 overflow-y-auto">
                {device.recentsOpen ? (
                  <div className="space-y-3">
                    <div className="text-xs font-medium text-slate-400">Recent Apps</div>
                    <div className="space-y-2">
                      {ANDROID_APPS.slice(0, 5).map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => void handleManualAction('open_app', { app: app.id }, app.name)}
                          className="w-full text-left p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 flex items-center justify-between"
                        >
                          <span className="text-xs font-medium text-slate-100">{app.name}</span>
                          <span className="text-[10px] font-mono-tabular text-slate-400">
                            {app.category}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : !device.currentAppId ? (
                  <div className="space-y-4">
                    <div className="space-y-0.5">
                      <div className="text-lg font-semibold font-mono-tabular text-slate-100">
                        {clockLabel}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {unreadNotifs.length} unread notification{unreadNotifs.length === 1 ? '' : 's'} ·{' '}
                        {device.phoneSettings.doNotDisturb ? 'Do Not Disturb On' : 'Normal Sound'}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {ANDROID_APPS.map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => void handleManualAction('open_app', { app: app.id }, app.name)}
                          className="p-2.5 rounded-xl bg-slate-800/70 hover:bg-sky-600/20 border border-slate-700/70 hover:border-sky-500/60 text-center transition-colors"
                        >
                          <div className="text-[11px] font-medium text-slate-100 truncate">
                            {app.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="border-b border-slate-800 pb-2.5">
                      <div className="text-sm font-semibold text-slate-100">{screen.title}</div>
                      <div className="text-[11px] text-slate-400">{screen.subtitle}</div>
                    </div>

                    <div className="space-y-2">
                      {screen.nodes.map((node) => {
                        const fieldKey = `${device.currentAppId}:${device.currentScreenId}:${node.id}`;
                        const val = device.fieldValues[fieldKey] ?? node.value;
                        const isTargeted =
                          Boolean(highlightedTargetText) &&
                          (node.label.toLowerCase().includes(highlightedTargetText) ||
                            highlightedTargetText.includes(node.label.toLowerCase()));

                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() =>
                              void handleManualAction('tap_element', { targetText: node.label }, node.label)
                            }
                            className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
                              isTargeted
                                ? 'border-amber-400 bg-amber-500/15 ring-2 ring-amber-400/50'
                                : 'border-slate-800 bg-slate-800/60 hover:border-sky-500/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-slate-100 truncate">
                                {node.label}
                              </span>
                              <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                                {isTargeted ? 'Target' : node.role}
                              </span>
                            </div>
                            {val && (
                              <div className="mt-1 text-[11px] font-mono-tabular text-sky-300 truncate">
                                {val}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="text-[11px] font-mono-tabular text-slate-400 border-t border-slate-800/80 pt-2.5">
                  {device.lastActionNote}
                </div>
              </div>

              {/* Android System Navigation Bar (Back / Home / Recents) */}
              <div className="px-6 py-2.5 bg-slate-950 border-t border-slate-800/80 flex items-center justify-around">
                <button
                  type="button"
                  onClick={() => void handleManualAction('press_back', {}, 'Back')}
                  aria-label="Android Back"
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleManualAction('press_home', {}, 'Home')}
                  aria-label="Android Home"
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <Home className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleManualAction('open_recents', {}, 'Recents')}
                  aria-label="Android Recents"
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  <Layers className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
