import type {
  VideoActionStyle,
  VideoAspectRatio,
  VideoCameraMove,
  VideoGenerationMode,
  VideoStoryboardBeat,
} from '../types/jarvis';
import { generateWithLocalGemma, getGemmaState } from './localBrainEngine';

export interface PreparedVideoImage {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface RenderOfflineVideoOptions {
  mode: VideoGenerationMode;
  prompt: string;
  style: VideoActionStyle;
  aspectRatio: VideoAspectRatio;
  durationSec: number;
  fps?: number;
  beats: VideoStoryboardBeat[];
  sourceImages: PreparedVideoImage[];
  includeAudio: boolean;
  previewCanvas?: HTMLCanvasElement | null;
  onProgress?: (percent: number, activeBeatIndex: number) => void;
  signal?: AbortSignal;
}

export interface RenderOfflineVideoResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  thumbnailDataUrl: string;
}

interface StylePalette {
  bgTop: string;
  bgBottom: string;
  primary: string;
  secondary: string;
  glow: string;
  text: string;
}

export const VIDEO_STYLE_META: Record<
  VideoActionStyle,
  { label: string; description: string; palette: StylePalette }
> = {
  kinetic_action: {
    label: 'Kinetic Action',
    description: 'High-impact cuts, speed lines, shockwaves, and ember bursts',
    palette: {
      bgTop: '#080b14',
      bgBottom: '#1c0f13',
      primary: '#f97316',
      secondary: '#ef4444',
      glow: '#fb923c',
      text: '#f8fafc',
    },
  },
  cinematic_chase: {
    label: 'Cinematic Chase',
    description: 'Anamorphic light flares, rapid whip pans, and teal-amber grading',
    palette: {
      bgTop: '#05111a',
      bgBottom: '#18100a',
      primary: '#0ea5e9',
      secondary: '#f59e0b',
      glow: '#38bdf8',
      text: '#f8fafc',
    },
  },
  cyber_pulse: {
    label: 'Cyber Pulse',
    description: 'Neon skyline grid, chromatic impact splits, and synth sweeps',
    palette: {
      bgTop: '#070617',
      bgBottom: '#19082b',
      primary: '#06b6d4',
      secondary: '#d946ef',
      glow: '#22d3ee',
      text: '#f8fafc',
    },
  },
  tactical_hud: {
    label: 'Tactical HUD',
    description: 'Precision targeting reticles, scanlines, and telemetry framing',
    palette: {
      bgTop: '#050c12',
      bgBottom: '#0a1924',
      primary: '#10b981',
      secondary: '#38bdf8',
      glow: '#34d399',
      text: '#ecfeff',
    },
  },
  epic_reveal: {
    label: 'Epic Reveal',
    description: 'Dramatic slow-zoom momentum, golden volumetric rays, and slams',
    palette: {
      bgTop: '#09090b',
      bgBottom: '#1e1608',
      primary: '#eab308',
      secondary: '#f97316',
      glow: '#fde047',
      text: '#fefce8',
    },
  },
};

export function getVideoDimensions(aspectRatio: VideoAspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 540, height: 960 };
    case '1:1':
      return { width: 720, height: 720 };
    case '16:9':
    default:
      return { width: 960, height: 540 };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtensionForMime(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'mp4';
  return 'webm';
}

export function pickSupportedVideoMimeType(includeAudio: boolean): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = includeAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/webm',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/mp4;codecs=avc1.42E01E',
        'video/webm',
        'video/mp4',
      ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return '';
}

export async function prepareVideoImageFromFile(file: File): Promise<PreparedVideoImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        // Downscale oversized photos to keep memory & rendering fast on mobile
        const maxSide = 1440;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            id: `vimg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || 'Keyframe',
            dataUrl,
            width: img.width,
            height: img.height,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({
          id: `vimg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || 'Keyframe',
          dataUrl: canvas.toDataURL('image/jpeg', 0.9),
          width: w,
          height: h,
        });
      };
      img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// Offline Storyboard Director (Instant Deterministic + Optional Local Gemma)
