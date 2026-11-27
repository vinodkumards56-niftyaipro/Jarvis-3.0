import React, { Component, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calendar,
  CheckCircle2,
  Cloud,
  CloudUpload,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  createRealCalendarEvent,
  ensureCloudUserProfile,
  fetchGoogleDocText,
  fetchRecentDriveFiles,
  fetchRecentGmailMessages,
  fetchUpcomingCalendarEvents,
  sendRealGmailMessage,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
  subscribeCloudMemoryRecords,
  upsertCloudMemoryRecord,
  type CloudMemoryRecord,
  type WorkspaceCalendarEvent,
  type WorkspaceDriveFile,
  type WorkspaceGmailItem,
} from '../lib/firebaseWorkspace';
import type {
  MemoryPreference,
  ProjectMemoryContext,
  TodoItem,
} from '../types/jarvis';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class CloudErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Cloud sync error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-5 space-y-2 text-xs text-rose-800 dark:text-rose-200">
          <p className="font-semibold">Cloud Sync encountered an error</p>
          <p className="font-mono break-all">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface WorkspaceAndCloudHubProps {
  user: User | null;
  accessToken: string | null;
  onAuthUpdated: (user: User | null, token: string | null) => void;
  themeMode: 'light' | 'dark';
  preferences: MemoryPreference[];
  projects: ProjectMemoryContext[];
  todos: TodoItem[];
  onImportEmailToMemory: (email: WorkspaceGmailItem) => void;
  onImportCalendarToReminders: (events: WorkspaceCalendarEvent[]) => void;
  onImportGoogleDocToStudio: (doc: { title: string; text: string }) => void;
}

