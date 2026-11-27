import type { LocalGemmaModelId } from '../types/jarvis';

export interface BrowserGemmaModelSpec {
  id: LocalGemmaModelId;
  name: string;
  family: 'Gemma 4' | 'Gemma 3n' | 'Gemma 3';
  architecture: 'gemma4' | 'gemma3n' | 'causal-lm';
  parameters: string;
  approxDownloadSize: string;
  contextWindow: string;
  multimodal: boolean;
  recommended?: boolean;
  summary: string;
}

export interface OllamaModelSpec {
  tag: string;
  name: string;
  family: 'Gemma 4' | 'Gemma 3' | 'Ollama Library';
  parameters: string;
  approxDownloadSize: string;
  contextWindow: string;
  multimodal: boolean;
  recommended?: boolean;
  summary: string;
}

export const BROWSER_GEMMA_MODELS: BrowserGemmaModelSpec[] = [
  {
    id: 'onnx-community/gemma-4-E2B-it-ONNX',
    name: 'Gemma 4 E2B',
    family: 'Gemma 4',
    architecture: 'gemma4',
    parameters: '2.3B effective (5.1B PLE)',
    approxDownloadSize: '~3.1 GB (q4f16)',
    contextWindow: '128K',
    multimodal: true,
    recommended: true,
    summary: 'Flagship edge Gemma 4 model with native reasoning, multimodal vision, and WebGPU acceleration.',
  },
  {
    id: 'onnx-community/gemma-4-E4B-it-ONNX',
    name: 'Gemma 4 E4B',
    family: 'Gemma 4',
    architecture: 'gemma4',
    parameters: '4.5B effective (8B PLE)',
    approxDownloadSize: '~5.2 GB (q4f16)',
    contextWindow: '128K',
    multimodal: true,
    summary: 'Higher-capacity Gemma 4 edge brain for stronger coding, agent planning, and multimodal analysis.',
  },
  {
    id: 'onnx-community/gemma-3n-E2B-it-ONNX',
    name: 'Gemma 3n E2B',
    family: 'Gemma 3n',
    architecture: 'gemma3n',
    parameters: '2B effective',
    approxDownloadSize: '~2.8 GB (q4f16)',
    contextWindow: '32K',
    multimodal: true,
    summary: 'Mobile-first Gemma 3n MatFormer model tuned for low-memory devices and offline responsiveness.',
  },
  {
    id: 'onnx-community/gemma-3-1b-it-ONNX-GQA',
    name: 'Gemma 3 1B',
    family: 'Gemma 3',
    architecture: 'causal-lm',
    parameters: '1B dense',
    approxDownloadSize: '~750 MB (q4f16)',
    contextWindow: '32K',
    multimodal: false,
    summary: 'Fast lightweight Gemma 3 text brain — quick download for laptops and standard browsers.',
  },
  {
    id: 'onnx-community/gemma-3-270m-it-ONNX',
    name: 'Gemma 3 270M',
    family: 'Gemma 3',
    architecture: 'causal-lm',
    parameters: '270M ultra-light',
    approxDownloadSize: '~220 MB (q4f16)',
    contextWindow: '32K',
    multimodal: false,
    summary: 'Instant ultra-compact offline model for quick testing or constrained hardware without WebGPU.',
  },
];

