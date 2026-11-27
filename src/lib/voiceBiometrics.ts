import type { VoiceLockSensitivity, VoiceprintProfile } from '../types/jarvis';

export const ENROLLMENT_PHRASES = [
  'Hey Jarvis, initialize my personal voice profile and verify my identity.',
  'Jarvis, recognize only my voice for all commands and system protocols.',
  'Hey Jarvis, prepare my morning briefing and check the local weather.',
];

export const SENSITIVITY_THRESHOLDS: Record<VoiceLockSensitivity, number> = {
  relaxed: 0.70,
  balanced: 0.78,
  strict: 0.85,
};

interface AcousticFrame {
  mfcc: number[]; // 13 dims (c1..c13)
  timbre: number[]; // 9 dims (6 normalized sub-bands + centroid + rolloff + flatness)
  pitchHz: number | null;
  rms: number;
  timestamp: number;
}

export interface CapturedVoiceSample {
  mfcc: number[];
  timbre: number[];
  meanPitchHz: number;
  pitchStdHz: number;
  voicedFrames: number;
}

export interface VoiceVerificationResult {
  verified: boolean;
  score: number; // 0..1
  threshold: number;
  voicedFrames: number;
  detectedPitchHz: number | null;
  reason: string;
}

// ---------------------------------------------------------------------------
// DSP Helpers: Mel Filterbank, DCT-II (MFCC), Autocorrelation Pitch (F0)
// ---------------------------------------------------------------------------
function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

interface MelFilterbankCache {
  sampleRate: number;
  fftSize: number;
  filters: Float32Array[];
}

let cachedFilterbank: MelFilterbankCache | null = null;
const NUM_MEL_BANDS = 26;
const NUM_MFCC = 13;

function getMelFilterbank(sampleRate: number, fftSize: number): Float32Array[] {
  if (
    cachedFilterbank &&
    cachedFilterbank.sampleRate === sampleRate &&
    cachedFilterbank.fftSize === fftSize
  ) {
    return cachedFilterbank.filters;
  }

  const binCount = fftSize / 2;
  const minMel = hzToMel(80);
  const maxMel = hzToMel(Math.min(7600, sampleRate / 2));
  const melPoints: number[] = [];
  for (let i = 0; i < NUM_MEL_BANDS + 2; i++) {
    const mel = minMel + ((maxMel - minMel) * i) / (NUM_MEL_BANDS + 1);
    melPoints.push(melToHz(mel));
  }

  const binIndices = melPoints.map((hz) => Math.floor(((fftSize + 1) * hz) / sampleRate));
  const filters: Float32Array[] = [];

  for (let m = 1; m <= NUM_MEL_BANDS; m++) {
    const filter = new Float32Array(binCount);
    const left = binIndices[m - 1];
    const center = binIndices[m];
    const right = binIndices[m + 1];

    for (let k = left; k < center; k++) {
      if (k >= 0 && k < binCount && center > left) {
        filter[k] = (k - left) / (center - left);
      }
    }
    for (let k = center; k <= right; k++) {
      if (k >= 0 && k < binCount && right > center) {
        filter[k] = (right - k) / (right - center);
      }
    }
    filters.push(filter);
  }

  cachedFilterbank = { sampleRate, fftSize, filters };
  return filters;
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-9) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 1e-9) return 0;
  return dot / denom;
}

function estimatePitchHz(timeData: Float32Array, sampleRate: number): number | null {
  const n = timeData.length;
  const minLag = Math.max(16, Math.floor(sampleRate / 380)); // 380 Hz max F0
  const maxLag = Math.min(Math.floor(n / 2), Math.floor(sampleRate / 70)); // 70 Hz min F0

  let energy0 = 0;
  for (let i = 0; i < n; i++) energy0 += timeData[i] * timeData[i];
  if (energy0 < 1e-4) return null;

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let normA = 0;
    let normB = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const a = timeData[i];
      const b = timeData[i + lag];
      sum += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    if (denom < 1e-7) continue;
    const corr = sum / denom;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  // Require strong harmonic periodicity to confirm voiced pitch
  if (bestLag > 0 && bestCorr >= 0.42) {
    return sampleRate / bestLag;
  }
  return null;
}

