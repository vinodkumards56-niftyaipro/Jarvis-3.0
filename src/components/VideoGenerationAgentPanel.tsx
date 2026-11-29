import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clapperboard,
  Download,
  FileText,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  JarvisSettings,
  OfflineVideoJobRecord,
  TaskHistoryEntry,
  VideoActionStyle,
  VideoAspectRatio,
  VideoCameraMove,
  VideoGenerationMode,
  VideoStoryboardBeat,
} from '../types/jarvis';
import {
  VIDEO_STYLE_META,
  buildDeterministicStoryboard,
  deleteVideoBlobOffline,
  formatBytes,
  generateOfflineStoryboardWithGemma,
  getFileExtensionForMime,
  getVideoDimensions,
  loadVideoBlobOffline,
  prepareVideoImageFromFile,
  renderOfflineActionVideo,
  saveVideoBlobOffline,
  type PreparedVideoImage,
} from '../lib/offlineVideoEngine';
import { getGemmaState } from '../lib/localBrainEngine';
import { speakText } from '../lib/voiceEngine';

export interface QueuedVideoAction {
  kind: 'open' | 'text_to_video' | 'image_to_video';
  prompt?: string;
  nonce: number;
}

type VideoInspectorTab = 'player' | 'storyboard' | 'library';

interface VideoGenerationAgentPanelProps {
  videoHistory: OfflineVideoJobRecord[];
  onUpdateVideoHistory: (
    updater: (prev: OfflineVideoJobRecord[]) => OfflineVideoJobRecord[],
  ) => void;
  settings: JarvisSettings;
  onSaveToNotes: (title: string, content: string, tag: string) => void;
  onSaveToFiles: (folder: string, name: string, content: string) => void;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  queuedAction: QueuedVideoAction | null;
  onConsumeQueuedAction: () => void;
}

const VIDEO_MODES: { id: VideoGenerationMode; label: string; hint: string }[] = [
  {
    id: 'text_to_video',
    label: 'Text-to-Video',
    hint: 'Generate kinetic multi-beat action storyboards with procedural motion visuals and audio completely offline.',
  },
  {
    id: 'image_to_video',
    label: 'Image-to-Video',
    hint: 'Animate 1 to 4 reference images with dynamic push-ins, whip pans, impact shakes, speed lines, and audio offline.',
  },
];

const CAMERA_MOVE_OPTIONS: { id: VideoCameraMove; label: string }[] = [
  { id: 'push_in', label: 'Push-In' },
  { id: 'whip_pan', label: 'Whip Pan' },
  { id: 'impact_shake', label: 'Impact Shake' },
  { id: 'orbital_sweep', label: 'Orbital Sweep' },
  { id: 'slow_zoom', label: 'Slow Zoom' },
];

const TEXT_TO_VIDEO_PRESETS: { label: string; prompt: string; style: VideoActionStyle }[] = [
  {
    label: 'Neon Rooftop Pursuit',
    prompt:
      'High-speed rooftop sprint across rain-slicked neon towers. Leap across the gap as drones lock on. Shockwave landing on the steel catwalk. Target escapes into the midnight skyline.',
    style: 'cyber_pulse',
  },
  {
    label: 'Hypercar Tunnel Drift',
    prompt:
      'Twin-turbo hypercar launches through an underground highway tunnel. Sharp whip-pan drift through blinding amber flares. Nitro surge triggers sonic shockwave. Clean exit into dawn light.',
    style: 'cinematic_chase',
  },
  {
    label: 'Orbital Mech Drop',
    prompt:
      'Tactical drop pod breaches low orbit atmospheric cloud layer. Thrusters fire against crimson plasma drag. Heavy ground impact shatters the landing zone. Armored frame rises ready for mission.',
    style: 'tactical_hud',
  },
];