const WorkspaceAndCloudHubInner: React.FC<WorkspaceAndCloudHubProps> = ({
  user,
  accessToken,
  onAuthUpdated,
  themeMode,
  preferences,
  projects,
  todos,
  onImportEmailToMemory,
  onImportCalendarToReminders,
  onImportGoogleDocToStudio,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'cloud' | 'gmail' | 'calendar' | 'drive'>(
    'cloud',
  );
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  // Firestore Cloud Sync state
  const [cloudRecords, setCloudRecords] = useState<CloudMemoryRecord[]>([]);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Google Workspace live data state
  const [gmailItems, setGmailItems] = useState<WorkspaceGmailItem[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<WorkspaceCalendarEvent[]>([]);
  const [driveFiles, setDriveFiles] = useState<WorkspaceDriveFile[]>([]);
  const [driveQuery, setDriveQuery] = useState('');
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);

  // Gmail Compose + Mandatory Confirmation Dialog state
  const [composeOpen, setComposeOpen] = useState(false);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'send_gmail'; to: string; subject: string; body: string }
    | { kind: 'create_event'; summary: string; description: string; startIso: string; endIso: string }
    | null
  >(null);
  const [isExecutingConfirmed, setIsExecutingConfirmed] = useState(false);

  // Calendar Event creation form state
  const [eventOpen, setEventOpen] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDesc, setEventDesc] = useState('');
  const [eventDateTime, setEventDateTime] = useState(() => {
    const d = new Date(Date.now() + 3600_000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  // Subscribe to real-time Firestore cloud memory when authenticated
  useEffect(() => {
    if (!user) {
      setCloudRecords([]);
      return;
    }
    const unsub = subscribeCloudMemoryRecords(
      user.uid,
      (records) => setCloudRecords(records),
      (err) => setErrorMsg(err.message),
    );
    return () => unsub();
  }, [user]);

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    setErrorMsg(null);
    try {
      const res = await signInWithGoogleWorkspace();
      onAuthUpdated(res.user, res.accessToken);
      await ensureCloudUserProfile(res.user, themeMode);
      setInfoBanner(
        `Connected as ${res.user.displayName || res.user.email}. Cloud Sync & Google Workspace APIs are ready.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleWorkspace();
    onAuthUpdated(null, null);
    setGmailItems([]);
    setCalendarEvents([]);
    setDriveFiles([]);
    setInfoBanner('Signed out and cleared in-memory Workspace token.');
  };

  const handlePushLocalToCloud = async () => {
    if (!user) return;
    setIsSyncingCloud(true);
    setErrorMsg(null);
    try {
      await ensureCloudUserProfile(user, themeMode);
      const writes: Promise<void>[] = [];

      preferences.slice(0, 15).forEach((p) => {
        writes.push(
          upsertCloudMemoryRecord(user.uid, {
            id: p.id,
            recordType: 'preference',
            title: p.key,
            content: p.value,
            category: p.category,
            approved: p.approved,
            status: 'active',
            tags: [p.category, p.source],
          }),
        );
      });

      projects.slice(0, 10).forEach((proj) => {
        writes.push(
          upsertCloudMemoryRecord(user.uid, {
            id: proj.id,
            recordType: 'project',
            title: proj.name,
            content: `${proj.summary} | Milestone: ${proj.currentMilestone}`,
            category: 'project',
            approved: true,
            status: proj.status === 'completed' ? 'completed' : 'active',
            tags: proj.tags,
          }),
        );
      });

      todos.slice(0, 15).forEach((t) => {
        writes.push(
          upsertCloudMemoryRecord(user.uid, {
            id: t.id,
            recordType: 'task',
            title: t.title,
            content: `Priority: ${t.priority}`,
            category: t.priority,
            approved: true,
            status: t.completed ? 'completed' : 'active',
            tags: [t.priority],
          }),
        );
      });

      await Promise.all(writes);
      setInfoBanner(`Synced ${writes.length} local preferences, projects, and tasks to Firestore.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync to Firestore.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleLoadGmail = async () => {
    if (!accessToken) {
      setErrorMsg('Please sign in with Google to refresh your live Gmail access token.');
      return;
    }
    setIsLoadingWorkspace(true);
    setErrorMsg(null);
    try {
      const items = await fetchRecentGmailMessages(accessToken, 8);
      setGmailItems(items);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch Gmail messages.');
    } finally {
      setIsLoadingWorkspace(false);
    }
  };

  const handleLoadCalendar = async () => {
    if (!accessToken) {
      setErrorMsg('Please sign in with Google to refresh your live Google Calendar access token.');
      return;
    }
    setIsLoadingWorkspace(true);
    setErrorMsg(null);
    try {
      const events = await fetchUpcomingCalendarEvents(accessToken, 8);
      setCalendarEvents(events);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch Calendar events.');
    } finally {
      setIsLoadingWorkspace(false);
    }
  };

  const handleLoadDrive = async (q = driveQuery) => {
    if (!accessToken) {
      setErrorMsg('Please sign in with Google to browse Google Drive files.');
      return;
    }
    setIsLoadingWorkspace(true);
    setErrorMsg(null);
    try {
      const files = await fetchRecentDriveFiles(accessToken, q, 10);
      setDriveFiles(files);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Drive files.');
    } finally {
      setIsLoadingWorkspace(false);
    }
  };

  const handleReadGoogleDoc = async (file: WorkspaceDriveFile) => {
    if (!accessToken) return;
    setIsLoadingWorkspace(true);
    setErrorMsg(null);
    try {
      const docData = await fetchGoogleDocText(accessToken, file.id);
      onImportGoogleDocToStudio(docData);
      setInfoBanner(`Imported Google Doc "${docData.title}" into Knowledge Studio & Long-Term Memory.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read Google Doc.');
    } finally {
      setIsLoadingWorkspace(false);
    }
  };

  const executeConfirmedWorkspaceMutation = async () => {
    if (!confirmAction || !accessToken) return;
    setIsExecutingConfirmed(true);
    setErrorMsg(null);
    try {
      if (confirmAction.kind === 'send_gmail') {
        await sendRealGmailMessage(accessToken, {
          to: confirmAction.to,
          subject: confirmAction.subject,
          body: confirmAction.body,
        });
        setInfoBanner(`Email sent via Gmail to ${confirmAction.to}.`);
        setComposeOpen(false);
        setMailTo('');
        setMailSubject('');
        setMailBody('');
      } else if (confirmAction.kind === 'create_event') {
        const created = await createRealCalendarEvent(accessToken, {
          summary: confirmAction.summary,
          description: confirmAction.description,
          startIso: confirmAction.startIso,
          endIso: confirmAction.endIso,
        });
        setCalendarEvents((prev) => [created, ...prev]);
        setInfoBanner(`Created Google Calendar event "${created.summary}".`);
        setEventOpen(false);
        setEventTitle('');
        setEventDesc('');
      }
      setConfirmAction(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Workspace operation failed.');
    } finally {
      setIsExecutingConfirmed(false);
    }
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight jarvis-gradient-text">
            Google Workspace &amp; Cloud Sync
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Sync Jarvis Long-Term Memory across devices via Firebase Firestore and connect your real Gmail, Google Calendar, Google Drive, and Google Docs with explicit confirmation before any write action.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!user || !accessToken ? (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void handleGoogleLogin()}
              className="inline-flex items-center gap-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-sm transition-all whitespace-nowrap"
            >
              <svg
                className="w-4 h-4 shrink-0"
                viewBox="0 0 48 48"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>
                {isSigningIn
                  ? 'Connecting...'
                  : user
                    ? 'Reconnect Google Workspace'
                    : 'Sign in with Google'}
              </span>
            </button>
          ) : null}

          {user && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-rose-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-500" />
              Sign Out ({user.email?.split('@')[0]})
            </button>
          )}
        </div>
      </div>

      {infoBanner && (
        <div className="animate-panel-enter rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{infoBanner}</span>
          <button type="button" onClick={() => setInfoBanner(null)} className="shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Segmented Workspace Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
        {(
          [
            { id: 'cloud', label: `Cloud Sync (${cloudRecords.length})` },
            { id: 'gmail', label: `Gmail (${gmailItems.length})` },
            { id: 'calendar', label: `Google Calendar (${calendarEvents.length})` },
            { id: 'drive', label: `Drive & Docs (${driveFiles.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === tab.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FIREBASE FIRESTORE CLOUD SYNC */}
      {activeSubTab === 'cloud' && (
        <div className="animate-panel-enter rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 shadow-md flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Multi-Device Firestore Cloud Brain
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user
                    ? `Signed in as ${user.email} · Real-time encrypted Firestore sync active.`
                    : 'Sign in with Google above to sync preferences, projects, and tasks across devices.'}
                </p>
              </div>
            </div>
            {user && (
              <button
                type="button"
                disabled={isSyncingCloud}
                onClick={() => void handlePushLocalToCloud()}
                className="jarvis-btn-chromatic px-4 py-2 rounded-xl disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {isSyncingCloud ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                Sync Local Workspace to Cloud
              </button>
            )}
          </div>

          {cloudRecords.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400">
              {user
                ? 'No records synced yet. Click "Sync Local Workspace to Cloud" to back up your Jarvis memory.'
                : 'Sign in with Google to access your multi-device cloud memory.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {cloudRecords.map((rec) => (
                <div key={rec.id} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{rec.title}</p>
                    <p className="text-slate-600 dark:text-slate-300 line-clamp-2">{rec.content}</p>
                    <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                      {rec.recordType} · {rec.category} · {rec.status}
                    </p>
                  </div>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REAL GMAIL */}
      {activeSubTab === 'gmail' && (
        <div className="animate-panel-enter rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 shadow-md flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Live Gmail Inbox &amp; Safe Compose
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Fetch real inbox messages and send replies only after your explicit confirmation.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isLoadingWorkspace}
                onClick={() => void handleLoadGmail()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-rose-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingWorkspace ? 'animate-spin' : ''}`} />
                Fetch Inbox
              </button>
              <button
                type="button"
                onClick={() => setComposeOpen((v) => !v)}
                className="jarvis-btn-chromatic px-3.5 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Compose Email
              </button>
            </div>
          </div>

          {composeOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!mailTo.trim() || !mailSubject.trim() || !mailBody.trim()) return;
                setConfirmAction({
                  kind: 'send_gmail',
                  to: mailTo.trim(),
                  subject: mailSubject.trim(),
                  body: mailBody.trim(),
                });
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="Recipient email address"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                rows={4}
                required
                value={mailBody}
                onChange={(e) => setMailBody(e.target.value)}
                placeholder="Write your email message..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="jarvis-btn-chromatic px-4 py-1.5 rounded-lg text-white text-xs font-semibold"
                >
                  Review &amp; Send via Gmail
                </button>
              </div>
            </form>
          )}

          {gmailItems.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400">
              Click &quot;Fetch Inbox&quot; after signing in with Google to load your recent Gmail threads.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {gmailItems.map((m) => (
                <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{m.subject}</p>
                    <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                      {m.from} · {m.date}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{m.snippet}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onImportEmailToMemory(m);
                      setInfoBanner(`Saved email "${m.subject}" into Long-Term Memory.`);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Save to Memory
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REAL GOOGLE CALENDAR */}
      {activeSubTab === 'calendar' && (
        <div className="animate-panel-enter rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-md flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Live Google Calendar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sync upcoming meetings into Jarvis reminders or schedule new events with confirmation.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isLoadingWorkspace}
                onClick={() => void handleLoadCalendar()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingWorkspace ? 'animate-spin' : ''}`} />
                Load Events
              </button>
              {calendarEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onImportCalendarToReminders(calendarEvents);
                    setInfoBanner(`Synced ${calendarEvents.length} Calendar events into Jarvis Reminders.`);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
                >
                  Sync to Jarvis Reminders
                </button>
              )}
              <button
                type="button"
                onClick={() => setEventOpen((v) => !v)}
                className="jarvis-btn-chromatic px-3.5 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Event
              </button>
            </div>
          </div>

          {eventOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!eventTitle.trim() || !eventDateTime) return;
                const startDate = new Date(eventDateTime);
                const endDate = new Date(startDate.getTime() + 45 * 60_000);
                setConfirmAction({
                  kind: 'create_event',
                  summary: eventTitle.trim(),
                  description: eventDesc.trim(),
                  startIso: startDate.toISOString(),
                  endIso: endDate.toISOString(),
                });
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Event title"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="datetime-local"
                required
                value={eventDateTime}
                onChange={(e) => setEventDateTime(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={eventDesc}
                onChange={(e) => setEventDesc(e.target.value)}
                placeholder="Optional notes or agenda"
                className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="md:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEventOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="jarvis-btn-chromatic px-4 py-1.5 rounded-lg text-white text-xs font-semibold"
                >
                  Review &amp; Schedule
                </button>
              </div>
            </form>
          )}

          {calendarEvents.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400">
              Click &quot;Load Events&quot; after signing in with Google to view your real upcoming schedule.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {calendarEvents.map((ev) => (
                <div key={ev.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{ev.summary}</p>
                    <p className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {ev.start ? new Date(ev.start).toLocaleString() : 'TBD'}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </p>
                  </div>
                  {ev.htmlLink && (
                    <a
                      href={ev.htmlLink}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Open
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: REAL GOOGLE DRIVE & DOCS */}
      {activeSubTab === 'drive' && (
        <div className="animate-panel-enter rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-md flex items-center justify-center shrink-0">
                <FolderOpen className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Google Drive &amp; Docs Explorer
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Browse your Drive files and import Google Docs straight into Jarvis Knowledge Studio.
                </p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLoadDrive(driveQuery);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={driveQuery}
                onChange={(e) => setDriveQuery(e.target.value)}
                placeholder="Search Drive files..."
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={isLoadingWorkspace}
                className="jarvis-btn-chromatic px-3.5 py-1.5 rounded-lg text-white text-xs font-semibold whitespace-nowrap"
              >
                {isLoadingWorkspace ? 'Loading...' : 'Search Drive'}
              </button>
            </form>
          </div>

          {driveFiles.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400">
              Click &quot;Search Drive&quot; after signing in with Google to browse your recent files and Google Docs.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {driveFiles.map((file) => {
                const isGoogleDoc = file.mimeType === 'application/vnd.google-apps.document';
                return (
                  <div key={file.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-sky-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {file.name}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          Modified {new Date(file.modifiedTime).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isGoogleDoc && (
                        <button
                          type="button"
                          disabled={isLoadingWorkspace}
                          onClick={() => void handleReadGoogleDoc(file)}
                          className="px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-xs font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap"
                        >
                          Import Doc to Memory
                        </button>
                      )}
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-500 hover:text-indigo-500"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MANDATORY EXPLICIT CONFIRMATION DIALOG FOR WORKSPACE WRITES */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
          <div className="animate-panel-enter w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Confirm Google Workspace Action
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Explicit permission required before modifying your Google account.
                </p>
              </div>
            </div>

            {confirmAction.kind === 'send_gmail' ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1.5 text-xs">
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Action:</strong> Send Gmail message
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">To:</strong> {confirmAction.to}
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Subject:</strong> {confirmAction.subject}
                </p>
                <p className="text-slate-600 dark:text-slate-400 pt-1 whitespace-pre-wrap line-clamp-4">
                  {confirmAction.body}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1.5 text-xs">
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Action:</strong> Create Google Calendar event
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Title:</strong> {confirmAction.summary}
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">Start:</strong>{' '}
                  {new Date(confirmAction.startIso).toLocaleString()}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isExecutingConfirmed}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isExecutingConfirmed}
                onClick={() => void executeConfirmedWorkspaceMutation()}
                className="jarvis-btn-chromatic px-4 py-2 rounded-xl disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {isExecutingConfirmed && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm &amp; Execute
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export const WorkspaceAndCloudHub: React.FC<WorkspaceAndCloudHubProps> = (props) => (
  <CloudErrorBoundary>
    <WorkspaceAndCloudHubInner {...props} />
  </CloudErrorBoundary>
);
