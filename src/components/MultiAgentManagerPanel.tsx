import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Eye,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mail,
  Play,
  ShieldAlert,
  Smartphone,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ActiveRunningTask,
  AndroidDeviceState,
  CalendarReminder,
  ChatMessage,
  CommConversation,
  ConversationMemoryEntry,
  JarvisSettings,
  KnowledgeNote,
  MemoryFact,
  MemoryPreference,
  MultiAgentAssignment,
  MultiAgentMissionRun,
  PendingCommDraft,
  PlanningAgentOutput,
  ProjectMemoryContext,
  ResearchReport,
  SpecialistAgentId,
  TaskHistoryEntry,
  TodoItem,
  VisionCaptureRecord,
} from '../types/jarvis';
import {
  routeAndroidAgentPlan,
  routeCommsAnalyze,
  routeCommsDraftReply,
  routeMemoryRetrieve,
  routeMultiAgentOrchestratePlan,
  routeMultiAgentSynthesize,
  routePlanningAgentSpecialist,
  routeResearchInvestigate,
  routeVisionAnalyze,
} from '../lib/aiBrainRouter';
import { buildAndroidDeviceSnapshot } from '../lib/androidControlEngine';
import { serializeMemoryCorpusForRetrieval } from '../lib/memoryAgentStore';
import {
  ALL_SPECIALIST_IDS,
  MULTI_AGENT_PRESETS,
  SPECIALIST_ROSTER,
  buildMultiAgentMissionMarkdown,
  buildOrchestratorWorkspaceSummary,
  getSpecialistDescriptor,
} from '../lib/multiAgentOrchestrator';
import {
  createThumbnailDataUrl,
  prepareImageFromFile,
  renderAndroidPhoneSnapshot,
  type PreparedVisionImage,
} from '../lib/visionCanvasRenderer';
import { speakText } from '../lib/voiceEngine';

export interface QueuedMultiAgentAction {
  kind: 'open' | 'orchestrate';
  goal?: string;
  agents?: SpecialistAgentId[];
  nonce: number;
}

type ManagerSubTab = 'board' | 'deliverables' | 'roster' | 'history';

interface MultiAgentManagerPanelProps {
  runs: MultiAgentMissionRun[];
  onUpdateRuns: (updater: (prev: MultiAgentMissionRun[]) => MultiAgentMissionRun[]) => void;
  // Shared live workspace inputs across all 6 specialist agents
  preferences: MemoryPreference[];
  projects: ProjectMemoryContext[];
  conversations: ConversationMemoryEntry[];
  liveChatMessages: ChatMessage[];
  todos: TodoItem[];
  reminders: CalendarReminder[];
  facts: MemoryFact[];
  notes: KnowledgeNote[];
  commConversations: CommConversation[];
  onUpdateCommConversations: (updater: (prev: CommConversation[]) => CommConversation[]) => void;
  pendingDrafts: PendingCommDraft[];
  onUpdatePendingDrafts: (updater: (prev: PendingCommDraft[]) => PendingCommDraft[]) => void;
  androidDevice: AndroidDeviceState;
  visionHistory: VisionCaptureRecord[];
  onUpdateVisionHistory: (updater: (prev: VisionCaptureRecord[]) => VisionCaptureRecord[]) => void;
  researchReports: ResearchReport[];
  onUpdateResearchReports: (updater: (prev: ResearchReport[]) => ResearchReport[]) => void;
  // Workspace mutation & specialist handoff callbacks
  onAddTodo: (title: string, priority: TodoItem['priority']) => void;
  onAddReminder: (title: string, when: string) => void;
  onActivateProtocol: (protocol: JarvisSettings['activeProtocol']) => void;
  onSaveToNotes: (title: string, content: string, tag: string) => void;
  onSaveToFiles: (folder: string, name: string, content: string) => void;
  onOpenSpecialist: (agent: SpecialistAgentId, payload?: { goal?: string }) => void;
  settings: JarvisSettings;
  systemPrompt: string;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  queuedAction: QueuedMultiAgentAction | null;
  onConsumeQueuedAction: () => void;
  globalCancelNonce?: number;
  onRunningTaskChange?: (task: ActiveRunningTask | null) => void;
}

const AGENT_ICONS: Record<SpecialistAgentId, React.ComponentType<{ className?: string }>> = {
  research: Globe,
  comms: Mail,
  android: Smartphone,
  memory: Brain,
  planning: ClipboardList,
  vision: Eye,
};