function extractAcousticFrame(
  analyser: AnalyserNode,
  sampleRate: number,
  timeBuf: Float32Array,
  freqDbBuf: Float32Array,
): { frame: AcousticFrame | null; level: number } {
  analyser.getFloatTimeDomainData(timeBuf);
  analyser.getFloatFrequencyData(freqDbBuf);

  // Compute RMS energy and Zero-Crossing Rate for VAD
  let sumSq = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < timeBuf.length; i++) {
    const s = timeBuf[i];
    sumSq += s * s;
    if (i > 0 && ((timeBuf[i - 1] >= 0 && s < 0) || (timeBuf[i - 1] < 0 && s >= 0))) {
      zeroCrossings++;
    }
  }
  const rms = Math.sqrt(sumSq / timeBuf.length);
  const zcr = zeroCrossings / timeBuf.length;
  const level = Math.min(1, rms * 6.5);

  // Ignore silence and unvoiced hiss/broadband noise
  if (rms < 0.014 || zcr > 0.30) {
    return { frame: null, level };
  }

  // Convert dB spectrum to linear power spectrum
  const binCount = freqDbBuf.length;
  const power = new Float32Array(binCount);
  let totalPower = 0;
  let weightedFreqSum = 0;
  let logPowerSum = 0;
  const hzPerBin = sampleRate / analyser.fftSize;

  for (let k = 1; k < binCount; k++) {
    const db = Number.isFinite(freqDbBuf[k]) ? Math.max(-120, freqDbBuf[k]) : -120;
    const p = Math.pow(10, db / 10);
    power[k] = p;
    totalPower += p;
    weightedFreqSum += k * hzPerBin * p;
    logPowerSum += Math.log(p + 1e-12);
  }
  if (totalPower < 1e-10) {
    return { frame: null, level };
  }

  // Mel-filterbank log energies -> DCT-II -> MFCCs c1..c13 (volume-invariant)
  const filters = getMelFilterbank(sampleRate, analyser.fftSize);
  const logMel = new Float32Array(NUM_MEL_BANDS);
  for (let m = 0; m < NUM_MEL_BANDS; m++) {
    const f = filters[m];
    let bandEnergy = 0;
    for (let k = 0; k < binCount; k++) {
      if (f[k] > 0) bandEnergy += power[k] * f[k];
    }
    logMel[m] = Math.log(bandEnergy + 1e-10);
  }

  const mfcc: number[] = [];
  for (let c = 1; c <= NUM_MFCC; c++) {
    let sum = 0;
    for (let m = 0; m < NUM_MEL_BANDS; m++) {
      sum += logMel[m] * Math.cos((Math.PI * c * (m + 0.5)) / NUM_MEL_BANDS);
    }
    mfcc.push(sum);
  }

  // Spectral centroid, 85% rolloff, flatness, and 6 formant sub-band energy ratios
  const centroidHz = weightedFreqSum / totalPower;
  let cumPower = 0;
  let rolloffHz = sampleRate / 2;
  const rolloffTarget = totalPower * 0.85;
  for (let k = 1; k < binCount; k++) {
    cumPower += power[k];
    if (cumPower >= rolloffTarget) {
      rolloffHz = k * hzPerBin;
      break;
    }
  }
  const geomMean = Math.exp(logPowerSum / (binCount - 1));
  const arithMean = totalPower / (binCount - 1);
  const flatness = Math.min(1, geomMean / (arithMean + 1e-12));

  const bandEdgesHz = [80, 250, 600, 1200, 2400, 4200, 7200];
  const subBands: number[] = [];
  for (let b = 0; b < bandEdgesHz.length - 1; b++) {
    const startBin = Math.max(1, Math.floor(bandEdgesHz[b] / hzPerBin));
    const endBin = Math.min(binCount - 1, Math.ceil(bandEdgesHz[b + 1] / hzPerBin));
    let e = 0;
    for (let k = startBin; k <= endBin; k++) e += power[k];
    subBands.push(Math.log1p((e / totalPower) * 20));
  }

  const timbre = [
    ...subBands,
    Math.min(1, centroidHz / 4000),
    Math.min(1, rolloffHz / 6500),
    flatness,
  ];

  const pitchHz = estimatePitchHz(timeBuf, sampleRate);

  return {
    frame: {
      mfcc,
      timbre,
      pitchHz,
      rms,
      timestamp: Date.now(),
    },
    level,
  };
}

