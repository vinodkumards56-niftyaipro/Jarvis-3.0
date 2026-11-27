import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  ExternalLink,
  FileDown,
  Loader2,
  Pause,
  Play,
  Plus,
  Radar,
  RotateCcw,
  Shield,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ActiveRunningTask,
  AgentAutonomyLevel,
  AgentMissionReport,
  AgentPermissions,
  AutonomousRoutine,
  GroundedSource,
  JarvisSettings,
  LearnedSkill,
  PersonalAgentStep,
  ProactiveSuggestion,
  TaskHistoryEntry,
} from '../types/jarvis';
import {
  MISSION_TEMPLATES,
  buildWorkspaceSnapshot,
  executePersonalAgentStep,
  getToolLabel,
  normalizeToolName,
  shouldRequireApproval,
  type PersonalWorkspaceActions,
  type PersonalWorkspaceState,
} from '../lib/autonomousAgent';
import {
  routePersonalAgentPlan,
  routePersonalAgentSynthesize,
  routeProactiveScan,
} from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

type AgentSubTab = 'runner' | 'routines' | 'proactive' | 'guardrails';

interface AutonomousAgentPanelProps {
  workspaceState: PersonalWorkspaceState;
  workspaceActions: PersonalWorkspaceActions;
  systemPrompt: string;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  skills: LearnedSkill[];
  onSaveSkill: (skill: LearnedSkill) => void;
  onDeleteSkill: (id: string) => void;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  routines: AutonomousRoutine[];
  onToggleRoutine: (id: string) => void;
  onAddRoutine: (routine: Omit<AutonomousRoutine, 'id' | 'lastRunAt' | 'runCount'>) => void;
  onDeleteRoutine: (id: string) => void;
  onMarkRoutineRan: (id: string) => void;
  proactiveSuggestions: ProactiveSuggestion[];
  onSetProactiveSuggestions: (items: ProactiveSuggestion[]) => void;
  onDismissSuggestion: (id: string) => void;
  lastMissionReport: AgentMissionReport | null;
  onSetLastMissionReport: (report: AgentMissionReport | null) => void;
  queuedGoal: { goal: string; routineId?: string; nonce: number } | null;
  onConsumeQueuedGoal: () => void;
  globalCancelNonce?: number;
  onRunningTaskChange?: (task: ActiveRunningTask | null) => void;
}

