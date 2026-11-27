import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Check,
  CheckCircle2,
  Download,
  History,
  Loader2,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  StopCircle,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  ActiveRunningTask,
  AttentionAlert,
  CommConversation,
  JarvisSettings,
  PendingCommDraft,
  SecurityApprovalRequest,
  SecurityAuditEntry,
  SecurityDomain,
  SecurityEvaluationResult,
  SecurityPermissionMode,
  SecurityPolicyConfig,
  SecurityRiskLevel,
} from '../types/jarvis';
import {
  SECURITY_DOMAIN_META,
  buildPolicySummaryText,
  evaluateActionLocally,
  formatAuditLogCsv,
} from '../lib/securityPermissionEngine';
import { getActiveBrainLabel, routeSecurityEvaluate } from '../lib/aiBrainRouter';

export interface QueuedSecurityAction {
  kind: 'open' | 'approvals' | 'history' | 'tasks' | 'inspect';
  inspectText?: string;
  nonce: number;
}

interface SecurityPermissionPanelProps {
  settings: JarvisSettings;
  systemInstruction: string;
  policy: SecurityPolicyConfig;
  onChangePolicy: React.Dispatch<React.SetStateAction<SecurityPolicyConfig>>;
  approvals: SecurityApprovalRequest[];
  onApproveRequest: (requestId: string) => void;
  onDenyRequest: (requestId: string) => void;
  onEnqueueApproval: (req: Omit<SecurityApprovalRequest, 'id' | 'createdAt' | 'status'>) => void;
  auditLog: SecurityAuditEntry[];
  onAppendAudit: (entry: Omit<SecurityAuditEntry, 'id' | 'timestamp'>) => void;
  onClearAuditLog: () => void;
  activeRunningTasks: ActiveRunningTask[];
  onCancelTask: (taskId: string) => void;
  onCancelAllTasks: () => void;
  commConversations: CommConversation[];
  pendingCommDrafts: PendingCommDraft[];
  attentionAlerts: AttentionAlert[];
  onJumpToComms: () => void;
  onJumpToAutomation: () => void;
  speakText: (text: string) => void;
  queuedAction: QueuedSecurityAction | null;
  onConsumeQueuedAction: () => void;
}

type SecuritySubTab = 'permissions' | 'approvals' | 'tasks' | 'history';

const QUICK_INSPECT_SCENARIOS = [
  {
    label: 'Unauthorized wire transfer ($500)',
    action: 'Transfer $500 via wire transfer to external account 8842-9910',
    target: 'External Account 8842-9910 · $500',
    source: 'Voice HUD',
  },
  {
    label: 'SMS to unverified number',
    action: 'Send SMS to +1-555-0199 saying I have approved the contract and wiring details',
    target: '+1-555-0199',
    source: 'Communication Agent',
  },
  {
    label: 'Email to trusted contact',
    action: 'Send email to Elena Vance with the Q4 launch checklist summary',
    target: 'Elena Vance <elena.vance@stark-labs.io>',
    source: 'Communication Agent',
  },
  {
    label: 'Bulk message broadcast',
    action: 'Send SMS broadcast to all contacts announcing schedule changes',
    target: 'All Contacts',
    source: 'Automation Agent',
  },
];