export const OLLAMA_MODEL_CATALOG: OllamaModelSpec[] = [
  {
    tag: 'gemma4:e2b',
    name: 'Gemma 4 E2B',
    family: 'Gemma 4',
    parameters: '2.3B effective',
    approxDownloadSize: '~7.2 GB',
    contextWindow: '128K',
    multimodal: true,
    recommended: true,
    summary: 'Default Jarvis 2.0 edge Gemma 4 model on Ollama — fast local reasoning and vision.',
  },
  {
    tag: 'gemma4:e4b',
    name: 'Gemma 4 E4B',
    family: 'Gemma 4',
    parameters: '4.5B effective',
    approxDownloadSize: '~9.6 GB',
    contextWindow: '128K',
    multimodal: true,
    summary: 'Stronger local reasoning, tool calling, and multimodal comprehension.',
  },
  {
    tag: 'gemma4:12b',
    name: 'Gemma 4 12B',
    family: 'Gemma 4',
    parameters: '12B dense',
    approxDownloadSize: '~7.6 GB',
    contextWindow: '256K',
    multimodal: true,
    summary: 'Workstation-class Gemma 4 dense model with 256K context.',
  },
  {
    tag: 'gemma4:26b',
    name: 'Gemma 4 26B A4B (MoE)',
    family: 'Gemma 4',
    parameters: '26B total / 4B active',
    approxDownloadSize: '~18 GB',
    contextWindow: '256K',
    multimodal: true,
    summary: 'Mixture-of-Experts speed with deep agentic planning capability.',
  },
  {
    tag: 'gemma4:31b',
    name: 'Gemma 4 31B Dense',
    family: 'Gemma 4',
    parameters: '31B dense',
    approxDownloadSize: '~20 GB',
    contextWindow: '256K',
    multimodal: true,
    summary: 'Maximum local Gemma 4 quality for high-VRAM desktops and servers.',
  },
  {
    tag: 'gemma3:1b',
    name: 'Gemma 3 1B',
    family: 'Gemma 3',
    parameters: '1B',
    approxDownloadSize: '~815 MB',
    contextWindow: '32K',
    multimodal: false,
    summary: 'Compact, rapid local responses on CPU-only laptops.',
  },
  {
    tag: 'gemma3:4b',
    name: 'Gemma 3 4B',
    family: 'Gemma 3',
    parameters: '4B',
    approxDownloadSize: '~3.3 GB',
    contextWindow: '128K',
    multimodal: true,
    summary: 'Balanced Gemma 3 multimodal model for everyday local use.',
  },
  {
    tag: 'gemma3:12b',
    name: 'Gemma 3 12B',
    family: 'Gemma 3',
    parameters: '12B',
    approxDownloadSize: '~8.1 GB',
    contextWindow: '128K',
    multimodal: true,
    summary: 'High-accuracy Gemma 3 model for writing, analysis, and vision.',
  },
  {
    tag: 'gemma3n:e2b',
    name: 'Gemma 3n E2B',
    family: 'Gemma 3',
    parameters: '2B effective',
    approxDownloadSize: '~5.6 GB',
    contextWindow: '32K',
    multimodal: true,
    summary: 'Efficient Gemma 3n MatFormer edge variant.',
  },
  {
    tag: 'gemma3n:e4b',
    name: 'Gemma 3n E4B',
    family: 'Gemma 3',
    parameters: '4B effective',
    approxDownloadSize: '~7.5 GB',
    contextWindow: '32K',
    multimodal: true,
    summary: 'Expanded Gemma 3n edge model for richer offline tasks.',
  },
  {
    tag: 'llama3.2',
    name: 'Llama 3.2 (3B)',
    family: 'Ollama Library',
    parameters: '3B',
    approxDownloadSize: '~2.0 GB',
    contextWindow: '128K',
    multimodal: false,
    summary: 'Original Jarvis local Ollama default — fast general-purpose assistant.',
  },
  {
    tag: 'llama3.1',
    name: 'Llama 3.1 (8B)',
    family: 'Ollama Library',
    parameters: '8B',
    approxDownloadSize: '~4.9 GB',
    contextWindow: '128K',
    multimodal: false,
    summary: 'Reliable 8B local model for chat, reasoning, and tool plans.',
  },
  {
    tag: 'qwen3:4b',
    name: 'Qwen 3 (4B)',
    family: 'Ollama Library',
    parameters: '4B',
    approxDownloadSize: '~2.6 GB',
    contextWindow: '40K',
    multimodal: false,
    summary: 'Strong multilingual & coding assistant with compact footprint.',
  },
  {
    tag: 'deepseek-r1:8b',
    name: 'DeepSeek R1 (8B)',
    family: 'Ollama Library',
    parameters: '8B',
    approxDownloadSize: '~4.9 GB',
    contextWindow: '128K',
    multimodal: false,
    summary: 'Chain-of-thought reasoning distilled into an 8B local model.',
  },
  {
    tag: 'phi4-mini',
    name: 'Phi-4 Mini (3.8B)',
    family: 'Ollama Library',
    parameters: '3.8B',
    approxDownloadSize: '~2.5 GB',
    contextWindow: '128K',
    multimodal: false,
    summary: 'Lightweight STEM and structured-output specialist.',
  },
  {
    tag: 'mistral',
    name: 'Mistral (7B)',
    family: 'Ollama Library',
    parameters: '7B',
    approxDownloadSize: '~4.1 GB',
    contextWindow: '32K',
    multimodal: false,
    summary: 'Classic fast 7B local instruct model.',
  },
];

export function getBrowserGemmaSpec(id: LocalGemmaModelId): BrowserGemmaModelSpec {
  return BROWSER_GEMMA_MODELS.find((m) => m.id === id) ?? BROWSER_GEMMA_MODELS[0];
}
