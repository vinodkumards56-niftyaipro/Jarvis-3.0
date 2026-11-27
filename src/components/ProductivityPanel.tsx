import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckSquare,
  CloudSun,
  Crosshair,
  FileText,
  FolderOpen,
  Home,
  Inbox,
  Loader2,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  CalendarReminder,
  InboxMessage,
  JarvisSettings,
  KnowledgeNote,
  SmartDevice,
  TodoItem,
  VirtualFile,
} from '../types/jarvis';
import { sanitizeFileName } from '../lib/jarvisStore';
import { routeEmailTriage } from '../lib/aiBrainRouter';
import { pickLocationFromDevice } from '../lib/deviceLocation';
import type { LocationPickerTarget } from './DeviceLocationModal';

interface ProductivityPanelProps {
  todos: TodoItem[];
  onAddTodo: (title: string, priority: TodoItem['priority']) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
  reminders: CalendarReminder[];
  onAddReminder: (title: string, when: string) => void;
  onDeleteReminder: (id: string) => void;
  notes: KnowledgeNote[];
  onAddNote: (title: string, content: string, tag: string) => void;
  onDeleteNote: (id: string) => void;
  devices: SmartDevice[];
  onToggleDevice: (entityId: string) => void;
  onSetBrightness: (entityId: string, pct: number) => void;
  inbox: InboxMessage[];
  onAddInboxMessage: (msg: Omit<InboxMessage, 'id' | 'timestamp'>) => void;
  files: VirtualFile[];
  onSaveFile: (folder: VirtualFile['folder'], name: string, content: string) => string | null;
  onDeleteFile: (id: string) => void;
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  onActivateProtocol: (protocol: JarvisSettings['activeProtocol']) => void;
  onOpenLocationPicker: (target: LocationPickerTarget) => void;
}

type ProductivitySubTab = 'tasks' | 'smarthome' | 'inbox' | 'tools' | 'files';

