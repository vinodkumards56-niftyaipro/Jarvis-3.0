import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowLeftRight,
  Camera,
  CheckCircle2,
  Hand,
  Loader2,
  Radar,
  RefreshCw,
  ShieldAlert,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type {
  CalendarReminder,
  JarvisSettings,
  KnowledgeNote,
  SuperpowerModal,
  TodoItem,
} from '../types/jarvis';
import { speakText } from '../lib/voiceEngine';
import { routeBrainDump, routeOpticalSolve, routeTranslate } from '../lib/aiBrainRouter';

interface SuperpowerModalsProps {
  activeModal: SuperpowerModal;
  onClose: () => void;
  settings: JarvisSettings;
  onApplyBrainDump: (payload: {
    todos: Omit<TodoItem, 'id' | 'completed' | 'createdAt'>[];
    reminders: Omit<CalendarReminder, 'id' | 'createdAt'>[];
    notes: Omit<KnowledgeNote, 'id' | 'createdAt'>[];
  }) => void;
  onTriggerMediaAction: (action: string) => void;
}

const LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Japanese',
  'Mandarin Chinese',
  'Hindi',
  'Arabic',
  'Italian',
  'Portuguese',
  'Korean',
  'Russian',
  'Turkish',
  'Dutch',
];

const LANG_CODES: Record<string, string> = {
  English: 'en-US',
  Spanish: 'es-ES',
  French: 'fr-FR',
  German: 'de-DE',
  Japanese: 'ja-JP',
  'Mandarin Chinese': 'zh-CN',
  Hindi: 'hi-IN',
  Arabic: 'ar-SA',
  Italian: 'it-IT',
  Portuguese: 'pt-BR',
  Korean: 'ko-KR',
  Russian: 'ru-RU',
  Turkish: 'tr-TR',
  Dutch: 'nl-NL',
};

