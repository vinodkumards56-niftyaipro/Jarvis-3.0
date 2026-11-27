import type { GemmaRuntimeState, LocalGemmaModelId } from '../types/jarvis';

type StateListener = (state: GemmaRuntimeState) => void;

const INITIAL_GEMMA_STATE: GemmaRuntimeState = {
  status: 'idle',
  loadedModelId: null,
  downloadingModelId: null,
  progress: 0,
  currentFile: '',
  loadedBytes: 0,
  totalBytes: 0,
  device: null,
  webgpuSupported: typeof navigator !== 'undefined' && 'gpu' in navigator,
  cachedModelIds: [],
  error: null,
};

let gemmaState: GemmaRuntimeState = { ...INITIAL_GEMMA_STATE };
const listeners = new Set<StateListener>();
let worker: Worker | null = null;

interface PendingGeneration {
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  onToken?: (token: string) => void;
}
const pendingGenerations = new Map<string, PendingGeneration>();

function notify(): void {
  const snapshot = { ...gemmaState };
  listeners.forEach((fn) => fn(snapshot));
}

function updateState(patch: Partial<GemmaRuntimeState>): void {
  gemmaState = { ...gemmaState, ...patch };
  notify();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/gemmaWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data ?? {};
    switch (msg.type) {
      case 'cache-info':
        updateState({
          webgpuSupported: Boolean(msg.webgpuSupported),
          cachedModelIds: Array.isArray(msg.cachedModelIds) ? msg.cachedModelIds : [],
          loadedModelId: msg.loadedModelId ?? gemmaState.loadedModelId,
          device: msg.device ?? gemmaState.device,
        });
        break;
      case 'progress':
        updateState({
          status: msg.status === 'loading' ? 'loading' : 'downloading',
          downloadingModelId: msg.modelId ?? gemmaState.downloadingModelId,
          progress: Number(msg.progress ?? 0),
          currentFile: String(msg.currentFile ?? ''),
          loadedBytes: Number(msg.loadedBytes ?? 0),
          totalBytes: Number(msg.totalBytes ?? 0),
          device: msg.device ?? gemmaState.device,
          error: null,
        });
        break;
      case 'ready':
        updateState({
          status: 'ready',
          loadedModelId: msg.modelId,
          downloadingModelId: null,
          progress: 100,
          currentFile: '',
          device: msg.device ?? gemmaState.device,
          cachedModelIds: Array.isArray(msg.cachedModelIds)
            ? msg.cachedModelIds
            : gemmaState.cachedModelIds,
          error: null,
        });
        break;
      case 'unloaded':
        updateState({
          status: 'idle',
          loadedModelId: null,
          downloadingModelId: null,
          progress: 0,
          currentFile: '',
          cachedModelIds: Array.isArray(msg.cachedModelIds)
            ? msg.cachedModelIds
            : gemmaState.cachedModelIds,
          error: null,
        });
        break;
      case 'cache-cleared':
        updateState({
          status: 'idle',
          loadedModelId: null,
          downloadingModelId: null,
          progress: 0,
          currentFile: '',
          loadedBytes: 0,
          totalBytes: 0,
          cachedModelIds: [],
          error: null,
        });
        break;
      case 'error':
        updateState({
          status: 'error',
          downloadingModelId: null,
          error: String(msg.error ?? 'Model initialization failed.'),
        });
        break;
      case 'generate-token': {
        const req = pendingGenerations.get(String(msg.requestId ?? ''));
        if (req?.onToken && typeof msg.token === 'string') {
          req.onToken(msg.token);
        }
        break;
      }
      case 'generate-done': {
        const id = String(msg.requestId ?? '');
        const req = pendingGenerations.get(id);
        if (req) {
          pendingGenerations.delete(id);
          req.resolve(String(msg.text ?? ''));
        }
        break;
      }
      case 'generate-error': {
        const id = String(msg.requestId ?? '');
        const req = pendingGenerations.get(id);
        if (req) {
          pendingGenerations.delete(id);
          req.reject(new Error(String(msg.error ?? 'Local Gemma generation failed.')));
        }
        break;
      }
    }
  });

  worker.addEventListener('error', (err) => {
    updateState({
      status: 'error',
      downloadingModelId: null,
      error: err.message || 'Local Gemma worker crashed.',
    });
  });

  worker.postMessage({ type: 'check-cache' });
  return worker;
}

