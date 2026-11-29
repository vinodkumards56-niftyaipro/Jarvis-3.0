import type { VoiceProfileId } from '../types/jarvis';

export interface VoiceProfile {
  id: VoiceProfileId;
  label: string;
  shortLabel: string;
  gender: 'male' | 'female';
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
    label: 'Jarvis — Male (British Butler)',
    shortLabel: 'Jarvis (Male)',
    gender: 'male',
    accent: 'en-GB',
    lang: 'en-GB',
    pitch: 0.85,
    rate: 0.97,
    neuralVoice: 'Charon',
    neuralStyle: 'Deep, calm, poised British male executive AI butler',
  },
  {
    id: 'kip',
    label: 'Jarvis — Deep Male (Baritone)',
    shortLabel: 'Deep Male',
    gender: 'male',
    accent: 'en-GB',
    lang: 'en-GB',
    pitch: 0.76,
    rate: 0.93,
    neuralVoice: 'Fenrir',
    neuralStyle: 'Rich, deep, authoritative male baritone briefing narrator',
  },
  {
    id: 'stark',
    label: 'Stark — Male (US Executive)',
    shortLabel: 'Stark (Male)',
    gender: 'male',
    accent: 'en-US',
    lang: 'en-US',
    pitch: 0.92,
    rate: 1.02,
    neuralVoice: 'Puck',
    neuralStyle: 'Confident, sharp, conversational American male tech assistant',
  },
  {
    id: 'friday',
    label: 'Friday — Female (Irish)',
    shortLabel: 'Friday (Female)',
    gender: 'female',
    accent: 'en-IE',
    lang: 'en-IE',
    pitch: 1.06,
    rate: 1.02,
    neuralVoice: 'Kore',
    neuralStyle: 'Warm, crisp, articulate Irish female personal AI assistant',
  },
  {
    id: 'cortana',
    label: 'Cortana — Female (Smooth)',
    shortLabel: 'Cortana (Female)',
    gender: 'female',
    accent: 'en-US',
    lang: 'en-US',
    pitch: 1.08,
    rate: 1.0,
    neuralVoice: 'Zephyr',
    neuralStyle: 'Smooth, natural, friendly female AI companion',
  },
];

const NEURAL_VOICE_KEY = 'jarvis_neural_tts_enabled_v1';
let activeAudioElement: HTMLAudioElement | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let sharedAudioContext: AudioContext | null = null;
let activeSpeakToken = 0;

// Unlock a shared Web Audio context on the first user gesture so async Gemini Neural TTS
// plays reliably on Android Chrome, iOS Safari, and Desktop without autoplay blocking.
function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioContext) {
    sharedAudioContext = new Ctor();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => {
      // Will unlock on next gesture
    });
  }
  return sharedAudioContext;
}

if (typeof window !== 'undefined') {
  const unlockAudio = () => {
    getOrCreateAudioContext();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  };
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
}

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
  return Boolean(
    (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
      .SpeechRecognition ||
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .webkitSpeechRecognition,
  );
}

const MALE_VOICE_REGEX =
  /\b(male|daniel|arthur|oliver|george|ryan|guy|david|mark|matthew|alex|james|thomas|andrew|christopher|eric|roger|steffan|brian|liam|reed|aaron|fred|gordon|malcolm|jamie|martin|eddy|grandpa|rocko|sandy)\b/i;

const FEMALE_VOICE_REGEX =
  /\b(female|samantha|victoria|karen|moira|tessa|serena|kate|martha|susan|zira|hazel|sonia|libby|jenny|aria|claire|fiona|allison|ava|nicky|veena|rishi_f|shelley|flo|grandma)\b/i;