function summarizeFrames(frames: AcousticFrame[]): CapturedVoiceSample | null {
  if (frames.length < 6) return null;

  const mfccSum = new Array<number>(NUM_MFCC).fill(0);
  const timbreSum = new Array<number>(9).fill(0);
  const pitches: number[] = [];
  let weightTotal = 0;

  for (const f of frames) {
    // Weight clearer/stronger voiced frames slightly higher
    const w = Math.max(0.5, Math.min(2.5, f.rms * 25));
    weightTotal += w;
    for (let i = 0; i < NUM_MFCC; i++) mfccSum[i] += f.mfcc[i] * w;
    for (let i = 0; i < 9; i++) timbreSum[i] += f.timbre[i] * w;
    if (f.pitchHz !== null) pitches.push(f.pitchHz);
  }

  const mfccMean = l2Normalize(mfccSum.map((v) => v / weightTotal));
  const timbreMean = l2Normalize(timbreSum.map((v) => v / weightTotal));

  // Robust median-trimmed pitch statistics
  let meanPitchHz = 0;
  let pitchStdHz = 28;
  if (pitches.length >= 3) {
    const sorted = [...pitches].sort((a, b) => a - b);
    const trim = Math.floor(sorted.length * 0.15);
    const core = sorted.slice(trim, Math.max(trim + 1, sorted.length - trim));
    meanPitchHz = core.reduce((a, b) => a + b, 0) / core.length;
    const variance =
      core.reduce((acc, p) => acc + (p - meanPitchHz) * (p - meanPitchHz), 0) / core.length;
    pitchStdHz = Math.max(18, Math.min(65, Math.sqrt(variance)));
  }

  return {
    mfcc: mfccMean,
    timbre: timbreMean,
    meanPitchHz,
    pitchStdHz,
    voicedFrames: frames.length,
  };
}

// ---------------------------------------------------------------------------
// Enrollment Profile Builder & Speaker Verification Scorer
// ---------------------------------------------------------------------------
export function buildVoiceprintProfile(
  ownerName: string,
  samples: CapturedVoiceSample[],
): VoiceprintProfile {
  if (samples.length === 0) {
    throw new Error('At least one voice sample is required to build a voiceprint.');
  }
  const mfccSum = new Array<number>(NUM_MFCC).fill(0);
  const timbreSum = new Array<number>(9).fill(0);
  const validPitches: number[] = [];
  const validStds: number[] = [];

  for (const s of samples) {
    for (let i = 0; i < NUM_MFCC; i++) mfccSum[i] += s.mfcc[i];
    for (let i = 0; i < 9; i++) timbreSum[i] += s.timbre[i];
    if (s.meanPitchHz > 60) {
      validPitches.push(s.meanPitchHz);
      validStds.push(s.pitchStdHz);
    }
  }

  const mfccCentroid = l2Normalize(mfccSum.map((v) => v / samples.length));
  const timbreCentroid = l2Normalize(timbreSum.map((v) => v / samples.length));
  const meanPitchHz =
    validPitches.length > 0
      ? validPitches.reduce((a, b) => a + b, 0) / validPitches.length
      : 0;
  const pitchStdHz =
    validStds.length > 0
      ? Math.max(20, validStds.reduce((a, b) => a + b, 0) / validStds.length)
      : 32;

  return {
    ownerName: ownerName.trim() || 'Primary Operator',
    enrolledAt: new Date().toISOString(),
    sampleCount: samples.length,
    mfccCentroid,
    mfccSamples: samples.map((s) => s.mfcc),
    timbreCentroid,
    meanPitchHz: Math.round(meanPitchHz),
    pitchStdHz: Math.round(pitchStdHz),
  };
}

export function verifySampleAgainstProfile(
  sample: CapturedVoiceSample,
  profile: VoiceprintProfile,
  sensitivity: VoiceLockSensitivity = 'balanced',
): VoiceVerificationResult {
  const threshold = SENSITIVITY_THRESHOLDS[sensitivity];

  // Cosine similarity mapped cleanly from [-1, 1] -> [0, 1] with emphasis on positive cone
  const centroidCos = Math.max(0, cosineSimilarity(sample.mfcc, profile.mfccCentroid));
  const bestSampleCos = profile.mfccSamples.reduce(
    (best, enrolled) => Math.max(best, cosineSimilarity(sample.mfcc, enrolled)),
    0,
  );
  const mfccScore = 0.65 * centroidCos + 0.35 * bestSampleCos;

  const timbreScore = Math.max(0, cosineSimilarity(sample.timbre, profile.timbreCentroid));

  // Fundamental pitch proximity (Gaussian curve over semitone-like ratio)
  let pitchScore = mfccScore;
  if (sample.meanPitchHz > 60 && profile.meanPitchHz > 60) {
    const semitoneDiff = Math.abs(12 * Math.log2(sample.meanPitchHz / profile.meanPitchHz));
    // Same speaker typically stays within ~3-4 semitones; different gender/pitch diverges sharply
    pitchScore = Math.exp(-(semitoneDiff * semitoneDiff) / (2 * 3.8 * 3.8));
  }

  const combinedScore = Math.max(
    0,
    Math.min(1, 0.68 * mfccScore + 0.22 * pitchScore + 0.10 * timbreScore),
  );
  const verified = combinedScore >= threshold;

  return {
    verified,
    score: combinedScore,
    threshold,
    voicedFrames: sample.voicedFrames,
    detectedPitchHz: sample.meanPitchHz > 60 ? Math.round(sample.meanPitchHz) : null,
    reason: verified
      ? `Owner voice verified (${Math.round(combinedScore * 100)}% match)`
      : `Unrecognized voice (${Math.round(combinedScore * 100)}% match — requires ${Math.round(threshold * 100)}%)`,
  };
}