// ---------------------------------------------------------------------------
function cleanSentenceChunks(prompt: string): string[] {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/[.!?;,\n]+|\bthen\b|\band then\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  return rawParts;
}

export function buildDeterministicStoryboard(
  prompt: string,
  mode: VideoGenerationMode,
  style: VideoActionStyle,
  imageCount: number,
): VideoStoryboardBeat[] {
  const palette = VIDEO_STYLE_META[style].palette;
  const chunks = cleanSentenceChunks(prompt);
  const beatCount = mode === 'image_to_video' && imageCount > 1 ? Math.min(4, Math.max(3, imageCount)) : 4;

  const defaultMoves: VideoCameraMove[] =
    style === 'epic_reveal'
      ? ['slow_zoom', 'orbital_sweep', 'push_in', 'impact_shake']
      : style === 'cinematic_chase'
        ? ['whip_pan', 'push_in', 'impact_shake', 'orbital_sweep']
        : ['push_in', 'whip_pan', 'impact_shake', 'orbital_sweep'];

  const fallbackTitles =
    mode === 'image_to_video'
      ? ['Opening Lock', 'Kinetic Surge', 'Impact Strike', 'Final Hold']
      : ['Scene Ignition', 'High-Speed Push', 'Peak Impact', 'Finale Lock'];

  const fallbackCaptions =
    mode === 'image_to_video'
      ? [
          chunks[0] || 'Target acquired — initiating kinetic frame motion',
          chunks[1] || 'Accelerating momentum across dynamic camera sweep',
          chunks[2] || 'Maximum impact cut with chromatic shockwave',
          chunks[3] || 'Hold on hero frame — sequence complete',
        ]
      : [
          chunks[0] || 'Entering the action zone at full velocity',
          chunks[1] || 'Rapid pursuit through high-contrast motion vectors',
          chunks[2] || 'Explosive kinetic impact and camera shock',
          chunks[3] || 'Dramatic finale lock on primary objective',
        ];

  const beats: VideoStoryboardBeat[] = [];
  for (let i = 0; i < beatCount; i += 1) {
    const caption = (chunks[i] || fallbackCaptions[i] || prompt.trim() || 'Action beat').slice(0, 96);
    const words = caption.split(/\s+/).filter(Boolean);
    const derivedTitle =
      chunks[i] && words.length >= 2
        ? words
            .slice(0, 3)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ')
            .replace(/[^a-zA-Z0-9\s-]/g, '')
        : fallbackTitles[i];

    beats.push({
      id: `beat-${i + 1}-${Date.now().toString(36)}`,
      title: derivedTitle || fallbackTitles[i],
      caption,
      cameraMove: defaultMoves[i % defaultMoves.length],
      intensity: i === 2 ? 1.0 : i === 1 ? 0.85 : 0.72,
      accentHex: i % 2 === 0 ? palette.primary : palette.secondary,
    });
  }
  return beats;
}

