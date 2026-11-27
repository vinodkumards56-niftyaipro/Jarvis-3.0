import {
  AutoModelForCausalLM,
  AutoProcessor,
  AutoTokenizer,
  Gemma3nForConditionalGeneration,
  Gemma4ForConditionalGeneration,
  RawImage,
  TextStreamer,
  env,
} from '@huggingface/transformers';
import { getBrowserGemmaSpec } from '../lib/modelCatalog';
import type { LocalGemmaModelId } from '../types/jarvis';

// Enable persistent browser Cache API storage so downloaded models work offline
env.allowLocalModels = false;
env.useBrowserCache = true;

interface LoadedPipeline {
  modelId: LocalGemmaModelId;
  architecture: 'gemma4' | 'gemma3n' | 'causal-lm';
  model: any;
  processor: any | null;
  tokenizer: any;
  device: 'webgpu' | 'wasm';
}

let active: LoadedPipeline | null = null;
let abortRequested = false;

async function detectHardware(): Promise<{
  device: 'webgpu' | 'wasm';
  supportsF16: boolean;
}> {
  try {
    const gpu = (navigator as any).gpu;
    if (gpu && typeof gpu.requestAdapter === 'function') {
      const adapter = await gpu.requestAdapter();
      if (adapter) {
        const supportsF16 = Boolean(adapter.features?.has?.('shader-f16'));
        return { device: 'webgpu', supportsF16 };
      }
    }
  } catch {
    // Fall back to WASM when WebGPU is unavailable
  }
  return { device: 'wasm', supportsF16: false };
}

async function listCachedModels(): Promise<LocalGemmaModelId[]> {
  try {
    if (typeof caches === 'undefined') return [];
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    const urls = keys.map((req) => req.url);
    const known: LocalGemmaModelId[] = [
      'onnx-community/gemma-4-E2B-it-ONNX',
      'onnx-community/gemma-4-E4B-it-ONNX',
      'onnx-community/gemma-3n-E2B-it-ONNX',
      'onnx-community/gemma-3-1b-it-ONNX-GQA',
      'onnx-community/gemma-3-270m-it-ONNX',
    ];
    return known.filter((id) =>
      urls.some((u) => u.includes(id) && u.includes('.onnx')),
    );
  } catch {
    return [];
  }
}

async function unloadActiveModel(): Promise<void> {
  if (active?.model && typeof active.model.dispose === 'function') {
    try {
      await active.model.dispose();
    } catch {
      // Ignore disposal errors
    }
  }
  active = null;
}