// ---------------------------------------------------------------------------
// One-Shot Sample Recorder (for Enrollment & Verification Test)
// ---------------------------------------------------------------------------
export async function recordVoiceSample(options: {
  durationMs?: number;
  minVoicedFrames?: number;
  onProgress?: (info: { level: number; progressPct: number; voicedFrames: number }) => void;
  signal?: AbortSignal;
}): Promise<CapturedVoiceSample> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available in this browser.');
  }

  const durationMs = options.durationMs ?? 3200;
  const minVoicedFrames = options.minVoicedFrames ?? 12;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    },
  });

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.2;
  source.connect(analyser);

  const timeBuf = new Float32Array(analyser.fftSize);
  const freqDbBuf = new Float32Array(analyser.frequencyBinCount);
  const frames: AcousticFrame[] = [];

  return new Promise<CapturedVoiceSample>((resolve, reject) => {
    const startTime = Date.now();
    let finished = false;

    const cleanup = () => {
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect error
      }
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
    };

    const abortHandler = () => {
      if (finished) return;
      finished = true;
      window.clearInterval(timer);
      cleanup();
      reject(new Error('Recording cancelled.'));
    };

    if (options.signal) {
      if (options.signal.aborted) {
        cleanup();
        reject(new Error('Recording cancelled.'));
        return;
      }
      options.signal.addEventListener('abort', abortHandler, { once: true });
    }

    const timer = window.setInterval(() => {
      if (finished) return;
      const elapsed = Date.now() - startTime;
      const { frame, level } = extractAcousticFrame(analyser, ctx.sampleRate, timeBuf, freqDbBuf);
      if (frame) frames.push(frame);

      options.onProgress?.({
        level,
        progressPct: Math.min(100, Math.round((elapsed / durationMs) * 100)),
        voicedFrames: frames.length,
      });

      if (elapsed >= durationMs) {
        finished = true;
        window.clearInterval(timer);
        options.signal?.removeEventListener('abort', abortHandler);
        cleanup();

        if (frames.length < minVoicedFrames) {
          reject(new Error('Not enough clear speech detected. Please speak clearly closer to your microphone.'));
          return;
        }
        const summary = summarizeFrames(frames);
        if (!summary) {
          reject(new Error('Could not extract stable voice features. Please try again.'));
          return;
        }
        resolve(summary);
      }
    }, 35);
  });
}

// ---------------------------------------------------------------------------
// Live Parallel Voice Verifier (runs alongside SpeechRecognition in HUD)
// ---------------------------------------------------------------------------
export class LiveVoiceVerifier {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timer: number | null = null;
  private frames: AcousticFrame[] = [];
  private active = false;

  async start(): Promise<void> {
    this.stop();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone stream is unavailable for voice verification.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
      },
    });
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.2;
    source.connect(analyser);

    const timeBuf = new Float32Array(analyser.fftSize);
    const freqDbBuf = new Float32Array(analyser.frequencyBinCount);

    this.stream = stream;
    this.ctx = ctx;
    this.analyser = analyser;
    this.frames = [];
    this.active = true;

    this.timer = window.setInterval(() => {
      if (!this.active || !this.analyser || !this.ctx) return;
      const { frame } = extractAcousticFrame(this.analyser, this.ctx.sampleRate, timeBuf, freqDbBuf);
      if (frame) {
        this.frames.push(frame);
        // Maintain rolling 5-second window of voiced frames
        const cutoff = Date.now() - 5000;
        if (this.frames.length > 140) {
          this.frames = this.frames.filter((f) => f.timestamp >= cutoff);
        }
      }
    }, 35);
  }

  /**
   * Verifies the most recent utterance against the enrolled owner voiceprint,
   * then clears the buffer so the next utterance is verified independently.
   */
  verifyAndReset(
    profile: VoiceprintProfile,
    sensitivity: VoiceLockSensitivity,
  ): VoiceVerificationResult {
    const cutoff = Date.now() - 5500;
    const recent = this.frames.filter((f) => f.timestamp >= cutoff);
    this.frames = [];

    const summary = summarizeFrames(recent);
    if (!summary) {
      return {
        verified: false,
        score: 0,
        threshold: SENSITIVITY_THRESHOLDS[sensitivity],
        voicedFrames: recent.length,
        detectedPitchHz: null,
        reason: 'Could not capture enough voice audio to verify speaker identity. Please speak clearly.',
      };
    }

    return verifySampleAgainstProfile(summary, profile, sensitivity);
  }

  stop(): void {
    this.active = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.frames = [];
  }
}