export async function generateOfflineStoryboardWithGemma(
  prompt: string,
  mode: VideoGenerationMode,
  style: VideoActionStyle,
  imageCount: number,
): Promise<{ beats: VideoStoryboardBeat[]; usedLocalGemma: boolean }> {
  const baseline = buildDeterministicStoryboard(prompt, mode, style, imageCount);
  const gemmaState = getGemmaState();
  if (gemmaState.status !== 'ready' || !gemmaState.loadedModelId || !prompt.trim()) {
    return { beats: baseline, usedLocalGemma: false };
  }

  try {
    const raw = await generateWithLocalGemma({
      systemInstruction:
        'You are an offline action video director. Given a prompt, output ONLY a JSON array of 4 short action beats: [{"title":"2-3 words","caption":"short punchy 6-12 word beat description","cameraMove":"push_in|whip_pan|impact_shake|orbital_sweep|slow_zoom"}]. No markdown fences.',
      messages: [
        {
          role: 'user',
          content: `Mode: ${mode}. Visual style: ${VIDEO_STYLE_META[style].label}. Prompt: ${prompt.trim()}`,
        },
      ],
      maxNewTokens: 280,
      enableThinking: false,
    });

    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return { beats: baseline, usedLocalGemma: false };
    const parsed = JSON.parse(match[0]) as Array<{
      title?: string;
      caption?: string;
      cameraMove?: string;
    }>;
    if (!Array.isArray(parsed) || parsed.length < 2) {
      return { beats: baseline, usedLocalGemma: false };
    }

    const validMoves = new Set<VideoCameraMove>([
      'push_in',
      'whip_pan',
      'impact_shake',
      'orbital_sweep',
      'slow_zoom',
    ]);
    const palette = VIDEO_STYLE_META[style].palette;
    const beats: VideoStoryboardBeat[] = parsed.slice(0, 4).map((item, idx) => ({
      id: `beat-gemma-${idx + 1}-${Date.now().toString(36)}`,
      title: String(item.title || baseline[idx]?.title || `Beat ${idx + 1}`).slice(0, 32),
      caption: String(item.caption || baseline[idx]?.caption || prompt.trim()).slice(0, 96),
      cameraMove: validMoves.has(item.cameraMove as VideoCameraMove)
        ? (item.cameraMove as VideoCameraMove)
        : baseline[idx]?.cameraMove || 'push_in',
      intensity: idx === 2 ? 1.0 : 0.8,
      accentHex: idx % 2 === 0 ? palette.primary : palette.secondary,
    }));

    return { beats, usedLocalGemma: true };
  } catch {
    return { beats: baseline, usedLocalGemma: false };
  }
}

// ---------------------------------------------------------------------------
// IndexedDB Offline Video Blob Vault
// ---------------------------------------------------------------------------
const DB_NAME = 'jarvis_offline_videos_db';
const DB_VERSION = 1;
const STORE_NAME = 'video_blobs';

function openVideoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline video database.'));
  });
}