const IMAGE_TO_VIDEO_PRESETS: { label: string; prompt: string; style: VideoActionStyle }[] = [
  {
    label: 'Impact Zoom Reveal',
    prompt:
      'Lock onto primary subject. Accelerate forward with kinetic energy streaks. Strike hard with impact camera shake. Hold hero silhouette in dramatic lighting.',
    style: 'kinetic_action',
  },
  {
    label: 'Tactical Recon Sweep',
    prompt:
      'Acquire visual perimeter lock. Execute rapid horizontal recon whip-pan. Highlight key focal detail with HUD reticle pulse. Complete operational sweep.',
    style: 'tactical_hud',
  },
  {
    label: 'Epic Trailer Cut',
    prompt:
      'Slow dramatic zoom reveals the scene. Sweeping orbital motion builds momentum. Explosive beat cut delivers peak energy. Iconic finale hold.',
    style: 'epic_reveal',
  },
];

function slugifyVideoFile(title: string, ext: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return `${base || 'jarvis-action-video'}.${ext}`;
}

function buildStoryboardMarkdown(
  title: string,
  prompt: string,
  mode: VideoGenerationMode,
  style: VideoActionStyle,
  aspectRatio: VideoAspectRatio,
  durationSec: number,
  beats: VideoStoryboardBeat[],
): string {
  const lines = [
    `# ${title}`,
    '',
    `- **Mode**: ${mode === 'image_to_video' ? 'Offline Image-to-Video' : 'Offline Text-to-Video'}`,
    `- **Style**: ${VIDEO_STYLE_META[style].label}`,
    `- **Format**: ${aspectRatio} · ${durationSec}s · 100% On-Device Render`,
    `- **Prompt**: ${prompt || '(No text prompt provided)'}`,
    '',
    '## Action Storyboard Beats',
    ...beats.map(
      (b, idx) =>
        `${idx + 1}. **${b.title}** (${b.cameraMove.replace('_', ' ')}) — ${b.caption}`,
    ),
  ];
  return lines.join('\n');
}

