import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BrainProvider,
  GemmaRuntimeState,
  JarvisSettings,
  LocalGemmaModelId,
} from '../types/jarvis';
import {
  BROWSER_GEMMA_MODELS,
  OLLAMA_MODEL_CATALOG,
} from '../lib/modelCatalog';
import {
  type OllamaInstalledModel,
  checkOllamaConnection,
  clearGemmaOfflineCache,
  downloadAndLoadGemma,
  pullOllamaModel,
  refreshGemmaCacheStatus,
  unloadGemmaModel,
} from '../lib/localBrainEngine';

interface OfflineBrainModalProps {
  open: boolean;
  onClose: () => void;
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  gemmaState: GemmaRuntimeState;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export const OfflineBrainModal: React.FC<OfflineBrainModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  gemmaState,
}) => {
  const [tab, setTab] = useState<BrainProvider>(settings.brainProvider);
  const [ollamaUrlInput, setOllamaUrlInput] = useState(settings.ollamaBaseUrl);
  const [ollamaChecking, setOllamaChecking] = useState(false);
  const [ollamaReachable, setOllamaReachable] = useState<boolean | null>(null);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [installedOllama, setInstalledOllama] = useState<OllamaInstalledModel[]>([]);
  const [ollamaFilter, setOllamaFilter] = useState<'all' | 'Gemma 4' | 'Gemma 3' | 'Ollama Library'>('all');
  const [customOllamaTag, setCustomOllamaTag] = useState('');
  const [pullingTag, setPullingTag] = useState<string | null>(null);
  const [pullProgress, setPullProgress] = useState<{ status: string; progress: number } | null>(null);
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const runOllamaProbe = async (urlOverride?: string) => {
    const targetUrl = (urlOverride ?? ollamaUrlInput).trim() || 'http://127.0.0.1:11434';
    setOllamaChecking(true);
    setOllamaError(null);
    const result = await checkOllamaConnection(targetUrl);
    setOllamaReachable(result.reachable);
    setInstalledOllama(result.installedModels);
    setOllamaError(result.error ?? null);
    setOllamaChecking(false);
    if (result.reachable && targetUrl !== settings.ollamaBaseUrl) {
      onUpdateSettings({ ollamaBaseUrl: targetUrl });
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab(settings.brainProvider);
    setOllamaUrlInput(settings.ollamaBaseUrl);
    refreshGemmaCacheStatus();
    if (settings.brainProvider === 'ollama') {
      void runOllamaProbe(settings.ollamaBaseUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const isBusyDownloadingGemma =
    gemmaState.status === 'downloading' || gemmaState.status === 'loading';

  const handleSelectBrowserGemma = (modelId: LocalGemmaModelId, startDownload: boolean) => {
    onUpdateSettings({
      brainProvider: 'gemma-local',
      localGemmaModel: modelId,
    });
    if (startDownload) {
      downloadAndLoadGemma(modelId);
    }
  };

  const handlePullOllama = async (tag: string) => {
    const cleanTag = tag.trim();
    if (!cleanTag || pullingTag) return;
    setPullingTag(cleanTag);
    setPullProgress({ status: 'Connecting to Ollama...', progress: 0 });
    setOllamaError(null);
    try {
      await pullOllamaModel(ollamaUrlInput, cleanTag, (info) => {
        setPullProgress(info);
      });
      onUpdateSettings({
        brainProvider: 'ollama',
        ollamaBaseUrl: ollamaUrlInput.trim() || 'http://127.0.0.1:11434',
        ollamaModel: cleanTag,
      });
      await runOllamaProbe(ollamaUrlInput);
    } catch (err) {
      setOllamaError(err instanceof Error ? err.message : 'Unable to pull model via Ollama.');
    } finally {
      setPullingTag(null);
    }
  };

  const filteredOllamaCatalog =
    ollamaFilter === 'all'
      ? OLLAMA_MODEL_CATALOG
      : OLLAMA_MODEL_CATALOG.filter((m) => m.family === ollamaFilter);

  const installedNames = new Set(installedOllama.map((m) => m.name.toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Offline Brain & Model Manager
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download Gemma 4 E2B directly in Jarvis, switch Gemma variants, or connect local Ollama models
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model manager"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Provider Segmented Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(
              [
                {
                  id: 'gemma-local',
                  label: 'On-Device Gemma',
                  sub: 'In-app offline download',
                  icon: <Cpu className="w-4 h-4" />,
                },
                {
                  id: 'ollama',
                  label: 'Ollama (Local)',
                  sub: 'Gemma & Ollama library',
                  icon: <Server className="w-4 h-4" />,
                },
                {
                  id: 'gemini-cloud',
                  label: 'Gemini Cloud',
                  sub: 'Server-side default',
                  icon: <Cloud className="w-4 h-4" />,
                },
              ] as { id: BrainProvider; label: string; sub: string; icon: React.ReactNode }[]
            ).map((opt) => {
              const selected = tab === opt.id;
              const isActiveBrain = settings.brainProvider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setTab(opt.id);
                    if (opt.id === 'ollama' && ollamaReachable === null) {
                      void runOllamaProbe();
                    }
                  }}
                  className={`px-3 py-2.5 rounded-md text-left transition-colors flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={selected ? 'text-sky-600 dark:text-sky-400' : ''}>
                      {opt.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {opt.sub}
                      </div>
                    </div>
                  </div>
                  {isActiveBrain && (
                    <span className="text-[11px] font-medium text-sky-600 dark:text-sky-400 shrink-0">
                      Active
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* TAB 1: ON-DEVICE BROWSER GEMMA (GEMMA 4 E2B + VARIANTS) */}
          {tab === 'gemma-local' && (
            <div className="space-y-5">
              {/* Runtime Summary Row */}
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    On-Device Runtime ·{' '}
                    {gemmaState.webgpuSupported ? 'WebGPU Hardware Acceleration' : 'WebAssembly (CPU)'}
                  </div>
                  <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                    Status:{' '}
                    {gemmaState.status === 'ready'
                      ? `Loaded (${gemmaState.loadedModelId?.split('/')[1]}) on ${gemmaState.device?.toUpperCase()}`
                      : gemmaState.status === 'downloading'
                        ? `Downloading ${gemmaState.progress}%`
                        : gemmaState.status === 'loading'
                          ? 'Compiling ONNX runtime...'
                          : `${gemmaState.cachedModelIds.length} model(s) cached offline`}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {gemmaState.loadedModelId && (
                    <button
                      type="button"
                      onClick={() => unloadGemmaModel()}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Unload RAM
                    </button>
                  )}
                  {!confirmClearCache ? (
                    <button
                      type="button"
                      disabled={isBusyDownloadingGemma}
                      onClick={() => setConfirmClearCache(true)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Cache
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className="px-2.5 py-1.5 text-xs text-slate-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearGemmaOfflineCache();
                          setConfirmClearCache(false);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                      >
                        Confirm Clear
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Active Download Progress Bar */}
              {isBusyDownloadingGemma && (
                <div className="p-4 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400" />
                      {gemmaState.status === 'loading'
                        ? 'Initializing ONNX weights into GPU/RAM...'
                        : `Downloading ${gemmaState.downloadingModelId?.split('/')[1] ?? 'Gemma'}`}
                    </span>
                    <span className="font-mono-tabular font-semibold text-sky-700 dark:text-sky-300">
                      {gemmaState.progress}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-200"
                      style={{ width: `${Math.max(2, gemmaState.progress)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 gap-4">
                    <span className="truncate">{gemmaState.currentFile || 'Fetching files...'}</span>
                    {gemmaState.totalBytes > 0 && (
                      <span className="shrink-0">
                        {formatBytes(gemmaState.loadedBytes)} / {formatBytes(gemmaState.totalBytes)}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {gemmaState.error && (
                <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                  {gemmaState.error}
                </div>
              )}

              {/* Gemma Model Catalog */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {BROWSER_GEMMA_MODELS.map((model) => {
                  const isLoaded =
                    gemmaState.status === 'ready' && gemmaState.loadedModelId === model.id;
                  const isCached = gemmaState.cachedModelIds.includes(model.id);
                  const isSelected =
                    settings.brainProvider === 'gemma-local' &&
                    settings.localGemmaModel === model.id;
                  const isDownloadingThis =
                    isBusyDownloadingGemma && gemmaState.downloadingModelId === model.id;

                  return (
                    <div
                      key={model.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          <span>{model.name}</span>
                          {model.recommended && (
                            <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
                              · Default Offline Brain
                            </span>
                          )}
                          {isLoaded && (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              · Loaded in Memory
                            </span>
                          )}
                          {!isLoaded && isCached && (
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              · Cached Offline
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                          {model.parameters} · {model.approxDownloadSize} · {model.contextWindow} ctx ·{' '}
                          {model.multimodal ? 'Text + Vision' : 'Text'}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {model.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isLoaded ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                brainProvider: 'gemma-local',
                                localGemmaModel: model.id,
                              })
                            }
                            className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                              isSelected
                                ? 'bg-emerald-600 text-white'
                                : 'bg-sky-600 hover:bg-sky-700 text-white'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {isSelected ? 'Active Brain' : 'Use Active'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusyDownloadingGemma}
                            onClick={() => handleSelectBrowserGemma(model.id, true)}
                            className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                          >
                            {isDownloadingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            {isCached ? 'Load Offline' : 'Download & Load'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Gemma 4 Reasoning Option */}
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Gemma 4 Extended Thinking Mode
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Enable step-by-step reasoning traces on Gemma 4 E2B / E4B (slower first token)
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.gemmaEnableThinking}
                  onClick={() =>
                    onUpdateSettings({ gemmaEnableThinking: !settings.gemmaEnableThinking })
                  }
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    settings.gemmaEnableThinking
                      ? 'bg-sky-600'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      settings.gemmaEnableThinking ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: OLLAMA LOCAL MACHINE */}
          {tab === 'ollama' && (
            <div className="space-y-5">
              {/* Loopback Connection Bar */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Local Ollama Endpoint (loopback only: 127.0.0.1 / localhost)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={ollamaUrlInput}
                    onChange={(e) => setOllamaUrlInput(e.target.value)}
                    placeholder="http://127.0.0.1:11434"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={ollamaChecking}
                    onClick={() => void runOllamaProbe()}
                    className="h-10 px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {ollamaChecking ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Check Ollama
                  </button>
                </div>
                {ollamaReachable === true && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">
                    Connected to local Ollama · {installedOllama.length} installed model(s) detected.
                  </p>
                )}
                {ollamaError && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{ollamaError}</p>
                )}
              </div>

              {/* Active Pull Progress */}
              {pullingTag && pullProgress && (
                <div className="p-4 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                      Pulling {pullingTag} — {pullProgress.status}
                    </span>
                    <span className="font-mono-tabular font-semibold text-sky-700 dark:text-sky-300">
                      {pullProgress.progress}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-200"
                      style={{ width: `${Math.max(4, pullProgress.progress)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Installed Models Discovered From Local Ollama */}
              {installedOllama.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-sky-500" />
                    Installed on Your Machine ({installedOllama.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {installedOllama.map((m) => {
                      const active =
                        settings.brainProvider === 'ollama' && settings.ollamaModel === m.name;
                      return (
                        <button
                          key={m.name}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              brainProvider: 'ollama',
                              ollamaBaseUrl: ollamaUrlInput.trim() || 'http://127.0.0.1:11434',
                              ollamaModel: m.name,
                            })
                          }
                          className={`p-3 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-mono-tabular font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {m.name}
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                              {formatBytes(m.size)}
                              {m.parameterSize ? ` · ${m.parameterSize}` : ''}
                            </div>
                          </div>
                          <span className="text-xs font-medium text-sky-600 dark:text-sky-400 shrink-0">
                            {active ? 'Active' : 'Select'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Custom Ollama Model Tag Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const tag = customOllamaTag.trim();
                  if (!tag) return;
                  onUpdateSettings({
                    brainProvider: 'ollama',
                    ollamaBaseUrl: ollamaUrlInput.trim() || 'http://127.0.0.1:11434',
                    ollamaModel: tag,
                  });
                  setCustomOllamaTag('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={customOllamaTag}
                  onChange={(e) => setCustomOllamaTag(e.target.value)}
                  placeholder="Enter any custom Ollama model tag (e.g. gemma4:e2b, qwen2.5-coder:7b)"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!customOllamaTag.trim()}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  Use Tag
                </button>
                <button
                  type="button"
                  disabled={!customOllamaTag.trim() || Boolean(pullingTag)}
                  onClick={() => void handlePullOllama(customOllamaTag)}
                  className="h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium disabled:opacity-40 whitespace-nowrap"
                >
                  Pull Tag
                </button>
              </form>

              {/* Curated Gemma & Ollama Library */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Gemma & Ollama Model Library
                  </div>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {(['all', 'Gemma 4', 'Gemma 3', 'Ollama Library'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setOllamaFilter(cat)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap ${
                          ollamaFilter === cat
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {cat === 'all' ? 'All' : cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-72 overflow-y-auto">
                  {filteredOllamaCatalog.map((m) => {
                    const isInstalled =
                      installedNames.has(m.tag.toLowerCase()) ||
                      installedNames.has(`${m.tag.toLowerCase()}:latest`);
                    const isActive =
                      settings.brainProvider === 'ollama' && settings.ollamaModel === m.tag;

                    return (
                      <div
                        key={m.tag}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                            <span>{m.name}</span>
                            <span className="text-xs font-mono-tabular font-normal text-sky-600 dark:text-sky-400">
                              {m.tag}
                            </span>
                            {isInstalled && (
                              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                · Installed
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                            {m.parameters} · {m.approxDownloadSize} · {m.contextWindow} ctx ·{' '}
                            {m.multimodal ? 'Text + Vision' : 'Text'}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{m.summary}</p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                brainProvider: 'ollama',
                                ollamaBaseUrl: ollamaUrlInput.trim() || 'http://127.0.0.1:11434',
                                ollamaModel: m.tag,
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                              isActive
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isActive ? 'Selected' : 'Select'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(pullingTag)}
                            onClick={() => void handlePullOllama(m.tag)}
                            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Pull
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: GEMINI CLOUD */}
          {tab === 'gemini-cloud' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Gemini Cloud (Server-Side)
                  </div>
                  <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                    Model: gemini-4-hydrogen · Multimodal Text & Vision · Streaming SSE
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Zero local download required. All requests are authenticated on the server side.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ brainProvider: 'gemini-cloud' })}
                  className={`px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    settings.brainProvider === 'gemini-cloud'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-sky-600 hover:bg-sky-700 text-white'
                  }`}
                >
                  {settings.brainProvider === 'gemini-cloud' ? 'Active Brain' : 'Use Gemini Cloud'}
                </button>
              </div>
            </div>
          )}

          {/* Shared Fallback Policy */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Auto-Fallback to Cloud Gemini When Local Model Is Unloaded
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Keeps Jarvis responsive before Gemma 4 E2B finishes downloading. Disable for strict offline-only mode.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoFallbackToCloud && !settings.localFirstNotice}
              onClick={() =>
                onUpdateSettings({
                  autoFallbackToCloud: !settings.autoFallbackToCloud,
                  localFirstNotice: settings.autoFallbackToCloud ? settings.localFirstNotice : false,
                })
              }
              className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                settings.autoFallbackToCloud && !settings.localFirstNotice
                  ? 'bg-sky-600'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  settings.autoFallbackToCloud && !settings.localFirstNotice
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
