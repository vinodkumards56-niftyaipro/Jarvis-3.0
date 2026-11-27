import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  AgentStep,
  AppMode,
  ChatMessage,
  JarvisSettings,
  LearnedSkill,
  TaskHistoryEntry,
} from '../types/jarvis';
import { evaluateRiskLocal } from '../lib/jarvisStore';
import { routeAgentPlan } from '../lib/aiBrainRouter';
import { speakText } from '../lib/voiceEngine';

interface ChatAndAgentPanelProps {
  mode: Extract<AppMode, 'chat' | 'agent'>;
  messages: ChatMessage[];
  onClearMessages: () => void;
  onSendChat: (text: string) => Promise<void>;
  isStreaming: boolean;
  systemPrompt: string;
  settings: JarvisSettings;
  skills: LearnedSkill[];
  onSaveSkill: (skill: LearnedSkill) => void;
  onAddHistory: (entry: TaskHistoryEntry) => void;
}

export const ChatAndAgentPanel: React.FC<ChatAndAgentPanelProps> = ({
  mode,
  messages,
  onClearMessages,
  onSendChat,
  isStreaming,
  systemPrompt,
  settings,
  skills,
  onSaveSkill,
  onAddHistory,
}) => {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  // Agent Executor state
  const [agentGoal, setAgentGoal] = useState('');
  const [agentState, setAgentState] = useState<'idle' | 'planning' | 'running' | 'paused'>('idle');
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [pendingRiskPlan, setPendingRiskPlan] = useState<{
    goal: string;
    reason: string;
    steps: AgentStep[];
    spokenSummary: string;
  } | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);

  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);

  const handleCopyMessage = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const runStepsSequence = async (
    goal: string,
    initialSteps: AgentStep[],
    spokenSummary: string,
    isReplay = false,
  ) => {
    const startedAt = new Date().toISOString();
    const runLogs: string[] = [`Started goal: "${goal}"`];
    setAgentLogs([...runLogs]);
    setSteps(initialSteps);
    setAgentState('running');
    pausedRef.current = false;
    cancelledRef.current = false;

    let completedCount = 0;
    const working = initialSteps.map((s) => ({ ...s }));

    for (let i = 0; i < working.length; i++) {
      while (pausedRef.current && !cancelledRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
      if (cancelledRef.current) {
        runLogs.push('Task cancelled by operator.');
        setAgentLogs([...runLogs]);
        setAgentState('idle');
        onAddHistory({
          id: `hist-${Date.now()}`,
          goal,
          status: 'cancelled',
          steps: completedCount,
          startedAt,
          finishedAt: new Date().toISOString(),
          logs: runLogs,
        });
        return;
      }

      working[i] = { ...working[i], status: 'running' };
      setSteps([...working]);
      runLogs.push(`Step ${i + 1}: ${working[i].action} ${working[i].target ? `(${working[i].target})` : ''} — ${working[i].reasoning}`);
      setAgentLogs([...runLogs]);

      await new Promise((r) => setTimeout(r, 700));

      working[i] = { ...working[i], status: 'done' };
      completedCount++;
      setSteps([...working]);
    }

    runLogs.push(`Completed in ${completedCount} step(s).`);
    setAgentLogs([...runLogs]);
    setAgentState('idle');

    if (settings.skillsEnabled && !isReplay && working.length > 0) {
      onSaveSkill({
        id: `skill-${Date.now()}`,
        goal,
        createdAt: new Date().toISOString(),
        steps: working.map((s) => ({
          action: s.action,
          target: s.target,
          reasoning: s.reasoning,
        })),
      });
    }

    onAddHistory({
      id: `hist-${Date.now()}`,
      goal,
      status: 'success',
      steps: completedCount,
      startedAt,
      finishedAt: new Date().toISOString(),
      logs: runLogs,
    });

    if (settings.voiceFeedback && spokenSummary) {
      speakText(spokenSummary, settings.voiceProfile);
    }
  };

  const handlePlanAndExecute = async (goalOverride?: string) => {
    const goal = (goalOverride ?? agentGoal).trim();
    if (!goal || agentState !== 'idle') return;
    if (!goalOverride) setAgentGoal('');
    setAgentError(null);
    setPendingRiskPlan(null);

    // Skill replay check
    const matchedSkill = settings.skillsEnabled
      ? skills.find((s) => s.goal.toLowerCase() === goal.toLowerCase())
      : undefined;

    if (matchedSkill) {
      const replaySteps: AgentStep[] = matchedSkill.steps.map((s) => ({
        ...s,
        status: 'pending',
      }));
      const localRisk = evaluateRiskLocal(goal);
      if (settings.confirmRiskyActions && localRisk.risky) {
        setPendingRiskPlan({
          goal,
          reason: localRisk.reason,
          steps: replaySteps,
          spokenSummary: `Replayed skill "${goal}" successfully, sir.`,
        });
        return;
      }
      await runStepsSequence(goal, replaySteps, `Replayed skill "${goal}" successfully, sir.`, true);
      return;
    }

    setAgentState('planning');
    setSteps([]);
    setAgentLogs([`Planning autonomous steps for: "${goal}"`]);

    try {
      const data = await routeAgentPlan({
        settings,
        goal,
        context: systemPrompt.slice(0, 1800),
      });

      const plannedSteps: AgentStep[] = Array.isArray(data.steps)
        ? data.steps.map((s: any) => ({
            action: String(s.action ?? 'wait'),
            target: String(s.target ?? ''),
            reasoning: String(s.reasoning ?? ''),
            status: 'pending',
          }))
        : [];

      const localRisk = evaluateRiskLocal(goal);
      const needsConfirm =
        settings.confirmRiskyActions &&
        (Boolean(data.requiresConfirmation) || data.riskLevel === 'high' || localRisk.risky);

      if (needsConfirm) {
        setAgentState('idle');
        setSteps(plannedSteps);
        setPendingRiskPlan({
          goal,
          reason: data.riskReason || localRisk.reason,
          steps: plannedSteps,
          spokenSummary: data.spokenSummary || `Completed "${goal}", sir.`,
        });
        return;
      }

      await runStepsSequence(
        goal,
        plannedSteps,
        data.spokenSummary || `Completed "${goal}", sir.`,
      );
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Unable to plan task.');
      setAgentState('idle');
    }
  };

  if (mode === 'chat') {
    const chatStarters = [
      'Draft a concise project status update for my team',
      'Explain how on-device Gemma 4 quantization works',
      'Remember that I prefer brief bulleted executive summaries',
      'Help me structure a focused 2-hour deep work sprint',
    ];

    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] flex flex-col h-[calc(100vh-11.5rem)] min-h-[540px] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Conversational Chat
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Real-time streaming responses with Hermes personality and long-term memory
            </p>
          </div>
          <button
            type="button"
            onClick={onClearMessages}
            disabled={isStreaming || messages.length === 0}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Transcript
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Start a conversation with Jarvis
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Ask technical questions, brainstorm, draft messages, or say "Remember that..." to store preferences in Hermes memory.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {chatStarters.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendChat(prompt)}
                    className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#070B16] hover:border-sky-500/60 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-sky-600 text-white'
                        : msg.role === 'error'
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                          : 'bg-slate-50 dark:bg-[#070B16] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800/90'
                    }`}
                  >
                    <div className="prose prose-sm dark:prose-invert max-w-none">
                      <ReactMarkdown>{msg.text || (isStreaming ? 'Thinking...' : '')}</ReactMarkdown>
                    </div>
                    <div
                      className={`mt-2 flex items-center justify-between gap-3 text-[11px] font-mono-tabular ${
                        msg.role === 'user' ? 'text-sky-100' : 'text-slate-400'
                      }`}
                    >
                      <span>{msg.timestamp}</span>
                      {msg.role === 'assistant' && msg.text && (
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.text)}
                          className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                          aria-label="Copy response"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={transcriptEndRef} />
            </>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = input.trim();
            if (!q || isStreaming) return;
            setInput('');
            void onSendChat(q);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800/80 flex items-center gap-2 bg-slate-50/50 dark:bg-[#070B16]/70"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask anything or teach Jarvis a preference..."
            className="flex-1 h-12 px-4 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#0B1120] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/70"
          />
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            className="h-12 px-5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
          >
            {isStreaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send
          </button>
        </form>
      </div>
    );
  }

  // Agent Mode
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Autonomous Multi-Step Agent
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Plans structured UI steps, enforces risky-action confirmation, and saves replayable skills
            </p>
          </div>
          <div className="flex items-center gap-2">
            {agentState === 'running' && (
              <button
                type="button"
                onClick={() => {
                  pausedRef.current = true;
                  setAgentState('paused');
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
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
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Resume
              </button>
            )}
            {(agentState === 'running' || agentState === 'paused') && (
              <button
                type="button"
                onClick={() => {
                  cancelledRef.current = true;
                  pausedRef.current = false;
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Cancel
              </button>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handlePlanAndExecute();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={agentGoal}
            onChange={(e) => setAgentGoal(e.target.value)}
            placeholder='Describe a multi-step goal (e.g. "Open YouTube and search for lofi focus beats")'
            className="flex-1 h-11 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            disabled={agentState !== 'idle' || !agentGoal.trim()}
            className="h-11 px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {agentState === 'planning' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            Run Task
          </button>
        </form>

        {/* Risk Confirmation Banner */}
        {pendingRiskPlan && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Confirmation Required Before Execution
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Goal: "{pendingRiskPlan.goal}" — {pendingRiskPlan.reason}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setPendingRiskPlan(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => {
                  const plan = pendingRiskPlan;
                  setPendingRiskPlan(null);
                  void runStepsSequence(plan.goal, plan.steps, plan.spokenSummary);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white"
              >
                Approve & Execute
              </button>
            </div>
          </div>
        )}

        {agentError && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {agentError}
          </div>
        )}

        {/* Step Trace */}
        <div className="space-y-2.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Execution Steps ({steps.length})
          </div>
          {steps.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
              Enter a goal above or replay a memorized skill on the right to see the step-by-step agent execution trace.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {steps.map((s, idx) => (
                <div
                  key={`${s.action}-${idx}`}
                  className="px-4 py-3 flex items-start justify-between gap-4 bg-white dark:bg-slate-900"
                >
                  <div className="flex items-start gap-3">
                    {s.status === 'done' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : s.status === 'running' ? (
                      <Loader2 className="w-4 h-4 text-sky-600 dark:text-sky-400 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-300 dark:text-slate-700 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        <span className="font-mono-tabular text-xs text-sky-600 dark:text-sky-400 mr-2">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {s.action}
                        {s.target ? ` · ${s.target}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {s.reasoning}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 capitalize shrink-0">
                    {s.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {agentLogs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Session Log
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono-tabular text-xs text-slate-600 dark:text-slate-400 space-y-1 max-h-40 overflow-y-auto">
              {agentLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right: Memorized Skills & Quick Replay */}
      <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Memorized Skills ({skills.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Replay learned automation macros in one click
          </p>
        </div>
        <div className="space-y-2.5">
          {skills.map((skill) => (
            <div
              key={skill.id}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {skill.goal}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {skill.steps.length} steps
                </div>
              </div>
              <button
                type="button"
                disabled={agentState !== 'idle'}
                onClick={() => void handlePlanAndExecute(skill.goal)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-600 hover:text-white inline-flex items-center gap-1 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Replay
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