export async function saveVideoBlobOffline(id: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadVideoBlobOffline(id: string): Promise<Blob | null> {
  try {
    const db = await openVideoDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function deleteVideoBlobOffline(id: string): Promise<void> {
  try {
    const db = await openVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

// ---------------------------------------------------------------------------
// Procedural Offline Action Audio Track (Web Audio API — Zero Network Calls)
// ---------------------------------------------------------------------------
function scheduleOfflineActionSoundtrack(
  audioCtx: AudioContext,
  dest: MediaStreamAudioDestinationNode,
  durationSec: number,
  beatCount: number,
  style: VideoActionStyle,
): void {
  const startTime = audioCtx.currentTime + 0.04;
  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.32, startTime);
  master.gain.setValueAtTime(0.32, startTime + Math.max(0.2, durationSec - 0.35));
  master.gain.linearRampToValueAtTime(0.001, startTime + durationSec);
  master.connect(dest);

  // Subtle dark cinematic drone bed
  const droneOsc = audioCtx.createOscillator();
  const droneFilter = audioCtx.createBiquadFilter();
  const droneGain = audioCtx.createGain();
  droneOsc.type = style === 'cyber_pulse' ? 'sawtooth' : 'triangle';
  droneOsc.frequency.setValueAtTime(style === 'epic_reveal' ? 55 : 65.4, startTime);
  droneFilter.type = 'lowpass';
  droneFilter.frequency.setValueAtTime(220, startTime);
  droneGain.gain.setValueAtTime(0.18, startTime);
  droneOsc.connect(droneFilter);
  droneFilter.connect(droneGain);
  droneGain.connect(master);
  droneOsc.start(startTime);
  droneOsc.stop(startTime + durationSec + 0.05);

  // Beat-synced kinetic bass slams + risers at every scene cut
  const beatDur = durationSec / Math.max(1, beatCount);
  for (let b = 0; b < beatCount; b += 1) {
    const t = startTime + b * beatDur;

    // Punchy sub-drop hit
    const hitOsc = audioCtx.createOscillator();
    const hitGain = audioCtx.createGain();
    hitOsc.type = 'sine';
    hitOsc.frequency.setValueAtTime(145, t);
    hitOsc.frequency.exponentialRampToValueAtTime(34, t + 0.28);
    hitGain.gain.setValueAtTime(0.65, t);
    hitGain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    hitOsc.connect(hitGain);
    hitGain.connect(master);
    hitOsc.start(t);
    hitOsc.stop(t + 0.36);

    // Mid-beat rhythmic pulse
    const midTime = t + beatDur * 0.5;
    if (midTime < startTime + durationSec - 0.15) {
      const pulseOsc = audioCtx.createOscillator();
      const pulseGain = audioCtx.createGain();
      pulseOsc.type = 'triangle';
      pulseOsc.frequency.setValueAtTime(98, midTime);
      pulseOsc.frequency.exponentialRampToValueAtTime(48, midTime + 0.14);
      pulseGain.gain.setValueAtTime(0.28, midTime);
      pulseGain.gain.exponentialRampToValueAtTime(0.001, midTime + 0.16);
      pulseOsc.connect(pulseGain);
      pulseGain.connect(master);
      pulseOsc.start(midTime);
      pulseOsc.stop(midTime + 0.18);
    }

    // Whoosh riser leading into next cut
    if (b < beatCount - 1) {
      const riseStart = Math.max(t + 0.1, t + beatDur - 0.45);
      const riseEnd = t + beatDur;
      const riserOsc = audioCtx.createOscillator();
      const riserGain = audioCtx.createGain();
      riserOsc.type = 'sawtooth';
      riserOsc.frequency.setValueAtTime(110, riseStart);
      riserOsc.frequency.exponentialRampToValueAtTime(520, riseEnd);
      riserGain.gain.setValueAtTime(0.001, riseStart);
      riserGain.gain.linearRampToValueAtTime(0.14, riseEnd - 0.03);
      riserGain.gain.exponentialRampToValueAtTime(0.001, riseEnd + 0.02);
      const riserFilter = audioCtx.createBiquadFilter();
      riserFilter.type = 'bandpass';
      riserFilter.frequency.setValueAtTime(600, riseStart);
      riserFilter.frequency.exponentialRampToValueAtTime(2200, riseEnd);
      riserOsc.connect(riserFilter);
      riserFilter.connect(riserGain);
      riserGain.connect(master);
      riserOsc.start(riseStart);
      riserOsc.stop(riseEnd + 0.04);
    }
  }
}

// ---------------------------------------------------------------------------
// Canvas Frame Renderer (Text-to-Video & Image-to-Video Action Cinematography)
// ---------------------------------------------------------------------------
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  spark: boolean;
}

function createParticleField(count: number, width: number, height: number): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = (i * 9301 + 49297) % 233280;
    const r1 = seed / 233280;
    const r2 = ((seed * 17 + 13) % 233280) / 233280;
    const r3 = ((seed * 31 + 29) % 233280) / 233280;
    list.push({
      x: r1 * width,
      y: r2 * height,
      vx: (r3 - 0.5) * 4.5,
      vy: -1.5 - r1 * 5.2,
      size: 1.4 + r3 * 3.8,
      alpha: 0.35 + r2 * 0.65,
      spark: i % 3 === 0,
    });
  }
  return list;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i).join(' ');
        let trimmed = rest;
        while (trimmed.length > 3 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1);
        }
        lines.push(trimmed === rest ? rest : `${trimmed}...`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  scale: number,
  offsetX: number,
  offsetY: number,
  rotationRad: number,
): void {
  const imgRatio = img.width / Math.max(1, img.height);
  const canvasRatio = width / Math.max(1, height);
  let drawW = width;
  let drawH = height;
  if (imgRatio > canvasRatio) {
    drawH = height;
    drawW = height * imgRatio;
  } else {
    drawW = width;
    drawH = width / imgRatio;
  }

  ctx.save();
  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  ctx.rotate(rotationRad);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function drawProceduralActionBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: VideoActionStyle,
  palette: StylePalette,
  beat: VideoStoryboardBeat,
  beatProgress: number,
  globalTime: number,
): void {
  // Base atmospheric gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const cx = width * (0.5 + Math.sin(globalTime * 1.4) * 0.14);
  const cy = height * (0.46 + Math.cos(globalTime * 1.1) * 0.08);

  // Volumetric core aura
  const aura = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(width, height) * 0.65);
  aura.addColorStop(0, `${beat.accentHex}70`);
  aura.addColorStop(0.45, `${palette.secondary}28`);
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, width, height);

  // Perspective horizon speed grid (cyber / chase / tactical)
  const horizonY = height * 0.58;
  ctx.save();
  ctx.strokeStyle = `${beat.accentHex}38`;
  ctx.lineWidth = 1.25;
  const gridSpeed = (globalTime * 180) % 48;
  for (let i = 0; i < 12; i += 1) {
    const t = (i * 48 + gridSpeed) / (12 * 48);
    const y = horizonY + Math.pow(t, 1.9) * (height - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  const rays = 14;
  for (let i = -rays; i <= rays; i += 1) {
    ctx.beginPath();
    ctx.moveTo(width * 0.5 + i * 18, horizonY);
    ctx.lineTo(width * 0.5 + i * 165, height);
    ctx.stroke();
  }
  ctx.restore();

  // Dynamic diagonal volumetric action beams
  ctx.save();
  for (let b = 0; b < 5; b += 1) {
    const phase = (globalTime * 0.7 + b * 0.37) % 1;
    const x = -width * 0.25 + phase * width * 1.5;
    ctx.fillStyle = b % 2 === 0 ? `${palette.primary}18` : `${palette.secondary}14`;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + width * 0.14, 0);
    ctx.lineTo(x - width * 0.08, height);
    ctx.lineTo(x - width * 0.22, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Shockwave pulse rings on beat start
  if (beatProgress < 0.65) {
    const ringT = beatProgress / 0.65;
    const ringRadius = 24 + ringT * Math.min(width, height) * 0.72;
    ctx.save();
    ctx.strokeStyle = beat.accentHex;
    ctx.globalAlpha = (1 - ringT) * 0.75;
    ctx.lineWidth = 4 * (1 - ringT) + 1;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Geometric skyline / silhouette horizon for kinetic depth
  if (style === 'cinematic_chase' || style === 'cyber_pulse' || style === 'kinetic_action') {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 16, 0.72)';
    const blockCount = 18;
    const scrollX = (globalTime * 95) % (width / blockCount);
    const blockW = width / blockCount + 2;
    for (let i = -1; i <= blockCount + 1; i += 1) {
      const h = 34 + ((Math.abs(i * 47 + 19) % 7) * height) * 0.025;
      ctx.fillRect(i * blockW - scrollX, horizonY - h, blockW - 3, h + 4);
    }
    ctx.restore();
  }
}

function drawActionOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: VideoActionStyle,
  palette: StylePalette,
  beat: VideoStoryboardBeat,
  beatIndex: number,
  totalBeats: number,
  beatProgress: number,
  globalTime: number,
  particles: Particle[],
): void {
  // 1. Radial kinetic speed lines around viewport perimeter
  ctx.save();
  const lineCount = Math.round(24 + beat.intensity * 24);
  ctx.strokeStyle = `${beat.accentHex}`;
  for (let i = 0; i < lineCount; i += 1) {
    const angle = (i / lineCount) * Math.PI * 2 + globalTime * 0.45;
    const jitter = Math.sin(globalTime * 18 + i * 3.1) * 0.5 + 0.5;
    const innerR = Math.min(width, height) * (0.34 + jitter * 0.14);
    const outerR = Math.max(width, height) * 0.78;
    ctx.globalAlpha = (0.08 + beat.intensity * 0.16) * jitter;
    ctx.lineWidth = 1 + jitter * 2;
    ctx.beginPath();
    ctx.moveTo(width / 2 + Math.cos(angle) * innerR, height / 2 + Math.sin(angle) * innerR);
    ctx.lineTo(width / 2 + Math.cos(angle) * outerR, height / 2 + Math.sin(angle) * outerR);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Glowing embers / sparks particle layer
  ctx.save();
  for (const p of particles) {
    const px = ((p.x + globalTime * p.vx * 36) % width + width) % width;
    const py = ((p.y + globalTime * p.vy * 36) % height + height) % height;
    ctx.globalAlpha = p.alpha * (0.65 + 0.35 * Math.sin(globalTime * 10 + p.x));
    ctx.fillStyle = p.spark ? palette.glow : beat.accentHex;
    ctx.beginPath();
    ctx.arc(px, py, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Tactical HUD framing overlay
  if (style === 'tactical_hud') {
    ctx.save();
    ctx.strokeStyle = `${palette.primary}90`;
    ctx.lineWidth = 1.5;
    const pad = 26;
    const corner = 24;
    // Four targeting brackets
    ctx.beginPath();
    ctx.moveTo(pad, pad + corner);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + corner, pad);
    ctx.moveTo(width - pad - corner, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + corner);
    ctx.moveTo(pad, height - pad - corner);
    ctx.lineTo(pad, height - pad);
    ctx.lineTo(pad + corner, height - pad);
    ctx.moveTo(width - pad - corner, height - pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(width - pad, height - pad - corner);
    ctx.stroke();

    // Subtle rotating center reticle
    ctx.translate(width / 2, height / 2);
    ctx.rotate(globalTime * 0.6);
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(width, height) * 0.16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Cut impact flash on beat entry
  if (beatProgress < 0.12) {
    const flashAlpha = (1 - beatProgress / 0.12) * 0.45 * beat.intensity;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = flashAlpha;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 5. Cinematic letterbox bars & lower-third vignette
  const barH = Math.round(height * 0.065);
  ctx.fillStyle = 'rgba(3, 6, 14, 0.92)';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillRect(0, height - barH, width, barH);

  const lowerGrad = ctx.createLinearGradient(0, height * 0.62, 0, height - barH);
  lowerGrad.addColorStop(0, 'rgba(3, 6, 14, 0)');
  lowerGrad.addColorStop(1, 'rgba(3, 6, 14, 0.88)');
  ctx.fillStyle = lowerGrad;
  ctx.fillRect(0, height * 0.62, width, height * 0.38 - barH);

  // 6. Animated Kinetic Beat Title & Caption
  const entryEase = Math.min(1, beatProgress / 0.18);
  const slideOffset = (1 - entryEase) * 24;
  const padX = Math.round(width * 0.06);
  const titleSize = Math.max(20, Math.round(Math.min(width, height) * 0.056));
  const captionSize = Math.max(14, Math.round(Math.min(width, height) * 0.031));

  ctx.save();
  ctx.globalAlpha = entryEase;
  ctx.textBaseline = 'bottom';

  // Accent bar + beat title
  const baseY = height - barH - Math.round(height * 0.055);
  ctx.font = `700 ${captionSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const captionLines = wrapCanvasText(ctx, beat.caption, width - padX * 2, 2);
  const captionBlockH = captionLines.length * (captionSize * 1.32);

  const titleY = baseY - captionBlockH - 10 + slideOffset;
  ctx.fillStyle = beat.accentHex;
  ctx.fillRect(padX, titleY - titleSize * 0.82, 4, titleSize * 0.86);

  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = palette.text;
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 12;
  ctx.fillText(beat.title.toUpperCase(), padX + 14, titleY);

  ctx.font = `500 ${captionSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
  captionLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 14, baseY - (captionLines.length - 1 - idx) * (captionSize * 1.32) + slideOffset);
  });

  // Top progress scrubber inside letterbox bar
  const totalProgress = (beatIndex + beatProgress) / Math.max(1, totalBeats);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(padX, barH * 0.5 - 1.5, width - padX * 2, 3);
  ctx.fillStyle = beat.accentHex;
  ctx.fillRect(padX, barH * 0.5 - 1.5, (width - padX * 2) * totalProgress, 3);
  ctx.restore();
}

export async function renderOfflineActionVideo(
  options: RenderOfflineVideoOptions,
): Promise<RenderOfflineVideoResult> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Offline video recording (MediaRecorder) is not supported in this browser.');
  }

  const {
    mode,
    style,
    aspectRatio,
    durationSec,
    fps = 30,
    beats,
    sourceImages,
    includeAudio,
    previewCanvas,
    onProgress,
    signal,
  } = options;

  const { width, height } = getVideoDimensions(aspectRatio);
  const palette = VIDEO_STYLE_META[style].palette;
  const activeBeats =
    beats.length > 0
      ? beats
      : buildDeterministicStoryboard(options.prompt, mode, style, sourceImages.length);

  // Preload all reference images for Image-to-Video mode
  const loadedImages: HTMLImageElement[] = [];
  if (mode === 'image_to_video' && sourceImages.length > 0) {
    for (const src of sourceImages) {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Failed to decode reference image "${src.name}".`));
        el.src = src.dataUrl;
      });
      loadedImages.push(img);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D Canvas renderer.');
  }

  const previewCtx = previewCanvas ? previewCanvas.getContext('2d') : null;
  if (previewCanvas) {
    previewCanvas.width = width;
    previewCanvas.height = height;
  }

  const stream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  if (includeAudio) {
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        audioCtx = new AudioCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        const audioDest = audioCtx.createMediaStreamDestination();
        scheduleOfflineActionSoundtrack(audioCtx, audioDest, durationSec, activeBeats.length, style);
        audioDest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      }
    } catch {
      // Proceed silently with video-only track if audio context is unavailable
    }
  }

  const chosenMime = pickSupportedVideoMimeType(includeAudio);
  const recorder = new MediaRecorder(
    stream,
    chosenMime
      ? { mimeType: chosenMime, videoBitsPerSecond: 3_200_000 }
      : { videoBitsPerSecond: 3_200_000 },
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      const finalMime = recorder.mimeType || chosenMime || 'video/webm';
      resolve(new Blob(chunks, { type: finalMime }));
    };
    recorder.onerror = () => reject(new Error('MediaRecorder encountered an encoding error.'));
  });

  const particles = createParticleField(58, width, height);
  let thumbnailDataUrl = '';
  const totalMs = Math.max(2000, durationSec * 1000);
  const beatMs = totalMs / Math.max(1, activeBeats.length);

  recorder.start(120);
  const startPerf = performance.now();

  await new Promise<void>((resolve, reject) => {
    const drawStep = (now: number) => {
      if (signal?.aborted) {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          // ignore
        }
        reject(new Error('Render cancelled by user.'));
        return;
      }

      const elapsed = now - startPerf;
      const clamped = Math.min(elapsed, totalMs);
      const globalTime = clamped / 1000;
      const beatIndex = Math.min(activeBeats.length - 1, Math.floor(clamped / beatMs));
      const beatProgress = Math.min(1, (clamped - beatIndex * beatMs) / beatMs);
      const beat = activeBeats[beatIndex];

      // Compute camera motion choreography for this beat
      let scale = 1.06;
      let offsetX = 0;
      let offsetY = 0;
      let rotation = 0;

      switch (beat.cameraMove) {
        case 'push_in':
          scale = 1.04 + beatProgress * 0.24 * beat.intensity;
          break;
        case 'whip_pan':
          scale = 1.18;
          offsetX = Math.sin((beatProgress - 0.5) * Math.PI) * width * 0.085 * beat.intensity;
          rotation = Math.sin(beatProgress * Math.PI) * 0.025;
          break;
        case 'impact_shake': {
          const decay = Math.max(0, 1 - beatProgress * 1.4);
          scale = 1.12 + decay * 0.14 * beat.intensity;
          offsetX = Math.sin(globalTime * 68) * 14 * decay * beat.intensity;
          offsetY = Math.cos(globalTime * 54) * 10 * decay * beat.intensity;
          rotation = Math.sin(globalTime * 48) * 0.02 * decay;
          break;
        }
        case 'orbital_sweep':
          scale = 1.14 + Math.sin(beatProgress * Math.PI) * 0.08;
          offsetX = Math.cos(beatProgress * Math.PI) * width * 0.045;
          offsetY = Math.sin(beatProgress * Math.PI * 2) * height * 0.03;
          rotation = (beatProgress - 0.5) * 0.03;
          break;
        case 'slow_zoom':
        default:
          scale = 1.0 + beatProgress * 0.14;
          offsetY = -beatProgress * height * 0.02;
          break;
      }

      // Draw base visual frame
      ctx.save();
      if (mode === 'image_to_video' && loadedImages.length > 0) {
        ctx.fillStyle = palette.bgTop;
        ctx.fillRect(0, 0, width, height);
        const img = loadedImages[beatIndex % loadedImages.length];
        drawCoverImage(ctx, img, width, height, scale, offsetX, offsetY, rotation);

        // Subtle style color grading tint
        ctx.fillStyle = `${beat.accentHex}1e`;
        ctx.fillRect(0, 0, width, height);

        // Chromatic impact flash split on beat entry
        if (beatProgress < 0.16 && beat.cameraMove === 'impact_shake') {
          ctx.globalAlpha = 0.22 * (1 - beatProgress / 0.16);
          drawCoverImage(ctx, img, width, height, scale * 1.02, offsetX + 10, offsetY, rotation);
          ctx.globalAlpha = 1;
        }
      } else {
        ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
        ctx.rotate(rotation);
        ctx.scale(scale, scale);
        ctx.translate(-width / 2, -height / 2);
        drawProceduralActionBackdrop(ctx, width, height, style, palette, beat, beatProgress, globalTime);
      }
      ctx.restore();

      // Overlay action effects, particles, letterbox, and kinetic beat text
      drawActionOverlays(
        ctx,
        width,
        height,
        style,
        palette,
        beat,
        beatIndex,
        activeBeats.length,
        beatProgress,
        globalTime,
        particles,
      );

      // Capture crisp thumbnail at ~35% into video
      if (!thumbnailDataUrl && clamped >= totalMs * 0.35) {
        try {
          thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
        } catch {
          // ignore
        }
      }

      // Mirror frame onto live preview canvas if mounted
      if (previewCtx) {
        previewCtx.drawImage(canvas, 0, 0);
      }

      const pct = Math.min(99, Math.round((clamped / totalMs) * 100));
      onProgress?.(pct, beatIndex);

      if (elapsed < totalMs) {
        requestAnimationFrame(drawStep);
      } else {
        if (!thumbnailDataUrl) {
          try {
            thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.78);
          } catch {
            thumbnailDataUrl = '';
          }
        }
        resolve();
      }
    };

    requestAnimationFrame(drawStep);
  });

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  const blob = await stopPromise;

  stream.getTracks().forEach((t) => t.stop());
  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {
      // ignore
    }
  }
  onProgress?.(100, activeBeats.length - 1);

  return {
    blob,
    mimeType: blob.type || chosenMime || 'video/webm',
    width,
    height,
    sizeBytes: blob.size,
    thumbnailDataUrl,
  };
}