export const VideoGenerationAgentPanel: React.FC<VideoGenerationAgentPanelProps> = ({
  videoHistory,
  onUpdateVideoHistory,
  settings,
  onSaveToNotes,
  onSaveToFiles,
  onAddHistory,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [mode, setMode] = useState<VideoGenerationMode>('text_to_video');
  const [inspectorTab, setInspectorTab] = useState<VideoInspectorTab>('player');

  const [prompt, setPrompt] = useState(TEXT_TO_VIDEO_PRESETS[0].prompt);
  const [style, setStyle] = useState<VideoActionStyle>('kinetic_action');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationSec, setDurationSec] = useState<number>(6);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);

  const [sourceImages, setSourceImages] = useState<PreparedVideoImage[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [beats, setBeats] = useState<VideoStoryboardBeat[]>(() =>
    buildDeterministicStoryboard(TEXT_TO_VIDEO_PRESETS[0].prompt, 'text_to_video', 'kinetic_action', 0),
  );
  const [isPlanningStoryboard, setIsPlanningStoryboard] = useState(false);
  const [storyboardSourceNote, setStoryboardSourceNote] = useState<string>('Offline Director');

  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderBeatIndex, setRenderBeatIndex] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeJob, setActiveJob] = useState<OfflineVideoJobRecord | null>(
    () => videoHistory[0] ?? null,
  );
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [isLoadingBlob, setIsLoadingBlob] = useState(false);
  const [librarySearch, setLibrarySearch] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  const revokeActiveUrl = useCallback(() => {
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      revokeActiveUrl();
    };
  }, [revokeActiveUrl]);

  // Load selected job blob from IndexedDB when activeJob changes
  const openJobInPlayer = useCallback(
    async (job: OfflineVideoJobRecord) => {
      setActiveJob(job);
      setInspectorTab('player');
      setErrorMessage(null);
      revokeActiveUrl();
      setActiveVideoUrl(null);

      if (!job.hasBlobInIndexedDb) return;
      setIsLoadingBlob(true);
      try {
        const blob = await loadVideoBlobOffline(job.id);
        if (blob) {
          const url = URL.createObjectURL(blob);
          activeUrlRef.current = url;
          setActiveVideoUrl(url);
        } else {
          setErrorMessage(
            'Video file is no longer cached in browser storage. Use Re-Render to regenerate it offline.',
          );
        }
      } finally {
        setIsLoadingBlob(false);
      }
    },
    [revokeActiveUrl],
  );

  // Hydrate initial active job blob on mount if one exists
  useEffect(() => {
    if (videoHistory[0] && !activeVideoUrl && !isRendering) {
      void openJobInPlayer(videoHistory[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consume queued voice / HUD actions
  useEffect(() => {
    if (!queuedAction) return;
    if (queuedAction.kind === 'image_to_video') {
      setMode('image_to_video');
    } else if (queuedAction.kind === 'text_to_video') {
      setMode('text_to_video');
    }
    if (queuedAction.prompt && queuedAction.prompt.trim()) {
      const nextPrompt = queuedAction.prompt.trim();
      setPrompt(nextPrompt);
      setBeats(
        buildDeterministicStoryboard(
          nextPrompt,
          queuedAction.kind === 'image_to_video' ? 'image_to_video' : 'text_to_video',
          style,
          sourceImages.length,
        ),
      );
    }
    onConsumeQueuedAction();
  }, [queuedAction, onConsumeQueuedAction, style, sourceImages.length]);

  const handleImageFiles = useCallback(
    async (files: FileList | File[]) => {
      setErrorMessage(null);
      const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (!list.length) {
        setErrorMessage('Please choose valid PNG, JPG, or WebP images.');
        return;
      }
      const remainingSlots = Math.max(0, 4 - sourceImages.length);
      if (remainingSlots === 0) {
        setErrorMessage('Maximum of 4 reference keyframes reached. Remove one to add another.');
        return;
      }
      try {
        const prepared = await Promise.all(
          list.slice(0, remainingSlots).map((f) => prepareVideoImageFromFile(f)),
        );
        setSourceImages((prev) => [...prev, ...prepared].slice(0, 4));
        setMode('image_to_video');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load image.');
      }
    },
    [sourceImages.length],
  );

  // Support Ctrl+V image paste when in Image-to-Video mode
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleImageFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImageFiles]);

  const handlePlanStoryboard = async () => {
    setIsPlanningStoryboard(true);
    setErrorMessage(null);
    try {
      const { beats: nextBeats, usedLocalGemma } = await generateOfflineStoryboardWithGemma(
        prompt,
        mode,
        style,
        sourceImages.length,
      );
      setBeats(nextBeats);
      setStoryboardSourceNote(
        usedLocalGemma ? 'Local Gemma Brain (Offline)' : 'Offline Action Director',
      );
      setInspectorTab('storyboard');
    } finally {
      setIsPlanningStoryboard(false);
    }
  };

  const handleRenderVideo = async () => {
    if (isRendering) return;
    if (mode === 'text_to_video' && !prompt.trim()) {
      setErrorMessage('Enter an action scene description to render an offline text-to-video clip.');
      return;
    }
    if (mode === 'image_to_video' && sourceImages.length === 0) {
      setErrorMessage('Upload or paste at least 1 reference image for offline image-to-video.');
      return;
    }

    setErrorMessage(null);
    setSavedNotice(null);
    setIsRendering(true);
    setRenderProgress(0);
    setRenderBeatIndex(0);
    setInspectorTab('player');

    const controller = new AbortController();
    abortRef.current = controller;

    // Ensure storyboard matches current prompt if user never customized beats
    const renderBeats =
      beats.length > 0
        ? beats
        : buildDeterministicStoryboard(prompt, mode, style, sourceImages.length);
    if (beats.length === 0) {
      setBeats(renderBeats);
    }

    try {
      const result = await renderOfflineActionVideo({
        mode,
        prompt: prompt.trim(),
        style,
        aspectRatio,
        durationSec,
        fps: 30,
        beats: renderBeats,
        sourceImages,
        includeAudio,
        previewCanvas: previewCanvasRef.current,
        onProgress: (pct, beatIdx) => {
          setRenderProgress(pct);
          setRenderBeatIndex(beatIdx);
        },
        signal: controller.signal,
      });

      const jobId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const storedInDb = await saveVideoBlobOffline(jobId, result.blob);

      const titleCandidate =
        renderBeats[0]?.title ||
        prompt
          .trim()
          .split(/\s+/)
          .slice(0, 5)
          .join(' ') ||
        (mode === 'image_to_video' ? 'Action Image Sequence' : 'Offline Action Clip');

      const record: OfflineVideoJobRecord = {
        id: jobId,
        createdAt: new Date().toISOString(),
        mode,
        title: titleCandidate,
        prompt: prompt.trim(),
        style,
        aspectRatio,
        durationSec,
        fps: 30,
        width: result.width,
        height: result.height,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
        thumbnailDataUrl: result.thumbnailDataUrl,
        sourceImageCount: mode === 'image_to_video' ? sourceImages.length : 0,
        beats: renderBeats,
        includeAudio,
        hasBlobInIndexedDb: storedInDb,
        status: 'completed',
      };

      onUpdateVideoHistory((prev) => [record, ...prev].slice(0, 24));
      setActiveJob(record);

      revokeActiveUrl();
      const url = URL.createObjectURL(result.blob);
      activeUrlRef.current = url;
      setActiveVideoUrl(url);

      onAddHistory({
        id: `hist-${jobId}`,
        timestamp: record.createdAt,
        mode: 'agent',
        title: `Offline Video: ${record.title}`,
        summary: `${mode === 'image_to_video' ? 'Image-to-Video' : 'Text-to-Video'} · ${aspectRatio} · ${durationSec}s (${formatBytes(record.sizeBytes)})`,
        status: 'success',
      });

      if (settings.voiceFeedback) {
        speakText(
          `Offline action video "${record.title}" rendered cleanly in ${aspectRatio} format, sir. Ready for playback and download.`,
          settings.voiceProfile,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Offline video rendering failed.';
      if (!msg.toLowerCase().includes('cancelled')) {
        setErrorMessage(msg);
      }
    } finally {
      abortRef.current = null;
      setIsRendering(false);
    }
  };

  const handleCancelRender = () => {
    abortRef.current?.abort();
  };

  const handleDownloadJob = async (job: OfflineVideoJobRecord) => {
    let url = job.id === activeJob?.id ? activeVideoUrl : null;
    let tempUrl: string | null = null;
    if (!url) {
      const blob = await loadVideoBlobOffline(job.id);
      if (!blob) {
        setErrorMessage('Cached video file not found. Re-render to download a fresh copy.');
        return;
      }
      tempUrl = URL.createObjectURL(blob);
      url = tempUrl;
    }

    const ext = getFileExtensionForMime(job.mimeType);
    const a = document.createElement('a');
    a.href = url;
    a.download = slugifyVideoFile(job.title, ext);
    document.body.appendChild(a);
    a.click();
    a.remove();

    if (tempUrl) {
      window.setTimeout(() => URL.revokeObjectURL(tempUrl!), 1500);
    }
  };

  const handleDeleteJob = async (job: OfflineVideoJobRecord) => {
    await deleteVideoBlobOffline(job.id);
    onUpdateVideoHistory((prev) => prev.filter((item) => item.id !== job.id));
    if (activeJob?.id === job.id) {
      revokeActiveUrl();
      setActiveVideoUrl(null);
      setActiveJob(null);
    }
  };

  const handleUpdateBeat = (id: string, patch: Partial<VideoStoryboardBeat>) => {
    setBeats((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    if (!q) return videoHistory;
    return videoHistory.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.prompt.toLowerCase().includes(q) ||
        VIDEO_STYLE_META[v.style].label.toLowerCase().includes(q),
    );
  }, [librarySearch, videoHistory]);

  const currentModeInfo = VIDEO_MODES.find((m) => m.id === mode) ?? VIDEO_MODES[0];
  const activePresets = mode === 'image_to_video' ? IMAGE_TO_VIDEO_PRESETS : TEXT_TO_VIDEO_PRESETS;
  const targetDims = getVideoDimensions(aspectRatio);
  const gemmaState = getGemmaState();
  const localGemmaLoaded = gemmaState.status === 'ready' && Boolean(gemmaState.loadedModelId);

  return (
    <section className="space-y-6">
      {/* Top Workbench Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Video Generation Agent
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Create offline action videos from text storyboards or uploaded images using on-device Canvas cinematography, procedural audio, and local IndexedDB storage.
          </p>
        </div>

        {/* Mode Segmented Control */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {VIDEO_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setErrorMessage(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === m.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main 2-Column Single-Elevation Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Offline Production Desk */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {mode === 'image_to_video' ? 'Image-to-Video Desk' : 'Text-to-Video Desk'}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              {targetDims.width} × {targetDims.height}px · 30 fps
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {currentModeInfo.hint}
          </p>

          {/* Image-to-Video Keyframe Dropzone */}
          {mode === 'image_to_video' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Reference Keyframes ({sourceImages.length}/4)
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Drag, upload, or Ctrl+V paste
                </span>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.length) {
                    void handleImageFiles(e.dataTransfer.files);
                  }
                }}
                className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
                  isDragging
                    ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-950/20'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleImageFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <div className="flex flex-col items-center gap-2">
                  <ImageIcon className="w-5 h-5 text-slate-400" />
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Add 1–4 images to animate across action cuts
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sourceImages.length >= 4}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose Images
                  </button>
                </div>
              </div>

              {sourceImages.length > 0 && (
                <div className="grid grid-cols-4 gap-2">
                  {sourceImages.map((img, idx) => (
                    <div
                      key={img.id}
                      className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 aspect-square"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/80 text-[10px] font-mono-tabular text-slate-200">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${img.name}`}
                        onClick={() =>
                          setSourceImages((prev) => prev.filter((item) => item.id !== img.id))
                        }
                        className="absolute top-1 right-1 p-1 rounded bg-slate-950/80 text-slate-200 hover:bg-rose-600 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Action Prompt Input */}
          <div className="space-y-2">
            <label
              htmlFor="offline-video-prompt"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {mode === 'image_to_video' ? 'Motion Direction & Captions' : 'Action Scene Prompt'}
            </label>
            <textarea
              id="offline-video-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                mode === 'image_to_video'
                  ? 'Describe camera motion, energy beats, and captions (use periods to separate scene beats)...'
                  : 'Describe your action sequence in 2-4 crisp sentences for multi-beat motion rendering...'
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500 resize-none"
            />

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {activePresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setPrompt(preset.prompt);
                    setStyle(preset.style);
                    setBeats(
                      buildDeterministicStoryboard(
                        preset.prompt,
                        mode,
                        preset.style,
                        sourceImages.length,
                      ),
                    );
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Style, Aspect Ratio & Duration Controls */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <div className="space-y-1.5">
              <label
                htmlFor="offline-video-style"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Action Visual Style
              </label>
              <select
                id="offline-video-style"
                value={style}
                onChange={(e) => {
                  const nextStyle = e.target.value as VideoActionStyle;
                  setStyle(nextStyle);
                  setBeats(
                    buildDeterministicStoryboard(prompt, mode, nextStyle, sourceImages.length),
                  );
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(VIDEO_STYLE_META) as VideoActionStyle[]).map((styleKey) => (
                  <option key={styleKey} value={styleKey}>
                    {VIDEO_STYLE_META[styleKey].label} — {VIDEO_STYLE_META[styleKey].description}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Aspect Ratio
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {(['16:9', '9:16', '1:1'] as VideoAspectRatio[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`py-1.5 rounded-md text-xs font-medium font-mono-tabular transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Duration
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {[4, 6, 8].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setDurationSec(sec)}
                      className={`py-1.5 rounded-md text-xs font-medium font-mono-tabular transition-colors ${
                        durationSec === sec
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Procedural Action Audio Toggle */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Synthesize Action Audio Track
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Adds offline Web Audio sub-bass slams and cut risers
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={includeAudio}
                onClick={() => setIncludeAudio((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  includeAudio
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                {includeAudio ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    Audio On
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    Muted
                  </>
                )}
              </button>
            </div>
          </div>

          {errorMessage && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {errorMessage}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handlePlanStoryboard()}
              disabled={isRendering || isPlanningStoryboard}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {isPlanningStoryboard ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sliders className="w-3.5 h-3.5" />
              )}
              {localGemmaLoaded ? 'Plan with Local Gemma' : 'Build Storyboard'}
            </button>

            {isRendering ? (
              <button
                type="button"
                onClick={handleCancelRender}
                className="flex-1 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Cancel Render ({renderProgress}%)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleRenderVideo()}
                className="flex-1 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                Render Offline Video
              </button>
            )}
          </div>

          {isRendering && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                <span>
                  Encoding Beat {renderBeatIndex + 1} of {Math.max(1, beats.length)}
                </span>
                <span>{renderProgress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-100"
                  style={{ width: `${renderProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Studio Monitor, Storyboard Editor & Offline Library */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-5">
          {/* Inspector Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'player', label: 'Player' },
                  { id: 'storyboard', label: `Storyboard (${beats.length})` },
                  { id: 'library', label: `Library (${videoHistory.length})` },
                ] as { id: VideoInspectorTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    inspectorTab === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {savedNotice && (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {savedNotice}
              </span>
            )}
          </div>

          {/* TAB 1: PLAYER & LIVE RENDER MONITOR */}
          {inspectorTab === 'player' && (
            <div className="space-y-4">
              <div className="relative rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden min-h-[300px] flex items-center justify-center">
                {/* Live rendering canvas stays mounted during rendering */}
                <canvas
                  ref={previewCanvasRef}
                  className={`max-h-[420px] max-w-full object-contain ${
                    isRendering ? 'block' : 'hidden'
                  }`}
                />

                {!isRendering && isLoadingBlob && (
                  <div className="py-16 flex flex-col items-center gap-2 text-slate-400 text-xs">
                    <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                    <span>Loading video from offline storage...</span>
                  </div>
                )}

                {!isRendering && !isLoadingBlob && activeVideoUrl && (
                  <video
                    key={activeVideoUrl}
                    src={activeVideoUrl}
                    controls
                    playsInline
                    loop
                    className="max-h-[420px] w-full object-contain bg-black"
                  />
                )}

                {!isRendering && !isLoadingBlob && !activeVideoUrl && (
                  <div className="p-8 text-center space-y-3 max-w-md">
                    <div className="w-11 h-11 mx-auto rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-sky-400">
                      <Film className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm font-semibold text-slate-100">
                        Offline Action Studio Ready
                      </h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Choose a preset or enter your scene beats on the left, then click{' '}
                        <span className="text-slate-200 font-medium">Render Offline Video</span> to
                        encode a playable video directly on this device.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {activeJob && !isRendering && (
                <div className="space-y-4 pt-1">
                  <div className="space-y-1">
                    <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {activeJob.title}
                    </h4>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>
                        {activeJob.mode === 'image_to_video' ? 'Image-to-Video' : 'Text-to-Video'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{VIDEO_STYLE_META[activeJob.style].label}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {activeJob.aspectRatio} ({activeJob.width}×{activeJob.height})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeJob.durationSec}s</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(activeJob.sizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeJob.includeAudio ? 'With Action Audio' : 'Video Only'}</span>
                    </div>
                  </div>

                  {activeJob.prompt && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {activeJob.prompt}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleDownloadJob(activeJob)}
                      className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download .{getFileExtensionForMime(activeJob.mimeType)}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const md = buildStoryboardMarkdown(
                          activeJob.title,
                          activeJob.prompt,
                          activeJob.mode,
                          activeJob.style,
                          activeJob.aspectRatio,
                          activeJob.durationSec,
                          activeJob.beats,
                        );
                        onSaveToNotes(`Video Storyboard: ${activeJob.title}`, md, 'Video');
                        setSavedNotice('Saved storyboard to Notes');
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Save to Notes
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const md = buildStoryboardMarkdown(
                          activeJob.title,
                          activeJob.prompt,
                          activeJob.mode,
                          activeJob.style,
                          activeJob.aspectRatio,
                          activeJob.durationSec,
                          activeJob.beats,
                        );
                        onSaveToFiles(
                          'Videos',
                          slugifyVideoFile(activeJob.title, 'md'),
                          md,
                        );
                        setSavedNotice('Saved script to Files');
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      Save Script
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        speakText(
                          `Offline action clip ${activeJob.title}. ${activeJob.beats
                            .map((b) => b.caption)
                            .join('. ')}`,
                          settings.voiceProfile,
                        )
                      }
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Narrate Beats
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: INTERACTIVE STORYBOARD EDITOR */}
          {inspectorTab === 'storyboard' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Directed by <span className="font-medium text-slate-700 dark:text-slate-200">{storyboardSourceNote}</span> · Edit beats below before rendering
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setBeats(
                      buildDeterministicStoryboard(prompt, mode, style, sourceImages.length),
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-sky-500 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reset Beats
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {beats.map((beat, idx) => (
                  <div key={beat.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-xs font-mono-tabular font-semibold text-slate-400 shrink-0">
                          0{idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={beat.title}
                          onChange={(e) => handleUpdateBeat(beat.id, { title: e.target.value })}
                          className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-transparent focus:border-sky-500 focus:outline-none py-0.5"
                          placeholder="Beat title"
                        />
                      </div>

                      <select
                        aria-label={`Beat ${idx + 1} camera move`}
                        value={beat.cameraMove}
                        onChange={(e) =>
                          handleUpdateBeat(beat.id, {
                            cameraMove: e.target.value as VideoCameraMove,
                          })
                        }
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 shrink-0"
                      >
                        {CAMERA_MOVE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      type="text"
                      value={beat.caption}
                      onChange={(e) => handleUpdateBeat(beat.id, { caption: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                      placeholder="Caption displayed on screen during this beat"
                    />

                    <div className="flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
                      <label className="flex items-center gap-2 flex-1">
                        <span className="whitespace-nowrap">Motion Intensity</span>
                        <input
                          type="range"
                          min={0.3}
                          max={1}
                          step={0.05}
                          value={beat.intensity}
                          onChange={(e) =>
                            handleUpdateBeat(beat.id, { intensity: Number(e.target.value) })
                          }
                          className="flex-1 accent-sky-500"
                        />
                        <span className="font-mono-tabular w-9 text-right">
                          {Math.round(beat.intensity * 100)}%
                        </span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: OFFLINE RENDER LIBRARY */}
          {inspectorTab === 'library' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  placeholder="Search rendered offline videos..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                />
              </div>

              {filteredLibrary.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Layers className="w-6 h-6 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {videoHistory.length === 0
                      ? 'No offline videos rendered yet. Render your first clip to save it here.'
                      : 'No videos match your search filter.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLibrary.map((job) => (
                    <div
                      key={job.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => void openJobInPlayer(job)}
                        className="relative w-full sm:w-28 h-20 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 shrink-0 group"
                      >
                        {job.thumbnailDataUrl ? (
                          <img
                            src={job.thumbnailDataUrl}
                            alt={job.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-500">
                            <Film className="w-5 h-5" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-slate-950/35 group-hover:bg-slate-950/15 flex items-center justify-center transition-colors">
                          <Play className="w-5 h-5 text-white drop-shadow" />
                        </div>
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {job.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                          <span>
                            {job.mode === 'image_to_video' ? 'Image-to-Video' : 'Text-to-Video'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{job.aspectRatio}</span>
                          <span aria-hidden="true">·</span>
                          <span>{job.durationSec}s</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(job.sizeBytes)}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {new Date(job.createdAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void openJobInPlayer(job)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Play
                        </button>
                        <button
                          type="button"
                          aria-label={`Download ${job.title}`}
                          onClick={() => void handleDownloadJob(job)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${job.title}`}
                          onClick={() => void handleDeleteJob(job)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
