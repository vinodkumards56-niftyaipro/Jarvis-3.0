import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Monitor,
  RefreshCw,
  ScanSearch,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AndroidDeviceState,
  JarvisSettings,
  TaskHistoryEntry,
  VisionAnalysisResult,
  VisionCaptureRecord,
  VisionFollowUpTurn,
  VisionMode,
  VisionSourceKind,
} from '../types/jarvis';
import { routeVisionAnalyze, routeVisionAsk } from '../lib/aiBrainRouter';
import {
  captureFrameFromVideo,
  createThumbnailDataUrl,
  prepareImageFromFile,
  renderAndroidPhoneSnapshot,
  type PreparedVisionImage,
} from '../lib/visionCanvasRenderer';
import { speakText } from '../lib/voiceEngine';

export interface QueuedVisionAction {
  kind: 'open' | 'camera' | 'phone_screen' | 'document_ocr' | 'screenshot' | 'objects_text';
  prompt?: string;
  nonce: number;
}

type InspectorTab = 'overview' | 'ocr' | 'objects' | 'qa' | 'history';

interface VisionAgentPanelProps {
  androidDevice: AndroidDeviceState;
  settings: JarvisSettings;
  systemPrompt: string;
  visionHistory: VisionCaptureRecord[];
  onUpdateVisionHistory: (updater: (prev: VisionCaptureRecord[]) => VisionCaptureRecord[]) => void;
  onSaveNote: (title: string, content: string, tag: string) => void;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  onDelegateAndroidGoal: (goal: string) => void;
  queuedAction: QueuedVisionAction | null;
  onConsumeQueuedAction: () => void;
}

const VISION_MODES: { id: VisionMode; label: string; hint: string }[] = [
  {
    id: 'camera',
    label: 'Camera',
    hint: 'Understand live camera frames, real-world scenes, hardware, or surroundings.',
  },
  {
    id: 'document_ocr',
    label: 'Document OCR',
    hint: 'Read documents, receipts, invoices, or handwritten notes and extract verbatim text & fields.',
  },
  {
    id: 'objects_text',
    label: 'Objects & Text',
    hint: 'Inventory every visible object with spatial location and transcribe all signs and labels.',
  },
  {
    id: 'screenshot',
    label: 'Screenshot',
    hint: 'Understand desktop or web screenshots, errors, tables, and interactive controls.',
  },
  {
    id: 'phone_screen',
    label: 'Phone Screen',
    hint: 'Explain what is displayed on your connected Android phone or an uploaded phone screenshot.',
  },
];

const SCENE_TYPE_LABELS: Record<VisionAnalysisResult['sceneType'], string> = {
  camera_photo: 'Camera Scene',
  document: 'Document',
  screenshot: 'Screenshot',
  phone_screen: 'Phone Display',
  diagram: 'Diagram',
  other: 'Visual Capture',
};

const SOURCE_LABELS: Record<VisionSourceKind, string> = {
  camera: 'Live Camera',
  upload: 'Uploaded File',
  paste: 'Clipboard Paste',
  screen_capture: 'Screen Capture',
  android_phone: 'Connected Android Phone',
};

