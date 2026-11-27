import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileAudio,
  FileText,
  Loader2,
  Mic,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { TodoItem } from '../types/jarvis';
import { transcribeAudioBlob } from '../lib/voiceEngine';

export interface IndexedStudioDocument {
  id: string;
  fileName: string;
  sourceKind: 'pdf' | 'text' | 'audio' | 'google_doc';
  title: string;
  summary: string;
  keyTakeaways: string[];
  tags: string[];
  actionItems: Array<{ title: string; priority: TodoItem['priority'] }>;
  searchableExcerpt: string;
  ingestedAt: string;
}

interface KnowledgeStudioPanelProps {
  documents: IndexedStudioDocument[];
  onAddDocument: (doc: IndexedStudioDocument) => void;
  onDeleteDocument: (id: string) => void;
  onSaveToNotes: (title: string, content: string, tag: string) => void;
  onAddTodo: (title: string, priority: TodoItem['priority']) => void;
  onAskMemory: (query: string) => void;
  systemPrompt: string;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export const KnowledgeStudioPanel: React.FC<KnowledgeStudioPanelProps> = ({
  documents,
  onAddDocument,
  onDeleteDocument,
  onSaveToNotes,
  onAddTodo,
  onAskMemory,
  systemPrompt,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  const ingestPayload = async (params: {
    fileName: string;
    mimeType: string;
    sourceKind: IndexedStudioDocument['sourceKind'];
    textContent?: string;
    fileBase64?: string;
  }) => {
    setIsProcessing(true);
    setErrorMsg(null);
    setStatusText(`Indexing "${params.fileName}" with Jarvis Knowledge Studio...`);
    try {
      const res = await fetch('/api/ai/knowledge-studio/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: params.fileName,
          mimeType: params.mimeType,
          textContent: params.textContent ?? '',
          fileBase64: params.fileBase64 ?? '',
          systemInstruction: systemPrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Document indexing failed (${res.status})`);
      }

      const newDoc: IndexedStudioDocument = {
        id: `kdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: params.fileName,
        sourceKind: params.sourceKind,
        title: data.title || params.fileName,
        summary: data.summary || '',
        keyTakeaways: Array.isArray(data.keyTakeaways) ? data.keyTakeaways : [],
        tags: Array.isArray(data.tags) ? data.tags : [],
        actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
        searchableExcerpt: data.searchableExcerpt || data.summary || '',
        ingestedAt: new Date().toISOString(),
      };

      onAddDocument(newDoc);
      onSaveToNotes(
        newDoc.title,
        `${newDoc.summary}\n\nKey Takeaways:\n${newDoc.keyTakeaways.map((t) => `- ${t}`).join('\n')}\n\nExcerpt:\n${newDoc.searchableExcerpt}`,
        newDoc.tags[0] || 'studio',
      );
      setStatusText(`Indexed "${newDoc.title}" and synced it into Long-Term Memory Notes.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to index file.');
      setStatusText(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Please select a file smaller than 10 MB.');
      return;
    }

    const mime = file.type || '';
    if (mime.startsWith('audio/') || /\.(mp3|wav|webm|m4a|ogg)$/i.test(file.name)) {
      setIsProcessing(true);
      setErrorMsg(null);
      setStatusText(`Transcribing voice memo "${file.name}" with Gemini 3.5 Transcribe...`);
      try {
        const transcript = await transcribeAudioBlob(file);
        if (!transcript.trim()) {
          throw new Error('No speech was detected in that audio file.');
        }
        await ingestPayload({
          fileName: file.name,
          mimeType: 'text/plain',
          sourceKind: 'audio',
          textContent: `VOICE MEMO TRANSCRIPT:\n${transcript}`,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Audio transcription failed.');
        setStatusText(null);
        setIsProcessing(false);
      }
      return;
    }

    if (mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const base64 = await fileToBase64(file);
      await ingestPayload({
        fileName: file.name,
        mimeType: 'application/pdf',
        sourceKind: 'pdf',
        fileBase64: base64,
      });
      return;
    }

    const text = await file.text();
    await ingestPayload({
      fileName: file.name,
      mimeType: mime || 'text/plain',
      sourceKind: 'text',
      textContent: text,
    });
  };

  const toggleVoiceMemoRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setIsProcessing(true);
        setStatusText('Transcribing recorded voice memo with Gemini 3.5 Transcribe...');
        try {
          const transcript = await transcribeAudioBlob(blob);
          if (!transcript.trim()) throw new Error('No speech detected in your recording.');
          const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          await ingestPayload({
            fileName: `Voice Memo (${stamp})`,
            mimeType: 'text/plain',
            sourceKind: 'audio',
            textContent: `VOICE MEMO TRANSCRIPT:\n${transcript}`,
          });
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to transcribe recording.');
          setStatusText(null);
          setIsProcessing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setStatusText('Recording voice memo... click Stop & Transcribe when finished.');
    } catch {
      setErrorMsg('Microphone permission is required to record voice memos.');
    }
  };

  const filteredDocs = documents.filter((d) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      d.title.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q) ||
      d.fileName.toLowerCase().includes(q) ||
      d.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight jarvis-gradient-text">
            Personal Knowledge &amp; Voice Memo Studio
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Upload PDFs, text files, Markdown notes, or record voice memos. Jarvis transcribes, summarizes, extracts action items, and indexes everything into Long-Term Memory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.md,.csv,.json,.mp3,.wav,.webm,.m4a,.ogg,audio/*,application/pdf,text/*"
            onChange={(e) => void handleFileSelected(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => void toggleVoiceMemoRecording()}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-all ${
              isRecording
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-md shadow-rose-500/30'
                : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-rose-400 text-slate-800 dark:text-slate-100'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop &amp; Transcribe
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-rose-500" />
                Record Voice Memo
              </>
            )}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => fileInputRef.current?.click()}
            className="jarvis-btn-chromatic px-4 py-2 rounded-xl disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {isProcessing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            Upload PDF / Doc / Audio
          </button>
        </div>
      </div>

      {statusText && (
        <div className="animate-panel-enter rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/25 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
          {isProcessing && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
          <span>{statusText}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search indexed PDFs, voice memos, takeaways, and tags..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/60"
        />
      </div>

      {/* Document Grid */}
      {filteredDocs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/70 dark:bg-[#0B1120]/70 py-14 px-6 text-center space-y-3">
          <div className="w-11 h-11 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            Your Personal Knowledge Studio is ready
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Upload a PDF report, text/Markdown file, or record a quick voice memo. Every indexed file automatically flows into Jarvis&apos;s Long-Term Memory for instant semantic recall.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredDocs.map((doc, idx) => {
            const iconStyle =
              doc.sourceKind === 'audio'
                ? 'from-rose-500 to-pink-600 shadow-rose-500/25'
                : doc.sourceKind === 'pdf'
                  ? 'from-amber-500 to-orange-600 shadow-amber-500/25'
                  : doc.sourceKind === 'google_doc'
                    ? 'from-sky-500 to-blue-600 shadow-sky-500/25'
                    : 'from-emerald-500 to-teal-600 shadow-emerald-500/25';

            return (
              <div
                key={doc.id}
                style={{ animationDelay: `${idx * 35}ms` }}
                className="jarvis-module-card animate-tile-rise rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 p-5 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl bg-gradient-to-br ${iconStyle} shadow-md flex items-center justify-center shrink-0`}
                    >
                      {doc.sourceKind === 'audio' ? (
                        <FileAudio className="w-4 h-4 text-white" />
                      ) : (
                        <FileText className="w-4 h-4 text-white" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {doc.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular truncate">
                        {doc.fileName} · {doc.sourceKind.toUpperCase()} ·{' '}
                        {new Date(doc.ingestedAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete indexed document"
                    onClick={() => onDeleteDocument(doc.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {doc.summary}
                </p>

                {doc.keyTakeaways.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-slate-200/80 dark:border-slate-800/80">
                    {doc.keyTakeaways.slice(0, 4).map((t, i) => (
                      <li key={i} className="text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-mono-tabular text-indigo-500 mr-1.5">—</span>
                        {t}
                      </li>
                    ))}
                  </ul>
                )}

                {doc.tags.length > 0 && (
                  <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                    Topics: {doc.tags.join(' · ')}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() =>
                      onAskMemory(`Recall key facts and action items from "${doc.title}"`)
                    }
                    className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 hover:border-indigo-400 text-xs font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Query in Memory
                  </button>
                  {doc.actionItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        doc.actionItems.forEach((a) => onAddTodo(a.title, a.priority));
                        setSavedNoticeId(doc.id);
                        window.setTimeout(() => setSavedNoticeId(null), 2000);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 hover:border-emerald-400 text-xs font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5"
                    >
                      {savedNoticeId === doc.id ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Added {doc.actionItems.length} Tasks
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          Add {doc.actionItems.length} Action Item(s)
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