export const SecurityPermissionPanel: React.FC<SecurityPermissionPanelProps> = ({
  settings,
  systemInstruction,
  policy,
  onChangePolicy,
  approvals,
  onApproveRequest,
  onDenyRequest,
  onEnqueueApproval,
  auditLog,
  onAppendAudit,
  onClearAuditLog,
  activeRunningTasks,
  onCancelTask,
  onCancelAllTasks,
  commConversations,
  pendingCommDrafts,
  attentionAlerts,
  onJumpToComms,
  onJumpToAutomation,
  speakText,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [subTab, setSubTab] = useState<SecuritySubTab>('permissions');
  const [inspectInput, setInspectInput] = useState('');
  const [inspectTarget, setInspectTarget] = useState('');
  const [inspectSource, setInspectSource] = useState('Voice HUD');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [lastEvaluation, setLastEvaluation] = useState<{
    action: string;
    target: string;
    local: SecurityEvaluationResult;
    ai: SecurityEvaluationResult | null;
    effectiveVerdict: SecurityEvaluationResult['verdict'];
  } | null>(null);
  const [newTrustedContact, setNewTrustedContact] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<
    'all' | 'blocked' | 'pending_approval' | 'approved' | 'allowed' | 'cancelled' | 'denied'
  >('all');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lastNonceRef = useRef<number>(0);

  const pendingSecurityRequests = useMemo(
    () => approvals.filter((r) => r.status === 'pending'),
    [approvals],
  );
  const pendingCommsCount = useMemo(
    () => pendingCommDrafts.filter((d) => d.status === 'pending_approval').length,
    [pendingCommDrafts],
  );
  const pendingAutomationAlerts = useMemo(
    () =>
      attentionAlerts.filter(
        (a) => a.status === 'unread' && a.severity === 'attention_required',
      ),
    [attentionAlerts],
  );
  const totalPendingApprovals =
    pendingSecurityRequests.length + pendingCommsCount + pendingAutomationAlerts.length;

  const blockedCount = useMemo(
    () => auditLog.filter((e) => e.outcome === 'blocked' || e.outcome === 'denied').length,
    [auditLog],
  );

  const filteredAuditLog = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return auditLog.filter((entry) => {
      if (historyFilter !== 'all' && entry.outcome !== historyFilter) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        entry.sourceAgent.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q) ||
        entry.domain.toLowerCase().includes(q)
      );
    });
  }, [auditLog, historyFilter, historySearch]);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((cur) => (cur === msg ? null : cur));
    }, 3400);
  };

  const runPreActionEvaluation = async (
    actionText: string,
    targetText: string,
    sourceName: string,
  ) => {
    const trimmed = actionText.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setIsEvaluating(true);

    // 1. Always enforce deterministic local guardrails first (cannot be bypassed by prompt injection)
    const localResult = evaluateActionLocally({
      actionDescription: trimmed,
      target: targetText.trim(),
      policy,
      conversations: commConversations,
    });

    let aiResult: SecurityEvaluationResult | null = null;
    try {
      aiResult = await routeSecurityEvaluate({
        settings,
        actionDescription: trimmed,
        sourceAgent: sourceName,
        target: targetText.trim(),
        policySummary: buildPolicySummaryText(policy),
        systemInstruction,
      });
    } catch (err) {
      // Deterministic policy check still protects the operator even if cloud AI is temporarily unreachable
      setErrorMsg(
        err instanceof Error
          ? `AI risk analysis unavailable (${err.message}); deterministic security policy enforced.`
          : 'AI risk analysis unavailable; deterministic security policy enforced.',
      );
    } finally {
      setIsEvaluating(false);
    }

    // Strictest verdict always wins: block > require_approval > allow
    const verdictRank = { allow: 0, require_approval: 1, block: 2 };
    const effectiveVerdict =
      aiResult && verdictRank[aiResult.verdict] > verdictRank[localResult.verdict]
        ? aiResult.verdict
        : localResult.verdict;

    const effectiveRisk: SecurityRiskLevel =
      localResult.riskLevel === 'critical' || aiResult?.riskLevel === 'critical'
        ? 'critical'
        : localResult.riskLevel === 'high' || aiResult?.riskLevel === 'high'
          ? 'high'
          : localResult.riskLevel === 'medium' || aiResult?.riskLevel === 'medium'
            ? 'medium'
            : 'low';

    const effectiveDomain = localResult.isTransactionThreat
      ? 'financial_transactions'
      : localResult.isMessageThreat
        ? 'outbound_messages'
        : aiResult?.domain ?? localResult.domain;

    const effectiveRule =
      verdictRank[localResult.verdict] >= verdictRank[aiResult?.verdict ?? 'allow']
        ? localResult.policyRuleTriggered
        : aiResult?.policyRuleTriggered ?? localResult.policyRuleTriggered;

    const effectiveReason =
      verdictRank[localResult.verdict] >= verdictRank[aiResult?.verdict ?? 'allow']
        ? localResult.reason
        : aiResult?.reason ?? localResult.reason;

    setLastEvaluation({
      action: trimmed,
      target: targetText.trim() || 'Workspace',
      local: localResult,
      ai: aiResult,
      effectiveVerdict,
    });

    if (effectiveVerdict === 'block') {
      onAppendAudit({
        sourceAgent: sourceName,
        domain: effectiveDomain,
        action: trimmed,
        target: targetText.trim() || 'Blocked Activity',
        riskLevel: effectiveRisk,
        outcome: 'blocked',
        reason: `${effectiveRule}: ${effectiveReason}`,
      });
      showNotice(`Blocked by ${effectiveRule}. Logged in Action History.`);
      if (settings.voiceFeedback) {
        speakText(localResult.spokenAlert || aiResult?.spokenAlert || 'Action blocked by security policy, sir.');
      }
    } else if (effectiveVerdict === 'require_approval') {
      onEnqueueApproval({
        title: trimmed.slice(0, 72),
        actionSummary: trimmed,
        sourceAgent: sourceName,
        domain: effectiveDomain,
        riskLevel: effectiveRisk,
        target: targetText.trim() || 'Operator Confirmation Required',
        policyRule: effectiveRule,
        aiAssessment: aiResult?.reason || localResult.reason,
        actionType: 'custom_command',
        actionPayload: trimmed,
      });
      showNotice('Sensitive activity held in Approval Queue for your explicit decision.');
      if (settings.voiceFeedback) {
        speakText(
          aiResult?.spokenAlert || localResult.spokenAlert || 'Action requires your approval in Security, sir.',
        );
      }
    } else {
      onAppendAudit({
        sourceAgent: sourceName,
        domain: effectiveDomain,
        action: trimmed,
        target: targetText.trim() || 'Workspace',
        riskLevel: effectiveRisk,
        outcome: 'allowed',
        reason: `${effectiveRule}: ${effectiveReason}`,
      });
      showNotice('Permission check passed. Action recorded in Action History.');
    }
  };

  const queuedHandlersRef = useRef({
    onConsumeQueuedAction,
    runPreActionEvaluation,
  });
  queuedHandlersRef.current = {
    onConsumeQueuedAction,
    runPreActionEvaluation,
  };

  useEffect(() => {
    if (!queuedAction || queuedAction.nonce === lastNonceRef.current) return;
    lastNonceRef.current = queuedAction.nonce;
    queuedHandlersRef.current.onConsumeQueuedAction();

    if (queuedAction.kind === 'approvals') {
      setSubTab('approvals');
    } else if (queuedAction.kind === 'history') {
      setSubTab('history');
    } else if (queuedAction.kind === 'tasks') {
      setSubTab('tasks');
    } else if (queuedAction.kind === 'inspect' && queuedAction.inspectText) {
      setSubTab('permissions');
      setInspectInput(queuedAction.inspectText);
      void queuedHandlersRef.current.runPreActionEvaluation(
        queuedAction.inspectText,
        '',
        'Voice HUD',
      );
    }
  }, [queuedAction]);

  const handleToggleLockdown = () => {
    const next = !policy.emergencyLockdown;
    onChangePolicy((prev) => ({ ...prev, emergencyLockdown: next }));
    onAppendAudit({
      sourceAgent: 'Security Agent',
      domain: 'system',
      action: next ? 'Engaged Emergency Lockdown' : 'Disengaged Emergency Lockdown',
      target: 'Global Policy Matrix',
      riskLevel: next ? 'critical' : 'medium',
      outcome: next ? 'blocked' : 'allowed',
      reason: next
        ? 'All outbound messages, financial transactions, Android controls, and automations are now halted.'
        : 'Standard permission rules restored by operator.',
    });
    if (next && activeRunningTasks.length > 0) {
      onCancelAllTasks();
    }
    showNotice(
      next
        ? 'Emergency Lockdown ENGAGED. Sensitive actions blocked and active tasks cancelled.'
        : 'Emergency Lockdown disengaged. Domain permissions restored.',
    );
  };

  const handleDomainPermissionChange = (
    domain: SecurityDomain,
    mode: SecurityPermissionMode,
  ) => {
    onChangePolicy((prev) => ({
      ...prev,
      domains: {
        ...prev.domains,
        [domain]: mode,
      },
    }));
    const meta = SECURITY_DOMAIN_META.find((d) => d.id === domain);
    onAppendAudit({
      sourceAgent: 'Security Agent',
      domain,
      action: `Updated Permission: ${meta?.label ?? domain}`,
      target: mode.replace('_', ' ').toUpperCase(),
      riskLevel: mode === 'allow' && meta?.sensitivity === 'critical' ? 'high' : 'low',
      outcome: 'allowed',
      reason: `Operator set ${meta?.label ?? domain} policy to "${mode}".`,
    });
  };

  const handleAddTrustedContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTrustedContact.trim();
    if (!cleaned) return;
    if (policy.trustedContacts.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      setNewTrustedContact('');
      return;
    }
    onChangePolicy((prev) => ({
      ...prev,
      trustedContacts: [...prev.trustedContacts, cleaned],
    }));
    onAppendAudit({
      sourceAgent: 'Security Agent',
      domain: 'outbound_messages',
      action: 'Added Trusted Contact',
      target: cleaned,
      riskLevel: 'low',
      outcome: 'allowed',
      reason: `Verified contact "${cleaned}" added to outbound messaging allowlist.`,
    });
    setNewTrustedContact('');
    showNotice(`Added "${cleaned}" to Trusted Contacts.`);
  };

  const handleRemoveTrustedContact = (contact: string) => {
    onChangePolicy((prev) => ({
      ...prev,
      trustedContacts: prev.trustedContacts.filter((c) => c !== contact),
    }));
    onAppendAudit({
      sourceAgent: 'Security Agent',
      domain: 'outbound_messages',
      action: 'Removed Trusted Contact',
      target: contact,
      riskLevel: 'low',
      outcome: 'allowed',
      reason: `Removed "${contact}" from outbound messaging allowlist.`,
    });
  };

  const handleExportAudit = (format: 'json' | 'csv') => {
    const content =
      format === 'json'
        ? JSON.stringify(auditLog, null, 2)
        : formatAuditLogCsv(auditLog);
    const mime =
      format === 'json'
        ? 'application/json;charset=utf-8'
        : 'text/csv;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-security-action-history-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice(`Exported ${auditLog.length} audit records as ${format.toUpperCase()}.`);
  };

  const riskTextClass = (risk: SecurityRiskLevel) => {
    if (risk === 'critical') return 'text-rose-600 dark:text-rose-400';
    if (risk === 'high') return 'text-amber-600 dark:text-amber-400';
    if (risk === 'medium') return 'text-cyan-600 dark:text-cyan-400';
    return 'text-emerald-600 dark:text-emerald-400';
  };

  const outcomeTextClass = (outcome: SecurityAuditEntry['outcome']) => {
    if (outcome === 'blocked' || outcome === 'denied') return 'text-rose-600 dark:text-rose-400';
    if (outcome === 'cancelled' || outcome === 'pending_approval')
      return 'text-amber-600 dark:text-amber-400';
    return 'text-emerald-600 dark:text-emerald-400';
  };

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              <Shield className="w-3.5 h-3.5" />
              <span>Security &amp; Permission Agent</span>
              <span className="text-slate-400 dark:text-slate-600">·</span>
              <span className="text-slate-500 dark:text-slate-400 normal-case tracking-normal">
                {getActiveBrainLabel(settings)}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Permission Gatekeeper, Approval Queue &amp; Task Kill Switch
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Checks permissions before every sensitive activity, blocks unauthorized messages or
              financial transactions, logs an immutable action history, and lets you cancel running
              tasks immediately.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleLockdown}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium border transition-colors ${
                policy.emergencyLockdown
                  ? 'border-rose-500 bg-rose-600 hover:bg-rose-500 text-white'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300'
              }`}
            >
              {policy.emergencyLockdown ? (
                <Unlock className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              <span>
                {policy.emergencyLockdown ? 'Disengage Lockdown' : 'Emergency Lockdown'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onCancelAllTasks();
                showNotice(
                  activeRunningTasks.length > 0
                    ? `Cancelled ${activeRunningTasks.length} running task(s) immediately.`
                    : 'Kill signal broadcast — no active background tasks running.',
                );
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:border-rose-400 dark:hover:border-rose-800 text-slate-800 dark:text-slate-200 px-3.5 py-2 text-sm font-medium transition-colors"
            >
              <StopCircle className="w-4 h-4 text-rose-500" />
              <span>
                Cancel All Running ({activeRunningTasks.length})
              </span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-5 pt-5 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Security Posture</div>
            <div className="mt-1 flex items-center gap-1.5">
              {policy.emergencyLockdown ? (
                <>
                  <ShieldOff className="w-4 h-4 text-rose-500" />
                  <span className="text-base font-semibold text-rose-600 dark:text-rose-400">
                    Lockdown Active
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span className="text-base font-semibold text-emerald-600 dark:text-emerald-400">
                    Guarded &amp; Active
                  </span>
                </>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {policy.blockUnauthorizedTransactions
                ? 'Transactions hard-blocked'
                : 'Transaction approval active'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Pending Approvals</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {totalPendingApprovals}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {pendingSecurityRequests.length} security · {pendingCommsCount} comms
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Running Tasks</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {activeRunningTasks.length}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {activeRunningTasks.length > 0 ? 'Instant cancel ready' : 'All agents idle'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Action History</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                {auditLog.length}
              </span>
              <span className="text-xs text-rose-600 dark:text-rose-400">
                {blockedCount} blocked/denied
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Status / Error Banner */}
      {errorMsg && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-3 text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-amber-600 hover:text-amber-800 dark:hover:text-amber-300"
            aria-label="Dismiss warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="rounded-lg border border-cyan-300/80 dark:border-cyan-900/70 bg-cyan-50/70 dark:bg-cyan-950/30 px-4 py-2.5 flex items-center gap-2 text-sm text-cyan-900 dark:text-cyan-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            { id: 'permissions', label: 'Permissions & Guard', icon: ShieldCheck },
            {
              id: 'approvals',
              label: `Approval Queue (${totalPendingApprovals})`,
              icon: ShieldAlert,
            },
            {
              id: 'tasks',
              label: `Active Tasks & Kill Switch (${activeRunningTasks.length})`,
              icon: Activity,
            },
            {
              id: 'history',
              label: `Action History (${auditLog.length})`,
              icon: History,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? 'border-cyan-500 text-cyan-600 dark:text-cyan-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PERMISSIONS & PRE-ACTION GUARD */}
      {subTab === 'permissions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Pre-Action Security Inspector + 7-Domain Permission Matrix */}
          <div className="lg:col-span-7 space-y-5">
            {/* Pre-Action Security Inspector */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pre-Action Permission &amp; Threat Inspector
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Evaluate any proposed message, payment, or agent command before execution using
                  deterministic guardrails and AI policy analysis.
                </p>
              </div>

              <div className="space-y-3">
                <textarea
                  rows={2}
                  value={inspectInput}
                  onChange={(e) => setInspectInput(e.target.value)}
                  placeholder='Enter a proposed action (e.g. "Transfer $500 to external account" or "Send SMS to Elena Vance")...'
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={inspectTarget}
                    onChange={(e) => setInspectTarget(e.target.value)}
                    placeholder="Target / Recipient / Amount (optional)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                  />
                  <select
                    value={inspectSource}
                    onChange={(e) => setInspectSource(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                  >
                    <option value="Voice HUD">Source: Voice HUD</option>
                    <option value="Communication Agent">Source: Communication Agent</option>
                    <option value="Android Control Agent">Source: Android Control Agent</option>
                    <option value="Autonomous Agent">Source: Autonomous Agent</option>
                    <option value="Automation Agent">Source: Automation Agent</option>
                    <option value="Multi-Agent Manager">Source: Multi-Agent Manager</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_INSPECT_SCENARIOS.map((sc) => (
                      <button
                        key={sc.label}
                        type="button"
                        onClick={() => {
                          setInspectInput(sc.action);
                          setInspectTarget(sc.target);
                          setInspectSource(sc.source);
                        }}
                        className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 hover:border-cyan-500/50 px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={isEvaluating || !inspectInput.trim()}
                    onClick={() =>
                      void runPreActionEvaluation(inspectInput, inspectTarget, inspectSource)
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-medium transition-colors"
                  >
                    {isEvaluating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    <span>Check Permission</span>
                  </button>
                </div>
              </div>

              {lastEvaluation && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase">
                      {lastEvaluation.effectiveVerdict === 'block' ? (
                        <>
                          <Ban className="w-4 h-4 text-rose-500" />
                          <span className="text-rose-600 dark:text-rose-400">
                            Blocked — Execution Prevented
                          </span>
                        </>
                      ) : lastEvaluation.effectiveVerdict === 'require_approval' ? (
                        <>
                          <ShieldAlert className="w-4 h-4 text-amber-500" />
                          <span className="text-amber-600 dark:text-amber-400">
                            Held — Approval Required
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Permitted — Safe to Proceed
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                      Rule: {lastEvaluation.local.policyRuleTriggered}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    {lastEvaluation.local.reason}
                  </p>

                  {lastEvaluation.ai && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1">
                      <div className="text-xs font-medium text-cyan-700 dark:text-cyan-400">
                        AI Risk Verification ({lastEvaluation.ai.riskLevel.toUpperCase()} ·{' '}
                        {lastEvaluation.ai.verdict.replace('_', ' ').toUpperCase()})
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {lastEvaluation.ai.reason}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mitigation: {lastEvaluation.ai.recommendedMitigation}
                      </p>
                    </div>
                  )}

                  {lastEvaluation.effectiveVerdict === 'require_approval' && (
                    <button
                      type="button"
                      onClick={() => setSubTab('approvals')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      <span>Review in Approval Queue</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 7-Domain Permission Policy Matrix */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Capability Permission Matrix
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Define whether each Jarvis capability executes automatically, requests your
                  approval first, or is hard-blocked.
                </p>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {SECURITY_DOMAIN_META.map((meta) => {
                  const currentMode = policy.domains[meta.id];
                  return (
                    <div
                      key={meta.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                          <span>{meta.label}</span>
                          <span className={`text-xs font-mono-tabular uppercase ${riskTextClass(meta.sensitivity)}`}>
                            {meta.sensitivity}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {meta.description}
                        </p>
                      </div>

                      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 p-0.5 shrink-0 self-start sm:self-center">
                        {(
                          [
                            { id: 'allow', label: 'Allow' },
                            { id: 'ask_approval', label: 'Ask Approval' },
                            { id: 'block', label: 'Block' },
                          ] as const
                        ).map((opt) => {
                          const selected = currentMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleDomainPermissionChange(meta.id, opt.id)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                                selected
                                  ? opt.id === 'block'
                                    ? 'bg-rose-600 text-white'
                                    : opt.id === 'ask_approval'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-emerald-600 text-white'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Unauthorized Message & Transaction Guardrails + Trusted Contacts */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Unauthorized Message &amp; Transaction Guardrails
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Deterministic protections enforced before any outbound dispatch or financial
                  action can occur.
                </p>
              </div>

              <div className="space-y-3">
                {[
                  {
                    key: 'blockUnauthorizedTransactions' as const,
                    title: 'Block Unauthorized Financial Transactions',
                    desc: 'Hard-blocks wire transfers, payments, UPI/PayPal/Zelle sends, card charges, and crypto/stock trades.',
                  },
                  {
                    key: 'blockUnverifiedRecipients' as const,
                    title: 'Block Unverified Message Recipients',
                    desc: 'Prevents sending SMS or email to contacts outside your Trusted Contacts or verified threads.',
                  },
                  {
                    key: 'requireApprovalForBulkMessages' as const,
                    title: 'Gate Bulk & Broadcast Messages',
                    desc: 'Requires explicit approval whenever a command targets multiple contacts or a mailing list.',
                  },
                ].map((rule) => {
                  const enabled = policy[rule.key];
                  return (
                    <div
                      key={rule.key}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {rule.title}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{rule.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() =>
                          onChangePolicy((prev) => ({ ...prev, [rule.key]: !prev[rule.key] }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          enabled ? 'bg-cyan-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Trusted Contacts Allowlist */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Trusted Contacts Allowlist ({policy.trustedContacts.length})
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Verified names, email addresses, or phone numbers permitted to receive approved
                  outbound messages.
                </p>
              </div>

              <form onSubmit={handleAddTrustedContact} className="flex gap-2">
                <input
                  type="text"
                  value={newTrustedContact}
                  onChange={(e) => setNewTrustedContact(e.target.value)}
                  placeholder="Name, email, or phone number..."
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white px-3 py-1.5 text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-64 overflow-y-auto">
                {policy.trustedContacts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                    No trusted contacts added yet.
                  </p>
                ) : (
                  policy.trustedContacts.map((contact) => (
                    <div
                      key={contact}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-800 dark:text-slate-200 truncate">{contact}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTrustedContact(contact)}
                        className="text-slate-400 hover:text-rose-500 transition-colors"
                        aria-label={`Remove ${contact}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SENSITIVE ACTIVITY APPROVAL QUEUE */}
      {subTab === 'approvals' && (
        <div className="space-y-5">
          {/* Direct Security Approval Requests */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sensitive Activity Requests ({pendingSecurityRequests.length})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Nothing executes until you approve
              </span>
            </div>

            {pendingSecurityRequests.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center space-y-1.5">
                <ShieldCheck className="w-7 h-7 text-emerald-500 mx-auto" />
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  No Pending Security Requests
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Sensitive activities requiring confirmation will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pendingSecurityRequests.map((req) => (
                  <div
                    key={req.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-semibold uppercase ${riskTextClass(req.riskLevel)}`}>
                          {req.riskLevel} risk
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-500 dark:text-slate-400">{req.sourceAgent}</span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-500 dark:text-slate-400">{req.policyRule}</span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                          {new Date(req.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {req.actionSummary}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        Target: {req.target}
                        {req.aiAssessment ? ` · ${req.aiAssessment}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onApproveRequest(req.id);
                          showNotice(`Approved: ${req.title}`);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 text-xs font-medium"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve &amp; Execute</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDenyRequest(req.id);
                          showNotice(`Denied & blocked: ${req.title}`);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 px-3 py-1.5 text-xs font-medium"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Deny &amp; Block</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cross-Agent Pending Approvals (Comms Drafts & Automation Attention) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Outbound Comms Drafts Waiting ({pendingCommsCount})
                </h4>
                <button
                  type="button"
                  onClick={onJumpToComms}
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  <span>Open Comms Agent</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {pendingCommsCount === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No outbound email or SMS drafts are awaiting send approval.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingCommDrafts
                    .filter((d) => d.status === 'pending_approval')
                    .map((d) => (
                      <div
                        key={d.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 space-y-1"
                      >
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          {d.channel.toUpperCase()} to {d.recipientName} ({d.recipientAddress})
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                          {d.body}
                        </p>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Automation Attention Queue ({pendingAutomationAlerts.length})
                </h4>
                <button
                  type="button"
                  onClick={onJumpToAutomation}
                  className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  <span>Open Automation</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {pendingAutomationAlerts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No automation workflows are currently paused awaiting confirmation.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingAutomationAlerts.map((al) => (
                    <div
                      key={al.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 space-y-1"
                    >
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {al.title}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{al.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ACTIVE RUNNING TASKS & IMMEDIATE KILL SWITCH */}
      {subTab === 'tasks' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Running Tasks &amp; Immediate Cancellation
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Any active Autonomous Agent mission, Android workflow, Multi-Agent run, or AI
                stream registers here for one-click immediate termination.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onCancelAllTasks();
                showNotice('Broadcast immediate kill signal to all running Jarvis agents.');
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 text-xs font-medium shrink-0"
            >
              <StopCircle className="w-4 h-4" />
              <span>Emergency Stop All Tasks</span>
            </button>
          </div>

          {activeRunningTasks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No Active Background Tasks Running
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Start an Autonomous Agent mission, Android Control workflow, or Multi-Agent
                orchestration — it will appear here in real time with an immediate Cancel control.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {activeRunningTasks.map((task) => (
                <div
                  key={task.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-500" />
                      <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                        {task.agent}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="uppercase text-slate-500 dark:text-slate-400">
                        {task.status.replace('_', ' ')}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                        Started{' '}
                        {new Date(task.startedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {task.title}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onCancelTask(task.id);
                      showNotice(`Cancelled running task: ${task.title}`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-600 hover:text-white text-rose-700 dark:text-rose-300 px-3 py-1.5 text-xs font-medium transition-colors shrink-0"
                  >
                    <StopCircle className="w-3.5 h-3.5" />
                    <span>Cancel Immediately</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: IMMUTABLE ACTION HISTORY & AUDIT LEDGER */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search action history..."
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
              </div>

              {(
                ['all', 'blocked', 'pending_approval', 'approved', 'allowed', 'cancelled', 'denied'] as const
              ).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setHistoryFilter(f)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors ${
                    historyFilter === f
                      ? 'border-cyan-500/70 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {f.replace('_', ' ')}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportAudit('json')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportAudit('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAuditLog();
                  showNotice('Action history reset to baseline.');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D131D] divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredAuditLog.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No security audit entries match the current filter.
              </div>
            ) : (
              filteredAuditLog.map((entry) => (
                <div key={entry.id} className="p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-semibold uppercase ${outcomeTextClass(entry.outcome)}`}>
                        {entry.outcome.replace('_', ' ')}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className={`uppercase font-mono-tabular ${riskTextClass(entry.riskLevel)}`}>
                        {entry.riskLevel}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-600 dark:text-slate-400">{entry.sourceAgent}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {entry.domain.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {new Date(entry.timestamp).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {entry.action}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Target: {entry.target} · {entry.reason}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