export const VisionAgentPanel: React.FC<VisionAgentPanelProps> = ({
  androidDevice,
  settings,
  systemPrompt,
  visionHistory,
  onUpdateVisionHistory,
  onSaveNote,
  onAddHistory,
  onDelegateAndroidGoal,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [mode, setMode] = useState<VisionMode>('camera');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('overview');
  const [activeImage, setActiveImage] = useState<PreparedVisionImage | null>(null);
  const [sourceKind, setSourceKind] = useState<VisionSourceKind>('upload');
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [phoneContext, setPhoneContext] = useState<string>('');
  const [customPrompt, setCustomPrompt] = useState<string>('');

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isDragging, setIsDragging] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<VisionAnalysisResult | null>(null);

  const [qaTurns, setQaTurns] = useState<VisionFollowUpTurn[]>([]);
  const [qaQuestion, setQaQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);

  const [copiedOcr, setCopiedOcr] = useState(false);
  const [savedToNotes, setSavedToNotes] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const runAnalysis = useCallback(
    async (
      targetImage: PreparedVisionImage,
      targetMode: VisionMode,
      targetSource: VisionSourceKind,
      targetSourceLabel: string,
      targetPrompt: string,
      targetPhoneContext: string,
    ) => {
      setIsAnalyzing(true);
      setErrorMessage(null);
      setSavedToNotes(false);
      const startedAt = new Date().toISOString();

      try {
        const result = await routeVisionAnalyze({
          settings,
          imageBase64: targetImage.base64,
          mimeType: targetImage.mimeType,
          mode: targetMode,
          prompt: targetPrompt,
          phoneContext: targetPhoneContext || undefined,
          systemInstruction: systemPrompt,
        });

        setAnalysis(result);
        setQaTurns([]);
        if (targetMode === 'document_ocr' && result.extractedText.trim()) {
          setInspectorTab('ocr');
        } else if (
          targetMode === 'objects_text' &&
          (result.detectedObjects.length > 0 || result.uiElements.length > 0)
        ) {
          setInspectorTab('objects');
        } else {
          setInspectorTab('overview');
        }

        if (settings.voiceFeedback && result.spokenSummary) {
          speakText(result.spokenSummary, settings.voiceProfile);
        }

        const thumbnailDataUrl = await createThumbnailDataUrl(targetImage.dataUrl, 220).catch(
          () => '',
        );

        const record: VisionCaptureRecord = {
          id: `vis-${Date.now()}`,
          mode: targetMode,
          source: targetSource,
          sourceLabel: targetSourceLabel || SOURCE_LABELS[targetSource],
          thumbnailDataUrl,
          createdAt: new Date().toISOString(),
          prompt: targetPrompt,
          analysis: result,
        };
        onUpdateVisionHistory((prev) => [record, ...prev].slice(0, 16));

        onAddHistory({
          id: `hist-vis-${Date.now()}`,
          goal: `Vision Agent (${VISION_MODES.find((m) => m.id === targetMode)?.label ?? targetMode}): ${result.title}`,
          status: 'success',
          steps: 1,
          startedAt,
          finishedAt: new Date().toISOString(),
          logs: [
            `Source: ${targetSourceLabel || SOURCE_LABELS[targetSource]} (${targetImage.width}x${targetImage.height})`,
            `Objects identified: ${result.detectedObjects.length} · UI elements: ${result.uiElements.length} · OCR chars: ${result.extractedText.length}`,
            `Summary: ${result.spokenSummary || result.overview.slice(0, 180)}`,
          ],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Vision analysis failed.';
        setErrorMessage(msg);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [settings, systemPrompt, onUpdateVisionHistory, onAddHistory],
  );

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      setErrorMessage(null);
      stopCamera();
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMessage('Camera access is not supported in this browser. Upload or paste an image instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        setFacingMode(requestedFacing);
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => {});
          }
        });
      } catch {
        setErrorMessage('Camera permission was denied or no camera was detected. You can upload, paste, or capture a screen instead.');
      }
    },
    [facingMode, stopCamera],
  );

  const handleCaptureCameraFrame = async () => {
    if (!videoRef.current) return;
    try {
      const prepared = captureFrameFromVideo(videoRef.current, 1440);
      stopCamera();
      setActiveImage(prepared);
      setSourceKind('camera');
      setSourceLabel(`Camera (${facingMode === 'environment' ? 'Rear' : 'Front'})`);
      setPhoneContext('');
      await runAnalysis(
        prepared,
        mode,
        'camera',
        `Camera (${facingMode === 'environment' ? 'Rear' : 'Front'})`,
        customPrompt,
        '',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to capture camera frame.');
    }
  };

  const handleScreenCapture = async () => {
    setErrorMessage(null);
    stopCamera();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMessage('Screen capture is unavailable in this browser. Press Ctrl+V to paste a screenshot or upload an image.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      await new Promise((r) => window.setTimeout(r, 180));
      const prepared = captureFrameFromVideo(video, 1600);
      stream.getTracks().forEach((t) => t.stop());

      const nextMode: VisionMode = mode === 'phone_screen' ? 'phone_screen' : 'screenshot';
      setMode(nextMode);
      setActiveImage(prepared);
      setSourceKind('screen_capture');
      setSourceLabel('Live Screen Capture');
      setPhoneContext('');
      await runAnalysis(prepared, nextMode, 'screen_capture', 'Live Screen Capture', customPrompt, '');
    } catch {
      setErrorMessage('Screen capture was cancelled or blocked by browser permissions. You can paste (Ctrl+V) or upload a screenshot instead.');
    }
  };

  const handleSnapAndroidPhone = useCallback(
    async (promptOverride?: string) => {
      setErrorMessage(null);
      stopCamera();
      try {
        const { image, phoneContextText } = renderAndroidPhoneSnapshot(androidDevice);
        setMode('phone_screen');
        setActiveImage(image);
        setSourceKind('android_phone');
        setSourceLabel('Connected Android Phone');
        setPhoneContext(phoneContextText);
        const promptToUse = promptOverride ?? customPrompt;
        await runAnalysis(
          image,
          'phone_screen',
          'android_phone',
          'Connected Android Phone',
          promptToUse,
          phoneContextText,
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to capture Android phone screen.');
      }
    },
    [androidDevice, customPrompt, runAnalysis, stopCamera],
  );

  const handleFileLoad = useCallback(
    async (file: File, kind: VisionSourceKind, label: string) => {
      setErrorMessage(null);
      stopCamera();
      if (!file.type.startsWith('image/')) {
        setErrorMessage('Please choose an image file (PNG, JPG, or WebP).');
        return;
      }
      try {
        const prepared = await prepareImageFromFile(file, 1500);
        setActiveImage(prepared);
        setSourceKind(kind);
        setSourceLabel(label);
        setPhoneContext('');
        await runAnalysis(prepared, mode, kind, label, customPrompt, '');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not read that image.');
      }
    },
    [customPrompt, mode, runAnalysis, stopCamera],
  );

  // Global clipboard paste support (Ctrl/Cmd+V for screenshots & photos)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleFileLoad(file, 'paste', 'Clipboard Screenshot');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFileLoad]);

  // Handle queued voice / HUD commands routed from App.tsx
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();

    if (action.prompt) {
      setCustomPrompt(action.prompt);
    }

    if (action.kind === 'phone_screen') {
      void handleSnapAndroidPhone(action.prompt ?? '');
    } else if (action.kind === 'camera') {
      setMode('camera');
      void startCamera('environment');
    } else if (action.kind === 'document_ocr') {
      setMode('document_ocr');
    } else if (action.kind === 'screenshot') {
      setMode('screenshot');
    } else if (action.kind === 'objects_text') {
      setMode('objects_text');
    }
  }, [queuedAction, onConsumeQueuedAction, handleSnapAndroidPhone, startCamera]);

  const handleAskFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = qaQuestion.trim();
    if (!q || !activeImage || isAsking) return;

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userTurn: VisionFollowUpTurn = {
      id: `vq-u-${Date.now()}`,
      role: 'user',
      text: q,
      timestamp: now,
    };
    const nextHistory = [...qaTurns, userTurn];
    setQaTurns(nextHistory);
    setQaQuestion('');
    setIsAsking(true);
    setErrorMessage(null);

    try {
      const res = await routeVisionAsk({
        settings,
        imageBase64: activeImage.base64,
        mimeType: activeImage.mimeType,
        question: q,
        priorOverview: analysis?.overview ?? '',
        history: qaTurns.map((t) => ({ role: t.role, text: t.text })),
        phoneContext: phoneContext || undefined,
        systemInstruction: systemPrompt,
      });

      const assistantTurn: VisionFollowUpTurn = {
        id: `vq-a-${Date.now() + 1}`,
        role: 'assistant',
        text: res.answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setQaTurns((prev) => [...prev, assistantTurn]);
      if (settings.voiceFeedback && res.spokenAnswer) {
        speakText(res.spokenAnswer, settings.voiceProfile);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to answer follow-up question.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleCopyOcr = async () => {
    if (!analysis?.extractedText) return;
    try {
      await navigator.clipboard.writeText(analysis.extractedText);
      setCopiedOcr(true);
      window.setTimeout(() => setCopiedOcr(false), 1800);
    } catch {
      setErrorMessage('Clipboard copy was blocked by browser permissions.');
    }
  };

  const handleDownloadOcr = () => {
    if (!analysis?.extractedText) return;
    const blob = new Blob([analysis.extractedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(analysis.title || 'ocr-extract').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveOcrToNotes = () => {
    if (!analysis) return;
    const content = [
      analysis.overview,
      analysis.extractedText ? `\n--- OCR Text ---\n${analysis.extractedText}` : '',
      analysis.keyFields.length > 0
        ? `\n--- Key Fields ---\n${analysis.keyFields.map((f) => `${f.label}: ${f.value}`).join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    onSaveNote(`Vision · ${analysis.title}`, content, mode === 'document_ocr' ? 'ocr' : 'vision');
    setSavedToNotes(true);
  };

  const currentModeInfo = VISION_MODES.find((m) => m.id === mode) ?? VISION_MODES[0];

  return (
    <section className="space-y-6">
      {/* Top Workbench Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Vision Agent
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Understand live camera feeds, read documents with OCR, identify objects and text, interpret screenshots, and explain what is displayed on your phone.
          </p>
        </div>

        {/* Mode Segmented Control */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {VISION_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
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
        {/* Left Column: Visual Capture & Input Stage */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Visual Input Stage
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              {activeImage ? `${activeImage.width} × ${activeImage.height}px` : 'Ctrl+V Paste Ready'}
            </span>
          </div>

          {/* Viewport Container */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileLoad(file, 'upload', file.name);
            }}
            className={`relative rounded-lg border overflow-hidden min-h-[280px] flex flex-col items-center justify-center transition-colors ${
              isDragging
                ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950'
            }`}
          >
            {cameraActive ? (
              <div className="relative w-full h-[320px] bg-black flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2 bg-slate-950/80 backdrop-blur-xs px-3 py-2 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      void startCamera(facingMode === 'environment' ? 'user' : 'environment')
                    }
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Flip Camera
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCaptureCameraFrame()}
                      className="px-4 py-1.5 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Capture Frame
                    </button>
                  </div>
                </div>
              </div>
            ) : activeImage ? (
              <div className="relative w-full bg-slate-950/95 flex items-center justify-center max-h-[380px]">
                <img
                  src={activeImage.dataUrl}
                  alt={sourceLabel || 'Captured visual input'}
                  referrerPolicy="no-referrer"
                  className="max-h-[380px] w-auto object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    setActiveImage(null);
                    setAnalysis(null);
                    setQaTurns([]);
                    setPhoneContext('');
                    setErrorMessage(null);
                  }}
                  aria-label="Clear image"
                  className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-slate-900/80 text-slate-200 hover:bg-slate-800 border border-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="p-6 text-center space-y-3 max-w-sm">
                <div className="w-11 h-11 mx-auto rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Capture, upload, or paste a visual
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {currentModeInfo.hint}
                  </p>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Drag and drop PNG/JPG/WebP here or press Ctrl+V to paste a screenshot.
                </p>
              </div>
            )}
          </div>

          {/* 4 Direct Source Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : void startCamera(facingMode))}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              {cameraActive ? 'Stop Camera' : 'Live Camera'}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <Upload className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              Upload Image
            </button>

            <button
              type="button"
              onClick={() => void handleScreenCapture()}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <Monitor className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              Capture Screen
            </button>

            <button
              type="button"
              onClick={() => void handleSnapAndroidPhone()}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              Inspect Phone
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileLoad(f, 'upload', f.name);
              e.target.value = '';
            }}
          />

          {/* Optional Specific Instruction */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label
              htmlFor="vision-focus-prompt"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Focus instruction (optional)
            </label>
            <textarea
              id="vision-focus-prompt"
              rows={2}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="e.g. Extract invoice total & due date, explain the error in this screenshot, or list what is on my phone screen..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="button"
              disabled={!activeImage || isAnalyzing}
              onClick={() => {
                if (activeImage) {
                  void runAnalysis(
                    activeImage,
                    mode,
                    sourceKind,
                    sourceLabel,
                    customPrompt,
                    phoneContext,
                  );
                }
              }}
              className="w-full px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing Visual...
                </>
              ) : (
                <>
                  <ScanSearch className="w-4 h-4" />
                  Analyze as {currentModeInfo.label}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Column: Structured Vision Intelligence Inspector */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-5">
          {/* Inspector Sub-Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  {
                    id: 'ocr',
                    label: analysis?.extractedText
                      ? `OCR Text (${analysis.extractedText.length})`
                      : 'OCR Text',
                  },
                  {
                    id: 'objects',
                    label: analysis
                      ? `Objects & UI (${analysis.detectedObjects.length + analysis.uiElements.length})`
                      : 'Objects & UI',
                  },
                  {
                    id: 'qa',
                    label: qaTurns.length > 0 ? `Follow-Up (${qaTurns.length})` : 'Follow-Up',
                  },
                  {
                    id: 'history',
                    label: `History (${visionHistory.length})`,
                  },
                ] as { id: InspectorTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 font-mono-tabular ${
                    inspectorTab === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {analysis && inspectorTab !== 'history' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    speakText(analysis.spokenSummary || analysis.overview, settings.voiceProfile)
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Read Aloud
                </button>
                <button
                  type="button"
                  onClick={handleSaveOcrToNotes}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {savedToNotes ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Saved
                    </>
                  ) : (
                    <>
                      <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      Save Note
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Loading Skeleton */}
          {isAnalyzing && (
            <div className="space-y-4 py-6">
              <div className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                <Loader2 className="w-4 h-4 animate-spin text-sky-600 dark:text-sky-400" />
                <span>Inspecting image with Jarvis Vision Agent...</span>
              </div>
              <div className="space-y-2.5 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-800/50 mt-4" />
              </div>
            </div>
          )}

          {/* Tab 1: Overview */}
          {!isAnalyzing && inspectorTab === 'overview' && (
            <>
              {!analysis ? (
                <div className="py-12 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Ready for visual inspection
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Start your live camera, upload a document for OCR, capture or paste a screenshot, or click Inspect Phone to explain what is currently displayed on your connected Android device.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => void handleSnapAndroidPhone()}
                      className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Explain Connected Phone Screen
                    </button>
                    <button
                      type="button"
                      onClick={() => void startCamera('environment')}
                      className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-sky-500 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Open Live Camera
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100">
                      {analysis.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{SCENE_TYPE_LABELS[analysis.sceneType]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{sourceLabel || SOURCE_LABELS[sourceKind]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{analysis.detectedObjects.length} objects</span>
                      <span aria-hidden="true">·</span>
                      <span>{analysis.uiElements.length} UI elements</span>
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                    {analysis.overview}
                  </p>

                  {/* Structured Key Fields Table */}
                  {analysis.keyFields.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Extracted Key Fields
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                        {analysis.keyFields.map((field, idx) => (
                          <div
                            key={`${field.label}-${idx}`}
                            className="grid grid-cols-12 gap-3 px-3.5 py-2 text-xs bg-slate-50/50 dark:bg-slate-900/40"
                          >
                            <span className="col-span-4 font-medium text-slate-600 dark:text-slate-400">
                              {field.label}
                            </span>
                            <span className="col-span-8 text-slate-900 dark:text-slate-100 font-mono-tabular break-words">
                              {field.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Suggested Next Steps */}
                  {analysis.suggestedNextSteps.length > 0 && (
                    <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Recommended Next Actions
                      </h4>
                      <ul className="space-y-2">
                        {analysis.suggestedNextSteps.map((step, idx) => (
                          <li
                            key={idx}
                            className="flex items-start justify-between gap-3 text-xs text-slate-700 dark:text-slate-300"
                          >
                            <span className="leading-relaxed">
                              <span className="font-mono-tabular text-slate-400 mr-2">
                                {idx + 1}.
                              </span>
                              {step}
                            </span>
                            {(sourceKind === 'android_phone' ||
                              analysis.sceneType === 'phone_screen') && (
                              <button
                                type="button"
                                onClick={() => onDelegateAndroidGoal(step)}
                                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 font-medium whitespace-nowrap shrink-0"
                              >
                                Run on Phone
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Tab 2: Document OCR Text */}
          {!isAnalyzing && inspectorTab === 'ocr' && (
            <div className="space-y-3">
              {!analysis ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Capture or upload a document, receipt, or screenshot to extract verbatim OCR text.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {analysis.extractedText.trim()
                        ? `${analysis.extractedText.length} characters extracted`
                        : 'No readable text detected in this visual'}
                    </span>
                    {analysis.extractedText.trim() && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyOcr()}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {copiedOcr ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy Text
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadOcr}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export .txt
                        </button>
                      </div>
                    )}
                  </div>
                  <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-[420px] overflow-y-auto leading-relaxed">
                    {analysis.extractedText.trim() || '(No visible text found in this capture.)'}
                  </pre>
                </>
              )}
            </div>
          )}

          {/* Tab 3: Objects & Screen UI Elements */}
          {!isAnalyzing && inspectorTab === 'objects' && (
            <div className="space-y-5">
              {!analysis ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Analyze an image, screenshot, or phone screen to inspect identified objects and UI elements.
                </p>
              ) : (
                <>
                  {/* Identified Objects */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Identified Objects ({analysis.detectedObjects.length})
                    </h4>
                    {analysis.detectedObjects.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No physical objects listed for this capture.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                              <th className="py-2 px-3 font-medium">Object</th>
                              <th className="py-2 px-3 font-medium">Category</th>
                              <th className="py-2 px-3 font-medium">Position</th>
                              <th className="py-2 px-3 font-medium">Confidence</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {analysis.detectedObjects.map((obj, idx) => (
                              <tr key={`${obj.name}-${idx}`}>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-medium text-slate-900 dark:text-slate-100">
                                    {obj.name}
                                  </div>
                                  {obj.details && (
                                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                      {obj.details}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 align-top text-slate-600 dark:text-slate-300">
                                  {obj.category}
                                </td>
                                <td className="py-2.5 px-3 align-top text-slate-600 dark:text-slate-300">
                                  {obj.location}
                                </td>
                                <td className="py-2.5 px-3 align-top font-mono-tabular capitalize text-slate-700 dark:text-slate-300">
                                  {obj.confidence}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Screen & Phone UI Elements */}
                  {analysis.uiElements.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Screen & Phone UI Controls ({analysis.uiElements.length})
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                        {analysis.uiElements.map((el, idx) => (
                          <div
                            key={`${el.element}-${idx}`}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {el.element}
                              </div>
                              <div className="text-slate-600 dark:text-slate-400">{el.purpose}</div>
                              {el.suggestedAction && (
                                <div className="text-sky-700 dark:text-sky-400">
                                  Action: {el.suggestedAction}
                                </div>
                              )}
                            </div>
                            {(sourceKind === 'android_phone' ||
                              analysis.sceneType === 'phone_screen') &&
                              el.suggestedAction && (
                                <button
                                  type="button"
                                  onClick={() => onDelegateAndroidGoal(el.suggestedAction)}
                                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 font-medium whitespace-nowrap shrink-0 self-start sm:self-center"
                                >
                                  Execute on Phone
                                </button>
                              )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Tab 4: Grounded Follow-Up Visual Q&A */}
          {!isAnalyzing && inspectorTab === 'qa' && (
            <div className="space-y-4">
              {!activeImage ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Load or capture an image first to ask follow-up questions about specific details.
                </p>
              ) : (
                <>
                  <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                    {qaTurns.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-600 dark:text-slate-400 space-y-2">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          Ask anything about this visual
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {[
                            'What is the most important item shown here?',
                            'Read any small text or numbers carefully.',
                            'What should I do next based on this screen?',
                          ].map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => setQaQuestion(q)}
                              className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-sky-500 text-xs text-slate-700 dark:text-slate-200 text-left"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      qaTurns.map((turn) => (
                        <div
                          key={turn.id}
                          className={`rounded-lg p-3.5 text-xs space-y-1 border ${
                            turn.role === 'user'
                              ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200/80 dark:border-sky-900/60 ml-6'
                              : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 mr-6'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                            <span>{turn.role === 'user' ? 'You' : 'Jarvis Vision'}</span>
                            <span>{turn.timestamp}</span>
                          </div>
                          <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                            {turn.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleAskFollowUp} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={qaQuestion}
                      onChange={(e) => setQaQuestion(e.target.value)}
                      placeholder="Ask a follow-up question about this image..."
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={!qaQuestion.trim() || isAsking}
                      className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {isAsking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Ask
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* Tab 5: Vision History */}
          {!isAnalyzing && inspectorTab === 'history' && (
            <div className="space-y-3">
              {visionHistory.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <History className="w-5 h-5 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No saved visual analyses yet. Your camera captures, OCR scans, and phone inspections will appear here.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {visionHistory.length} recent visual capture{visionHistory.length === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateVisionHistory(() => [])}
                      className="text-xs text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {visionHistory.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setAnalysis(item.analysis);
                            setMode(item.mode);
                            setSourceKind(item.source);
                            setSourceLabel(item.sourceLabel);
                            setInspectorTab('overview');
                          }}
                          className="flex items-center gap-3 text-left min-w-0 flex-1"
                        >
                          {item.thumbnailDataUrl ? (
                            <img
                              src={item.thumbnailDataUrl}
                              alt={item.analysis.title}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-md object-cover border border-slate-200 dark:border-slate-800 shrink-0"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                              <ImageIcon className="w-4 h-4 text-slate-400" />
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {item.analysis.title}
                            </p>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                              <span>{SCENE_TYPE_LABELS[item.analysis.sceneType]}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.sourceLabel}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {new Date(item.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label="Delete capture"
                          onClick={() =>
                            onUpdateVisionHistory((prev) => prev.filter((r) => r.id !== item.id))
                          }
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