export const SuperpowerModals: React.FC<SuperpowerModalsProps> = ({
  activeModal,
  onClose,
  settings,
  onApplyBrainDump,
  onTriggerMediaAction,
}) => {
  // 1. Optical Solver state
  const [opticalMode, setOpticalMode] = useState('Auto');
  const [opticalPreview, setOpticalPreview] = useState<string | null>(null);
  const [opticalBase64, setOpticalBase64] = useState<string | null>(null);
  const [opticalMime, setOpticalMime] = useState('image/jpeg');
  const [opticalPrompt, setOpticalPrompt] = useState('');
  const [opticalResult, setOpticalResult] = useState('');
  const [opticalLoading, setOpticalLoading] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 2. Polyglot Diplomat state
  const [srcLang, setSrcLang] = useState('English');
  const [dstLang, setDstLang] = useState('Spanish');
  const [tone, setTone] = useState('Diplomatic');
  const [polyInput, setPolyInput] = useState('');
  const [polyResult, setPolyResult] = useState<{
    detectedLanguage?: string;
    translatedText?: string;
    phoneticGuide?: string;
    culturalNote?: string;
  } | null>(null);
  const [polyLoading, setPolyLoading] = useState(false);

  // 3. Brain Dump state
  const [dumpInput, setDumpInput] = useState('');
  const [dumpResult, setDumpResult] = useState<any>(null);
  const [dumpLoading, setDumpLoading] = useState(false);
  const [dumpApplied, setDumpApplied] = useState(false);

  // 4. Airspace Radar state
  const [radarLat, setRadarLat] = useState('37.7749');
  const [radarLon, setRadarLon] = useState('-122.4194');
  const [radarData, setRadarData] = useState<any>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // 5. Network Audit state
  const [auditData, setAuditData] = useState<any>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  // 6. Charging Telemetry state
  const [batteryInfo, setBatteryInfo] = useState<{
    level: number;
    charging: boolean;
    source: string;
    wattage: number;
    voltageMv: number;
    tempC: number;
  }>({
    level: 84,
    charging: true,
    source: 'AC Fast Adapter',
    wattage: 24.5,
    voltageMv: 4210,
    tempC: 31.4,
  });

  // 7. Air Gestures state
  const [lastGesture, setLastGesture] = useState<string>('Standby — trigger a gesture below');

  // 8. Code Black state
  const [breaches, setBreaches] = useState(0);
  const [disarmInput, setDisarmInput] = useState('');
  const [cornerTaps, setCornerTaps] = useState(0);
  const [modalError, setModalError] = useState<string | null>(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  useEffect(() => {
    setModalError(null);
    if (activeModal !== 'optical') {
      stopCamera();
    }
    if (activeModal === 'airspace' && !radarData) {
      void runAirspaceScan();
    }
    if (activeModal === 'networkAudit' && !auditData) {
      void runNetworkAudit();
    }
    if (activeModal === 'charging') {
      const nav = navigator as any;
      if (typeof nav.getBattery === 'function') {
        nav
          .getBattery()
          .then((bat: any) => {
            const level = Math.round((bat.level ?? 0.84) * 100);
            const charging = Boolean(bat.charging);
            setBatteryInfo({
              level,
              charging,
              source: charging ? 'System Power Adapter' : 'Internal Battery Core',
              wattage: charging ? 22.4 : 4.2,
              voltageMv: 3900 + Math.round(level * 4),
              tempC: charging ? 33.2 : 28.6,
            });
          })
          .catch(() => {});
      }
    }
    if (activeModal === 'codeBlack') {
      setBreaches(0);
      setDisarmInput('');
      setCornerTaps(0);
    }
    return () => {
      if (activeModal === 'optical') stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeModal]);

  // Draw Airspace Radar Canvas
  useEffect(() => {
    if (activeModal !== 'airspace' || !radarCanvasRef.current) return;
    const canvas = radarCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(cx, cy) - 16;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, w, h);

    // Concentric range rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (r * i) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Sweep wedge
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    grad.addColorStop(0, 'rgba(14, 165, 233, 0.25)');
    grad.addColorStop(1, 'rgba(14, 165, 233, 0.02)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, -Math.PI / 3, 0);
    ctx.closePath();
    ctx.fill();

    // Plot flights
    const flights = radarData?.flights ?? [];
    flights.forEach((f: any, idx: number) => {
      const distNorm = Math.min(0.92, Math.max(0.15, (f.distanceMiles ?? 15) / 45));
      const angle = ((f.headingDegrees ?? idx * 45) * Math.PI) / 180;
      const px = cx + Math.cos(angle) * r * distNorm;
      const py = cy + Math.sin(angle) * r * distNorm;

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(f.callsign ?? 'AIR', px + 7, py + 4);
    });

    // Center marker
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }, [activeModal, radarData]);

  const startCamera = async () => {
    setModalError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setModalError('Camera unavailable or permission denied. Upload an image file instead.');
    }
  };

  const captureFromCamera = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setOpticalPreview(dataUrl);
    setOpticalBase64(dataUrl.split(',')[1]);
    setOpticalMime('image/jpeg');
    stopCamera();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      setOpticalPreview(result);
      setOpticalBase64(result.split(',')[1] ?? null);
      setOpticalMime(file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  };

  const runOpticalSolve = async () => {
    if (!opticalBase64) return;
    setOpticalLoading(true);
    setModalError(null);
    try {
      const analysis = await routeOpticalSolve({
        settings,
        imageBase64: opticalBase64,
        mimeType: opticalMime,
        mode: opticalMode,
        prompt: opticalPrompt,
      });
      setOpticalResult(analysis || '');
      if (settings.voiceFeedback && analysis) {
        speakText(analysis, settings.voiceProfile);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Optical analysis failed.');
    } finally {
      setOpticalLoading(false);
    }
  };

  const runTranslate = async () => {
    if (!polyInput.trim()) return;
    setPolyLoading(true);
    setModalError(null);
    try {
      const data = await routeTranslate({
        settings,
        text: polyInput,
        sourceLanguage: srcLang,
        targetLanguage: dstLang,
        tone,
      });
      setPolyResult(data);
      if (settings.voiceFeedback && data.translatedText) {
        speakText(data.translatedText, settings.voiceProfile, LANG_CODES[dstLang]);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setPolyLoading(false);
    }
  };

  const runBrainDump = async () => {
    if (!dumpInput.trim()) return;
    setDumpLoading(true);
    setDumpApplied(false);
    setModalError(null);
    try {
      const data = await routeBrainDump({ settings, text: dumpInput });
      setDumpResult(data);
      if (settings.voiceFeedback && data.spokenSummary) {
        speakText(data.spokenSummary, settings.voiceProfile);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Brain dump parsing failed.');
    } finally {
      setDumpLoading(false);
    }
  };

  const runAirspaceScan = async () => {
    setRadarLoading(true);
    setModalError(null);
    try {
      const res = await fetch(
        `/api/tools/airspace?lat=${encodeURIComponent(radarLat)}&lon=${encodeURIComponent(radarLon)}`,
      );
      const data = await res.json();
      setRadarData(data);
    } catch {
      setModalError('Unable to reach airspace telemetry service.');
    } finally {
      setRadarLoading(false);
    }
  };

  const runNetworkAudit = async () => {
    setAuditLoading(true);
    setModalError(null);
    try {
      const res = await fetch('/api/tools/network-posture');
      const data = await res.json();
      setAuditData(data);
    } catch {
      setModalError('Network posture check failed.');
    } finally {
      setAuditLoading(false);
    }
  };

  if (!activeModal) return null;

  // Full-screen Code Black Lockout
  if (activeModal === 'codeBlack') {
    const handleDisarmSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (disarmInput.trim().toLowerCase() === settings.codeBlackPassphrase.trim().toLowerCase()) {
        onClose();
      } else {
        setBreaches((b) => b + 1);
        setDisarmInput('');
      }
    };

    return (
      <div
        onClick={() => setBreaches((b) => b + 1)}
        className="fixed inset-0 z-50 bg-black text-rose-500 flex flex-col justify-between p-8 select-none"
      >
        <div className="flex items-start justify-between">
          <div className="space-y-1 font-mono-tabular">
            <div className="text-xs tracking-wider text-rose-400">
              HARDWARE ISOLATION SCREEN · CODE BLACK
            </div>
            <h2 className="text-2xl font-bold text-rose-500">
              System Access Suspended
            </h2>
            <p className="text-xs text-slate-400">
              Unauthorized interaction events recorded: {breaches}
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const next = cornerTaps + 1;
              setCornerTaps(next);
              if (next >= 4) onClose();
            }}
            className="text-xs font-mono-tabular text-slate-600 hover:text-slate-400 px-3 py-1.5 rounded border border-slate-800"
          >
            Override ({cornerTaps}/4)
          </button>
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="max-w-md w-full mx-auto rounded-xl border border-rose-900 bg-slate-950 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-rose-400">
            <ShieldAlert className="w-5 h-5" />
            <span className="text-sm font-semibold">Operator Verification Required</span>
          </div>
          <p className="text-xs text-slate-400">
            Enter your configured disarm passphrase (configurable in Settings) or tap the top-right override 4 times to return to JARVIS.
          </p>
          <form onSubmit={handleDisarmSubmit} className="flex items-center gap-2">
            <input
              type="password"
              value={disarmInput}
              onChange={(e) => setDisarmInput(e.target.value)}
              placeholder="Enter disarm passphrase"
              className="flex-1 h-10 px-3 rounded-lg bg-black border border-rose-900 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium whitespace-nowrap"
            >
              Disarm
            </button>
          </form>
        </div>

        <div className="text-xs font-mono-tabular text-slate-600">
          Note: Browser screen lockout is a visual deterrent; use your OS lock screen for hardware-level security.
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {activeModal === 'optical' && 'Optical HUD Solver & Jarvis Eye'}
            {activeModal === 'polyglot' && 'Polyglot Diplomat Translator'}
            {activeModal === 'brainDump' && 'Multi-Task Decoupler (Brain Dump)'}
            {activeModal === 'airspace' && 'Overhead Airspace & ISS Radar'}
            {activeModal === 'networkAudit' && 'Network Security Posture Audit'}
            {activeModal === 'charging' && 'Arc Reactor Power Telemetry'}
            {activeModal === 'airGestures' && 'Zero-Touch Air Gestures'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {modalError && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {modalError}
            </div>
          )}

          {/* 1. Optical Solver */}
          {activeModal === 'optical' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {['Auto', 'Math', 'Code', 'Science', 'Document', 'General'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOpticalMode(m)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      opticalMode === m
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-2">
                  <Upload className="w-4 h-4" />
                  Upload Image
                  <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                </label>
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    Use Camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={captureFromCamera}
                    className="px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-medium inline-flex items-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    Capture Frame
                  </button>
                )}
              </div>

              {cameraActive && (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full max-h-64 rounded-lg bg-black object-cover"
                />
              )}

              {opticalPreview && !cameraActive && (
                <img
                  src={opticalPreview}
                  alt="Captured optical input"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-60 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950"
                />
              )}

              <input
                type="text"
                value={opticalPrompt}
                onChange={(e) => setOpticalPrompt(e.target.value)}
                placeholder="Optional question (e.g. 'Solve step by step' or 'Identify the error')"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />

              <button
                type="button"
                disabled={!opticalBase64 || opticalLoading}
                onClick={() => void runOpticalSolve()}
                className="w-full h-10 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {opticalLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Analyze Image
              </button>

              {opticalResult && (
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown>{opticalResult}</ReactMarkdown>
                </div>
              )}
            </div>
          )}

          {/* 2. Polyglot Diplomat */}
          {activeModal === 'polyglot' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-7 gap-2 items-center">
                <select
                  value={srcLang}
                  onChange={(e) => setSrcLang(e.target.value)}
                  className="sm:col-span-3 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const prev = srcLang;
                    setSrcLang(dstLang);
                    setDstLang(prev);
                  }}
                  aria-label="Swap languages"
                  className="sm:col-span-1 h-10 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
                <select
                  value={dstLang}
                  onChange={(e) => setDstLang(e.target.value)}
                  className="sm:col-span-3 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                {['Diplomatic', 'Formal', 'Conversational'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                      tone === t
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={polyInput}
                onChange={(e) => setPolyInput(e.target.value)}
                placeholder={`Enter phrase in ${srcLang}...`}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />

              <button
                type="button"
                disabled={!polyInput.trim() || polyLoading}
                onClick={() => void runTranslate()}
                className="w-full h-10 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {polyLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Translate
              </button>

              {polyResult?.translatedText && (
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {polyResult.translatedText}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        speakText(polyResult.translatedText!, settings.voiceProfile, LANG_CODES[dstLang])
                      }
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                  {polyResult.phoneticGuide && (
                    <p className="text-xs font-mono-tabular text-sky-600 dark:text-sky-400">
                      Pronunciation: {polyResult.phoneticGuide}
                    </p>
                  )}
                  {polyResult.culturalNote && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Cultural note: {polyResult.culturalNote}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. Multi-Task Decoupler / Brain Dump */}
          {activeModal === 'brainDump' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter multiple overlapping tasks in one breath. JARVIS separates them into To-Dos, Calendar Reminders, Notes, and Drafts in parallel.
              </p>
              <textarea
                rows={4}
                value={dumpInput}
                onChange={(e) => setDumpInput(e.target.value)}
                placeholder="Example: Remind me to call Dr. Rao tomorrow at 10 AM, add buy USB-C cables and espresso beans to my todo list, save a note that Q4 launch slides need updated radar screenshots..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!dumpInput.trim() || dumpLoading}
                onClick={() => void runBrainDump()}
                className="w-full h-10 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {dumpLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Deconstruct Tasks
              </button>

              {dumpResult && (
                <div className="space-y-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  {dumpResult.spokenSummary && (
                    <p className="text-sm text-slate-800 dark:text-slate-200">
                      {dumpResult.spokenSummary}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        To-Dos ({dumpResult.todos?.length ?? 0})
                      </div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {(dumpResult.todos ?? []).map((t: any, i: number) => (
                          <li key={i}>• {t.title}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Reminders ({dumpResult.reminders?.length ?? 0})
                      </div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {(dumpResult.reminders ?? []).map((r: any, i: number) => (
                          <li key={i}>• {r.title} ({r.when})</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                        Notes ({dumpResult.notes?.length ?? 0})
                      </div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {(dumpResult.notes ?? []).map((n: any, i: number) => (
                          <li key={i}>• {n.title}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={dumpApplied}
                    onClick={() => {
                      onApplyBrainDump({
                        todos: (dumpResult.todos ?? []).map((t: any) => ({
                          title: String(t.title ?? ''),
                          priority:
                            t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium',
                        })),
                        reminders: (dumpResult.reminders ?? []).map((r: any) => ({
                          title: String(r.title ?? ''),
                          when: String(r.when ?? 'Today'),
                        })),
                        notes: (dumpResult.notes ?? []).map((n: any) => ({
                          title: String(n.title ?? 'Note'),
                          content: String(n.content ?? ''),
                          tag: String(n.tag ?? 'general'),
                        })),
                      });
                      setDumpApplied(true);
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {dumpApplied ? 'Added to Productivity Hub' : 'Apply All to Workspace'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 4. Airspace Radar */}
          {activeModal === 'airspace' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={radarLat}
                  onChange={(e) => setRadarLat(e.target.value)}
                  placeholder="Latitude"
                  className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={radarLon}
                  onChange={(e) => setRadarLon(e.target.value)}
                  placeholder="Longitude"
                  className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-tabular text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={radarLoading}
                  onClick={() => void runAirspaceScan()}
                  className="h-10 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  {radarLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radar className="w-3.5 h-3.5" />}
                  Scan Sector
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <canvas
                  ref={radarCanvasRef}
                  width={280}
                  height={280}
                  className="w-full max-w-[280px] mx-auto rounded-xl border border-slate-800"
                />
                <div className="space-y-3 text-xs">
                  {radarData?.iss && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        International Space Station (Live HTTPS)
                      </div>
                      <div className="font-mono-tabular text-slate-600 dark:text-slate-400">
                        Lat {radarData.iss.latitude}° · Lon {radarData.iss.longitude}°
                      </div>
                      <div className="font-mono-tabular text-slate-600 dark:text-slate-400">
                        Alt {radarData.iss.altitudeKm} km · {radarData.iss.distanceKm} km away
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Nearby ADS-B Traffic ({radarData?.flights?.length ?? 0})
                    </div>
                    {(radarData?.flights ?? []).length === 0 ? (
                      <p className="text-slate-500 dark:text-slate-400">
                        No overhead aircraft reported in this sector by OpenSky right now. Try coordinates near a major airport (e.g., 51.47, -0.45).
                      </p>
                    ) : (
                      (radarData?.flights ?? []).map((f: any, idx: number) => (
                        <div
                          key={`${f.callsign}-${idx}`}
                          className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 font-mono-tabular"
                        >
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {f.callsign}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {f.altitudeFeet} ft · {f.velocityKnots} kt · {f.distanceMiles} mi
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. Network Security Audit */}
          {activeModal === 'networkAudit' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {auditData?.note || 'Inspects transport encryption, server credential isolation, and egress reachability.'}
                </div>
                <button
                  type="button"
                  disabled={auditLoading}
                  onClick={() => void runNetworkAudit()}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                >
                  {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Re-Scan
                </button>
              </div>
              {auditData && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 font-mono-tabular">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs text-slate-500">Posture Score</div>
                      <div className="text-xl font-bold text-slate-900 dark:text-slate-100">
                        {auditData.score}/100
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs text-slate-500">HTTPS Egress Latency</div>
                      <div className="text-xl font-bold text-slate-900 dark:text-slate-100">
                        {auditData.latencyMs} ms
                      </div>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {(auditData.checks ?? []).map((c: any, i: number) => (
                      <div key={i} className="p-3 flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {c.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {c.detail}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-medium uppercase shrink-0 ${
                            c.status === 'pass'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : c.status === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. Charging Telemetry */}
          {activeModal === 'charging' && (
            <div className="space-y-4">
              <div className="flex items-center justify-center py-2">
                <div className="w-36 h-36 rounded-full border-4 border-sky-500 flex flex-col items-center justify-center font-mono-tabular">
                  <Zap className="w-5 h-5 text-sky-500 mb-1" />
                  <div className="text-3xl font-bold text-slate-900 dark:text-slate-100">
                    {batteryInfo.level}%
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {batteryInfo.charging ? 'Charging' : 'On Battery'}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 font-mono-tabular text-center">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Power</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {batteryInfo.wattage} W
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Voltage</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {(batteryInfo.voltageMv / 1000).toFixed(2)} V
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Thermal</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {batteryInfo.tempC} °C
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Source: {batteryInfo.source}</span>
                <button
                  type="button"
                  onClick={() =>
                    setBatteryInfo((prev) => ({
                      ...prev,
                      charging: !prev.charging,
                      wattage: !prev.charging ? 24.5 : 4.2,
                      source: !prev.charging ? 'AC Fast Adapter' : 'Internal Battery Core',
                    }))
                  }
                  className="text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Toggle Charge State
                </button>
              </div>
            </div>
          )}

          {/* 7. Air Gestures */}
          {activeModal === 'airGestures' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Trigger zero-touch gesture commands mapped to media playback and assistant wake actions.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'wave', label: 'Single Wave', action: 'Next Track / Skip Song' },
                  { id: 'double_wave', label: 'Double Wave', action: 'Previous Track' },
                  { id: 'palm_hover', label: 'Palm Hover', action: 'Play / Pause Media' },
                ].map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setLastGesture(`${g.label} -> ${g.action} (${new Date().toLocaleTimeString()})`);
                      onTriggerMediaAction(g.action);
                    }}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-left space-y-1.5 transition-colors"
                  >
                    <Hand className="w-4 h-4 text-sky-500" />
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {g.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{g.action}</div>
                  </button>
                ))}
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
                Last Gesture: {lastGesture}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