self.addEventListener('message', async (event: MessageEvent) => {
  const msg = event.data ?? {};

  if (msg.type === 'check-cache') {
    const hw = await detectHardware();
    const cachedModelIds = await listCachedModels();
    self.postMessage({
      type: 'cache-info',
      webgpuSupported: hw.device === 'webgpu',
      cachedModelIds,
      loadedModelId: active?.modelId ?? null,
      device: active?.device ?? null,
    });
    return;
  }

  if (msg.type === 'clear-cache') {
    await unloadActiveModel();
    try {
      if (typeof caches !== 'undefined') {
        await caches.delete('transformers-cache');
      }
    } catch {
      // Ignore cache clear failures
    }
    self.postMessage({
      type: 'cache-cleared',
      cachedModelIds: [],
    });
    return;
  }

  if (msg.type === 'unload') {
    await unloadActiveModel();
    const cachedModelIds = await listCachedModels();
    self.postMessage({ type: 'unloaded', cachedModelIds });
    return;
  }

  if (msg.type === 'abort') {
    abortRequested = true;
    return;
  }

  if (msg.type === 'load') {
    const modelId = msg.modelId as LocalGemmaModelId;
    const spec = getBrowserGemmaSpec(modelId);

    if (active?.modelId === modelId) {
      const cachedModelIds = await listCachedModels();
      self.postMessage({
        type: 'ready',
        modelId,
        device: active.device,
        cachedModelIds,
      });
      return;
    }

    await unloadActiveModel();
    const hw = await detectHardware();
    const dtype = hw.device === 'webgpu' && hw.supportsF16 ? 'q4f16' : 'q4';

    const fileProgress = new Map<string, { loaded: number; total: number }>();
    const progressCallback = (info: any) => {
      if (!info) return;
      const file = String(info.file ?? info.name ?? 'model weights');
      if (info.status === 'progress' || info.status === 'done') {
        const total = Number(info.total ?? 0);
        const loaded =
          info.status === 'done'
            ? total || fileProgress.get(file)?.total || 1
            : Number(info.loaded ?? 0);
        fileProgress.set(file, { loaded, total: Math.max(total, loaded) });
      }
      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileProgress.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }
      const pct =
        sumTotal > 0
          ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100))
          : Math.min(99, Math.round(Number(info.progress ?? 0)));

      self.postMessage({
        type: 'progress',
        modelId,
        status: pct >= 99 ? 'loading' : 'downloading',
        progress: pct,
        currentFile: file,
        loadedBytes: sumLoaded,
        totalBytes: sumTotal,
        device: hw.device,
      });
    };

    try {
      self.postMessage({
        type: 'progress',
        modelId,
        status: 'downloading',
        progress: 1,
        currentFile: 'Fetching tokenizer & config...',
        loadedBytes: 0,
        totalBytes: 0,
        device: hw.device,
      });

      if (spec.architecture === 'gemma4') {
        const processor = await AutoProcessor.from_pretrained(modelId, {
          progress_callback: progressCallback,
        });
        const model = await Gemma4ForConditionalGeneration.from_pretrained(modelId, {
          dtype,
          device: hw.device,
          progress_callback: progressCallback,
        });
        active = {
          modelId,
          architecture: 'gemma4',
          model,
          processor,
          tokenizer: processor.tokenizer,
          device: hw.device,
        };
      } else if (spec.architecture === 'gemma3n') {
        const processor = await AutoProcessor.from_pretrained(modelId, {
          progress_callback: progressCallback,
        });
        const model = await Gemma3nForConditionalGeneration.from_pretrained(modelId, {
          dtype,
          device: hw.device,
          progress_callback: progressCallback,
        });
        active = {
          modelId,
          architecture: 'gemma3n',
          model,
          processor,
          tokenizer: processor.tokenizer,
          device: hw.device,
        };
      } else {
        const tokenizer = await AutoTokenizer.from_pretrained(modelId, {
          progress_callback: progressCallback,
        });
        const model = await AutoModelForCausalLM.from_pretrained(modelId, {
          dtype,
          device: hw.device,
          progress_callback: progressCallback,
        });
        active = {
          modelId,
          architecture: 'causal-lm',
          model,
          processor: null,
          tokenizer,
          device: hw.device,
        };
      }

      const cachedModelIds = await listCachedModels();
      self.postMessage({
        type: 'ready',
        modelId,
        device: hw.device,
        cachedModelIds,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to download or initialize local Gemma model.';
      self.postMessage({
        type: 'error',
        modelId,
        error: message,
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    const requestId = String(msg.requestId ?? '');
    if (!active) {
      self.postMessage({
        type: 'generate-error',
        requestId,
        error: 'No local Gemma model is currently loaded. Download and load Gemma 4 E2B first.',
      });
      return;
    }

    abortRequested = false;
    try {
      const chatMessages: { role: string; content: any }[] = Array.isArray(msg.messages)
        ? msg.messages
        : [];
      const systemInstruction = String(msg.systemInstruction ?? '').trim();
      const imageDataUrl = typeof msg.imageDataUrl === 'string' ? msg.imageDataUrl : '';
      const enableThinking = Boolean(msg.enableThinking);
      const maxNewTokens = Number(msg.maxNewTokens ?? 512);

      const formattedMessages: { role: string; content: any }[] = [];
      if (systemInstruction) {
        if (active.architecture === 'gemma4') {
          formattedMessages.push({ role: 'system', content: systemInstruction });
        } else if (chatMessages.length > 0 && chatMessages[0].role === 'user') {
          chatMessages[0] = {
            ...chatMessages[0],
            content: `${systemInstruction}\n\n${chatMessages[0].content}`,
          };
        }
      }

      for (let i = 0; i < chatMessages.length; i++) {
        const m = chatMessages[i];
        const isLast = i === chatMessages.length - 1;
        if (
          isLast &&
          imageDataUrl &&
          (active.architecture === 'gemma4' || active.architecture === 'gemma3n')
        ) {
          formattedMessages.push({
            role: m.role,
            content: [
              { type: 'image' },
              { type: 'text', text: String(m.content ?? '') },
            ],
          });
        } else {
          formattedMessages.push({
            role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user',
            content: String(m.content ?? ''),
          });
        }
      }

      let inputs: any;
      if (active.processor) {
        const prompt = active.processor.apply_chat_template(formattedMessages, {
          enable_thinking: active.architecture === 'gemma4' ? enableThinking : undefined,
          add_generation_prompt: true,
        });
        if (imageDataUrl) {
          const image = await RawImage.fromURL(imageDataUrl);
          inputs = await active.processor(prompt, [image]);
        } else {
          inputs = await active.processor(prompt);
        }
      } else {
        inputs = active.tokenizer.apply_chat_template(formattedMessages, {
          tokenize: true,
          add_generation_prompt: true,
          return_dict: true,
        });
      }

      let fullText = '';
      const streamer = new TextStreamer(active.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (token: string) => {
          if (abortRequested) return;
          fullText += token;
          self.postMessage({
            type: 'generate-token',
            requestId,
            token,
          });
        },
      });

      await active.model.generate({
        ...inputs,
        max_new_tokens: maxNewTokens,
        do_sample: false,
        streamer,
      });

      self.postMessage({
        type: 'generate-done',
        requestId,
        text: fullText.trim(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Local Gemma inference failed.';
      self.postMessage({
        type: 'generate-error',
        requestId,
        error: message,
      });
    }
  }
});
