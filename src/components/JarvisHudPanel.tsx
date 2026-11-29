import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import ReactMarkdown from 'react-markdown';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Camera,
  Clapperboard,
  Clock,
  Cloud,
  Eye,
  FileAudio,
  Film,
  Fingerprint,
  Globe,
  Hand,
  Languages,
  Layers,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Network,
  Radar,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Sunrise,
  Volume2,
  VolumeX,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  AppMode,
  HologramTheme,
  JarvisSettings,
  SuperpowerModal,
} from '../types/jarvis';
import {
  VOICE_PROFILES,
  containsWakeWord,
  isSpeechRecognitionSupported,
  speakText,
  stopSpeaking,
} from '../lib/voiceEngine';
import { LiveVoiceVerifier } from '../lib/voiceBiometrics';

interface JarvisHudPanelProps {
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  onActivateProtocol: (protocol: JarvisSettings['activeProtocol']) => void;
  onOpenModal: (modal: SuperpowerModal) => void;
  onOpenVoiceLock: () => void;
  onRunCommand: (command: string) => Promise<string>;
  lastReply: string;
  isThinking: boolean;
  onNavigateTab: (panel: 'productivity' | 'hermes' | 'history' | 'settings') => void;
  onSelectMode: (mode: AppMode) => void;
}

const WAVE_BAR_COUNT = 20;