function slugifyFileName(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'jarvis-multi-agent-brief'}.md`;
}

export const MultiAgentManagerPanel: React.FC<MultiAgentManagerPanelProps> = ({
  runs,
  onUpdateRuns,
  preferences,
  projects,
  conversations,
  liveChatMessages,
  todos,
  reminders,
  facts,
  notes,
  commConversations,
  onUpdateCommConversations,
  pendingDrafts,
  onUpdatePendingDrafts,
  androidDevice,
  visionHistory,
  onUpdateVisionHistory,
  researchReports,
  onUpdateResearchReports,
  onAddTodo,
  onAddReminder,
  onActivateProtocol,
  onSaveToNotes,
  onSaveToFiles,
  onOpenSpecialist,
  settings,
  systemPrompt,
  onAddHistory,
  queuedAction,
  onConsumeQueuedAction,
  globalCancelNonce = 0,
  onRunningTaskChange,
}) => {
  const [subTab, setSubTab] = useState<ManagerSubTab>('board');
  const [goal, setGoal] = useState('');
  const [enabledAgents, setEnabledAgents] = useState<SpecialistAgentId[]>(ALL_SPECIALIST_IDS);
  const [attachedImage, setAttachedImage] = useState<PreparedVisionImage | null>(null);
  const [attachedImageName, setAttachedImageName] = useState('');

  const [activeRunId, setActiveRunId] = useState<string | null>(runs[0]?.id ?? null);
  const [isOrchestrating, setIsOrchestrating] = useState(false);
  const [orchestrationStage, setOrchestrationStage] = useState<string>('');
  const [orchestrationError, setOrchestrationError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);
  const lastGlobalCancelRef = useRef(globalCancelNonce);

  useEffect(() => {
    if (globalCancelNonce !== lastGlobalCancelRef.current) {
      lastGlobalCancelRef.current = globalCancelNonce;
      if (isOrchestrating) {
        cancelledRef.current = true;
        setOrchestrationError('Multi-Agent orchestration cancelled immediately by Security Agent.');
      }
    }
  }, [globalCancelNonce, isOrchestrating]);

  useEffect(() => {
    if (!onRunningTaskChange) return;
    if (!isOrchestrating) {
      onRunningTaskChange(null);
    } else {
      onRunningTaskChange({
        id: 'task-multi-agent',
        agent: 'Multi-Agent Manager',
        title: orchestrationStage || 'Coordinating specialist agents',
        startedAt: new Date().toISOString(),
        status: 'running',
      });
    }
    return () => onRunningTaskChange(null);
  }, [isOrchestrating, orchestrationStage, onRunningTaskChange]);

  const activeRun = useMemo(() => {
    if (runs.length === 0) return null;
    return runs.find((r) => r.id === activeRunId) ?? runs[0];
  }, [runs, activeRunId]);

  const toggleAgent = (id: SpecialistAgentId) => {
    setEnabledAgents((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((a) => a !== id) : prev;
      }
      return [...prev, id];
    });
  };

  const patchRun = useCallback(
    (runId: string, updater: (run: MultiAgentMissionRun) => MultiAgentMissionRun) => {
      onUpdateRuns((prev) => prev.map((r) => (r.id === runId ? updater(r) : r)));
    },
    [onUpdateRuns],
  );

  const patchAssignment = useCallback(
    (
      runId: string,
      taskId: string,
      updater: (task: MultiAgentAssignment) => MultiAgentAssignment,
    ) => {
      patchRun(runId, (run) => ({
        ...run,
        assignments: run.assignments.map((a) => (a.id === taskId ? updater(a) : a)),
      }));
    },
    [patchRun],
  );

  const executeSpecialistTask = useCallback(
    async (
      missionGoal: string,
      task: MultiAgentAssignment,
      upstreamText: string,
      workspaceSummary: string,
    ): Promise<Partial<MultiAgentAssignment>> => {
      const enrichedInstruction = upstreamText
        ? `${task.instruction}\n\nRelevant findings from upstream Jarvis specialist agents:\n${upstreamText.slice(0, 2400)}`
        : task.instruction;

      // 1. MEMORY AGENT
      if (task.agent === 'memory') {
        const corpusText = serializeMemoryCorpusForRetrieval({
          preferences,
          conversations,
          projects,
          todos,
          reminders,
          facts,
          notes,
          pendingDrafts,
          commsThreads: commConversations,
          liveChatMessages,
        });
        const res = await routeMemoryRetrieve({
          settings,
          query: task.instruction,
          corpusText,
          systemInstruction: systemPrompt,
        });
        return {
          status: 'completed',
          summary: res.answer,
          highlights: res.relevantItems
            .slice(0, 4)
            .map((item) => `[${item.sourceType}] ${item.title}: ${item.snippet}`),
        };
      }

      // 2. RESEARCH AGENT
      if (task.agent === 'research') {
        const modeLower = `${task.modeHint} ${task.instruction}`.toLowerCase();
        const reportFormat = modeLower.includes('fact') || modeLower.includes('conflict') || modeLower.includes('outdated')
          ? 'fact_check_audit'
          : modeLower.includes('compare')
            ? 'comparative_analysis'
            : modeLower.includes('technical')
              ? 'technical_deep_dive'
              : 'executive_brief';

        const report = await routeResearchInvestigate({
          settings,
          query: task.instruction,
          reportFormat,
          urls: [],
          documentText: upstreamText.slice(0, 4000),
          documentName: upstreamText ? 'Upstream Specialist Context' : '',
          systemInstruction: systemPrompt,
        });
        onUpdateResearchReports((prev) => [report, ...prev].slice(0, 25));

        const highlights: string[] = [
          ...report.keyFindings.slice(0, 3).map((f) => `[${f.confidence}] ${f.claim}`),
          ...report.conflictsAndOutdated
            .slice(0, 2)
            .map((c) => `[${c.kind.toUpperCase()}] ${c.topic}: ${c.detail}`),
        ];

        return {
          status: 'completed',
          summary: `${report.executiveSummary} (${report.sources.length} cited source${report.sources.length === 1 ? '' : 's'} saved to Research Agent.)`,
          highlights,
        };
      }

      // 3. COMMUNICATION AGENT
      if (task.agent === 'comms') {
        const analysis = await routeCommsAnalyze({
          settings,
          conversations: commConversations.map((c) => ({
            id: c.id,
            channel: c.channel,
            contactName: c.contactName,
            contactAddress: c.contactAddress,
            subject: c.subject,
            unread: c.unread,
            messages: c.messages.slice(-5).map((m) => ({
              senderName: m.senderName,
              text: m.text,
              timestamp: m.timestamp,
            })),
          })),
        });

        // Persist updated summaries & priority rankings back into Communication Agent state
        if (analysis.items.length > 0) {
          onUpdateCommConversations((prev) =>
            prev.map((conv) => {
              const found = analysis.items.find((i) => i.id === conv.id);
              if (!found) return conv;
              return {
                ...conv,
                importance: found.importance,
                importanceReason: found.importanceReason,
                aiSummary: found.summary,
              };
            }),
          );
        }

        const wantsDraft =
          task.requiresApproval ||
          /\b(draft|reply|respond|email|sms|text|message)\b/i.test(
            `${task.modeHint} ${task.title} ${task.instruction}`,
          );

        if (wantsDraft && commConversations.length > 0) {
          const priorityRank = (imp: string) =>
            imp === 'urgent' ? 0 : imp === 'action_required' ? 1 : imp === 'important' ? 2 : 3;
          const sorted = [...commConversations].sort((a, b) => {
            const aMatch = task.instruction.toLowerCase().includes(a.contactName.toLowerCase()) ? -1 : 0;
            const bMatch = task.instruction.toLowerCase().includes(b.contactName.toLowerCase()) ? -1 : 0;
            if (aMatch !== bMatch) return aMatch - bMatch;
            const aImp = analysis.items.find((i) => i.id === a.id)?.importance ?? a.importance;
            const bImp = analysis.items.find((i) => i.id === b.id)?.importance ?? b.importance;
            return priorityRank(aImp) - priorityRank(bImp);
          });
          const targetThread = sorted[0];

          const draftRes = await routeCommsDraftReply({
            settings,
            channel: targetThread.channel,
            contactName: targetThread.contactName,
            contactAddress: targetThread.contactAddress,
            subject: targetThread.subject,
            threadText: targetThread.messages
              .map((m) => `${m.senderName} (${m.timestamp}): ${m.text}`)
              .join('\n'),
            tone: 'executive',
            instruction: enrichedInstruction,
            systemInstruction: systemPrompt,
          });

          const newDraft: PendingCommDraft = {
            id: `draft-ma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            conversationId: targetThread.id,
            channel: targetThread.channel,
            recipientName: targetThread.contactName,
            recipientAddress: targetThread.contactAddress,
            subject: draftRes.subject || `Re: ${targetThread.subject}`,
            body: draftRes.primaryDraft,
            tone: 'executive',
            contextUsed: draftRes.contextUsed,
            status: 'awaiting_approval',
            createdAt: new Date().toISOString(),
          };
          onUpdatePendingDrafts((prev) => [newDraft, ...prev]);

          return {
            status: 'awaiting_approval',
            summary: `${analysis.overallDigest} Drafted ${targetThread.channel.toUpperCase()} reply to ${targetThread.contactName} — held in Communication Agent awaiting your explicit approval before sending.`,
            highlights: [
              ...analysis.items
                .slice(0, 3)
                .map((i) => `[${i.importance}] ${i.summary}`),
              `Draft queued for ${targetThread.contactName}: "${draftRes.primaryDraft.slice(0, 140)}..."`,
            ],
            approvalPayload: {
              actionLabel: `Review & Approve ${targetThread.channel.toUpperCase()} to ${targetThread.contactName}`,
              detail: `Subject: ${newDraft.subject}`,
            },
          };
        }

        return {
          status: 'completed',
          summary: analysis.overallDigest,
          highlights: analysis.items
            .slice(0, 4)
            .map((i) => `[${i.importance}] ${i.summary}`),
        };
      }

      // 4. ANDROID AGENT
      if (task.agent === 'android') {
        const deviceSnapshot = buildAndroidDeviceSnapshot(androidDevice);
        const plan = await routeAndroidAgentPlan({
          settings,
          goal: task.instruction,
          deviceSnapshot,
          requireScreenApproval: true,
        });
        const steps = Array.isArray(plan.steps) ? plan.steps : [];
        const needsUserSignOff =
          task.requiresApproval ||
          steps.some(
            (s) =>
              s.requiresApproval ||
              (s.tool !== 'read_notifications' && s.tool !== 'read_device_status'),
          );

        return {
          status: needsUserSignOff ? 'awaiting_approval' : 'completed',
          summary:
            plan.spokenSummary ||
            `Prepared ${steps.length}-step Android Control workflow "${plan.workflowTitle || task.title}" on ${androidDevice.deviceName}.`,
          highlights: steps
            .slice(0, 5)
            .map(
              (s, idx) =>
                `Step ${idx + 1}: ${s.tool || 'action'} → ${s.target || 'device'} (${s.riskLevel || 'low'} risk)`,
            ),
          approvalPayload: needsUserSignOff
            ? {
                actionLabel: 'Approve & Run in Android Agent',
                detail: `${steps.length} Android step(s) prepared for ${androidDevice.deviceName}`,
                targetGoal: task.instruction,
              }
            : undefined,
        };
      }

      // 5. VISION AGENT
      if (task.agent === 'vision') {
        let prepared: PreparedVisionImage;
        let visionMode: 'camera' | 'document_ocr' | 'objects_text' | 'screenshot' | 'phone_screen';
        let sourceKind: 'upload' | 'android_phone';
        let sourceLabel: string;
        let phoneContext = '';

        if (attachedImage) {
          prepared = attachedImage;
          visionMode = /ocr|document|text|receipt|invoice/i.test(task.instruction)
            ? 'document_ocr'
            : /screenshot|ui|screen/i.test(task.instruction)
              ? 'screenshot'
              : 'objects_text';
          sourceKind = 'upload';
          sourceLabel = attachedImageName || 'Attached Image';
        } else {
          const snap = renderAndroidPhoneSnapshot(androidDevice);
          prepared = snap.image;
          visionMode = 'phone_screen';
          sourceKind = 'android_phone';
          sourceLabel = `${androidDevice.deviceName} Live Screen`;
          phoneContext = snap.phoneContext;
        }

        const analysis = await routeVisionAnalyze({
          settings,
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          mode: visionMode,
          prompt: task.instruction,
          phoneContext,
          systemInstruction: systemPrompt,
        });

        const thumb = await createThumbnailDataUrl(prepared.dataUrl);
        const record: VisionCaptureRecord = {
          id: `vis-ma-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          mode: visionMode,
          source: sourceKind,
          sourceLabel,
          thumbnailDataUrl: thumb,
          createdAt: new Date().toISOString(),
          prompt: task.instruction,
          analysis,
        };
        onUpdateVisionHistory((prev) => [record, ...prev].slice(0, 18));

        const highlights: string[] = [
          ...analysis.keyFields.slice(0, 3).map((f) => `${f.label}: ${f.value}`),
          ...analysis.suggestedNextSteps.slice(0, 2),
        ];

        return {
          status: 'completed',
          summary: `${analysis.title} — ${analysis.overview}`,
          highlights,
        };
      }

      // 6. PLANNING AGENT
      const planOutput = await routePlanningAgentSpecialist({
        settings,
        goal: missionGoal,
        instruction: task.instruction,
        upstreamOutputs: upstreamText,
        workspaceSnapshot: workspaceSummary,
        systemInstruction: systemPrompt,
      });

      return {
        status: 'awaiting_approval',
        summary: `${planOutput.planTitle}: ${planOutput.summary}`,
        highlights: [
          ...planOutput.phases.map(
            (p) => `${p.phase} (${p.timeframe}): ${p.objectives.slice(0, 2).join('; ')}`,
          ),
          `Proposed ${planOutput.actionableTodos.length} task(s), ${planOutput.suggestedReminders.length} reminder(s), and "${planOutput.recommendedProtocol}" protocol.`,
        ],
        approvalPayload: {
          actionLabel: `Apply ${planOutput.actionableTodos.length} Tasks & ${planOutput.suggestedReminders.length} Reminders`,
          detail: `Recommended protocol: ${planOutput.recommendedProtocol}`,
          planningOutput: planOutput,
          applied: false,
        },
      };
    },
    [
      androidDevice,
      attachedImage,
      attachedImageName,
      commConversations,
      conversations,
      facts,
      liveChatMessages,
      notes,
      onUpdateCommConversations,
      onUpdatePendingDrafts,
      onUpdateResearchReports,
      onUpdateVisionHistory,
      pendingDrafts,
      preferences,
      projects,
      reminders,
      settings,
      systemPrompt,
      todos,
    ],
  );

  const runMultiAgentMission = useCallback(
    async (opts?: { overrideGoal?: string; overrideAgents?: SpecialistAgentId[] }) => {
      const effectiveGoal = (opts?.overrideGoal ?? goal).trim();
      const activeAgents =
        opts?.overrideAgents && opts.overrideAgents.length > 0
          ? opts.overrideAgents
          : enabledAgents;

      if (!effectiveGoal) {
        setOrchestrationError('Enter a multi-agent mission objective first.');
        return;
      }

      setIsOrchestrating(true);
      setOrchestrationError(null);
      setStatusNotice(null);
      setSubTab('board');
      setOrchestrationStage('Central Jarvis Orchestrator is decomposing your mission...');

      const startedAt = new Date().toISOString();
      const runId = `ma-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const workspaceSummary = buildOrchestratorWorkspaceSummary({
        preferences,
        projects,
        conversations,
        todos,
        reminders,
        commConversations,
        pendingDrafts,
        androidDevice,
        visionHistory,
        researchReports,
      });

      try {
        // Phase 1: Central Orchestrator Decomposition
        const plan = await routeMultiAgentOrchestratePlan({
          settings,
          goal: effectiveGoal,
          workspaceSummary,
          enabledAgents: activeAgents,
          hasAttachedImage: Boolean(attachedImage),
          systemInstruction: systemPrompt,
        });

        const initialAssignments: MultiAgentAssignment[] =
          plan.assignments.length > 0
            ? plan.assignments.map((a) => ({
                ...a,
                status: 'queued' as const,
              }))
            : [
                {
                  id: 'task-1',
                  agent: activeAgents[0] ?? 'planning',
                  title: 'Execute Mission',
                  instruction: effectiveGoal,
                  dependsOn: [],
                  modeHint: 'default',
                  requiresApproval: false,
                  status: 'queued' as const,
                },
              ];

        const initialRun: MultiAgentMissionRun = {
          id: runId,
          goal: effectiveGoal,
          missionTitle: plan.missionTitle,
          strategySummary: plan.strategySummary,
          enabledAgents: activeAgents,
          assignments: initialAssignments,
          synthesis: null,
          status: 'running',
          startedAt,
        };

        onUpdateRuns((prev) => [initialRun, ...prev].slice(0, 20));
        setActiveRunId(runId);

        // Phase 2: Dependency-Aware Parallel Wave Execution across Specialist Agents
        const workingState = new Map<string, MultiAgentAssignment>();
        initialAssignments.forEach((a) => workingState.set(a.id, { ...a }));

        cancelledRef.current = false;
        let waveNum = 0;
        const maxWaves = 6;
        while (waveNum < maxWaves) {
          if (cancelledRef.current) {
            patchRun(runId, (r) => ({
              ...r,
              status: 'failed',
              finishedAt: new Date().toISOString(),
            }));
            setIsOrchestrating(false);
            setOrchestrationStage('');
            return;
          }
          const allTasks = Array.from(workingState.values());
          const remaining = allTasks.filter((t) => t.status === 'queued');
          if (remaining.length === 0) break;

          // Tasks whose dependencies are all finished (completed, awaiting_approval, or failed)
          let ready = remaining.filter((t) =>
            t.dependsOn.every((depId) => {
              const dep = workingState.get(depId);
              return !dep || dep.status !== 'queued';
            }),
          );
          if (ready.length === 0) {
            // Break any accidental dependency cycle by launching remaining tasks
            ready = remaining;
          }

          waveNum += 1;
          setOrchestrationStage(
            `Wave ${waveNum}: Coordinating ${ready.map((t) => getSpecialistDescriptor(t.agent).shortName).join(', ')} in parallel...`,
          );

          // Mark wave tasks as running immediately in UI
          ready.forEach((task) => {
            const nowIso = new Date().toISOString();
            workingState.set(task.id, { ...task, status: 'running', startedAt: nowIso });
            patchAssignment(runId, task.id, (prev) => ({
              ...prev,
              status: 'running',
              startedAt: nowIso,
            }));
          });

          await Promise.allSettled(
            ready.map(async (task) => {
              const tStart = Date.now();
              const upstreamLines = task.dependsOn
                .map((depId) => workingState.get(depId))
                .filter((d): d is MultiAgentAssignment => Boolean(d && (d.summary || d.highlights?.length)))
                .map(
                  (d) =>
                    `[${getSpecialistDescriptor(d.agent).name} — ${d.title}]\n${d.summary || ''}\n${(d.highlights || []).join('\n')}`,
                )
                .join('\n\n');

              try {
                const outcome = await executeSpecialistTask(
                  effectiveGoal,
                  task,
                  upstreamLines,
                  workspaceSummary,
                );
                const finishedIso = new Date().toISOString();
                const durationMs = Date.now() - tStart;
                const updated: MultiAgentAssignment = {
                  ...workingState.get(task.id)!,
                  ...outcome,
                  finishedAt: finishedIso,
                  durationMs,
                };
                workingState.set(task.id, updated);
                patchAssignment(runId, task.id, () => updated);
              } catch (err: any) {
                const finishedIso = new Date().toISOString();
                const durationMs = Date.now() - tStart;
                const failedTask: MultiAgentAssignment = {
                  ...workingState.get(task.id)!,
                  status: 'failed',
                  error: err?.message || 'Specialist execution failed.',
                  finishedAt: finishedIso,
                  durationMs,
                };
                workingState.set(task.id, failedTask);
                patchAssignment(runId, task.id, () => failedTask);
              }
            }),
          );
        }

        // Phase 3: Central Jarvis Orchestrator Result Synthesis
        setOrchestrationStage('Central Jarvis Orchestrator is combining specialist results...');
        const finalAssignments = Array.from(workingState.values());
        const synthesis = await routeMultiAgentSynthesize({
          settings,
          goal: effectiveGoal,
          missionTitle: plan.missionTitle,
          strategySummary: plan.strategySummary,
          specialistResults: finalAssignments.map((a) => ({
            agent: a.agent,
            title: a.title,
            status: a.status,
            summary: a.summary,
            highlights: a.highlights,
            approvalNote: a.approvalPayload
              ? `${a.approvalPayload.actionLabel}: ${a.approvalPayload.detail}`
              : undefined,
            error: a.error,
          })),
          systemInstruction: systemPrompt,
        });

        const hasFailure = finalAssignments.some((a) => a.status === 'failed');
        const finishedAt = new Date().toISOString();
        patchRun(runId, (r) => ({
          ...r,
          assignments: finalAssignments,
          synthesis,
          status: hasFailure ? 'partial_error' : 'completed',
          finishedAt,
        }));

        onAddHistory({
          id: `hist-ma-${Date.now()}`,
          goal: `Multi-Agent Orchestrator: ${plan.missionTitle}`,
          status: hasFailure ? 'error' : 'success',
          steps: finalAssignments.length,
          startedAt,
          finishedAt,
          logs: finalAssignments.map(
            (a) =>
              `${getSpecialistDescriptor(a.agent).name} (${a.status}): ${a.summary || a.error || a.title}`,
          ),
        });

        if (settings.voiceFeedback && synthesis.spokenSummary) {
          speakText(synthesis.spokenSummary, settings.voiceProfile);
        }
      } catch (err: any) {
        setOrchestrationError(err?.message || 'Multi-Agent orchestration failed.');
        patchRun(runId, (r) => ({
          ...r,
          status: 'failed',
          finishedAt: new Date().toISOString(),
        }));
      } finally {
        setIsOrchestrating(false);
        setOrchestrationStage('');
      }
    },
    [
      androidDevice,
      attachedImage,
      commConversations,
      conversations,
      enabledAgents,
      executeSpecialistTask,
      goal,
      onAddHistory,
      onUpdateRuns,
      patchAssignment,
      patchRun,
      pendingDrafts,
      preferences,
      projects,
      reminders,
      researchReports,
      settings,
      systemPrompt,
      todos,
      visionHistory,
    ],
  );

  // Consume queued voice / HUD delegation actions
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();

    if (action.kind === 'orchestrate' && action.goal) {
      setGoal(action.goal);
      if (action.agents && action.agents.length > 0) {
        setEnabledAgents(action.agents);
      }
      void runMultiAgentMission({
        overrideGoal: action.goal,
        overrideAgents: action.agents,
      });
    }
  }, [queuedAction, onConsumeQueuedAction, runMultiAgentMission]);

  const handleImageAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const prepared = await prepareImageFromFile(file, 1280);
      setAttachedImage(prepared);
      setAttachedImageName(file.name);
      if (!enabledAgents.includes('vision')) {
        setEnabledAgents((prev) => [...prev, 'vision']);
      }
    } catch {
      setOrchestrationError('Could not load the attached image for the Vision Agent.');
    }
    e.target.value = '';
  };

  const handleApplyPlanningOutput = (runId: string, taskId: string, plan: PlanningAgentOutput) => {
    plan.actionableTodos.forEach((t) => onAddTodo(t.title, t.priority));
    plan.suggestedReminders.forEach((r) => onAddReminder(r.title, r.when));
    if (plan.recommendedProtocol) {
      onActivateProtocol(plan.recommendedProtocol);
    }
    patchAssignment(runId, taskId, (prev) => ({
      ...prev,
      status: 'completed',
      approvalPayload: prev.approvalPayload
        ? { ...prev.approvalPayload, applied: true }
        : undefined,
    }));
    setStatusNotice(
      `Applied Planning Agent output: added ${plan.actionableTodos.length} task(s), ${plan.suggestedReminders.length} reminder(s), and switched to ${plan.recommendedProtocol} protocol.`,
    );
  };

  const handleCopyBrief = async (run: MultiAgentMissionRun) => {
    try {
      await navigator.clipboard.writeText(buildMultiAgentMissionMarkdown(run));
      setCopiedId(run.id);
      window.setTimeout(() => setCopiedId((c) => (c === run.id ? null : c)), 2000);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  const handleDownloadBrief = (run: MultiAgentMissionRun) => {
    const md = buildMultiAgentMissionMarkdown(run);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = slugifyFileName(run.missionTitle);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveBriefToWorkspace = (run: MultiAgentMissionRun) => {
    const md = buildMultiAgentMissionMarkdown(run);
    onSaveToNotes(
      run.missionTitle,
      run.synthesis?.unifiedBriefing || run.strategySummary,
      'multi-agent',
    );
    onSaveToFiles('missions', slugifyFileName(run.missionTitle), md);
    setStatusNotice(`Saved "${run.missionTitle}" to Jarvis Notes and missions/ files.`);
  };

  const renderStatusText = (status: MultiAgentAssignment['status']) => {
    switch (status) {
      case 'running':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Running
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Completed
          </span>
        );
      case 'awaiting_approval':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
            <ShieldAlert className="w-3.5 h-3.5" />
            Awaiting Approval
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Clock className="w-3.5 h-3.5" />
            Queued
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Orchestrator Command Header */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Multi-Agent Manager
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Central Jarvis orchestrator that delegates complex objectives across Research,
              Communication, Android, Memory, Planning, and Vision specialists in parallel waves and
              combines their results.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>{enabledAgents.length}/6 specialists enabled</span>
            <span aria-hidden="true">·</span>
            <span>{runs.length} orchestrated runs</span>
          </div>
        </div>

        {/* Specialist Selector Strip (Functional toggle buttons) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Active Specialist Roster for Orchestration
            </span>
            <button
              type="button"
              onClick={() => setEnabledAgents(ALL_SPECIALIST_IDS)}
              className="text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              Enable all 6
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {SPECIALIST_ROSTER.map((spec) => {
              const Icon = AGENT_ICONS[spec.id];
              const active = enabledAgents.includes(spec.id);
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => toggleAgent(spec.id)}
                  className={`px-3 py-2 rounded-lg border text-left transition-colors flex items-center gap-2 ${
                    active
                      ? 'border-sky-500 dark:border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="text-xs font-medium truncate">{spec.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mission Launch Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runMultiAgentMission();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Layers className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Describe a complex multi-step mission for Jarvis to delegate across specialist agents..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
              />
            </div>

            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleImageAttach(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              title="Attach an optional image or screenshot for the Vision Agent"
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-500" />
              {attachedImageName ? 'Change Image' : 'Attach Vision Image'}
            </button>

            <button
              type="submit"
              disabled={isOrchestrating}
              className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              {isOrchestrating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Orchestrating...
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Orchestrate Mission
                </>
              )}
            </button>
          </div>

          {attachedImage && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
              <span className="text-slate-700 dark:text-slate-300 truncate">
                Vision input attached: <strong className="font-medium">{attachedImageName}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setAttachedImage(null);
                  setAttachedImageName('');
                }}
                className="text-slate-500 hover:text-rose-600 inline-flex items-center gap-1 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Remove
              </button>
            </div>
          )}

          {/* Quick Mission Presets */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Templates:</span>
            {MULTI_AGENT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isOrchestrating}
                onClick={() => {
                  setGoal(preset.goal);
                  setEnabledAgents(preset.agents);
                  void runMultiAgentMission({
                    overrideGoal: preset.goal,
                    overrideAgents: preset.agents,
                  });
                }}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700 transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </form>

        {isOrchestrating && orchestrationStage && (
          <div className="p-3 rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 text-xs text-sky-800 dark:text-sky-300 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{orchestrationStage}</span>
          </div>
        )}

        {orchestrationError && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{orchestrationError}</span>
          </div>
        )}

        {statusNotice && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Sub-Tabs & Export Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
            {(
              [
                { id: 'board', label: 'Orchestration Board' },
                {
                  id: 'deliverables',
                  label: `Combined Briefing${activeRun?.synthesis ? '' : ''}`,
                },
                { id: 'roster', label: 'Specialist Roster (6)' },
                { id: 'history', label: `Mission History (${runs.length})` },
              ] as { id: ManagerSubTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeRun && (subTab === 'board' || subTab === 'deliverables') && (
            <div className="flex flex-wrap items-center gap-2">
              {activeRun.synthesis?.spokenSummary && (
                <button
                  type="button"
                  onClick={() =>
                    speakText(activeRun.synthesis!.spokenSummary, settings.voiceProfile)
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5 text-sky-500" />
                  Read Briefing
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyBrief(activeRun)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedId === activeRun.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Report
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadBrief(activeRun)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export .md
              </button>
              <button
                type="button"
                onClick={() => handleSaveBriefToWorkspace(activeRun)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5 text-sky-500" />
                Save to Workspace
              </button>
            </div>
          )}
        </div>
      </section>

      {/* TAB 1: Live Orchestration Board */}
      {subTab === 'board' && (
        <>
          {!activeRun ? (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Layers className="w-8 h-8 text-sky-500 mx-auto" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Central Jarvis Orchestrator Ready
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
                Enter any cross-domain objective above or launch one of the multi-agent templates.
                Jarvis will automatically decompose the mission, assign subtasks to specialist
                agents in parallel waves, pass upstream findings forward, and synthesize one
                unified result.
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              {/* Left 2 Columns: Specialist Assignment Execution Pipeline */}
              <div className="lg:col-span-2 space-y-4">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    <span>Mission Orchestration Plan</span>
                    <span>
                      {activeRun.assignments.filter((a) => a.status === 'completed' || a.status === 'awaiting_approval').length}
                      /{activeRun.assignments.length} specialists finished
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {activeRun.missionTitle}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {activeRun.strategySummary}
                  </p>
                </section>

                {/* Specialist Task Cards */}
                <div className="space-y-3">
                  {activeRun.assignments.map((task, idx) => {
                    const spec = getSpecialistDescriptor(task.agent);
                    const Icon = AGENT_ICONS[task.agent];

                    return (
                      <article
                        key={task.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5">
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                                <span>0{idx + 1}. {spec.name}</span>
                                {task.dependsOn.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>Depends on {task.dependsOn.join(', ')}</span>
                                  </>
                                )}
                                {typeof task.durationMs === 'number' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{(task.durationMs / 1000).toFixed(1)}s</span>
                                  </>
                                )}
                              </div>
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {task.title}
                              </h4>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {renderStatusText(task.status)}
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSpecialist(task.agent, {
                                  goal: task.approvalPayload?.targetGoal || task.instruction,
                                })
                              }
                              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              Open {spec.shortName}
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            Assignment:{' '}
                          </span>
                          {task.instruction}
                        </p>

                        {task.summary && (
                          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed pt-2 border-t border-slate-200 dark:border-slate-800">
                            {task.summary}
                          </p>
                        )}

                        {task.highlights && task.highlights.length > 0 && (
                          <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                            {task.highlights.map((h, hi) => (
                              <li key={hi}>{h}</li>
                            ))}
                          </ul>
                        )}

                        {task.error && (
                          <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
                            {task.error}
                          </div>
                        )}

                        {/* Approval / Direct Apply Action Bar */}
                        {task.approvalPayload && (
                          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                            <div className="text-xs text-slate-600 dark:text-slate-400">
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                Operator Approval Gate:{' '}
                              </span>
                              {task.approvalPayload.detail}
                            </div>

                            {task.approvalPayload.planningOutput ? (
                              <button
                                type="button"
                                disabled={task.approvalPayload.applied}
                                onClick={() =>
                                  handleApplyPlanningOutput(
                                    activeRun.id,
                                    task.id,
                                    task.approvalPayload!.planningOutput!,
                                  )
                                }
                                className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                {task.approvalPayload.applied ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    Applied to Workspace
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {task.approvalPayload.actionLabel}
                                  </>
                                )}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenSpecialist(task.agent, {
                                    goal: task.approvalPayload?.targetGoal || task.instruction,
                                  })
                                }
                                className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-500 inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                {task.approvalPayload.actionLabel}
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Central Jarvis Unified Synthesis */}
              <aside className="space-y-4">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Unified Jarvis Synthesis
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {activeRun.synthesis ? 'Combined' : 'Pending'}
                    </span>
                  </div>

                  {!activeRun.synthesis ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isOrchestrating
                        ? 'Waiting for specialist waves to complete before combining final deliverables...'
                        : 'No combined synthesis generated for this run.'}
                    </p>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <h5 className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {activeRun.synthesis.headline}
                        </h5>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {activeRun.synthesis.unifiedBriefing}
                        </p>
                      </div>

                      {activeRun.synthesis.pendingApprovals.length > 0 && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                          <h6 className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            Pending Your Approval ({activeRun.synthesis.pendingApprovals.length})
                          </h6>
                          <div className="space-y-2">
                            {activeRun.synthesis.pendingApprovals.map((pa, i) => (
                              <div
                                key={i}
                                className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5"
                              >
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {getSpecialistDescriptor(pa.agent).shortName} · {pa.actionLabel}
                                </div>
                                <p>{pa.detail}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeRun.synthesis.recommendedNextSteps.length > 0 && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                          <h6 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Launch Follow-Up Mission
                          </h6>
                          <div className="space-y-1.5">
                            {activeRun.synthesis.recommendedNextSteps.map((step, i) => (
                              <button
                                key={i}
                                type="button"
                                disabled={isOrchestrating}
                                onClick={() => {
                                  setGoal(step);
                                  void runMultiAgentMission({ overrideGoal: step });
                                }}
                                className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 transition-colors"
                              >
                                {step}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              </aside>
            </div>
          )}
        </>
      )}

      {/* TAB 2: Combined Executive Briefing & Deliverables */}
      {subTab === 'deliverables' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          {!activeRun || !activeRun.synthesis ? (
            <div className="py-10 text-center space-y-2">
              <Archive className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Run an orchestrated mission to view the combined multi-agent briefing and
                deliverables table.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {new Date(activeRun.startedAt).toLocaleString()} ·{' '}
                  {activeRun.assignments.length} specialist assignments combined
                </div>
                <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {activeRun.synthesis.headline}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeRun.synthesis.unifiedBriefing}
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Combined Specialist Deliverables
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-4 w-44">Specialist Agent</th>
                        <th className="py-2.5 px-4 w-56">Deliverable</th>
                        <th className="py-2.5 pl-4">Combined Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                      {activeRun.synthesis.keyDeliverables.map((del, idx) => {
                        const spec = getSpecialistDescriptor(del.agent);
                        return (
                          <tr key={idx} className="align-top">
                            <td className="py-3.5 pr-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {spec.name}
                            </td>
                            <td className="py-3.5 px-4 text-slate-800 dark:text-slate-200">
                              {del.title}
                            </td>
                            <td className="py-3.5 pl-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {del.outcome}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: 6-Specialist Roster Overview */}
      {subTab === 'roster' && (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {SPECIALIST_ROSTER.map((spec) => {
            const Icon = AGENT_ICONS[spec.id];
            const isEnabled = enabledAgents.includes(spec.id);
            const liveMetric =
              spec.id === 'memory'
                ? `${preferences.filter((p) => p.approved).length} prefs · ${projects.length} projects`
                : spec.id === 'research'
                  ? `${researchReports.length} saved reports`
                  : spec.id === 'comms'
                    ? `${commConversations.length} threads · ${pendingDrafts.length} drafts`
                    : spec.id === 'android'
                      ? `${androidDevice.batteryPct}% battery · ${androidDevice.notifications.filter((n) => !n.read).length} unread`
                      : spec.id === 'vision'
                        ? `${visionHistory.length} visual captures`
                        : `${todos.filter((t) => !t.completed).length} open tasks · ${reminders.length} reminders`;

            return (
              <div
                key={spec.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-sky-600 dark:text-sky-400">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {spec.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                          {liveMetric}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleAgent(spec.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        isEnabled
                          ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {isEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {spec.roleSummary}
                  </p>

                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {spec.capabilities.join(' · ')}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenSpecialist(spec.id)}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                  >
                    Open Workspace
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* TAB 4: Orchestration History */}
      {subTab === 'history' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Orchestrated Mission History
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Review, reopen, or export previous multi-agent coordination runs.
            </p>
          </div>

          {runs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No multi-agent missions have been run yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {runs.map((run) => (
                <div
                  key={run.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{new Date(run.startedAt).toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {run.assignments
                          .map((a) => getSpecialistDescriptor(a.agent).shortName)
                          .join(', ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{run.status.replace('_', ' ')}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {run.missionTitle}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {run.synthesis?.unifiedBriefing || run.strategySummary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRunId(run.id);
                        setSubTab('board');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 whitespace-nowrap"
                    >
                      Inspect Run
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadBrief(run)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500"
                      title="Export Markdown"
                      aria-label="Export Markdown"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateRuns((prev) => prev.filter((item) => item.id !== run.id));
                        if (activeRunId === run.id) setActiveRunId(null);
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800"
                      title="Delete run"
                      aria-label="Delete run"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