function pickBestBrowserVoice(
  voices: SpeechSynthesisVoice[],
  profile: VoiceProfile,
  langOverride?: string,
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const targetLang = (langOverride || profile.lang).toLowerCase();
  const baseLang = targetLang.split('-')[0];
  const wantMale = profile.gender === 'male';

  const matchesGender = (v: SpeechSynthesisVoice) => {
    const name = v.name;
    if (wantMale) {
      return MALE_VOICE_REGEX.test(name) && !FEMALE_VOICE_REGEX.test(name);
    }
    return FEMALE_VOICE_REGEX.test(name) && !MALE_VOICE_REGEX.test(name);
  };

  const notOppositeGender = (v: SpeechSynthesisVoice) =>
    wantMale ? !FEMALE_VOICE_REGEX.test(v.name) : !MALE_VOICE_REGEX.test(v.name);

  // 1. Exact locale + explicit gender match (e.g. "Google UK English Male", "Daniel (en-GB)")
  return (
    voices.find((v) => v.lang.toLowerCase() === targetLang && matchesGender(v)) ||
    // 2. Same base language + explicit gender match (e.g. "Google US English Male", "Microsoft David")
    voices.find((v) => v.lang.toLowerCase().startsWith(baseLang) && matchesGender(v)) ||
    // 3. Exact locale + not opposite gender
    voices.find((v) => v.lang.toLowerCase() === targetLang && notOppositeGender(v)) ||
    // 4. Same base language + not opposite gender
    voices.find((v) => v.lang.toLowerCase().startsWith(baseLang) && notOppositeGender(v)) ||
    // 5. Any voice matching locale
    voices.find((v) => v.lang.toLowerCase() === targetLang) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(baseLang))
  );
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
  const matched = pickBestBrowserVoice(voices, profile, langOverride);
  if (matched) {
    utterance.voice = matched;
    // If OS only has a female/unlabeled voice while user requested male, deepen pitch slightly
    if (profile.gender === 'male' && FEMALE_VOICE_REGEX.test(matched.name)) {
      utterance.pitch = Math.min(profile.pitch, 0.72);
    }
  }

  window.speechSynthesis.speak(utterance);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function playWavBase64(
  audioBase64: string,
  mimeType: string,
  myToken: number,
): Promise<boolean> {
  if (myToken !== activeSpeakToken) return true;

  // Prefer unlocked Web Audio API so mobile browsers (Android Chrome / iOS) never block async playback
  const ctx = getOrCreateAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const arrayBuf = base64ToArrayBuffer(audioBase64);
      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (myToken !== activeSpeakToken) return true;
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      activeBufferSource = source;
      source.onended = () => {
        if (activeBufferSource === source) activeBufferSource = null;
      };
      source.start(0);
      return true;
    } catch {
      // Fall through to HTMLAudioElement
    }
  }

  if (myToken !== activeSpeakToken) return true;
  try {
    const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${audioBase64}`);
    activeAudioElement = audio;
    audio.onended = () => {
      if (activeAudioElement === audio) activeAudioElement = null;
    };
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  activeSpeakToken += 1;
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // ignore
    }
    activeBufferSource = null;
  }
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

  // Prime AudioContext synchronously while inside user gesture if possible
  getOrCreateAudioContext();

  stopSpeaking();
  const myToken = ++activeSpeakToken;
  const profile = VOICE_PROFILES.find((p) => p.id === profileId) ?? VOICE_PROFILES[0];

  const useNeural = isNeuralVoiceEnabled() && (typeof navigator === 'undefined' || navigator.onLine);
  if (!useNeural) {
    speakWithBrowserFallback(clean, profile, langOverride);
    return;
  }

  // Natural Gemini 3.8 Neural TTS via server endpoint (gracefully falls back to male/female browser speech if offline/busy)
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
    .then(async (data) => {
      if (myToken !== activeSpeakToken || !data.audioBase64) return;
      const played = await playWavBase64(data.audioBase64, data.mimeType || 'audio/wav', myToken);
      if (!played && myToken === activeSpeakToken) {
        speakWithBrowserFallback(clean, profile, langOverride);
      }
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