export const AutonomousAgentPanel: React.FC<AutonomousAgentPanelProps> = ({
  workspaceState,
  workspaceActions,
  systemPrompt,
  onUpdateSettings,
  skills,
  onSaveSkill,
  onDeleteSkill,
  onAddHistory,
  routines,
  onToggleRoutine,
  onAddRoutine,
  onDeleteRoutine,
  onMarkRoutineRan,
  proactiveSuggestions,
  onSetProactiveSuggestions,
  onDismissSuggestion,
  lastMissionReport,
  onSetLastMissionReport,
  queuedGoal,
  onConsumeQueuedGoal,
  globalCancelNonce = 0,
  onRunningTaskChange,
}) => {
  const { settings } = workspaceState;
  const [subTab, setSubTab] = useState<AgentSubTab>('runner');
  const [goalInput, setGoalInput] = useState('');
  const [agentState, setAgentState] = useState<
    'idle' | 'planning' | 'running' | 'paused' | 'awaiting_approval' | 'synthesizing'
  >('idle');
  const [activeGoal, setActiveGoal] = useState('');
  const [steps, setSteps] = useState<PersonalAgentStep[]>([]);
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [savedReportNotice, setSavedReportNotice] = useState(false);

  // Proactive scan state
  const [isScanningProactive, setIsScanningProactive] = useState(false);
  const [proactiveError, setProactiveError] = useState<string | null>(null);

  // New routine form state
  const [showRoutineForm, setShowRoutineForm] = useState(false);
  const [newRoutineName, setNewRoutineName] = useState('');
  const [newRoutineDesc, setNewRoutineDesc] = useState('');
  const [newRoutineGoal, setNewRoutineGoal] = useState('');
  const [newRoutineSchedule, setNewRoutineSchedule] = useState<'daily' | 'interval' | 'manual'>('daily');
  const [newRoutineTime, setNewRoutineTime] = useState('09:00');
  const [newRoutineHours, setNewRoutineHours] = useState(4);

  // Refs for live async mission control
  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);
  const approvalResolverRef = useRef<((decision: 'approve' | 'skip' | 'cancel') => void) | null>(
    null,
  );
  const workspaceStateRef = useRef(workspaceState);
  workspaceStateRef.current = workspaceState;
  const workspaceActionsRef = useRef(workspaceActions);
  workspaceActionsRef.current = workspaceActions;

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
      if (agentState !== 'idle') {
        cancelledRef.current = true;
        pausedRef.current = false;
        resolveApproval('cancel');
      }
    }
  }, [globalCancelNonce, agentState]);

  useEffect(() => {
    if (!onRunningTaskChange) return;
    if (agentState === 'idle') {
      onRunningTaskChange(null);
    } else {
      onRunningTaskChange({
        id: 'task-autonomous-agent',
        agent: 'Autonomous Agent',
        title: activeGoal || 'Running autonomous workflow',
        startedAt: new Date().toISOString(),
        status: agentState === 'awaiting_approval' ? 'awaiting_approval' : 'running',
      });
    }
    return () => onRunningTaskChange(null);
  }, [agentState, activeGoal, onRunningTaskChange]);

  const executeMission = async (
    rawGoal: string,
    opts?: { routineId?: string; replaySteps?: PersonalAgentStep[] },
  ) => {
    const goal = rawGoal.trim();
    if (!goal || agentState !== 'idle') return;

    setSubTab('runner');
    setGoalInput('');
    setActiveGoal(goal);
    setAgentError(null);
    setSavedReportNotice(false);
    pausedRef.current = false;
    cancelledRef.current = false;

    const startedAt = new Date().toISOString();
    const logs: string[] = [`[${new Date().toLocaleTimeString()}] Mission initiated: "${goal}"`];
    setAgentLogs([...logs]);

    let plannedSteps: PersonalAgentStep[] = [];
    let plannerSpokenSummary = `Mission "${goal}" completed, sir.`;

    try {
      if (opts?.replaySteps && opts.replaySteps.length > 0) {
        plannedSteps = opts.replaySteps.map((s, idx) => ({
          ...s,
          id: `step-${Date.now()}-${idx}`,
          status: 'pending',
          output: undefined,
          sources: undefined,
          durationMs: undefined,
          requiresApproval: shouldRequireApproval(s, workspaceStateRef.current.settings),
        }));
        logs.push(`Loaded ${plannedSteps.length} memorized workflow steps.`);
        setAgentLogs([...logs]);
      } else {
        setAgentState('planning');
        setSteps([]);
        const snapshot = buildWorkspaceSnapshot(workspaceStateRef.current);
        logs.push('Analyzing live workspace snapshot and generating tool execution plan...');
        setAgentLogs([...logs]);

        const plan = await routePersonalAgentPlan({
          settings: workspaceStateRef.current.settings,
          goal,
          workspaceSnapshot: snapshot,
          systemInstruction: systemPrompt.slice(0, 2200),
        });

        const rawSteps = Array.isArray(plan.steps) ? plan.steps : [];
        if (rawSteps.length === 0) {
          throw new Error('The planner returned no executable steps for this goal.');
        }

        plannedSteps = rawSteps.slice(0, 8).map((s, idx) => {
          const tool = normalizeToolName(s.tool);
          const rawRisk = String(s.riskLevel ?? 'low').toLowerCase();
          const riskLevel: 'low' | 'medium' | 'high' =
            rawRisk === 'high' || rawRisk === 'medium' ? rawRisk : 'low';
          const candidate = {
            tool,
            riskLevel,
            requiresApproval: Boolean(s.requiresApproval),
          };
          return {
            id: `step-${Date.now()}-${idx}`,
            tool,
            action: getToolLabel(tool),
            target: String(s.target ?? ''),
            args: s.args && typeof s.args === 'object' ? s.args : {},
            reasoning: String(s.reasoning ?? ''),
            riskLevel,
            requiresApproval: shouldRequireApproval(candidate, workspaceStateRef.current.settings),
            status: 'pending',
          };
        });
        if (plan.spokenSummary) {
          plannerSpokenSummary = plan.spokenSummary;
        }
        logs.push(`Plan ready: ${plannedSteps.length} executable step(s).`);
        setAgentLogs([...logs]);
      }

      setSteps([...plannedSteps]);
      setAgentState('running');

      const working = plannedSteps.map((s) => ({ ...s }));
      const priorOutputs: string[] = [];
      const mutations: string[] = [];
      const collectedSources: GroundedSource[] = [];
      const seenUris = new Set<string>();
      let completedCount = 0;

      for (let i = 0; i < working.length; i++) {
        while (pausedRef.current && !cancelledRef.current) {
          await new Promise((r) => setTimeout(r, 200));
        }

        if (cancelledRef.current) {
          logs.push('Mission cancelled by operator.');
          setAgentLogs([...logs]);
          setAgentState('idle');
          onAddHistory({
            id: `hist-${Date.now()}`,
            goal,
            status: 'cancelled',
            steps: completedCount,
            startedAt,
            finishedAt: new Date().toISOString(),
            logs,
          });
          return;
        }

        // Human-in-the-loop per-step approval gate
        if (working[i].requiresApproval) {
          working[i] = { ...working[i], status: 'awaiting_approval' };
          setSteps([...working]);
          setAgentState('awaiting_approval');
          logs.push(
            `Step ${i + 1} (${working[i].action}) paused for operator approval (${working[i].riskLevel} risk).`,
          );
          setAgentLogs([...logs]);

          const decision = await waitForApproval();
          if (decision === 'cancel') {
            cancelledRef.current = true;
            working[i] = { ...working[i], status: 'skipped', output: 'Cancelled by operator.' };
            setSteps([...working]);
            logs.push('Mission cancelled at approval checkpoint.');
            setAgentLogs([...logs]);
            setAgentState('idle');
            onAddHistory({
              id: `hist-${Date.now()}`,
              goal,
              status: 'cancelled',
              steps: completedCount,
              startedAt,
              finishedAt: new Date().toISOString(),
              logs,
            });
            return;
          }
          if (decision === 'skip') {
            working[i] = { ...working[i], status: 'skipped', output: 'Skipped by operator.' };
            setSteps([...working]);
            setAgentState('running');
            logs.push(`Step ${i + 1} (${working[i].action}) skipped by operator.`);
            setAgentLogs([...logs]);
            continue;
          }
          setAgentState('running');
          logs.push(`Step ${i + 1} (${working[i].action}) approved.`);
          setAgentLogs([...logs]);
        }

        const t0 = performance.now();
        working[i] = { ...working[i], status: 'running' };
        setSteps([...working]);
        logs.push(
          `Step ${i + 1}: Executing ${working[i].action}${working[i].target ? ` (${working[i].target})` : ''}...`,
        );
        setAgentLogs([...logs]);

        try {
          const result = await executePersonalAgentStep(
            working[i],
            workspaceStateRef.current,
            workspaceActionsRef.current,
            priorOutputs,
          );
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          working[i] = {
            ...working[i],
            status: 'done',
            output: result.output,
            sources: result.sources,
            durationMs,
          };
          completedCount++;
          priorOutputs.push(`[${working[i].action}]\n${result.output}`);
          if (result.mutation) mutations.push(result.mutation);
          if (result.sources) {
            for (const src of result.sources) {
              if (!seenUris.has(src.uri)) {
                seenUris.add(src.uri);
                collectedSources.push(src);
              }
            }
          }
          setSteps([...working]);
          setExpandedStepId(working[i].id);
          logs.push(`Step ${i + 1} finished in ${durationMs} ms.`);
          setAgentLogs([...logs]);
        } catch (stepErr) {
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const errMsg = stepErr instanceof Error ? stepErr.message : 'Tool execution error.';
          working[i] = {
            ...working[i],
            status: 'failed',
            output: errMsg,
            durationMs,
          };
          setSteps([...working]);
          setExpandedStepId(working[i].id);
          logs.push(`Step ${i + 1} failed (${durationMs} ms): ${errMsg}`);
          setAgentLogs([...logs]);
        }
      }

      // Synthesize executive mission debrief
      setAgentState('synthesizing');
      logs.push('Synthesizing executive mission report...');
      setAgentLogs([...logs]);

      let summaryMarkdown = '';
      let spokenSummary = plannerSpokenSummary;
      try {
        const synth = await routePersonalAgentSynthesize({
          settings: workspaceStateRef.current.settings,
          goal,
          stepResults: working.map((s) => ({
            tool: s.tool,
            status: s.status,
            output: s.output ?? '',
          })),
          mutations,
        });
        summaryMarkdown = synth.summaryMarkdown || priorOutputs.join('\n\n');
        spokenSummary = synth.spokenSummary || plannerSpokenSummary;
      } catch {
        summaryMarkdown =
          priorOutputs.length > 0
            ? priorOutputs.map((p) => `- ${p}`).join('\n')
            : `Completed ${completedCount} of ${working.length} steps for "${goal}".`;
      }

      const report: AgentMissionReport = {
        id: `report-${Date.now()}`,
        goal,
        summaryMarkdown,
        spokenSummary,
        mutations,
        sources: collectedSources,
        stepsCompleted: completedCount,
        totalSteps: working.length,
        completedAt: new Date().toISOString(),
      };
      onSetLastMissionReport(report);

      if (opts?.routineId) {
        onMarkRoutineRan(opts.routineId);
      }

      if (workspaceStateRef.current.settings.skillsEnabled && !opts?.replaySteps && working.length > 0) {
        onSaveSkill({
          id: `skill-${Date.now()}`,
          goal,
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
        goal,
        status: completedCount > 0 ? 'success' : 'failed',
        steps: completedCount,
        startedAt,
        finishedAt: new Date().toISOString(),
        logs,
      });

      logs.push(`Mission complete (${completedCount}/${working.length} steps succeeded).`);
      setAgentLogs([...logs]);
      setAgentState('idle');

      if (workspaceStateRef.current.settings.voiceFeedback && spokenSummary) {
        speakText(spokenSummary, workspaceStateRef.current.settings.voiceProfile);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to plan or run mission.';
      setAgentError(msg);
      logs.push(`Error: ${msg}`);
      setAgentLogs([...logs]);
      setAgentState('idle');
    }
  };

  // Auto-run queued missions from HUD voice commands or background scheduler
  useEffect(() => {
    if (!queuedGoal || agentState !== 'idle') return;
    const { goal, routineId } = queuedGoal;
    onConsumeQueuedGoal();
    void executeMission(goal, { routineId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedGoal, agentState]);

  const handleRunProactiveScan = async () => {
    setIsScanningProactive(true);
    setProactiveError(null);
    try {
      const snapshot = buildWorkspaceSnapshot(workspaceState);
      const res = await routeProactiveScan({
        settings,
        workspaceSnapshot: snapshot,
      });
      const now = new Date().toISOString();
      const mapped: ProactiveSuggestion[] = res.suggestions.slice(0, 4).map((s, i) => ({
        id: `ai-pro-${Date.now()}-${i}`,
        title: String(s.title || 'Recommended Autonomous Mission'),
        reason: String(s.reason || ''),
        goal: String(s.goal || s.title || ''),
        priority: s.priority === 'high' || s.priority === 'low' ? s.priority : 'medium',
        category:
          s.category === 'inbox' ||
          s.category === 'tasks' ||
          s.category === 'schedule' ||
          s.category === 'environment' ||
          s.category === 'research'
            ? s.category
            : 'tasks',
        createdAt: now,
      }));
      if (mapped.length > 0) {
        onSetProactiveSuggestions(mapped);
      }
    } catch (err) {
      setProactiveError(err instanceof Error ? err.message : 'Proactive scan failed.');
    } finally {
      setIsScanningProactive(false);
    }
  };

  const handleReplaySkill = (skill: LearnedSkill) => {
    const replaySteps: PersonalAgentStep[] = skill.steps.map((s, idx) => {
      const tool = normalizeToolName(s.action);
      return {
        id: `replay-${idx}`,
        tool,
        action: tool === 'android_ui_step' ? s.action : getToolLabel(tool),
        target: s.target,
        args: tool === 'android_ui_step' ? { action: s.action, target: s.target } : { query: s.target, title: s.target, topic: s.target },
        reasoning: s.reasoning,
        riskLevel: tool === 'draft_reply' ? 'high' : 'low',
        requiresApproval: tool === 'draft_reply',
        status: 'pending',
      };
    });
    void executeMission(skill.goal, { replaySteps });
  };

  const handleCreateRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutineName.trim() || !newRoutineGoal.trim()) return;
    onAddRoutine({
      name: newRoutineName.trim(),
      description: newRoutineDesc.trim() || newRoutineGoal.trim(),
      goal: newRoutineGoal.trim(),
      scheduleType: newRoutineSchedule,
      scheduleTime: newRoutineSchedule === 'daily' ? newRoutineTime : undefined,
      intervalHours: newRoutineSchedule === 'interval' ? newRoutineHours : undefined,
      enabled: true,
    });
    setNewRoutineName('');
    setNewRoutineDesc('');
    setNewRoutineGoal('');
    setShowRoutineForm(false);
  };

  const updatePermission = (key: keyof AgentPermissions, value: boolean) => {
    onUpdateSettings({
      agentPermissions: {
        ...settings.agentPermissions,
        [key]: value,
      },
    });
  };

  const awaitingStep = steps.find((s) => s.status === 'awaiting_approval') ?? null;

  const autonomyOptions: { id: AgentAutonomyLevel; label: string; hint: string }[] = [
    { id: 'supervised', label: 'Supervised', hint: 'Pause before workspace writes' },
    { id: 'balanced', label: 'Balanced', hint: 'Auto-run safe tasks, confirm risky' },
    { id: 'autopilot', label: 'Autopilot', hint: 'End-to-end autonomous execution' },
  ];

  const tabs: { id: AgentSubTab; label: string; count?: number }[] = [
    { id: 'runner', label: 'Mission Runner' },
    { id: 'routines', label: 'Autopilot Routines', count: routines.filter((r) => r.enabled).length },
    { id: 'proactive', label: 'Proactive Watch', count: proactiveSuggestions.length },
    { id: 'guardrails', label: 'Guardrails & Skills', count: skills.length },
  ];

  return (
    <div className="space-y-6">
      {/* Cockpit Header & Sub-Navigation */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Autonomous Personal Agent
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>15 live tools connected</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">Policy: {settings.agentAutonomyLevel}</span>
            <span aria-hidden="true">·</span>
            <span>{routines.filter((r) => r.enabled).length} active routines</span>
            <span aria-hidden="true">·</span>
            <span>{proactiveSuggestions.length} proactive alerts</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
          {tabs.map((tab) => (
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

      {/* TAB 1: MISSION RUNNER */}
      {subTab === 'runner' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Command Deck, Approval Gate, Live Step Trace, Executive Debrief */}
          <div className="lg:col-span-8 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
              {/* Autonomy Policy & Live Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800">
                  {autonomyOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      onClick={() => onUpdateSettings({ agentAutonomyLevel: opt.id })}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        settings.agentAutonomyLevel === opt.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {agentState === 'running' && (
                    <button
                      type="button"
                      onClick={() => {
                        pausedRef.current = true;
                        setAgentState('paused');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  {agentState === 'paused' && (
                    <button
                      type="button"
                      onClick={() => {
                        pausedRef.current = false;
                        setAgentState('running');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>
                  )}
                  {(agentState === 'running' ||
                    agentState === 'paused' ||
                    agentState === 'awaiting_approval') && (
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
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Goal Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executeMission(goalInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  placeholder='Delegate a personal mission (e.g. "Triage my inbox, create urgent tasks, and check my commute")'
                  className="flex-1 h-12 px-4 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-slate-50/50 dark:bg-[#070B16] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/70"
                />
                <button
                  type="submit"
                  disabled={agentState !== 'idle' || !goalInput.trim()}
                  className="h-12 px-5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                >
                  {agentState === 'planning' || agentState === 'synthesizing' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  {agentState === 'planning'
                    ? 'Planning'
                    : agentState === 'synthesizing'
                      ? 'Synthesizing'
                      : 'Execute'}
                </button>
              </form>

              {/* Per-Step Human-in-the-Loop Approval Gate */}
              {awaitingStep && (
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/30 space-y-3">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                        Approval Checkpoint — {awaitingStep.action}
                      </h3>
                      <p className="text-xs text-amber-900 dark:text-amber-300">
                        {awaitingStep.reasoning || `Target: ${awaitingStep.target}`}
                      </p>
                      {Object.keys(awaitingStep.args).length > 0 && (
                        <div className="mt-2 p-2.5 rounded-lg bg-white/70 dark:bg-[#070B16]/70 border border-amber-200 dark:border-amber-800/60 font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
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
                      Cancel Mission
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
                      Approve & Run
                    </button>
                  </div>
                </div>
              )}

              {agentError && (
                <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
                  {agentError}
                </div>
              )}

              {/* Live Tool Execution Trace */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium">
                    Live Execution Trace {activeGoal ? `— ${activeGoal}` : ''}
                  </span>
                  <span className="font-mono-tabular">
                    {steps.filter((s) => s.status === 'done').length}/{steps.length} steps
                  </span>
                </div>

                {steps.length === 0 ? (
                  <div className="p-7 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      Ready to execute real personal workflows
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Enter any multi-step goal above or choose a template on the right. Jarvis plans and executes real tools across your inbox, tasks, reminders, documents, smart home, weather, commute, and web search.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {steps.map((s, idx) => {
                      const isExpanded = expandedStepId === s.id;
                      const hasDetails = Boolean(s.output) || (s.sources && s.sources.length > 0);
                      return (
                        <div key={s.id} className="bg-white dark:bg-[#070B16]/70">
                          <button
                            type="button"
                            onClick={() => setExpandedStepId(isExpanded ? null : s.id)}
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
                                  <span>{s.action}</span>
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
                              <span className="capitalize">
                                {s.status.replace('_', ' ')}
                              </span>
                              {hasDetails &&
                                (isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                ))}
                            </div>
                          </button>

                          {isExpanded && hasDetails && (
                            <div className="px-11 pb-3.5 space-y-2">
                              {s.output && (
                                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                  {s.output}
                                </div>
                              )}
                              {s.sources && s.sources.length > 0 && (
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                  <span className="text-slate-400">Sources:</span>
                                  {s.sources.map((src) => (
                                    <a
                                      key={src.uri}
                                      href={src.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                                    >
                                      <span className="truncate max-w-[200px]">{src.title}</span>
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Session Activity Log */}
              {agentLogs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Execution Log
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#070B16] border border-slate-200 dark:border-slate-800 font-mono-tabular text-xs text-slate-600 dark:text-slate-400 space-y-1 max-h-36 overflow-y-auto">
                    {agentLogs.map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Synthesized Executive Mission Report */}
            {lastMissionReport && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Executive Mission Report
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{lastMissionReport.goal}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {lastMissionReport.stepsCompleted}/{lastMissionReport.totalSteps} steps
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(lastMissionReport.completedAt).toLocaleTimeString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        speakText(lastMissionReport.spokenSummary, settings.voiceProfile)
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Speak
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const fileName = `mission_report_${new Date().toISOString().slice(0, 10)}.md`;
                        workspaceActions.saveFile(
                          'Documents',
                          fileName,
                          `# ${lastMissionReport.goal}\n\n${lastMissionReport.summaryMarkdown}`,
                        );
                        setSavedReportNotice(true);
                        window.setTimeout(() => setSavedReportNotice(false), 2500);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {savedReportNotice ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Saved to Documents
                        </>
                      ) : (
                        <>
                          <FileDown className="w-3.5 h-3.5" />
                          Save Report
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {lastMissionReport.mutations.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#070B16] border border-slate-200/80 dark:border-slate-800 rounded-xl p-3.5 space-y-1">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Workspace Updates Applied ({lastMissionReport.mutations.length})
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">
                      {lastMissionReport.mutations.join(' · ')}
                    </div>
                  </div>
                )}

                <div className="prose prose-sm dark:prose-invert max-w-none leading-relaxed">
                  <ReactMarkdown>{lastMissionReport.summaryMarkdown}</ReactMarkdown>
                </div>

                {lastMissionReport.sources.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Verified Web Sources:
                    </span>
                    {lastMissionReport.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        <span className="truncate max-w-[220px]">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right 4 cols: One-Click Personal Missions & Connected Capabilities */}
          <div className="lg:col-span-4 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Personal Mission Templates
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Launch multi-tool autonomous workflows in one click
                </p>
              </div>
              <div className="space-y-2.5">
                {MISSION_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={agentState !== 'idle'}
                    onClick={() => void executeMission(tpl.goal)}
                    className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] hover:border-sky-500/60 transition-colors disabled:opacity-40 group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {tpl.label}
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-sky-500 shrink-0 transition-colors" />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {tpl.summary}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Workspace Context
                </h3>
                <span className="text-xs text-slate-400 font-mono-tabular">Synced</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Open To-Dos</span>
                  <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                    {workspaceState.todos.filter((t) => !t.completed).length}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Inbox Messages</span>
                  <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                    {workspaceState.inbox.length}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Reminders</span>
                  <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                    {workspaceState.reminders.length}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Smart Devices Active</span>
                  <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                    {workspaceState.devices.filter((d) => d.isOn).length}/{workspaceState.devices.length}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">Location</span>
                  <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100 truncate">
                    {settings.deviceLocation?.city || settings.commuteHomeAddress}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AUTOPILOT ROUTINES */}
      {subTab === 'routines' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Scheduled Autopilot Routines
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recurring autonomous workflows checked automatically while Jarvis is open, or triggered on demand
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRoutineForm((v) => !v)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {showRoutineForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showRoutineForm ? 'Close' : 'New Routine'}
            </button>
          </div>

          {showRoutineForm && (
            <form
              onSubmit={handleCreateRoutine}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070B16] space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newRoutineName}
                  onChange={(e) => setNewRoutineName(e.target.value)}
                  placeholder="Routine name (e.g. Afternoon Market & Inbox Check)"
                  required
                  className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-sm text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={newRoutineDesc}
                  onChange={(e) => setNewRoutineDesc(e.target.value)}
                  placeholder="Short description"
                  className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                value={newRoutineGoal}
                onChange={(e) => setNewRoutineGoal(e.target.value)}
                rows={2}
                required
                placeholder="Autonomous instruction (e.g. Fetch crypto prices, triage new inbox emails, and save a summary note)"
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-sm text-slate-900 dark:text-slate-100"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={newRoutineSchedule}
                    onChange={(e) =>
                      setNewRoutineSchedule(e.target.value as 'daily' | 'interval' | 'manual')
                    }
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs text-slate-800 dark:text-slate-200"
                  >
                    <option value="daily">Daily at specific time</option>
                    <option value="interval">Repeating interval</option>
                    <option value="manual">Manual trigger only</option>
                  </select>

                  {newRoutineSchedule === 'daily' && (
                    <input
                      type="time"
                      value={newRoutineTime}
                      onChange={(e) => setNewRoutineTime(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-xs font-mono-tabular text-slate-800 dark:text-slate-200"
                    />
                  )}

                  {newRoutineSchedule === 'interval' && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      Every
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={newRoutineHours}
                        onChange={(e) => setNewRoutineHours(Math.max(1, Number(e.target.value)))}
                        className="w-16 h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] font-mono-tabular text-center"
                      />
                      hour(s)
                    </label>
                  )}
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
                >
                  Save Routine
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {routines.map((routine) => {
              const scheduleText =
                routine.scheduleType === 'daily'
                  ? `Daily at ${routine.scheduleTime || '08:00'}`
                  : routine.scheduleType === 'interval'
                    ? `Every ${routine.intervalHours || 4}h`
                    : 'Manual trigger';

              return (
                <div
                  key={routine.id}
                  className="p-4 bg-white dark:bg-[#070B16]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {routine.name}
                      </span>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {scheduleText}
                      </span>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {routine.enabled ? 'Scheduled' : 'Paused'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {routine.description}
                    </p>
                    <div className="text-[11px] font-mono-tabular text-slate-400">
                      Runs: {routine.runCount}
                      {routine.lastRunAt
                        ? ` · Last run ${new Date(routine.lastRunAt).toLocaleString()}`
                        : ' · Never run yet'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRoutine(routine.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                        routine.enabled
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {routine.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      disabled={agentState !== 'idle'}
                      onClick={() => void executeMission(routine.goal, { routineId: routine.id })}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Run Now
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRoutine(routine.id)}
                      aria-label={`Delete ${routine.name}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: PROACTIVE WATCH */}
      {subTab === 'proactive' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Proactive Agent Watchtower
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspects your live inbox, open tasks, schedule, and time of day to recommend autonomous actions
              </p>
            </div>
            <button
              type="button"
              disabled={isScanningProactive}
              onClick={() => void handleRunProactiveScan()}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {isScanningProactive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radar className="w-3.5 h-3.5" />
              )}
              {isScanningProactive ? 'Scanning Workspace...' : 'AI Workspace Scan'}
            </button>
          </div>

          {proactiveError && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              {proactiveError}
            </div>
          )}

          {proactiveSuggestions.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                All caught up
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Run an AI Workspace Scan to analyze your latest inbox messages, tasks, and commute conditions.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {proactiveSuggestions.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span
                        className={
                          item.priority === 'high'
                            ? 'text-rose-600 dark:text-rose-400 font-medium capitalize'
                            : item.priority === 'medium'
                              ? 'text-amber-600 dark:text-amber-400 font-medium capitalize'
                              : 'capitalize'
                        }
                      >
                        {item.priority} priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.category}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.reason}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onDismissSuggestion(item.id)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      disabled={agentState !== 'idle'}
                      onClick={() => {
                        onDismissSuggestion(item.id);
                        void executeMission(item.goal);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Execute Mission
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: GUARDRAILS & SKILLS */}
      {subTab === 'guardrails' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 6 cols: Autonomous Permission Guardrails */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Autonomous Permission Guardrails
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choose which domains Jarvis can act on automatically versus pausing at an approval checkpoint.
            </p>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {(
                [
                  {
                    key: 'allowProductivity' as const,
                    title: 'Tasks & Calendar Reminders',
                    desc: 'Create to-dos, complete open tasks, and schedule reminders.',
                  },
                  {
                    key: 'allowSmartHome' as const,
                    title: 'Smart Home & Hardware Protocols',
                    desc: 'Switch Study/Work/Night protocols and adjust lights or switches.',
                  },
                  {
                    key: 'allowFilesAndMemory' as const,
                    title: 'Documents, Notes & Hermes Memory',
                    desc: 'Save Markdown briefings to Documents and store operator facts.',
                  },
                  {
                    key: 'allowExternalDrafts' as const,
                    title: 'External Message Drafts (High Impact)',
                    desc: 'Draft email or SMS replies without pausing for approval first.',
                  },
                ] as const
              ).map((perm) => {
                const enabled = settings.agentPermissions[perm.key];
                return (
                  <div
                    key={perm.key}
                    className="p-4 bg-white dark:bg-[#070B16]/60 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {perm.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {perm.desc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updatePermission(perm.key, !enabled)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        enabled
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {enabled ? 'Auto-Allow' : 'Ask First'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right 6 cols: Memorized Skills Library */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Memorized Workflows ({skills.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Completed autonomous missions are saved as replayable one-click skills
              </p>
            </div>

            {skills.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Run a mission in Mission Runner to record your first replayable workflow.
              </div>
            ) : (
              <div className="space-y-2.5">
                {skills.map((skill) => (
                  <div
                    key={skill.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#070B16] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {skill.goal}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                        {skill.steps.length} steps
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={agentState !== 'idle'}
                        onClick={() => handleReplaySkill(skill)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-600 hover:text-white inline-flex items-center gap-1 transition-colors disabled:opacity-40 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Replay
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSkill(skill.id)}
                        aria-label={`Delete skill ${skill.goal}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