export function getGemmaState(): GemmaRuntimeState {
  return { ...gemmaState };
}

export function subscribeGemmaState(listener: StateListener): () => void {
  listeners.add(listener);
  listener({ ...gemmaState });
  if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
    ensureWorker();
  }
  return () => {
    listeners.delete(listener);
  };
}

export function refreshGemmaCacheStatus(): void {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
  ensureWorker().postMessage({ type: 'check-cache' });
}

export function downloadAndLoadGemma(modelId: LocalGemmaModelId): void {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    updateState({
      status: 'error',
      error: 'Web Workers are not supported in this browser.',
    });
    return;
  }
  updateState({
    status: 'downloading',
    downloadingModelId: modelId,
    progress: 1,
    currentFile: 'Preparing download...',
    error: null,
  });
  ensureWorker().postMessage({ type: 'load', modelId });
}

export function unloadGemmaModel(): void {
  if (!worker) return;
  worker.postMessage({ type: 'unload' });
}

export function clearGemmaOfflineCache(): void {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
  ensureWorker().postMessage({ type: 'clear-cache' });
}

export function generateWithLocalGemma(params: {
  messages: { role: 'user' | 'assistant' | 'system'; content: string }[];
  systemInstruction?: string;
  imageDataUrl?: string;
  enableThinking?: boolean;
  maxNewTokens?: number;
  onToken?: (token: string) => void;
}): Promise<string> {
  if (gemmaState.status !== 'ready' || !gemmaState.loadedModelId) {
    return Promise.reject(
      new Error('Gemma 4 E2B is not loaded yet. Open Offline Brain & Models to download and load it.'),
    );
  }
  const requestId = `gemma-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise<string>((resolve, reject) => {
    pendingGenerations.set(requestId, { resolve, reject, onToken: params.onToken });
    ensureWorker().postMessage({
      type: 'generate',
      requestId,
      messages: params.messages,
      systemInstruction: params.systemInstruction ?? '',
      imageDataUrl: params.imageDataUrl ?? '',
      enableThinking: Boolean(params.enableThinking),
      maxNewTokens: params.maxNewTokens ?? 512,
    });
  });
}

// ---------------------------------------------------------------------------
// Ollama Local Engine (Strictly Loopback: localhost / 127.0.0.1)
// ---------------------------------------------------------------------------
export interface OllamaInstalledModel {
  name: string;
  size: number;
  modifiedAt: string;
  parameterSize?: string;
  family?: string;
}

export function normalizeLoopbackOllamaUrl(raw: string): string | null {
  try {
    const trimmed = raw.trim().replace(/\/+$/, '');
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `http://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

async function fetchOllamaWithProxyFallback(
  baseUrl: string,
  endpoint: '/api/tags' | '/api/pull' | '/api/chat',
  init?: RequestInit,
): Promise<Response> {
  const safeBase = normalizeLoopbackOllamaUrl(baseUrl);
  if (!safeBase) {
    throw new Error('Ollama URL must be a local loopback address (http://127.0.0.1:11434 or http://localhost:11434).');
  }

  // Attempt direct browser-to-localhost first (connects to user's own PC Ollama even when app is hosted remotely)
  try {
    const directRes = await fetch(`${safeBase}${endpoint}`, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(endpoint === '/api/tags' ? 4000 : 120000),
    });
    return directRes;
  } catch {
    // Fallback to server-side loopback proxy (useful when running server locally without OLLAMA_ORIGINS)
    const proxyPath =
      endpoint === '/api/tags'
        ? `/api/ollama/tags?baseUrl=${encodeURIComponent(safeBase)}`
        : endpoint === '/api/pull'
          ? '/api/ollama/pull'
          : '/api/ollama/chat';

    if (endpoint === '/api/tags') {
      return fetch(proxyPath, { signal: AbortSignal.timeout(4500) });
    }

    const originalBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    return fetch(proxyPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...originalBody, baseUrl: safeBase }),
    });
  }
}

