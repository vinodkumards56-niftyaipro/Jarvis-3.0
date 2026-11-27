import type { VoiceProfileId } from '../types/jarvis';

export interface VoiceProfile {
  id: VoiceProfileId;
  label: string;
  accent: string;
  lang: string;
  pitch: number;
  rate: number;
  neuralVoice: 'Charon' | 'Kore' | 'Puck' | 'Fenrir' | 'Zephyr';
  neuralStyle: string;
}

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    id: 'paul',
    label: 'Paul (British JARVIS)',
    accent: 'en-GB',
    lang: 'en-GB',
    pitch: 0.88,
    rate: 0.98,
    neuralVoice: 'Charon',
    neuralStyle: 'Calm, poised, intelligent British executive personal AI butler',
  },
  {
    id: 'friday',
    label: 'Friday (Irish)',
    accent: 'en-IE',
    lang: 'en-IE',
    pitch: 1.06,
    rate: 1.02,
    neuralVoice: 'Kore',
    neuralStyle: 'Warm, crisp, articulate personal AI assistant',
  },
  {
    id: 'stark',
    label: 'Stark (US)',
    accent: 'en-US',
    lang: 'en-US',
    pitch: 0.96,
    rate: 1.04,
    neuralVoice: 'Puck',
    neuralStyle: 'Confident, sharp, conversational tech founder assistant',
  },
  {
    id: 'kip',
    label: 'Kip (Deep)',
    accent: 'en-GB',
    lang: 'en-GB',
    pitch: 0.78,
    rate: 0.92,
    neuralVoice: 'Fenrir',
    neuralStyle: 'Deep, calm, authoritative briefing narrator',
  },
  {
    id: 'cortana',
    label: 'Cortana (Smooth)',
    accent: 'en-US',
    lang: 'en-US',
    pitch: 1.1,
    rate: 1.0,
    neuralVoice: 'Zephyr',
    neuralStyle: 'Smooth, natural, friendly AI companion',
  },
];

const NEURAL_VOICE_KEY = 'jarvis_neural_tts_enabled_v1';
let activeAudioElement: HTMLAudioElement | null = null;
let activeSpeakToken = 0;

export function isNeuralVoiceEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(NEURAL_VOICE_KEY);
  return saved === null ? true : saved === 'true';
}

export function setNeuralVoiceEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(NEURAL_VOICE_KEY, enabled ? 'true' : 'false');
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

function speakWithBrowserFallback(
  clean: string,
  profile: VoiceProfile,
  langOverride?: string,
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean.slice(0, 600));
  utterance.lang = langOverride || profile.lang;
  utterance.pitch = profile.pitch;
  utterance.rate = profile.rate;

  const voices = window.speechSynthesis.getVoices();
  const targetLang = (langOverride || profile.lang).toLowerCase();
  const matched =
    voices.find((v) => v.lang.toLowerCase() === targetLang) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(targetLang.split('-')[0]));
  if (matched) utterance.voice = matched;

  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  activeSpeakToken += 1;
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioElement = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(
  text: string,
  profileId: VoiceProfileId = 'paul',
  langOverride?: string,
): void {
  if (typeof window === 'undefined') return;
  const clean = text.replace(/[#*_`>]/g, '').trim();
  if (!clean) return;

  stopSpeaking();
  const myToken = ++activeSpeakToken;
  const profile = VOICE_PROFILES.find((p) => p.id === profileId) ?? VOICE_PROFILES[0];

  const useNeural = isNeuralVoiceEnabled() && (typeof navigator === 'undefined' || navigator.onLine);
  if (!useNeural) {
    speakWithBrowserFallback(clean, profile, langOverride);
    return;
  }

  // Natural Gemini 3.8 Neural TTS via server endpoint (gracefully falls back to browser speech if offline/busy)
  void fetch('/api/ai/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: clean.slice(0, 900),
      voiceName: profile.neuralVoice,
      style: profile.neuralStyle,
    }),
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
      return (await res.json()) as { audioBase64?: string; mimeType?: string };
    })
    .then((data) => {
      if (myToken !== activeSpeakToken || !data.audioBase64) return;
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      activeAudioElement = audio;
      audio.onended = () => {
        if (activeAudioElement === audio) activeAudioElement = null;
      };
      void audio.play().catch(() => {
        if (myToken === activeSpeakToken) {
          speakWithBrowserFallback(clean, profile, langOverride);
        }
      });
    })
    .catch(() => {
      if (myToken === activeSpeakToken) {
        speakWithBrowserFallback(clean, profile, langOverride);
      }
    });
}

export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const audioBase64 = btoa(binary);

  const res = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/webm',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { transcript?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Transcription failed (${res.status})`);
  }
  return data.transcript || '';
}

export function containsWakeWord(transcript: string): boolean {
  const lower = transcript.toLowerCase();
  return (
    lower.includes('jarvis') ||
    lower.includes('hey jarvis') ||
    lower.includes('j.a.r.v.i.s') ||
    lower.includes('jervis')
  );
}