export const JarvisHudPanel: React.FC<JarvisHudPanelProps> = ({
  settings,
  onUpdateSettings,
  onActivateProtocol,
  onOpenModal,
  onOpenVoiceLock,
  onRunCommand,
  lastReply,
  isThinking,
  onNavigateTab,
  onSelectMode,
}) => {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceVerifyStatus, setVoiceVerifyStatus] = useState<{
    verified: boolean;
    text: string;
  } | null>(null);
  const [waveTick, setWaveTick] = useState(0);
  const [nowClock, setNowClock] = useState(() => new Date());

  const recognitionRef = useRef<any>(null);
  const verifierRef = useRef<LiveVoiceVerifier | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const speechSupported = isSpeechRecognitionSupported();

  // Keep real local clock current
  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Smooth acoustic ribbon cadence while listening or thinking
  useEffect(() => {
    if (!isListening && !isThinking) return;
    const id = window.setInterval(() => setWaveTick((t) => (t + 1) % 60), 110);
    return () => window.clearInterval(id);
  }, [isListening, isThinking]);

  const greeting = useMemo(() => {
    const h = nowClock.getHours();
    if (h < 12) return 'Good morning, sir.';
    if (h < 18) return 'Good afternoon, sir.';
    return 'Good evening, sir.';
  }, [nowClock]);

  const formattedClock = useMemo(
    () =>
      nowClock.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [nowClock],
  );

  const formattedDate = useMemo(
    () =>
      nowClock.toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    [nowClock],
  );

  const activeVoiceLabel = useMemo(() => {
    const found = VOICE_PROFILES.find((v) => v.id === settings.voiceProfile);
    return found ? found.shortLabel : 'Jarvis (Male)';
  }, [settings.voiceProfile]);

  const coreImageSrc =
    settings.hudStyle === 'arcReactor'
      ? settings.hologramTheme === 'gold'
        ? '/images/jarvis_core_gold.png'
        : '/images/jarvis_core_cyan.png'
      : settings.hologramTheme === 'gold'
        ? '/images/jarvis_male_hologram_gold.png'
        : settings.hologramTheme === 'purple'
          ? '/images/jarvis_male_hologram_purple.png'
          : '/images/jarvis_male_hologram.png';

  const handleSubmit = async (rawText?: string) => {
    const query = (rawText ?? input).trim();
    if (!query || isThinking) return;
    if (!rawText) setInput('');
    setHeardText('');
    const reply = await onRunCommand(query);
    if (settingsRef.current.voiceFeedback && reply) {
      speakText(reply, settingsRef.current.voiceProfile);
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    recognitionRef.current = null;
    verifierRef.current?.stop();
    verifierRef.current = null;
    setIsListening(false);
  };

  const startListening = async () => {
    setVoiceError(null);
    setVoiceVerifyStatus(null);
    if (!speechSupported) {
      setVoiceError('Browser Speech Recognition is unavailable here. Use the command bar on the right.');
      return;
    }

    stopSpeaking();

    // Android WebView does not reliably implement the browser Web Speech API.
    // Use the native Android speech recognizer through Capacitor instead.
    if (Capacitor.isNativePlatform()) {
      try {
        const permission = await SpeechRecognition.requestPermissions();
        if (permission.speechRecognition !== 'granted') {
          throw new Error('Android microphone/speech permission was not granted. Allow Microphone in Android app settings.');
        }
        const availability = await SpeechRecognition.available();
        if (!availability.available) {
          throw new Error('Speech recognition service is unavailable. Enable or install Google voice services on Android.');
        }
        setIsListening(true);
        const result = await SpeechRecognition.start({
          language: 'en-US',
          maxResults: 1,
          partialResults: false,
          popup: false,
        });
        const transcript = result.matches?.[0]?.trim() ?? '';
        setIsListening(false);
        if (!transcript) {
          setVoiceError('No speech was recognized. Please tap and try again.');
          return;
        }
        setHeardText(transcript);
        const cur = settingsRef.current;
        if (cur.alwaysOnWakeWord && !containsWakeWord(transcript)) {
          setVoiceError('Wake word not detected. Say “Hey Jarvis” and try again.');
          return;
        }
        const command = cur.alwaysOnWakeWord
          ? transcript.replace(/^(hey\\s+)?j\\.?a\\.?r\\.?v\\.?i\\.?s\\,?\\s*/i, '').trim() || transcript
          : transcript;
        await handleSubmit(command);
      } catch (err) {
        setIsListening(false);
        const message = err instanceof Error ? err.message : String(err);
        setVoiceError(message.includes('Missing permission')
          ? 'Microphone permission is missing. Allow it in Android Settings → Apps → JARVIS → Permissions.'
          : `Native speech recognition error: ${message}`);
      }
      return;
    }

    const lockActive = Boolean(settingsRef.current.voiceLockEnabled && settingsRef.current.voiceprint);
    if (lockActive) {
      try {
        const verifier = new LiveVoiceVerifier();
        await verifier.start();
        verifierRef.current = verifier;
      } catch (err) {
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Microphone stream is required for Owner Voice Lock verification.',
        );
        return;
      }
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.continuous = settingsRef.current.alwaysOnWakeWord;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onstart = () => setIsListening(true);
    rec.onerror = (event: any) => {
      if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
        setVoiceError(`Microphone error: ${event?.error ?? 'permission denied'}`);
      }
      verifierRef.current?.stop();
      verifierRef.current = null;
      setIsListening(false);
    };
    rec.onend = () => {
      verifierRef.current?.stop();
      verifierRef.current = null;
      setIsListening(false);
    };
    rec.onresult = (event: any) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript ?? '';
        if (event.results[i].isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }
      setHeardText(finalText || interim);
      if (finalText.trim()) {
        const cur = settingsRef.current;
        const shouldRun = cur.alwaysOnWakeWord ? containsWakeWord(finalText) : true;
        if (!shouldRun) return;

        // Owner Voice Lock speaker verification gate
        if (cur.voiceLockEnabled && cur.voiceprint && verifierRef.current) {
          const check = verifierRef.current.verifyAndReset(
            cur.voiceprint,
            cur.voiceLockSensitivity,
          );
          if (!check.verified) {
            setVoiceVerifyStatus({
              verified: false,
              text: `${check.reason} — command blocked.`,
            });
            setHeardText('');
            if (cur.voiceFeedback) {
              speakText('Voice not recognized. Owner voice verification required.', cur.voiceProfile);
            }
            if (!cur.alwaysOnWakeWord) {
              stopListening();
            }
            return;
          }
          setVoiceVerifyStatus({
            verified: true,
            text: `${check.reason}`,
          });
        }

        if (cur.alwaysOnWakeWord) {
          const stripped = finalText.replace(/^(hey\s+)?j\.?a\.?r\.?v\.?i\.?s\.?,?\s*/i, '').trim();
          void handleSubmit(stripped || finalText);
        } else {
          stopListening();
          void handleSubmit(finalText);
        }
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      verifierRef.current?.stop();
      verifierRef.current = null;
      setVoiceError('Unable to start microphone. Please allow microphone access in your browser.');
      setIsListening(false);
    }
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Cleanup
      }
      verifierRef.current?.stop();
      verifierRef.current = null;
    };
  }, []);

  const superpowers: {
    id: SuperpowerModal;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    iconGradient: string;
    hoverBorder: string;
    glowBg: string;
    arrowHover: string;
  }[] = [
    {
      id: 'optical',
      title: 'Optical Solver',
      subtitle: 'Camera & image analysis',
      icon: <Camera className="w-4 h-4" />,
      iconGradient: 'from-cyan-500 to-blue-600',
      hoverBorder: 'hover:border-cyan-400/70 dark:hover:border-cyan-500/60',
      glowBg: 'from-cyan-500/10 via-blue-500/5 to-transparent',
      arrowHover: 'group-hover:text-cyan-500',
    },
    {
      id: 'polyglot',
      title: 'Polyglot Diplomat',
      subtitle: 'Two-way voice translator',
      icon: <Languages className="w-4 h-4" />,
      iconGradient: 'from-violet-500 to-fuchsia-600',
      hoverBorder: 'hover:border-violet-400/70 dark:hover:border-violet-500/60',
      glowBg: 'from-violet-500/10 via-fuchsia-500/5 to-transparent',
      arrowHover: 'group-hover:text-violet-500',
    },
    {
      id: 'brainDump',
      title: 'Brain Dump',
      subtitle: 'Parallel task decoupler',
      icon: <Layers className="w-4 h-4" />,
      iconGradient: 'from-amber-500 to-orange-600',
      hoverBorder: 'hover:border-amber-400/70 dark:hover:border-amber-500/60',
      glowBg: 'from-amber-500/10 via-orange-500/5 to-transparent',
      arrowHover: 'group-hover:text-amber-500',
    },
    {
      id: 'airspace',
      title: 'Airspace Radar',
      subtitle: 'Live ADS-B & ISS track',
      icon: <Radar className="w-4 h-4" />,
      iconGradient: 'from-sky-500 to-indigo-600',
      hoverBorder: 'hover:border-sky-400/70 dark:hover:border-sky-500/60',
      glowBg: 'from-sky-500/10 via-indigo-500/5 to-transparent',
      arrowHover: 'group-hover:text-sky-500',
    },
    {
      id: 'networkAudit',
      title: 'Network Audit',
      subtitle: 'Transport & posture scan',
      icon: <Wifi className="w-4 h-4" />,
      iconGradient: 'from-emerald-500 to-teal-600',
      hoverBorder: 'hover:border-emerald-400/70 dark:hover:border-emerald-500/60',
      glowBg: 'from-emerald-500/10 via-teal-500/5 to-transparent',
      arrowHover: 'group-hover:text-emerald-500',
    },
    {
      id: 'charging',
      title: 'Power Telemetry',
      subtitle: 'Battery & Arc Reactor',
      icon: <Zap className="w-4 h-4" />,
      iconGradient: 'from-yellow-500 to-amber-600',
      hoverBorder: 'hover:border-yellow-400/70 dark:hover:border-yellow-500/60',
      glowBg: 'from-yellow-500/10 via-amber-500/5 to-transparent',
      arrowHover: 'group-hover:text-amber-500',
    },
    {
      id: 'airGestures',
      title: 'Air Gestures',
      subtitle: 'Zero-touch media controls',
      icon: <Hand className="w-4 h-4" />,
      iconGradient: 'from-pink-500 to-rose-600',
      hoverBorder: 'hover:border-pink-400/70 dark:hover:border-pink-500/60',
      glowBg: 'from-pink-500/10 via-rose-500/5 to-transparent',
      arrowHover: 'group-hover:text-pink-500',
    },
    {
      id: 'codeBlack',
      title: 'Code Black',
      subtitle: 'Anti-prying lockout',
      icon: <ShieldAlert className="w-4 h-4" />,
      iconGradient: 'from-rose-500 to-red-600',
      hoverBorder: 'hover:border-rose-400/70 dark:hover:border-rose-500/60',
      glowBg: 'from-rose-500/10 via-red-500/5 to-transparent',
      arrowHover: 'group-hover:text-rose-500',
    },
  ];

  const workspaceModules: {
    id: AppMode;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    iconGradient: string;
    hoverBorder: string;
    glowBg: string;
    arrowHover: string;
  }[] = [
    {
      id: 'chat',
      title: 'Chat Mode',
      subtitle: 'Live AI chat & workspace notes',
      icon: <MessageSquare className="w-4 h-4" />,
      iconGradient: 'from-sky-500 to-blue-600',
      hoverBorder: 'hover:border-sky-400/70 dark:hover:border-sky-500/60',
      glowBg: 'from-sky-500/12 via-blue-500/5 to-transparent',
      arrowHover: 'group-hover:text-sky-500',
    },
    {
      id: 'agent',
      title: 'Agent Mode',
      subtitle: 'Autonomous planning & routines',
      icon: <Bot className="w-4 h-4" />,
      iconGradient: 'from-indigo-500 to-violet-600',
      hoverBorder: 'hover:border-indigo-400/70 dark:hover:border-indigo-500/60',
      glowBg: 'from-indigo-500/12 via-violet-500/5 to-transparent',
      arrowHover: 'group-hover:text-indigo-500',
    },
    {
      id: 'android',
      title: 'Android Agent',
      subtitle: 'Apps, alerts & phone controls',
      icon: <Smartphone className="w-4 h-4" />,
      iconGradient: 'from-emerald-500 to-teal-600',
      hoverBorder: 'hover:border-emerald-400/70 dark:hover:border-emerald-500/60',
      glowBg: 'from-emerald-500/12 via-teal-500/5 to-transparent',
      arrowHover: 'group-hover:text-emerald-500',
    },
    {
      id: 'comms',
      title: 'Comms Agent',
      subtitle: 'Email/SMS triage & draft gate',
      icon: <Mail className="w-4 h-4" />,
      iconGradient: 'from-rose-500 to-pink-600',
      hoverBorder: 'hover:border-rose-400/70 dark:hover:border-rose-500/60',
      glowBg: 'from-rose-500/12 via-pink-500/5 to-transparent',
      arrowHover: 'group-hover:text-rose-500',
    },
    {
      id: 'vision',
      title: 'Vision Agent',
      subtitle: 'Camera OCR & screen reader',
      icon: <Eye className="w-4 h-4" />,
      iconGradient: 'from-fuchsia-500 to-purple-600',
      hoverBorder: 'hover:border-fuchsia-400/70 dark:hover:border-fuchsia-500/60',
      glowBg: 'from-fuchsia-500/12 via-purple-500/5 to-transparent',
      arrowHover: 'group-hover:text-fuchsia-500',
    },
    {
      id: 'automation',
      title: 'Automation',
      subtitle: 'Scheduled tasks & monitors',
      icon: <Clock className="w-4 h-4" />,
      iconGradient: 'from-amber-500 to-orange-600',
      hoverBorder: 'hover:border-amber-400/70 dark:hover:border-amber-500/60',
      glowBg: 'from-amber-500/12 via-orange-500/5 to-transparent',
      arrowHover: 'group-hover:text-amber-500',
    },
    {
      id: 'memory',
      title: 'Memory',
      subtitle: 'Long-term prefs & projects',
      icon: <Brain className="w-4 h-4" />,
      iconGradient: 'from-violet-500 to-indigo-600',
      hoverBorder: 'hover:border-violet-400/70 dark:hover:border-violet-500/60',
      glowBg: 'from-violet-500/12 via-indigo-500/5 to-transparent',
      arrowHover: 'group-hover:text-violet-500',
    },
    {
      id: 'research',
      title: 'Research',
      subtitle: 'Web search & source audits',
      icon: <Globe className="w-4 h-4" />,
      iconGradient: 'from-cyan-500 to-sky-600',
      hoverBorder: 'hover:border-cyan-400/70 dark:hover:border-cyan-500/60',
      glowBg: 'from-cyan-500/12 via-sky-500/5 to-transparent',
      arrowHover: 'group-hover:text-cyan-500',
    },
    {
      id: 'multi_agent',
      title: 'Multi-Agent',
      subtitle: 'Central specialist orchestrator',
      icon: <Network className="w-4 h-4" />,
      iconGradient: 'from-blue-500 to-cyan-500',
      hoverBorder: 'hover:border-blue-400/70 dark:hover:border-blue-500/60',
      glowBg: 'from-blue-500/12 via-cyan-500/5 to-transparent',
      arrowHover: 'group-hover:text-blue-500',
    },
    {
      id: 'proactive',
      title: 'Proactive',
      subtitle: 'Briefings, reminders & alerts',
      icon: <Sunrise className="w-4 h-4" />,
      iconGradient: 'from-orange-500 to-rose-500',
      hoverBorder: 'hover:border-orange-400/70 dark:hover:border-orange-500/60',
      glowBg: 'from-orange-500/12 via-rose-500/5 to-transparent',
      arrowHover: 'group-hover:text-orange-500',
    },
    {
      id: 'security',
      title: 'Security',
      subtitle: 'Permissions, approvals & stop',
      icon: <ShieldCheck className="w-4 h-4" />,
      iconGradient: 'from-teal-500 to-emerald-600',
      hoverBorder: 'hover:border-teal-400/70 dark:hover:border-teal-500/60',
      glowBg: 'from-teal-500/12 via-emerald-500/5 to-transparent',
      arrowHover: 'group-hover:text-teal-500',
    },
    {
      id: 'workspace_cloud',
      title: 'Workspace & Cloud',
      subtitle: 'Gmail, Calendar, Drive & Sync',
      icon: <Cloud className="w-4 h-4" />,
      iconGradient: 'from-sky-500 via-indigo-500 to-fuchsia-600',
      hoverBorder: 'hover:border-indigo-400/70 dark:hover:border-indigo-500/60',
      glowBg: 'from-sky-500/12 via-indigo-500/8 to-transparent',
      arrowHover: 'group-hover:text-indigo-500',
    },
    {
      id: 'knowledge_studio',
      title: 'Knowledge Studio',
      subtitle: 'PDFs, docs & voice memos',
      icon: <FileAudio className="w-4 h-4" />,
      iconGradient: 'from-fuchsia-500 via-rose-500 to-amber-500',
      hoverBorder: 'hover:border-fuchsia-400/70 dark:hover:border-fuchsia-500/60',
      glowBg: 'from-fuchsia-500/12 via-rose-500/6 to-transparent',
      arrowHover: 'group-hover:text-fuchsia-500',
    },
    {
      id: 'video',
      title: 'Video Generation',
      subtitle: 'Offline text & image action clips',
      icon: <Film className="w-4 h-4" />,
      iconGradient: 'from-orange-500 via-red-500 to-rose-600',
      hoverBorder: 'hover:border-orange-400/70 dark:hover:border-orange-500/60',
      glowBg: 'from-orange-500/12 via-red-500/6 to-transparent',
      arrowHover: 'group-hover:text-orange-500',
    },
  ];

  const protocols: {
    id: JarvisSettings['activeProtocol'];
    label: string;
    detail: string;
    icon: React.ReactNode;
    activeClass: string;
  }[] = [
    {
      id: 'nominal',
      label: 'Nominal',
      detail: 'Balanced workspace',
      icon: <Sun className="w-3.5 h-3.5" />,
      activeClass: 'border-sky-500 bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/25',
    },
    {
      id: 'study',
      label: 'Study',
      detail: 'Focused reading',
      icon: <BookOpen className="w-3.5 h-3.5" />,
      activeClass: 'border-emerald-500 bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25',
    },
    {
      id: 'work',
      label: 'Work',
      detail: 'High output lighting',
      icon: <Briefcase className="w-3.5 h-3.5" />,
      activeClass: 'border-indigo-500 bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25',
    },
    {
      id: 'cinema',
      label: 'Cinema',
      detail: 'Dimmed media scene',
      icon: <Clapperboard className="w-3.5 h-3.5" />,
      activeClass: 'border-rose-500 bg-gradient-to-r from-rose-500 to-orange-500 text-white shadow-sm shadow-rose-500/25',
    },
    {
      id: 'night',
      label: 'Night',
      detail: 'Quiet low glare',
      icon: <Moon className="w-3.5 h-3.5" />,
      activeClass: 'border-violet-500 bg-gradient-to-r from-violet-600 to-indigo-700 text-white shadow-sm shadow-violet-500/25',
    },
  ];

  const quickCommands = [
    'Agent: Triage inbox & plan tasks',
    'Morning briefing',
    'Weather here',
    'Pick location',
    'Turn on living room lights',
    'Enroll my voice',
  ];

  const themeSwatches: { id: HologramTheme; label: string; dotClass: string }[] = [
    { id: 'cyan', label: 'Cyan core', dotClass: 'bg-sky-500' },
    { id: 'gold', label: 'Gold core', dotClass: 'bg-amber-500' },
    { id: 'purple', label: 'Violet core', dotClass: 'bg-violet-500' },
  ];

  return (
    <div className="space-y-6">
      {/* Main Precision Command Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Holographic Voice Command Chamber */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1120] p-6 flex flex-col justify-between gap-5 relative overflow-hidden">
          <div className="absolute inset-0 jarvis-grid-surface pointer-events-none opacity-80" aria-hidden="true" />
          <div className="absolute inset-0 jarvis-core-aura pointer-events-none" aria-hidden="true" />

          {/* Chamber Top Row */}
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Voice Command Core
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <select
                  aria-label="Jarvis voice profile"
                  value={settings.voiceProfile}
                  onChange={(e) => {
                    const nextVoice = e.target.value as JarvisSettings['voiceProfile'];
                    onUpdateSettings({ voiceProfile: nextVoice });
                    if (settings.voiceFeedback) {
                      const chosen = VOICE_PROFILES.find((v) => v.id === nextVoice);
                      speakText(
                        `Voice switched to ${chosen?.shortLabel || 'Jarvis Male'}, sir. Ready at your command.`,
                        nextVoice,
                      );
                    }
                  }}
                  title={`Active voice: ${activeVoiceLabel}`}
                  className="bg-transparent text-xs font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 focus:outline-none cursor-pointer pr-1"
                >
                  <optgroup label="Male Voices">
                    {VOICE_PROFILES.filter((v) => v.gender === 'male').map((v) => (
                      <option
                        key={v.id}
                        value={v.id}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {v.shortLabel}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Female Voices">
                    {VOICE_PROFILES.filter((v) => v.gender === 'female').map((v) => (
                      <option
                        key={v.id}
                        value={v.id}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {v.shortLabel}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{settings.activeProtocol}</span>
                {settings.voiceLockEnabled && settings.voiceprint && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Owner locked
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ hudStyle: 'arcReactor' })}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    settings.hudStyle === 'arcReactor'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Core
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ hudStyle: 'jarvis' })}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    settings.hudStyle === 'jarvis'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Hologram
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Precision Orbital Core */}
          <div className="relative z-10 flex flex-col items-center justify-center py-2 gap-4">
            <div
              className={`relative w-60 h-60 flex items-center justify-center transition-transform duration-300 ${
                isListening ? 'scale-[1.04]' : 'scale-100'
              }`}
            >
              {/* Expanding Harmonic Wave Rings while Listening or Thinking */}
              {(isListening || isThinking) && (
                <>
                  <span
                    className="absolute inset-4 rounded-full border-2 animate-orb-ripple pointer-events-none"
                    style={{ borderColor: 'var(--jarvis-accent-bright)' }}
                    aria-hidden="true"
                  />
                  <span
                    className="absolute inset-4 rounded-full border animate-orb-ripple pointer-events-none"
                    style={{
                      borderColor: 'var(--jarvis-accent-secondary)',
                      animationDelay: '0.7s',
                    }}
                    aria-hidden="true"
                  />
                </>
              )}

              {/* Calibrated Outer Prismatic Degree Reticle SVG */}
              <svg
                viewBox="0 0 240 240"
                className="absolute inset-0 w-full h-full animate-orbit-slow pointer-events-none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="jarvisOuterRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--jarvis-accent-bright)" />
                    <stop offset="50%" stopColor="var(--jarvis-accent-secondary)" />
                    <stop offset="100%" stopColor="var(--jarvis-accent-tertiary)" />
                  </linearGradient>
                </defs>
                <circle
                  cx="120"
                  cy="120"
                  r="114"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="3 9"
                  className="text-slate-300 dark:text-slate-700"
                />
                <circle
                  cx="120"
                  cy="120"
                  r="102"
                  fill="none"
                  stroke="url(#jarvisOuterRingGrad)"
                  strokeWidth="1.75"
                  strokeDasharray="48 16 14 16"
                  opacity={isListening ? '1' : '0.72'}
                />
              </svg>

              {/* Inner Counter-Rotating Calibration Ring */}
              <svg
                viewBox="0 0 240 240"
                className="absolute inset-0 w-full h-full animate-orbit-reverse pointer-events-none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="jarvisInnerRingGrad" x1="100%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="var(--jarvis-accent-tertiary)" />
                    <stop offset="55%" stopColor="var(--jarvis-accent-bright)" />
                    <stop offset="100%" stopColor="var(--jarvis-accent-secondary)" />
                  </linearGradient>
                </defs>
                <circle
                  cx="120"
                  cy="120"
                  r="92"
                  fill="none"
                  stroke="url(#jarvisInnerRingGrad)"
                  strokeWidth="1.35"
                  strokeDasharray="24 30 8 24"
                  opacity={isThinking ? '1' : '0.62'}
                />
              </svg>

              {/* Main Interactive Orb Button */}
              <button
                type="button"
                onClick={() => (isListening ? stopListening() : void startListening())}
                aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
                className="relative w-44 h-44 rounded-full overflow-hidden border-2 bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer group transition-all duration-200 hover:scale-[1.03] active:scale-[0.98] shadow-lg shadow-sky-500/20"
                style={{ borderColor: 'var(--jarvis-accent-border)' }}
              >
                <img
                  src={coreImageSrc}
                  alt="JARVIS Holographic Core"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover animate-core-breathe transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent flex flex-col items-center justify-end pb-4">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                    {isListening ? (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-rose-400" />
                        Stop Listening
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" style={{ color: 'var(--jarvis-accent-bright)' }} />
                        {isThinking ? 'Processing...' : 'Tap to Speak'}
                      </>
                    )}
                  </span>
                </div>
              </button>
            </div>

            {/* Live Chromatic Acoustic Ribbon + Hologram Palette Selector */}
            <div className="w-full flex flex-col items-center gap-2.5">
              <div
                className="flex items-center justify-center gap-1 h-7"
                aria-hidden="true"
              >
                {Array.from({ length: WAVE_BAR_COUNT }).map((_, i) => {
                  const ratio = i / (WAVE_BAR_COUNT - 1);
                  const centerDist = Math.abs(i - (WAVE_BAR_COUNT - 1) / 2) / ((WAVE_BAR_COUNT - 1) / 2);
                  const envelope = 1 - centerDist * 0.6;
                  const activeWave = isListening
                    ? 0.35 + 0.65 * Math.abs(Math.sin(waveTick * 0.55 + i * 0.65))
                    : isThinking
                      ? 0.28 + 0.48 * Math.abs(Math.sin(waveTick * 0.35 + i * 0.45))
                      : 0.24 + 0.14 * Math.sin(i * 0.6);
                  const scaleY = Math.max(0.18, Math.min(1, activeWave * envelope));
                  const hue =
                    settings.hologramTheme === 'gold'
                      ? Math.round(32 + ratio * 330) % 360
                      : settings.hologramTheme === 'purple'
                        ? Math.round(255 + ratio * 95) % 360
                        : Math.round(192 + ratio * 138);
                  return (
                    <span
                      key={i}
                      className="w-1 h-6 rounded-full transition-transform duration-150"
                      style={{
                        transform: `scaleY(${scaleY})`,
                        backgroundColor:
                          isListening || isThinking
                            ? `hsl(${hue}, 88%, 58%)`
                            : `hsla(${hue}, 80%, 58%, 0.45)`,
                      }}
                    />
                  );
                })}
              </div>

              {/* Compact Hologram Palette Selector */}
              <div className="flex items-center gap-2">
                {themeSwatches.map((swatch) => {
                  const selected = settings.hologramTheme === swatch.id;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => onUpdateSettings({ hologramTheme: swatch.id })}
                      aria-label={swatch.label}
                      title={swatch.label}
                      className={`w-5 h-5 rounded-full flex items-center justify-center border transition-transform duration-150 ${
                        selected
                          ? 'border-slate-900 dark:border-white scale-110'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${swatch.dotClass}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {heardText && (
              <p className="text-xs text-center text-sky-600 dark:text-sky-400 max-w-xs truncate">
                Heard: "{heardText}"
              </p>
            )}
            {voiceVerifyStatus && (
              <p
                className={`text-xs text-center max-w-xs inline-flex items-center gap-1.5 ${
                  voiceVerifyStatus.verified
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {voiceVerifyStatus.verified ? (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{voiceVerifyStatus.text}</span>
              </p>
            )}
            {voiceError && (
              <p className="text-xs text-center text-amber-600 dark:text-amber-400 max-w-xs">
                {voiceError}
              </p>
            )}
          </div>

          {/* Voice, Voice Lock & Sentry Quick Toggles */}
          <div className="relative z-10 w-full grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => onUpdateSettings({ alwaysOnWakeWord: !settings.alwaysOnWakeWord })}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                settings.alwaysOnWakeWord
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              Wake: {settings.alwaysOnWakeWord ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={onOpenVoiceLock}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                settings.voiceLockEnabled && settings.voiceprint
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
              title={
                settings.voiceLockEnabled && settings.voiceprint
                  ? 'Owner Voice Lock active — click to test or manage'
                  : 'Enroll your voice so Jarvis responds only to you'
              }
            >
              <Fingerprint className="w-3.5 h-3.5 shrink-0" />
              {settings.voiceLockEnabled && settings.voiceprint ? 'My Voice' : 'Voice Lock'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (settings.voiceFeedback) stopSpeaking();
                onUpdateSettings({ voiceFeedback: !settings.voiceFeedback });
              }}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                settings.voiceFeedback
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {settings.voiceFeedback ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Voice
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ sentryArmed: !settings.sentryArmed })}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                settings.sentryArmed
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Sentry
            </button>
          </div>
        </section>

        {/* Right: Executive Briefing & Direct Command Omnibar */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            {/* Greeting & Live Clock Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 pb-4">
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight jarvis-gradient-text">
                  {greeting}
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono-tabular">{formattedClock}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formattedDate}</span>
                  {settings.deviceLocation && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[200px]">
                        {settings.deviceLocation.city || settings.deviceLocation.formattedAddress}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => speakText(lastReply, settings.voiceProfile)}
                  disabled={!lastReply}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  Read Aloud
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('hermes')}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                  Hermes Memory
                </button>
              </div>
            </div>

            {/* Editorial Briefing Well */}
            <div className="min-h-[192px] max-h-[270px] overflow-y-auto rounded-xl bg-slate-50/90 dark:bg-[#070B16] border border-slate-200/80 dark:border-slate-800/90 p-5 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
              {isThinking ? (
                <div className="space-y-3 animate-pulse">
                  <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                  <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-11/12" />
                  <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                </div>
              ) : (
                <div className="prose prose-sm dark:prose-invert max-w-none prose-p:leading-relaxed prose-strong:text-slate-900 dark:prose-strong:text-white">
                  <ReactMarkdown>{lastReply}</ReactMarkdown>
                </div>
              )}
            </div>

            {/* Quick Voice & Command Shortcuts */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Quick commands
              </div>
              <div className="flex flex-wrap gap-2">
                {quickCommands.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => void handleSubmit(cmd)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100/90 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-transparent hover:border-sky-500/50 hover:text-sky-700 dark:hover:text-sky-300 transition-colors whitespace-nowrap"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Direct Command Omnibar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit();
            }}
            className="flex items-center gap-2 pt-1"
          >
            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ask Jarvis anything, control devices, or say "Morning briefing"...'
                className="w-full h-12 pl-4 pr-11 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#070B16] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/70 transition-colors"
              />
              <button
                type="button"
                onClick={() => (isListening ? stopListening() : void startListening())}
                aria-label={isListening ? 'Stop microphone' : 'Dictate command'}
                title={isListening ? 'Stop microphone' : 'Speak command'}
                className={`absolute right-2 p-2 rounded-lg transition-colors ${
                  isListening
                    ? 'text-rose-500 bg-rose-500/10'
                    : 'text-slate-400 hover:text-sky-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={isThinking || !input.trim()}
              className="h-12 px-5 rounded-xl jarvis-btn-chromatic text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </section>
      </div>

      {/* Hardware Protocols Strip (Full-Width Row Below Hero) */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="px-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hardware Protocols
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Switch lighting scenes and workspace focus posture in one tap
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {protocols.map((proto) => {
              const active = settings.activeProtocol === proto.id;
              return (
                <button
                  key={proto.id}
                  type="button"
                  onClick={() => onActivateProtocol(proto.id)}
                  className={`px-3.5 py-2 rounded-xl border text-left transition-all duration-150 flex items-center gap-2 whitespace-nowrap hover:-translate-y-0.5 active:translate-y-0 ${
                    active
                      ? proto.activeClass
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 hover:border-indigo-400/60 dark:hover:border-indigo-500/60'
                  }`}
                >
                  <span className="shrink-0">{proto.icon}</span>
                  <span className="text-xs font-medium">{proto.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Workspace Agent Modules Grid (Chat Mode through Security — placed above Superpower Modules) */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Agent &amp; Workspace Modules
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jump directly into Chat Mode, specialist agents, briefings, and security guardrails
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {workspaceModules.length} modules
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {workspaceModules.map((mod, idx) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => onSelectMode(mod.id)}
              style={{ animationDelay: `${idx * 24}ms` }}
              className={`jarvis-module-card animate-tile-rise group text-left p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 ${mod.hoverBorder} flex flex-col gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500`}
            >
              <div
                className={`absolute inset-0 bg-gradient-to-br ${mod.glowBg} opacity-75 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none`}
                aria-hidden="true"
              />
              <div className="relative z-10 flex items-center justify-between">
                <div
                  className={`w-9 h-9 rounded-lg bg-gradient-to-br ${mod.iconGradient} text-white flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-110`}
                >
                  {mod.icon}
                </div>
                <ArrowUpRight
                  className={`w-4 h-4 text-slate-400 dark:text-slate-600 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${mod.arrowHover}`}
                />
              </div>
              <div className="relative z-10">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {mod.title}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {mod.subtitle}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Superpowers Grid (All 8 JARVIS Modules) */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Superpower Modules
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Direct optical, translation, airspace, security, and power subsystems
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('productivity')}
            className="text-xs font-medium text-indigo-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            Productivity & Smart Home
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {superpowers.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpenModal(item.id)}
              style={{ animationDelay: `${(idx + 4) * 24}ms` }}
              className={`jarvis-module-card animate-tile-rise group text-left p-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 ${item.hoverBorder} flex flex-col gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500`}
            >
              <div
                className={`absolute inset-0 bg-gradient-to-br ${item.glowBg} opacity-70 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none`}
                aria-hidden="true"
              />
              <div className="relative z-10 flex items-center justify-between">
                <div
                  className={`w-9 h-9 rounded-lg bg-gradient-to-br ${item.iconGradient} text-white flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-110`}
                >
                  {item.icon}
                </div>
                <ArrowUpRight
                  className={`w-4 h-4 text-slate-400 dark:text-slate-600 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${item.arrowHover}`}
                />
              </div>
              <div className="relative z-10">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {item.title}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {item.subtitle}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