export async function checkOllamaConnection(baseUrl: string): Promise<{
  reachable: boolean;
  installedModels: OllamaInstalledModel[];
  error?: string;
}> {
  const safeBase = normalizeLoopbackOllamaUrl(baseUrl);
  if (!safeBase) {
    return {
      reachable: false,
      installedModels: [],
      error: 'Only local loopback endpoints (127.0.0.1 / localhost) are permitted for Ollama.',
    };
  }
  try {
    const res = await fetchOllamaWithProxyFallback(safeBase, '/api/tags');
    if (!res.ok) {
      return {
        reachable: false,
        installedModels: [],
        error: `Ollama responded with HTTP ${res.status}.`,
      };
    }
    const data: any = await res.json();
    const models: OllamaInstalledModel[] = Array.isArray(data?.models)
      ? data.models.map((m: any) => ({
          name: String(m.name ?? ''),
          size: Number(m.size ?? 0),
          modifiedAt: String(m.modified_at ?? ''),
          parameterSize: m.details?.parameter_size ? String(m.details.parameter_size) : undefined,
          family: m.details?.family ? String(m.details.family) : undefined,
        }))
      : [];
    return { reachable: true, installedModels: models };
  } catch {
    return {
      reachable: false,
      installedModels: [],
      error:
        'Could not reach Ollama at ' +
        safeBase +
        '. Start Ollama locally with OLLAMA_ORIGINS="*" ollama serve.',
    };
  }
}

export async function pullOllamaModel(
  baseUrl: string,
  modelName: string,
  onProgress: (info: { status: string; progress: number }) => void,
): Promise<void> {
  const res = await fetchOllamaWithProxyFallback(baseUrl, '/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: modelName.trim(), stream: true }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Ollama pull failed (HTTP ${res.status}).`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    onProgress({ status: 'Complete', progress: 100 });
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.error) throw new Error(String(parsed.error));
        const total = Number(parsed.total ?? 0);
        const completed = Number(parsed.completed ?? 0);
        const pct = total > 0 ? Math.min(99, Math.round((completed / total) * 100)) : 0;
        onProgress({
          status: String(parsed.status ?? 'Downloading...'),
          progress: parsed.status === 'success' ? 100 : pct,
        });
      } catch (e) {
        if (e instanceof Error && e.message && !e.message.includes('JSON')) {
          throw e;
        }
      }
    }
  }
  onProgress({ status: 'Installed', progress: 100 });
}

export async function chatWithOllama(params: {
  baseUrl: string;
  model: string;
  messages: { role: 'user' | 'assistant' | 'system'; content: string; images?: string[] }[];
  systemInstruction?: string;
  onToken?: (token: string) => void;
}): Promise<string> {
  const ollamaMessages: { role: string; content: string; images?: string[] }[] = [];
  if (params.systemInstruction?.trim()) {
    ollamaMessages.push({ role: 'system', content: params.systemInstruction.trim() });
  }
  for (const m of params.messages) {
    ollamaMessages.push(m);
  }

  const stream = Boolean(params.onToken);
  const res = await fetchOllamaWithProxyFallback(params.baseUrl, '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model,
      messages: ollamaMessages,
      stream,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      errText || `Ollama failed with HTTP ${res.status}. Make sure "${params.model}" is pulled.`,
    );
  }

  if (!stream) {
    const data: any = await res.json();
    return String(data?.message?.content ?? '');
  }

  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.error) throw new Error(String(parsed.error));
        const token = String(parsed?.message?.content ?? '');
        if (token) {
          full += token;
          params.onToken?.(token);
        }
      } catch (e) {
        if (e instanceof Error && !e.message.includes('JSON')) throw e;
      }
    }
  }
  return full.trim();
}
