import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  Command,
  CornerDownLeft,
  Mic,
  MicOff,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  StopCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ActiveRunningTask,
  AppMode,
  AutomationAttentionAlert,
  PendingCommDraft,
  SecurityApprovalRequest,
  SecurityPolicyConfig,
  SuperpowerModalId,
} from '../types/jarvis';
import {
  isNeuralVoiceEnabled,
  isSpeechRecognitionSupported,
  setNeuralVoiceEnabled,
  stopSpeaking,
} from '../lib/voiceEngine';

export interface CommandPaletteItem {
  id: string;
  label: string;
  group: 'Agents' | 'Superpowers' | 'Workspace' | 'Protocols';
  keywords: string;
  action: () => void;
}

interface CommandPaletteAndMiniOrbProps {
  items: CommandPaletteItem[];
  onQuickVoiceOrTextCommand: (commandText: string) => void;
  showMiniOrb: boolean;
  // Unified Live Notification & Approval Drawer props (B6)
  securityPolicy: SecurityPolicyConfig;
  onToggleLockdown: () => void;
  securityApprovals: SecurityApprovalRequest[];
  onApproveSecurityRequest: (id: string) => void;
  onDenySecurityRequest: (id: string) => void;
  attentionAlerts: AutomationAttentionAlert[];
  onDismissAlert: (id: string) => void;
  onApproveAlert: (alert: AutomationAttentionAlert) => void;
  activeRunningTasks: ActiveRunningTask[];
  onCancelTask: (taskId: string) => void;
  onCancelAllTasks: () => void;
  pendingDrafts: PendingCommDraft[];
  onJumpToMode: (mode: AppMode) => void;
  onOpenModal?: (id: SuperpowerModalId) => void;
}

