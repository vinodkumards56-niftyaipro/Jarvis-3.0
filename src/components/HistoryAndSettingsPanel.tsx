import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Crosshair,
  Download,
  Fingerprint,
  HardDrive,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  GemmaRuntimeState,
  JarvisSettings,
  TaskHistoryEntry,
} from '../types/jarvis';
import {
  VOICE_PROFILES,
  isNeuralVoiceEnabled,
  setNeuralVoiceEnabled,
  speakText,
} from '../lib/voiceEngine';
import { getActiveBrainLabel } from '../lib/aiBrainRouter';
import { formatCoordinates, pickLocationFromDevice } from '../lib/deviceLocation';
import {
  downloadJarvisBackupJson,
  importJarvisBackupJson,
} from '../lib/workspaceBackup';
import { PWAInstallButton } from './PWAInstallBanner';
import type { LocationPickerTarget } from './DeviceLocationModal';

interface HistoryPanelProps {
  history: TaskHistoryEntry[];
  onClearHistory: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({ history, onClearHistory }) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'cancelled' | 'failed'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = history.filter((item) => {
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchesQuery =
      !query.trim() || item.goal.toLowerCase().includes(query.trim().toLowerCase());
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Task Execution History
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Audit trail of completed, cancelled, and replayed Agent Mode runs
          </p>
        </div>
        <button
          type="button"
          disabled={history.length === 0}
          onClick={onClearHistory}
          className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear History
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search past agent goals..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['all', 'success', 'cancelled', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center space-y-1">
            <Clock className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No task runs recorded yet
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Run an autonomous goal or replay a memorized skill in Workspace -&gt; Agent Mode to populate history.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((entry) => {
              const isOpen = expandedId === entry.id;
              return (
                <div key={entry.id} className="py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : entry.id)}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {entry.goal}
                        </div>
                        <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                          {new Date(entry.startedAt).toLocaleString()} · {entry.steps} steps
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold uppercase shrink-0 ${
                        entry.status === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : entry.status === 'cancelled'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {entry.status}
                    </span>
                  </button>

                  {isOpen && entry.logs.length > 0 && (
                    <div className="mt-3 ml-6 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono-tabular text-xs text-slate-600 dark:text-slate-400 space-y-1">
                      {entry.logs.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface SettingsPanelProps {
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  onResetAllData: () => void;
  gemmaState: GemmaRuntimeState;
  onOpenBrainModal: () => void;
  onOpenLocationPicker: (target: LocationPickerTarget) => void;
  onOpenVoiceLock: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onUpdateSettings,
  onResetAllData,
  gemmaState,
  onOpenBrainModal,
  onOpenLocationPicker,
  onOpenVoiceLock,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [neuralVoiceOn, setNeuralVoiceOn] = useState<boolean>(() => isNeuralVoiceEnabled());
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement | null>(null);

  const handleExportBackup = () => {
    setBackupError(null);
    const { keyCount, filename } = downloadJarvisBackupJson();
    setBackupMessage(`Exported ${keyCount} Jarvis workspace collections to ${filename}.`);
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError(null);
    setBackupMessage(null);
    try {
      const text = await file.text();
      const { restoredCount, exportedAt } = importJarvisBackupJson(text);
      setBackupMessage(
        `Restored ${restoredCount} collections from backup (${new Date(exportedAt).toLocaleString()}). Reloading workspace...`,
      );
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to import backup file.');
    }
  };

  const handleQuickDeviceGps = async () => {
    setDetectingGps(true);
    setGpsError(null);
    try {
      const loc = await pickLocationFromDevice();
      onUpdateSettings({ deviceLocation: loc });
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'Unable to read device GPS.');
    } finally {
      setDetectingGps(false);
    }
  };

  const toggleRow = (
    label: string,
    description: string,
    checked: boolean,
    onChange: (next: boolean) => void,
  ) => (
    <div className="py-3 flex items-center justify-between gap-4">
      <div>
        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{label}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
          checked ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Settings & Preferences
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Offline AI brain (Gemma 4 E2B & Ollama), HUD visuals, voice profiles, proactive triggers, commute defaults, and security controls
        </p>
      </div>

      {/* Offline Brain & Model Selection Banner Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-500" />
            AI Brain & Offline Models
          </h2>
          <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
            Active: {getActiveBrainLabel(settings)} ·{' '}
            {gemmaState.status === 'ready'
              ? `Loaded (${gemmaState.device?.toUpperCase()})`
              : gemmaState.status === 'downloading'
                ? `Downloading ${gemmaState.progress}%`
                : `${gemmaState.cachedModelIds.length} offline model(s) cached`}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Download Gemma 4 E2B directly inside Jarvis, switch between Gemma 4 / 3n / 3 variants, or connect your local Ollama server.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenBrainModal}
          className="px-4 py-2.5 rounded-lg jarvis-btn-chromatic text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Manage Gemma & Ollama Models
        </button>
      </div>

      {/* Full Workspace Backup (A4) & Installable App (B5) Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-indigo-500" />
              Full Workspace Backup & Restore
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Export every Jarvis memory, setting, skill, routine, task, and security policy to one JSON file, or restore a previous backup anytime.
            </p>
            {backupMessage && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {backupMessage}
              </p>
            )}
            {backupError && <p className="text-xs text-rose-500 pt-1">{backupError}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="px-3.5 py-2 rounded-lg jarvis-btn-chromatic text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Backup JSON
            </button>
            <input
              ref={backupFileRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportBackupFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupFileRef.current?.click()}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-500" />
              Import Backup JSON
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-fuchsia-500" />
              Install Jarvis App (PWA)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Install Jarvis directly to your desktop or home screen for standalone window mode, instant launch, and cached offline resilience.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <PWAInstallButton />
            <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-sky-500" />
              Offline shell &amp; Web App Manifest ready
            </span>
          </div>
        </div>
      </div>

      {/* Device Location & Map Picker Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Navigation className="w-4 h-4 text-sky-500" />
            Device Location & GPS
          </h2>
          {settings.deviceLocation ? (
            <>
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {settings.deviceLocation.formattedAddress}
              </div>
              <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {formatCoordinates(settings.deviceLocation.lat, settings.deviceLocation.lng)}
                {settings.deviceLocation.accuracyMeters
                  ? ` · ±${settings.deviceLocation.accuracyMeters} m`
                  : ''}
                {` · Used for local weather, commute, and briefings`}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pick your live location from your device GPS or map pin for hyperlocal weather, morning briefings, and commute ETAs.
            </p>
          )}
          {gpsError && <p className="text-xs text-rose-500">{gpsError}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={detectingGps}
            onClick={() => void handleQuickDeviceGps()}
            className="px-3.5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            {detectingGps ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
            Use My Device GPS
          </button>
          <button
            type="button"
            onClick={() => onOpenLocationPicker('device')}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-sky-500" />
            Pick on Map
          </button>
          {settings.deviceLocation && (
            <button
              type="button"
              onClick={() => onUpdateSettings({ deviceLocation: null })}
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 hover:border-rose-300 dark:hover:border-rose-800"
              aria-label="Clear saved device location"
              title="Clear saved device location"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Owner Voice Recognition (Voice Lock) Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-sky-500" />
            Owner Voice Recognition (Voice Lock)
          </h2>
          {settings.voiceprint ? (
            <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
              {settings.voiceLockEnabled ? 'Active' : 'Paused'} · Owner: {settings.voiceprint.ownerName} · Strictness:{' '}
              <span className="capitalize">{settings.voiceLockSensitivity}</span>
            </div>
          ) : (
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Not enrolled yet — Jarvis currently accepts any speaker
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Enroll 3 short voice phrases on-device so Jarvis recognizes and responds exclusively to your voice.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {settings.voiceprint && (
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ voiceLockEnabled: !settings.voiceLockEnabled })
              }
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                settings.voiceLockEnabled
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {settings.voiceLockEnabled ? 'Lock On' : 'Lock Off'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenVoiceLock}
            className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Fingerprint className="w-4 h-4" />
            {settings.voiceprint ? 'Manage & Test Voice Lock' : 'Enroll My Voice'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Appearance & Hologram HUD */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Sliders className="w-4 h-4 text-sky-500" />
            HUD & Appearance
          </h2>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {toggleRow(
              'Dark Mode',
              'Switch between dark slate telemetry surface and crisp light surface',
              settings.darkMode,
              (darkMode) => onUpdateSettings({ darkMode }),
            )}

            <div className="py-3 space-y-2">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                HUD Avatar Style
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'arcReactor', label: 'Arc Reactor Core' },
                    { id: 'jarvis', label: 'JARVIS Hologram' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ hudStyle: opt.id })}
                    className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                      settings.hudStyle === opt.id
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="py-3 space-y-2">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Hologram Color Palette
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['cyan', 'gold', 'purple'] as const).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => onUpdateSettings({ hologramTheme: theme })}
                    className={`py-2 rounded-lg text-xs font-medium capitalize border transition-colors ${
                      settings.hologramTheme === theme
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {theme}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Voice Engine & Wake Word */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-sky-500" />
            Voice Synthesis & Wake Word
          </h2>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Voice Profile
            </label>
            <div className="flex items-center gap-2">
              <select
                value={settings.voiceProfile}
                onChange={(e) =>
                  onUpdateSettings({ voiceProfile: e.target.value as JarvisSettings['voiceProfile'] })
                }
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                <optgroup label="Male Voices">
                  {VOICE_PROFILES.filter((v) => v.gender === 'male').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({v.accent})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Female Voices">
                  {VOICE_PROFILES.filter((v) => v.gender === 'female').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({v.accent})
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                type="button"
                onClick={() =>
                  speakText(
                    'All systems are online and operating at nominal parameters, sir.',
                    settings.voiceProfile,
                  )
                }
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Test Voice
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {toggleRow(
              'Natural Neural Voice (Gemini 3.8 TTS)',
              'Use expressive lifelike neural speech when online, with automatic offline browser fallback',
              neuralVoiceOn,
              (next) => {
                setNeuralVoiceEnabled(next);
                setNeuralVoiceOn(next);
              },
            )}
            {toggleRow(
              'Spoken Voice Feedback',
              'Read HUD briefings, translations, and agent completions aloud',
              settings.voiceFeedback,
              (voiceFeedback) => onUpdateSettings({ voiceFeedback }),
            )}
            {toggleRow(
              'Always-On Wake Word ("Hey JARVIS")',
              'Listen continuously during microphone sessions and trigger on wake word',
              settings.alwaysOnWakeWord,
              (alwaysOnWakeWord) => onUpdateSettings({ alwaysOnWakeWord }),
            )}
            {toggleRow(
              'Zero-Touch Air Gestures',
              'Keep quick air-gesture media triggers enabled',
              settings.airGesturesArmed,
              (airGesturesArmed) => onUpdateSettings({ airGesturesArmed }),
            )}
          </div>
        </div>

        {/* Proactive Intelligence & Commute */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Proactive Intelligence & Commute
          </h2>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {toggleRow(
              'Morning Briefing',
              'Prepare daily tasks, weather, and inbox overview',
              settings.proactiveMorningBriefing,
              (proactiveMorningBriefing) => onUpdateSettings({ proactiveMorningBriefing }),
            )}
            {toggleRow(
              'Night Mode Prompt',
              'Suggest evening wrap-up and low-glare protocol after 10 PM',
              settings.proactiveNightMode,
              (proactiveNightMode) => onUpdateSettings({ proactiveNightMode }),
            )}
            {toggleRow(
              'Study Focus Prompt',
              'Offer Study Protocol when reading or research tasks are active',
              settings.proactiveStudyPrompt,
              (proactiveStudyPrompt) => onUpdateSettings({ proactiveStudyPrompt }),
            )}
            {toggleRow(
              'Meeting & Battery Alerts',
              'Notify ahead of scheduled reminders and low power states',
              settings.proactiveMeetingReminders && settings.proactiveBatteryAlert,
              (val) =>
                onUpdateSettings({
                  proactiveMeetingReminders: val,
                  proactiveBatteryAlert: val,
                }),
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Default Commute Locations
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={settings.commuteHomeAddress}
                onChange={(e) => onUpdateSettings({ commuteHomeAddress: e.target.value })}
                placeholder="Home address"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => onOpenLocationPicker('commuteHome')}
                title="Pick Home location from device or map"
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Pick
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={settings.commuteWorkAddress}
                onChange={(e) => onUpdateSettings({ commuteWorkAddress: e.target.value })}
                placeholder="Work address"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => onOpenLocationPicker('commuteWork')}
                title="Pick Work location from device or map"
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Pick
              </button>
            </div>
          </div>
        </div>

        {/* Security & Safety Guardrails */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-500" />
            Security & Safety Controls
          </h2>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {toggleRow(
              'Confirm Risky Agent Actions',
              'Require explicit approval before sensitive purchases, deletions, or outbound messages',
              settings.confirmRiskyActions,
              (confirmRiskyActions) => onUpdateSettings({ confirmRiskyActions }),
            )}
            {toggleRow(
              'Sentry Watch Mode',
              'Keep anti-tamper Sentry alert armed on the HUD',
              settings.sentryArmed,
              (sentryArmed) => onUpdateSettings({ sentryArmed }),
            )}
            {toggleRow(
              'Privacy Reminder Notice',
              'Remind before forwarding custom sensitive notes to cloud endpoints',
              settings.localFirstNotice,
              (localFirstNotice) => onUpdateSettings({ localFirstNotice }),
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Code Black Disarm Passphrase
            </label>
            <input
              type="password"
              value={settings.codeBlackPassphrase}
              onChange={(e) => onUpdateSettings({ codeBlackPassphrase: e.target.value })}
              placeholder="Passphrase to exit Code Black"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              AI credentials are managed securely on the server side; no API keys are stored in the browser.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Reset local workspace state
            </span>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                Reset Workspace
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetAllData();
                    setConfirmReset(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                >
                  Confirm Reset
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