export const ProductivityPanel: React.FC<ProductivityPanelProps> = ({
  todos,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  reminders,
  onAddReminder,
  onDeleteReminder,
  notes,
  onAddNote,
  onDeleteNote,
  devices,
  onToggleDevice,
  onSetBrightness,
  inbox,
  onAddInboxMessage,
  files,
  onSaveFile,
  onDeleteFile,
  settings,
  onUpdateSettings,
  onActivateProtocol,
  onOpenLocationPicker,
}) => {
  const [subTab, setSubTab] = useState<ProductivitySubTab>('tasks');

  // Task / Reminder / Note inputs
  const [todoTitle, setTodoTitle] = useState('');
  const [todoPriority, setTodoPriority] = useState<TodoItem['priority']>('medium');
  const [remTitle, setRemTitle] = useState('');
  const [remWhen, setRemWhen] = useState('Tomorrow 9:00 AM');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTag, setNoteTag] = useState('general');

  // Email triage state
  const [selectedMsgId, setSelectedMsgId] = useState<string>(inbox[0]?.id ?? '');
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<{
    priority: string;
    summary: string;
    actionItems: string[];
    suggestedReplies: string[];
  } | null>(null);
  const [customEmailSubject, setCustomEmailSubject] = useState('');
  const [customEmailBody, setCustomEmailBody] = useState('');

  // Live external tools state
  const [cryptoData, setCryptoData] = useState<Record<string, { usd: number; usd_24h_change?: number }> | null>(null);
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [cryptoError, setCryptoError] = useState<string | null>(null);

  const [commuteOrigin, setCommuteOrigin] = useState(settings.commuteHomeAddress);
  const [commuteDest, setCommuteDest] = useState(settings.commuteWorkAddress);
  const [commuteMode, setCommuteMode] = useState(settings.commuteMode);
  const [commuteResult, setCommuteResult] = useState<any>(null);
  const [commuteLoading, setCommuteLoading] = useState(false);
  const [commuteError, setCommuteError] = useState<string | null>(null);
  const [locatingTarget, setLocatingTarget] = useState<'origin' | 'dest' | 'weather' | null>(null);

  const [weatherLoc, setWeatherLoc] = useState(
    settings.deviceLocation?.city || settings.deviceLocation?.formattedAddress || 'London',
  );
  const [weatherResult, setWeatherResult] = useState<any>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  useEffect(() => {
    setCommuteOrigin(settings.commuteHomeAddress);
  }, [settings.commuteHomeAddress]);

  useEffect(() => {
    setCommuteDest(settings.commuteWorkAddress);
  }, [settings.commuteWorkAddress]);

  useEffect(() => {
    if (settings.deviceLocation) {
      setWeatherLoc(settings.deviceLocation.city || settings.deviceLocation.formattedAddress);
    }
  }, [settings.deviceLocation]);

  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiResult, setWikiResult] = useState<{ title: string; extract: string; url?: string } | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiError, setWikiError] = useState<string | null>(null);

  // Sandboxed Phone Storage state
  const [activeFolder, setActiveFolder] = useState<VirtualFile['folder']>('Documents');
  const [newFileName, setNewFileName] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(files[0]?.id ?? null);

  const runEmailTriage = async (emailText: string) => {
    setTriageLoading(true);
    setTriageError(null);
    setTriageResult(null);
    try {
      const data = await routeEmailTriage({ settings, emailContent: emailText });
      setTriageResult({
        priority: String(data.priority ?? 'important'),
        summary: String(data.summary ?? ''),
        actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
        suggestedReplies: Array.isArray(data.suggestedReplies) ? data.suggestedReplies : [],
      });
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : 'Unable to triage email.');
    } finally {
      setTriageLoading(false);
    }
  };

  const fetchCrypto = async () => {
    setCryptoLoading(true);
    setCryptoError(null);
    try {
      const res = await fetch('/api/tools/crypto');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load crypto prices.');
      setCryptoData(data.prices ?? null);
    } catch (err) {
      setCryptoError(err instanceof Error ? err.message : 'Failed to load crypto prices.');
    } finally {
      setCryptoLoading(false);
    }
  };

  const fetchCommute = async () => {
    if (!commuteOrigin.trim() || !commuteDest.trim()) return;
    setCommuteLoading(true);
    setCommuteError(null);
    try {
      const res = await fetch(
        `/api/tools/commute?origin=${encodeURIComponent(commuteOrigin)}&destination=${encodeURIComponent(commuteDest)}&mode=${encodeURIComponent(commuteMode)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Commute calculation failed.');
      setCommuteResult(data);
    } catch (err) {
      setCommuteError(err instanceof Error ? err.message : 'Commute calculation failed.');
    } finally {
      setCommuteLoading(false);
    }
  };

  const fetchWeather = async (override?: { location: string; lat?: number; lng?: number }) => {
    const queryLoc = (override?.location ?? weatherLoc).trim();
    if (!queryLoc && override?.lat === undefined) return;
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const params = new URLSearchParams();
      if (queryLoc) params.set('location', queryLoc);
      if (override?.lat !== undefined && override?.lng !== undefined) {
        params.set('lat', String(override.lat));
        params.set('lng', String(override.lng));
      } else if (
        settings.deviceLocation &&
        (queryLoc === settings.deviceLocation.city ||
          queryLoc === settings.deviceLocation.formattedAddress)
      ) {
        params.set('lat', String(settings.deviceLocation.lat));
        params.set('lng', String(settings.deviceLocation.lng));
      }
      const res = await fetch(`/api/tools/weather?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Weather lookup failed.');
      setWeatherResult(data);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Weather lookup failed.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleUseDeviceGps = async (field: 'origin' | 'dest' | 'weather') => {
    setLocatingTarget(field);
    if (field === 'weather') setWeatherError(null);
    else setCommuteError(null);
    try {
      const loc = await pickLocationFromDevice();
      onUpdateSettings({ deviceLocation: loc });
      if (field === 'origin') {
        setCommuteOrigin(loc.formattedAddress);
      } else if (field === 'dest') {
        setCommuteDest(loc.formattedAddress);
      } else {
        const label = loc.city || loc.formattedAddress;
        setWeatherLoc(label);
        await fetchWeather({ location: label, lat: loc.lat, lng: loc.lng });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read location from your device.';
      if (field === 'weather') setWeatherError(msg);
      else setCommuteError(msg);
    } finally {
      setLocatingTarget(null);
    }
  };

  const fetchWiki = async () => {
    if (!wikiQuery.trim()) return;
    setWikiLoading(true);
    setWikiError(null);
    try {
      const res = await fetch(`/api/tools/wiki?q=${encodeURIComponent(wikiQuery)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Wikipedia search failed.');
      setWikiResult(data);
    } catch (err) {
      setWikiError(err instanceof Error ? err.message : 'Wikipedia search failed.');
    } finally {
      setWikiLoading(false);
    }
  };

  const folderFiles = files.filter((f) => f.folder === activeFolder);
  const selectedFile = files.find((f) => f.id === selectedFileId) ?? folderFiles[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Productivity & Control Hub
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tasks, reminders, knowledge vault, smart home, executive inbox triage, live tools, and sandboxed files
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'tasks', label: 'Tasks & Notes' },
              { id: 'smarthome', label: 'Smart Home' },
              { id: 'inbox', label: 'Inbox & Triage' },
              { id: 'tools', label: 'Live Tools' },
              { id: 'files', label: 'File Storage' },
            ] as { id: ProductivitySubTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Tasks, Reminders & Notes */}
      {subTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* To-Do List */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-sky-500" />
                To-Do List
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {todos.filter((t) => !t.completed).length} open
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!todoTitle.trim()) return;
                onAddTodo(todoTitle.trim(), todoPriority);
                setTodoTitle('');
              }}
              className="space-y-2"
            >
              <input
                type="text"
                value={todoTitle}
                onChange={(e) => setTodoTitle(e.target.value)}
                placeholder="Add a task..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <select
                  value={todoPriority}
                  onChange={(e) => setTodoPriority(e.target.value as TodoItem['priority'])}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="high">High Priority</option>
                  <option value="medium">Medium Priority</option>
                  <option value="low">Low Priority</option>
                </select>
                <button
                  type="submit"
                  className="flex-1 h-9 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Task
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {todos.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No tasks yet. Add one above or run a Brain Dump from the HUD.
                </p>
              ) : (
                todos.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleTodo(item.id)}
                      className="flex items-start gap-2.5 text-left min-w-0"
                    >
                      {item.completed ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div
                          className={`text-sm ${
                            item.completed
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                          Priority: {item.priority}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTodo(item.id)}
                      aria-label="Delete task"
                      className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Calendar Reminders */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <Calendar className="w-4 h-4 text-sky-500" />
                Calendar Reminders
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {reminders.length} scheduled
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!remTitle.trim()) return;
                onAddReminder(remTitle.trim(), remWhen.trim() || 'Today');
                setRemTitle('');
              }}
              className="space-y-2"
            >
              <input
                type="text"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Reminder title..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={remWhen}
                  onChange={(e) => setRemWhen(e.target.value)}
                  placeholder="When (e.g. Today 4 PM)"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Schedule
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {reminders.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No upcoming reminders scheduled.
                </p>
              ) : (
                reminders.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {r.title}
                      </div>
                      <div className="text-xs font-mono-tabular text-sky-600 dark:text-sky-400">
                        {r.when}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteReminder(r.id)}
                      aria-label="Delete reminder"
                      className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Knowledge Notes */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <StickyNote className="w-4 h-4 text-sky-500" />
                Knowledge Notes
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {notes.length} notes
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteTitle.trim() && !noteContent.trim()) return;
                onAddNote(noteTitle.trim() || 'Quick Note', noteContent.trim(), noteTag.trim() || 'general');
                setNoteTitle('');
                setNoteContent('');
              }}
              className="space-y-2"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title..."
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={noteTag}
                  onChange={(e) => setNoteTag(e.target.value)}
                  placeholder="Tag"
                  className="w-24 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                rows={2}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Note details..."
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="w-full h-9 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Note
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {notes.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No knowledge notes saved yet.
                </p>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {n.title}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 whitespace-pre-wrap">
                        {n.content}
                      </p>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Category: {n.tag}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(n.id)}
                      aria-label="Delete note"
                      className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Smart Home Control & Protocols */}
      {subTab === 'smarthome' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                  <Home className="w-4 h-4 text-sky-500" />
                  Smart Home Entities
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Control lights, switches, and Home Assistant scenes directly or via voice commands
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {devices.filter((d) => d.isOn).length}/{devices.length} active
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {devices.map((dev) => (
                <div key={dev.entityId} className="py-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {dev.friendlyName}
                      </div>
                      <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {dev.entityId} · {dev.type}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleDevice(dev.entityId)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        dev.isOn
                          ? 'bg-sky-600 text-white hover:bg-sky-700'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {dev.isOn ? 'Turn Off' : 'Turn On'}
                    </button>
                  </div>

                  {dev.type === 'light' && (
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 w-20">
                        Brightness
                      </span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={dev.brightnessPct}
                        disabled={!dev.isOn}
                        onChange={(e) => onSetBrightness(dev.entityId, Number(e.target.value))}
                        className="flex-1 accent-sky-600"
                      />
                      <span className="text-xs font-mono-tabular text-slate-700 dark:text-slate-300 w-10 text-right">
                        {dev.isOn ? `${dev.brightnessPct}%` : '0%'}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Autonomous Hardware Protocols
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switch workspace posture, lighting presets, and assistant behavior in one tap
              </p>
            </div>
            <div className="space-y-2.5">
              {(
                [
                  {
                    id: 'nominal',
                    title: 'Nominal Protocol',
                    desc: 'Balanced workspace lighting and standard assistant cadence',
                  },
                  {
                    id: 'study',
                    title: 'Study Protocol',
                    desc: 'Focused desk lamp lighting, distraction suppression, concise study replies',
                  },
                  {
                    id: 'work',
                    title: 'Work Protocol',
                    desc: 'Bright studio desk preset and executive briefing posture',
                  },
                  {
                    id: 'night',
                    title: 'Night Protocol',
                    desc: 'Low ambient brightness and quiet evening wrap-up mode',
                  },
                  {
                    id: 'cinema',
                    title: 'Cinema Protocol',
                    desc: 'Dim room lights, engage cinema scene and audio monitors',
                  },
                ] as { id: JarvisSettings['activeProtocol']; title: string; desc: string }[]
              ).map((p) => {
                const active = settings.activeProtocol === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onActivateProtocol(p.id)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-colors ${
                      active
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {p.title}
                      </span>
                      <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
                        {active ? 'Active' : 'Activate'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{p.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. Executive Inbox & Email Triage */}
      {subTab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <Inbox className="w-4 h-4 text-sky-500" />
                Unified Inbox ({inbox.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Email & SMS stream
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {inbox.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMsgId(m.id);
                    setTriageResult(null);
                  }}
                  className={`w-full text-left py-3 px-3 rounded-lg transition-colors ${
                    selectedMsgId === m.id
                      ? 'bg-slate-100 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {m.sender}
                    </span>
                    <span className="font-mono-tabular shrink-0">
                      {m.kind.toUpperCase()} · {m.timestamp}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                    {m.subject}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                    {m.body}
                  </p>
                </button>
              ))}
            </div>

            {/* Add custom email for live triage */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customEmailBody.trim()) return;
                onAddInboxMessage({
                  kind: 'email',
                  sender: 'Pasted Message',
                  subject: customEmailSubject.trim() || 'Executive Triage Item',
                  body: customEmailBody.trim(),
                });
                setCustomEmailSubject('');
                setCustomEmailBody('');
              }}
              className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2"
            >
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Paste a real email to triage
              </div>
              <input
                type="text"
                value={customEmailSubject}
                onChange={(e) => setCustomEmailSubject(e.target.value)}
                placeholder="Subject line..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <textarea
                rows={2}
                value={customEmailBody}
                onChange={(e) => setCustomEmailBody(e.target.value)}
                placeholder="Paste email body..."
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                Add to Inbox
              </button>
            </form>
          </div>

          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            {(() => {
              const active = inbox.find((m) => m.id === selectedMsgId) ?? inbox[0];
              if (!active) {
                return (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Select a message to inspect and run AI triage.
                  </p>
                );
              }
              return (
                <>
                  <div className="space-y-1 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      From: {active.sender} · {active.timestamp}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {active.subject}
                    </h3>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {active.body}
                  </p>

                  <button
                    type="button"
                    disabled={triageLoading}
                    onClick={() =>
                      void runEmailTriage(`From: ${active.sender}\nSubject: ${active.subject}\n\n${active.body}`)
                    }
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-2 disabled:opacity-40"
                  >
                    {triageLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Run Executive Email Triage
                  </button>

                  {triageError && (
                    <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                      {triageError}
                    </div>
                  )}

                  {triageResult && (
                    <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Triage Assessment
                        </span>
                        <span className="font-mono-tabular uppercase font-semibold text-sky-600 dark:text-sky-400">
                          {triageResult.priority}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        {triageResult.summary}
                      </p>
                      {triageResult.actionItems.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                            Action Items
                          </div>
                          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                            {triageResult.actionItems.map((a, idx) => (
                              <li key={idx}>• {a}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {triageResult.suggestedReplies.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                            Suggested Replies
                          </div>
                          <div className="space-y-1.5">
                            {triageResult.suggestedReplies.map((rep, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300"
                              >
                                {rep}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* 4. Live Tools (Crypto, Commute, Weather, Wikipedia) */}
      {subTab === 'tools' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Crypto Market Tracker */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-sky-500" />
                Live Crypto Markets
              </h2>
              <button
                type="button"
                disabled={cryptoLoading}
                onClick={() => void fetchCrypto()}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                {cryptoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Fetch Live
              </button>
            </div>
            {cryptoError && <p className="text-xs text-rose-500">{cryptoError}</p>}
            {cryptoData ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono-tabular text-xs">
                {Object.entries(cryptoData).map(([coin, info]) => {
                  const change = info.usd_24h_change ?? 0;
                  return (
                    <div key={coin} className="py-2.5 flex items-center justify-between">
                      <span className="capitalize font-medium text-slate-900 dark:text-slate-100">
                        {coin}
                      </span>
                      <div className="flex items-center gap-4">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          ${Number(info.usd).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                        </span>
                        <span className={change >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {change >= 0 ? '+' : ''}
                          {change.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click "Fetch Live" to pull real-time BTC, ETH, SOL, BNB, XRP, and DOGE quotes via HTTPS CoinGecko proxy.
              </p>
            )}
          </div>

          {/* Commute & Traffic ETA */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-sky-500" />
              Commute & Traffic Planner
            </h2>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={commuteOrigin}
                  onChange={(e) => setCommuteOrigin(e.target.value)}
                  placeholder="Origin city or address"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={locatingTarget !== null}
                  onClick={() => void handleUseDeviceGps('origin')}
                  title="Use current device GPS as origin"
                  aria-label="Use current device GPS as origin"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center justify-center disabled:opacity-40"
                >
                  {locatingTarget === 'origin' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLocationPicker('commuteOrigin')}
                  title="Pick origin on map"
                  aria-label="Pick origin on map"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center justify-center"
                >
                  <MapPin className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={commuteDest}
                  onChange={(e) => setCommuteDest(e.target.value)}
                  placeholder="Destination city or address"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => onOpenLocationPicker('commuteDest')}
                  title="Pick destination on map"
                  aria-label="Pick destination on map"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center justify-center"
                >
                  <MapPin className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={commuteMode}
                  onChange={(e) => setCommuteMode(e.target.value as JarvisSettings['commuteMode'])}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="driving">Driving</option>
                  <option value="walking">Walking</option>
                  <option value="cycling">Cycling</option>
                  <option value="transit">Transit</option>
                </select>
                <button
                  type="button"
                  disabled={commuteLoading}
                  onClick={() => void fetchCommute()}
                  className="flex-1 h-9 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  {commuteLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Calculate ETA
                </button>
              </div>
            </div>
            {commuteError && <p className="text-xs text-rose-500">{commuteError}</p>}
            {commuteResult && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="font-mono-tabular text-base font-semibold text-slate-900 dark:text-slate-100">
                  {commuteResult.durationMinutes} min · {commuteResult.distanceKm} km
                </div>
                <div className="text-slate-500 dark:text-slate-400 capitalize">
                  Traffic condition: {commuteResult.trafficSeverity}
                </div>
              </div>
            )}
          </div>

          {/* Live Weather */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <CloudSun className="w-4 h-4 text-sky-500" />
              Global Weather Briefing
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchWeather();
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={weatherLoc}
                onChange={(e) => setWeatherLoc(e.target.value)}
                placeholder="City (e.g. London, Tokyo, New York)"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={locatingTarget !== null}
                onClick={() => void handleUseDeviceGps('weather')}
                title="Use my device GPS location for weather"
                aria-label="Use my device GPS location for weather"
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center justify-center disabled:opacity-40"
              >
                {locatingTarget === 'weather' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                ) : (
                  <Crosshair className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenLocationPicker('weather')}
                title="Pick weather location on map"
                aria-label="Pick weather location on map"
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center justify-center"
              >
                <MapPin className="w-3.5 h-3.5" />
              </button>
              <button
                type="submit"
                disabled={weatherLoading}
                className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                {weatherLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Check
              </button>
            </form>
            {weatherError && <p className="text-xs text-rose-500">{weatherError}</p>}
            {weatherResult && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="text-base font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                  {weatherResult.location}: {weatherResult.tempC}°C ({weatherResult.condition})
                </div>
                <div className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                  Feels like {weatherResult.feelsLikeC}°C · Humidity {weatherResult.humidity}% · Wind {weatherResult.windKmph} km/h
                </div>
              </div>
            )}
          </div>

          {/* Wikipedia Research */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-sky-500" />
              Wikipedia Instant Research
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchWiki();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={wikiQuery}
                onChange={(e) => setWikiQuery(e.target.value)}
                placeholder="Search any topic (e.g. Arc reactor, Quantum entanglement)"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={wikiLoading}
                className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                {wikiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Lookup
              </button>
            </form>
            {wikiError && <p className="text-xs text-rose-500">{wikiError}</p>}
            {wikiResult && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {wikiResult.title}
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {wikiResult.extract}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Sandboxed File Storage */}
      {subTab === 'files' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-sky-500" />
                Sandboxed Storage
              </h2>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['Documents', 'Download', 'Notes'] as VirtualFile['folder'][]).map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => setActiveFolder(folder)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                      activeFolder === folder
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {folder}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {folderFiles.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No files in {activeFolder}. Create one below.
                </p>
              ) : (
                folderFiles.map((f) => (
                  <div
                    key={f.id}
                    className={`py-2.5 px-2 rounded-lg flex items-center justify-between gap-2 ${
                      selectedFile?.id === f.id ? 'bg-slate-100 dark:bg-slate-800/80' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedFileId(f.id)}
                      className="flex items-center gap-2 text-left min-w-0 flex-1"
                    >
                      <FileText className="w-4 h-4 text-sky-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {f.name}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-400">
                          {f.content.length} chars
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteFile(f.id)}
                      aria-label="Delete file"
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFileError(null);
                const clean = sanitizeFileName(newFileName);
                if (!clean) {
                  setFileError('Invalid filename. Path separators (/, \\, ..) are blocked.');
                  return;
                }
                const err = onSaveFile(activeFolder, clean, newFileContent);
                if (err) {
                  setFileError(err);
                  return;
                }
                setNewFileName('');
                setNewFileContent('');
              }}
              className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2"
            >
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Create or update file in {activeFolder}
              </div>
              <input
                type="text"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="Filename (e.g. meeting_notes.md)"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <textarea
                rows={3}
                value={newFileContent}
                onChange={(e) => setNewFileContent(e.target.value)}
                placeholder="File contents..."
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
              />
              {fileError && <p className="text-xs text-rose-500">{fileError}</p>}
              <button
                type="submit"
                className="w-full h-9 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium"
              >
                Save to {activeFolder}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            {selectedFile ? (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {selectedFile.folder}/{selectedFile.name}
                    </h3>
                    <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                      Updated {new Date(selectedFile.updatedAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <pre className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono-tabular text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-x-auto min-h-[220px]">
                  {selectedFile.content || '(Empty file)'}
                </pre>
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Select a file on the left to inspect its contents.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