export const CommandPaletteAndMiniOrb: React.FC<CommandPaletteAndMiniOrbProps> = ({
  items,
  onQuickVoiceOrTextCommand,
  showMiniOrb,
  securityPolicy,
  onToggleLockdown,
  securityApprovals,
  onApproveSecurityRequest,
  onDenySecurityRequest,
  attentionAlerts,
  onDismissAlert,
  onApproveAlert,
  activeRunningTasks,
  onCancelTask,
  onCancelAllTasks,
  pendingDrafts,
  onJumpToMode,
}) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [orbExpanded, setOrbExpanded] = useState(false);

  const [search, setSearch] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [neuralOn, setNeuralOn] = useState(() => isNeuralVoiceEnabled());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const speechRecRef = useRef<any>(null);

  const pendingSecApprovals = useMemo(
    () => securityApprovals.filter((r) => r.status === 'pending'),
    [securityApprovals],
  );
  const unreadAlerts = useMemo(
    () => attentionAlerts.filter((a) => !a.acknowledged),
    [attentionAlerts],
  );
  const openDrafts = useMemo(
    () => pendingDrafts.filter((d) => d.status === 'pending_approval'),
    [pendingDrafts],
  );

  const totalBadgeCount =
    pendingSecApprovals.length +
    unreadAlerts.length +
    activeRunningTasks.length +
    openDrafts.length;

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
        setDrawerOpen(false);
        setOrbExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setSearch('');
    }
  }, [paletteOpen]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        i.keywords.toLowerCase().includes(q),
    );
  }, [items, search]);

  const toggleMiniVoice = () => {
    if (isListening) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      setOrbExpanded(true);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      setIsListening(false);
      if (transcript) {
        setOrbExpanded(false);
        onQuickVoiceOrTextCommand(transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    speechRecRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  return (
    <>
      {/* Persistent Floating Mini-Jarvis Dock (Bottom-Right) */}
      <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
        {orbExpanded && (
          <div className="animate-panel-enter w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xl shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-500" />
                <span className="text-xs font-display font-semibold text-slate-900 dark:text-white">
                  Quick Jarvis Command
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={neuralOn ? 'Neural Voice ON (click for browser TTS)' : 'Neural Voice OFF'}
                  onClick={() => {
                    const next = !neuralOn;
                    setNeuralOn(next);
                    setNeuralVoiceEnabled(next);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-500"
                >
                  {neuralOn ? <Volume2 className="w-3.5 h-3.5 text-emerald-500" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label="Stop speaking"
                  onClick={() => stopSpeaking()}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Close quick command"
                  onClick={() => setOrbExpanded(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!quickInput.trim()) return;
                onQuickVoiceOrTextCommand(quickInput.trim());
                setQuickInput('');
                setOrbExpanded(false);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder="Ask or command Jarvis..."
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/60"
              />
              <button
                type="submit"
                className="jarvis-btn-chromatic p-2 rounded-xl text-white shrink-0"
                aria-label="Send quick command"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
              </button>
            </form>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Voice: {neuralOn ? 'Gemini Neural TTS' : 'Browser Speech'}</span>
              <button
                type="button"
                onClick={() => {
                  setOrbExpanded(false);
                  setPaletteOpen(true);
                }}
                className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
              >
                Open Cmd+K
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {/* Command Palette Trigger */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (Ctrl/Cmd + K)"
            className="h-10 px-3 rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xl shadow-lg hover:border-indigo-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-transform hover:-translate-y-0.5"
          >
            <Command className="w-3.5 h-3.5 text-indigo-500" />
            <span className="hidden sm:inline font-mono-tabular">Ctrl+K</span>
          </button>

          {/* Unified Notification & Approval Drawer Trigger */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            title="Live Notifications, Approvals & Running Tasks"
            className="relative h-10 px-3 rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xl shadow-lg hover:border-amber-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-transform hover:-translate-y-0.5"
          >
            <Bell
              className={`w-3.5 h-3.5 ${
                securityPolicy.emergencyLockdown
                  ? 'text-rose-500'
                  : totalBadgeCount > 0
                    ? 'text-amber-500'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            />
            <span className="font-mono-tabular">{totalBadgeCount}</span>
          </button>

          {/* Mini-Jarvis Floating Voice Orb */}
          {showMiniOrb && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMiniVoice}
                title={isListening ? 'Stop listening' : 'Speak to Jarvis'}
                className={`w-11 h-11 rounded-full flex items-center justify-center text-white shadow-xl transition-transform hover:scale-105 ${
                  isListening
                    ? 'bg-gradient-to-br from-rose-500 to-fuchsia-600 ring-4 ring-rose-500/30'
                    : 'jarvis-btn-chromatic'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setOrbExpanded((v) => !v)}
                title="Quick Text Command"
                className="w-10 h-10 rounded-full border border-slate-200/90 dark:border-slate-700/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xl shadow-lg flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:scale-105 transition-transform"
              >
                <Sparkles className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* GLOBAL CMD/CTRL+K COMMAND PALETTE MODAL */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/65 backdrop-blur-xs p-4 pt-16 sm:pt-24"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="animate-panel-enter w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-indigo-500 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    if (filteredItems.length > 0) {
                      filteredItems[0].action();
                      setPaletteOpen(false);
                    } else {
                      onQuickVoiceOrTextCommand(search.trim());
                      setPaletteOpen(false);
                    }
                  }
                }}
                placeholder="Jump to any Agent, Superpower, Protocol, or press Enter to ask Jarvis..."
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-xs font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {search.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickVoiceOrTextCommand(search.trim());
                    setPaletteOpen(false);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left text-xs hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30 transition-colors"
                >
                  <span className="inline-flex items-center gap-2 font-semibold text-indigo-700 dark:text-indigo-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    Ask Jarvis: &quot;{search.trim()}&quot;
                  </span>
                  <span className="font-mono text-slate-400">Run Command</span>
                </button>
              )}

              {filteredItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.action();
                    setPaletteOpen(false);
                  }}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-900/70 transition-colors"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    {item.group}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* UNIFIED LIVE NOTIFICATION, APPROVAL & TASK DRAWER (B6) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="animate-panel-enter w-full max-w-md h-full bg-white dark:bg-[#0B1120] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-base font-display font-bold jarvis-gradient-text">
                  Live Activity &amp; Approvals
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {pendingSecApprovals.length} security · {unreadAlerts.length} alerts ·{' '}
                  {activeRunningTasks.length} running
                </p>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Emergency Lockdown Quick Toggle */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/80 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert
                    className={`w-4 h-4 shrink-0 ${
                      securityPolicy.emergencyLockdown ? 'text-rose-500' : 'text-emerald-500'
                    }`}
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {securityPolicy.emergencyLockdown ? 'Emergency Lockdown Active' : 'Security Guard Active'}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {securityPolicy.emergencyLockdown
                        ? 'All sensitive agent actions are blocked.'
                        : 'Sensitive actions require explicit approval.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleLockdown}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    securityPolicy.emergencyLockdown
                      ? 'bg-emerald-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}
                >
                  {securityPolicy.emergencyLockdown ? 'Lift' : 'Lockdown'}
                </button>
              </div>

              {/* Active Running Tasks */}
              {activeRunningTasks.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-sky-500" />
                      Active Running Tasks ({activeRunningTasks.length})
                    </h4>
                    <button
                      type="button"
                      onClick={onCancelAllTasks}
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Cancel All
                    </button>
                  </div>
                  <div className="space-y-2">
                    {activeRunningTasks.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {task.label}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                            {task.agentName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCancelTask(task.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Security Approvals */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                    Security Approval Queue ({pendingSecApprovals.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onJumpToMode('security');
                    }}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Open Security
                  </button>
                </div>
                {pendingSecApprovals.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No sensitive actions awaiting approval.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {pendingSecApprovals.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {req.actionSummary}
                          </p>
                          <p className="text-slate-600 dark:text-slate-400 font-mono-tabular">
                            {req.sourceAgent} · Risk: {req.riskLevel}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onApproveSecurityRequest(req.id)}
                            className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => onDenySecurityRequest(req.id)}
                            className="px-3 py-1 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 font-semibold"
                          >
                            Deny
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Automation Attention Alerts */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-violet-500" />
                    Automation Attention Alerts ({unreadAlerts.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onJumpToMode('automation');
                    }}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Open Automation
                  </button>
                </div>
                {unreadAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All automation notifications are clear.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {unreadAlerts.map((alert) => (
                      <div
                        key={alert.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2 text-xs"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">{alert.title}</p>
                        <p className="text-slate-600 dark:text-slate-400">{alert.message}</p>
                        <div className="flex items-center gap-2">
                          {alert.pendingAction && (
                            <button
                              type="button"
                              onClick={() => onApproveAlert(alert)}
                              className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-semibold"
                            >
                              Approve &amp; Run
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDismissAlert(alert.id)}
                            className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pending Comms Drafts */}
              {openDrafts.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Pending Outbound Drafts ({openDrafts.length})
                  </h4>
                  {openDrafts.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        onJumpToMode('comms');
                      }}
                      className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs hover:border-indigo-400 transition-colors"
                    >
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {d.channel.toUpperCase()} to {d.recipientName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">{d.subject}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
