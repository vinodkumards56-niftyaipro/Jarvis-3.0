import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Scale,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  JarvisSettings,
  ResearchAuditFlag,
  ResearchReport,
  ResearchReportFormat,
  ResearchSummaryResult,
  TaskHistoryEntry,
} from '../types/jarvis';
import { routeResearchInvestigate, routeResearchSummarize } from '../lib/aiBrainRouter';
import {
  buildResearchReportMarkdown,
  buildSummaryMarkdown,
  formatReportFormatLabel,
  isSafeExternalUrl,
  parseUrlsFromMultilineInput,
} from '../lib/researchAgentUtils';
import { speakText } from '../lib/voiceEngine';

export interface QueuedResearchAction {
  kind: 'open' | 'investigate' | 'compare' | 'summarize' | 'audit';
  query?: string;
  urls?: string[];
  reportFormat?: ResearchReportFormat;
  nonce: number;
}

type ResearchSubTab = 'report' | 'compare' | 'audit' | 'summarize' | 'saved';

interface ResearchAgentPanelProps {
  reports: ResearchReport[];
  onUpdateReports: (updater: (prev: ResearchReport[]) => ResearchReport[]) => void;
  settings: JarvisSettings;
  systemPrompt: string;
  onSaveToNotes: (title: string, content: string, tag: string) => void;
  onSaveToFiles: (folder: string, name: string, content: string) => void;
  onAddHistory: (entry: TaskHistoryEntry) => void;
  queuedAction: QueuedResearchAction | null;
  onConsumeQueuedAction: () => void;
}

const REPORT_FORMATS: { id: ResearchReportFormat; label: string; hint: string }[] = [
  {
    id: 'executive_brief',
    label: 'Executive Brief',
    hint: 'Decision-ready synthesis & key findings',
  },
  {
    id: 'comparative_analysis',
    label: 'Comparative Analysis',
    hint: 'Multi-source trade-offs & consensus matrix',
  },
  {
    id: 'technical_deep_dive',
    label: 'Technical Deep-Dive',
    hint: 'Architecture, specs, versions & limits',
  },
  {
    id: 'fact_check_audit',
    label: 'Fact-Check Audit',
    hint: 'Outdated data & cross-source conflicts',
  },
];

const QUICK_RESEARCH_PROMPTS: {
  label: string;
  query: string;
  format: ResearchReportFormat;
}[] = [
  {
    label: 'Compare WebGPU vs WebAssembly AI',
    query:
      'Compare WebGPU and WebAssembly for running on-device language models in web browsers across performance, browser support, and current limitations.',
    format: 'comparative_analysis',
  },
  {
    label: 'Solid-State EV Battery Timeline Audit',
    query:
      'Audit current commercial timelines for solid-state EV batteries across major automakers and flag outdated announcements or conflicting production dates.',
    format: 'fact_check_audit',
  },
  {
    label: 'EU AI Act Compliance Brief',
    query:
      'Prepare an executive brief on EU AI Act enforcement milestones, high-risk system requirements, and compliance deadlines.',
    format: 'executive_brief',
  },
];

function slugifyFileName(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'jarvis-research-report'}.md`;
}

export const ResearchAgentPanel: React.FC<ResearchAgentPanelProps> = ({
  reports,
  onUpdateReports,
  settings,
  systemPrompt,
  onSaveToNotes,
  onSaveToFiles,
  onAddHistory,
  queuedAction,
  onConsumeQueuedAction,
}) => {
  const [subTab, setSubTab] = useState<ResearchSubTab>('report');

  // Investigation inputs
  const [query, setQuery] = useState('');
  const [reportFormat, setReportFormat] = useState<ResearchReportFormat>('executive_brief');
  const [urlsInput, setUrlsInput] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [documentText, setDocumentText] = useState('');
  const [showExtraInputs, setShowExtraInputs] = useState(false);

  // Active research report
  const [activeReportId, setActiveReportId] = useState<string | null>(reports[0]?.id ?? null);
  const [isInvestigating, setIsInvestigating] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  // Dedicated Website & Document Summarizer state
  const [sumUrlsInput, setSumUrlsInput] = useState('');
  const [sumDocName, setSumDocName] = useState('');
  const [sumDocText, setSumDocText] = useState('');
  const [sumFocusPrompt, setSumFocusPrompt] = useState('');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [sumError, setSumError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<ResearchSummaryResult | null>(null);

  // Saved Reports search filter
  const [savedSearch, setSavedSearch] = useState('');

  // Action feedback banners
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedWorkspaceNotice, setSavedWorkspaceNotice] = useState<string | null>(null);

  const researchFileInputRef = useRef<HTMLInputElement | null>(null);
  const sumFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeReport = useMemo(() => {
    if (reports.length === 0) return null;
    return reports.find((r) => r.id === activeReportId) ?? reports[0];
  }, [reports, activeReportId]);

  const filteredReports = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.query.toLowerCase().includes(q) ||
        r.executiveSummary.toLowerCase().includes(q),
    );
  }, [reports, savedSearch]);

  const totalFlagsCount = useMemo(() => {
    if (!activeReport) return 0;
    return activeReport.conflictsAndOutdated.length;
  }, [activeReport]);

  const runInvestigation = useCallback(
    async (opts?: {
      overrideQuery?: string;
      overrideFormat?: ResearchReportFormat;
      overrideUrls?: string[];
      targetTab?: ResearchSubTab;
    }) => {
      const effectiveQuery = (opts?.overrideQuery ?? query).trim();
      const effectiveFormat = opts?.overrideFormat ?? reportFormat;
      const effectiveUrls = opts?.overrideUrls ?? parseUrlsFromMultilineInput(urlsInput);

      if (!effectiveQuery) {
        setResearchError('Enter a research topic, question, or comparison goal first.');
        return;
      }

      setIsInvestigating(true);
      setResearchError(null);
      setSavedWorkspaceNotice(null);
      const startedAt = new Date().toISOString();

      try {
        const report = await routeResearchInvestigate({
          settings,
          query: effectiveQuery,
          reportFormat: effectiveFormat,
          urls: effectiveUrls,
          documentText,
          documentName,
          systemInstruction: systemPrompt,
        });

        onUpdateReports((prev) => [report, ...prev].slice(0, 25));
        setActiveReportId(report.id);
        if (opts?.targetTab) {
          setSubTab(opts.targetTab);
        } else if (effectiveFormat === 'comparative_analysis') {
          setSubTab('compare');
        } else if (effectiveFormat === 'fact_check_audit') {
          setSubTab('audit');
        } else {
          setSubTab('report');
        }

        onAddHistory({
          id: `hist-res-${Date.now()}`,
          goal: `Research Agent (${formatReportFormatLabel(effectiveFormat)}): ${effectiveQuery}`,
          status: 'success',
          steps: Math.max(2, report.sources.length),
          startedAt,
          finishedAt: new Date().toISOString(),
          logs: [
            `Title: ${report.title}`,
            `Sources grounded: ${report.sources.length}`,
            `Comparison criteria: ${report.sourceComparisons.length}`,
            `Outdated / Conflict flags: ${report.conflictsAndOutdated.length}`,
          ],
        });

        if (settings.voiceFeedback && report.spokenBriefing) {
          speakText(report.spokenBriefing, settings.voiceProfile);
        }
      } catch (err: any) {
        setResearchError(err?.message || 'Unable to complete live web research right now.');
      } finally {
        setIsInvestigating(false);
      }
    },
    [
      documentName,
      documentText,
      onAddHistory,
      onUpdateReports,
      query,
      reportFormat,
      settings,
      systemPrompt,
      urlsInput,
    ],
  );

  const runSummarize = useCallback(
    async (opts?: { overrideUrls?: string[]; overrideFocus?: string }) => {
      const parsedUrls = opts?.overrideUrls ?? parseUrlsFromMultilineInput(sumUrlsInput);
      const docContent = sumDocText.trim();
      const focus = (opts?.overrideFocus ?? sumFocusPrompt).trim();

      if (parsedUrls.length === 0 && !docContent) {
        setSumError(
          'Enter at least one public https:// website URL or upload/paste a document to summarize.',
        );
        return;
      }

      setIsSummarizing(true);
      setSumError(null);
      setSavedWorkspaceNotice(null);
      const startedAt = new Date().toISOString();

      try {
        const result = await routeResearchSummarize({
          settings,
          urls: parsedUrls,
          documentText: docContent,
          documentName: sumDocName || 'Uploaded Document',
          focusPrompt: focus,
          systemInstruction: systemPrompt,
        });
        setSummaryResult(result);

        onAddHistory({
          id: `hist-sum-${Date.now()}`,
          goal: `Research Summarizer: ${result.title}`,
          status: 'success',
          steps: Math.max(1, result.sources.length),
          startedAt,
          finishedAt: new Date().toISOString(),
          logs: [
            `Summarized ${parsedUrls.length} website(s) and ${docContent ? '1 document' : '0 documents'}.`,
            `Extracted ${result.keyTakeaways.length} takeaways and ${result.outdatedOrConflictingNotes.length} freshness/conflict notes.`,
          ],
        });

        if (settings.voiceFeedback && result.spokenSummary) {
          speakText(result.spokenSummary, settings.voiceProfile);
        }
      } catch (err: any) {
        setSumError(err?.message || 'Unable to summarize the provided website or document.');
      } finally {
        setIsSummarizing(false);
      }
    },
    [onAddHistory, settings, sumDocName, sumDocText, sumFocusPrompt, sumUrlsInput, systemPrompt],
  );

  // Handle queued voice / HUD actions
  useEffect(() => {
    if (!queuedAction) return;
    const action = queuedAction;
    onConsumeQueuedAction();

    if (action.kind === 'summarize') {
      setSubTab('summarize');
      if (action.urls && action.urls.length > 0) {
        setSumUrlsInput(action.urls.join('\n'));
        void runSummarize({ overrideUrls: action.urls, overrideFocus: action.query || '' });
      } else if (action.query) {
        setSumFocusPrompt(action.query);
      }
      return;
    }

    if (action.kind === 'compare') {
      const q = action.query || '';
      setQuery(q);
      setReportFormat('comparative_analysis');
      if (q) {
        void runInvestigation({
          overrideQuery: q,
          overrideFormat: 'comparative_analysis',
          targetTab: 'compare',
        });
      } else {
        setSubTab('compare');
      }
      return;
    }

    if (action.kind === 'audit') {
      const q = action.query || '';
      setQuery(q);
      setReportFormat('fact_check_audit');
      if (q) {
        void runInvestigation({
          overrideQuery: q,
          overrideFormat: 'fact_check_audit',
          targetTab: 'audit',
        });
      } else {
        setSubTab('audit');
      }
      return;
    }

    if (action.kind === 'investigate' && action.query) {
      const fmt = action.reportFormat ?? 'executive_brief';
      setQuery(action.query);
      setReportFormat(fmt);
      void runInvestigation({
        overrideQuery: action.query,
        overrideFormat: fmt,
        targetTab: 'report',
      });
    }
  }, [queuedAction, onConsumeQueuedAction, runInvestigation, runSummarize]);

  const handleReadFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'research' | 'summarize',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (target === 'research') {
        setDocumentName(file.name);
        setDocumentText(content.slice(0, 14000));
        setShowExtraInputs(true);
      } else {
        setSumDocName(file.name);
        setSumDocText(content.slice(0, 18000));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyMarkdown = async (id: string, markdown: string) => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  const handleDownloadMarkdown = (title: string, markdown: string) => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = slugifyFileName(title);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveReportToWorkspace = (report: ResearchReport) => {
    const md = buildResearchReportMarkdown(report);
    onSaveToNotes(report.title, `${report.executiveSummary}\n\nKey Findings:\n${report.keyFindings.map((f) => `- ${f.claim}`).join('\n')}`, 'research');
    onSaveToFiles('research', slugifyFileName(report.title), md);
    setSavedWorkspaceNotice(`Saved "${report.title}" to Jarvis Knowledge Notes and research/ files.`);
  };

  const handleSaveSummaryToWorkspace = (summary: ResearchSummaryResult) => {
    const md = buildSummaryMarkdown(summary);
    onSaveToNotes(
      summary.title,
      `${summary.executiveSummary}\n\nTakeaways:\n${summary.keyTakeaways.map((t) => `- ${t}`).join('\n')}`,
      'research',
    );
    onSaveToFiles('research', slugifyFileName(summary.title), md);
    setSavedWorkspaceNotice(`Saved "${summary.title}" to Jarvis Knowledge Notes and research/ files.`);
  };

  const renderAuditFlag = (flag: ResearchAuditFlag, idx: number) => {
    const isConflict = flag.kind === 'conflict';
    const isOutdated = flag.kind === 'outdated';
    const Icon = isConflict ? Scale : isOutdated ? Clock : AlertTriangle;
    const toneClass =
      flag.severity === 'high'
        ? 'text-rose-700 dark:text-rose-300'
        : flag.severity === 'medium'
          ? 'text-amber-700 dark:text-amber-300'
          : 'text-sky-700 dark:text-sky-300';
    const kindText = isConflict
      ? 'Conflicting Information'
      : isOutdated
        ? 'Outdated Information'
        : 'Needs Verification';

    return (
      <div
        key={`${flag.topic}-${idx}`}
        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className={`w-4 h-4 shrink-0 ${toneClass}`} />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {flag.topic}
            </h4>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono-tabular">
            <span className={`font-semibold ${toneClass}`}>{kindText}</span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="capitalize text-slate-600 dark:text-slate-400">
              {flag.severity} severity
            </span>
          </div>
        </div>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{flag.detail}</p>
        {flag.sourcesInvolved.length > 0 && (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">Sources: </span>
            {flag.sourcesInvolved.join(' · ')}
          </div>
        )}
        <div className="pt-1 border-t border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-medium text-slate-800 dark:text-slate-200">Recommendation: </span>
          {flag.recommendation}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Live Research Command Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Research Agent
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Search the live internet, compare multiple sources side by side, summarize websites
              and documents, build structured reports, and flag outdated or conflicting claims.
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>{reports.length} saved reports</span>
            <span aria-hidden="true">·</span>
            <span>{activeReport ? activeReport.sources.length : 0} active sources</span>
            <span aria-hidden="true">·</span>
            <span>{totalFlagsCount} audit flags</span>
          </div>
        </div>

        {/* Main Research Query Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runInvestigation();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask a research question, topic to compare across sources, or claim to fact-check..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
              />
            </div>

            <select
              aria-label="Report format"
              value={reportFormat}
              onChange={(e) => setReportFormat(e.target.value as ResearchReportFormat)}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
            >
              {REPORT_FORMATS.map((fmt) => (
                <option key={fmt.id} value={fmt.id}>
                  {fmt.label}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={isInvestigating}
              className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              {isInvestigating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Researching Web...
                </>
              ) : (
                <>
                  <Globe className="w-3.5 h-3.5" />
                  Run Research
                </>
              )}
            </button>
          </div>

          {/* Optional extra URLs + document attachment row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowExtraInputs((v) => !v)}
                className="text-sky-600 dark:text-sky-400 hover:underline font-medium whitespace-nowrap"
              >
                {showExtraInputs
                  ? 'Hide specific URLs & document'
                  : 'Add specific websites or a document to cross-check'}
              </button>
              {urlsInput.trim() && (
                <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                  · {parseUrlsFromMultilineInput(urlsInput).length} URL(s) attached
                </span>
              )}
              {documentText.trim() && (
                <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                  · Document: {documentName || 'Pasted text'} ({documentText.length.toLocaleString()}{' '}
                  chars)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {QUICK_RESEARCH_PROMPTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isInvestigating}
                  onClick={() => {
                    setQuery(preset.query);
                    setReportFormat(preset.format);
                    void runInvestigation({
                      overrideQuery: preset.query,
                      overrideFormat: preset.format,
                    });
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700 transition-colors whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {showExtraInputs && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Specific Public Website URLs to Compare (one per line)
                </label>
                <textarea
                  rows={3}
                  value={urlsInput}
                  onChange={(e) => setUrlsInput(e.target.value)}
                  placeholder="https://example.org/report-a&#10;https://example.com/benchmark-b"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Document Text to Cross-Check Against Live Web
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={researchFileInputRef}
                      type="file"
                      accept=".txt,.md,.csv,.json,.html,.xml,.log"
                      onChange={(e) => handleReadFileUpload(e, 'research')}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => researchFileInputRef.current?.click()}
                      className="text-xs text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Upload className="w-3 h-3" />
                      Upload File
                    </button>
                    {documentText && (
                      <button
                        type="button"
                        onClick={() => {
                          setDocumentName('');
                          setDocumentText('');
                        }}
                        className="text-xs text-slate-500 hover:text-rose-600"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={documentText}
                  onChange={(e) => setDocumentText(e.target.value)}
                  placeholder="Paste an excerpt, internal memo, or spec sheet to verify against current web sources..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>
            </div>
          )}
        </form>

        {researchError && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{researchError}</span>
          </div>
        )}

        {savedWorkspaceNotice && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedWorkspaceNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSavedWorkspaceNotice(null)}
              className="text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Segmented Sub-Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
            {(
              [
                { id: 'report', label: 'Report & Findings' },
                {
                  id: 'compare',
                  label: `Compare Sources${activeReport ? ` (${activeReport.sourceComparisons.length})` : ''}`,
                },
                {
                  id: 'audit',
                  label: `Outdated & Conflicts${totalFlagsCount > 0 ? ` (${totalFlagsCount})` : ''}`,
                },
                { id: 'summarize', label: 'Summarize Web / Doc' },
                { id: 'saved', label: `Saved Reports (${reports.length})` },
              ] as { id: ResearchSubTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeReport && subTab !== 'summarize' && subTab !== 'saved' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  speakText(
                    activeReport.spokenBriefing || activeReport.executiveSummary,
                    settings.voiceProfile,
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5 text-sky-500" />
                Read Aloud
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleCopyMarkdown(
                    activeReport.id,
                    buildResearchReportMarkdown(activeReport),
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedId === activeReport.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Markdown
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDownloadMarkdown(
                    activeReport.title,
                    buildResearchReportMarkdown(activeReport),
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export .md
              </button>
              <button
                type="button"
                onClick={() => handleSaveReportToWorkspace(activeReport)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5 text-sky-500" />
                Save to Workspace
              </button>
            </div>
          )}
        </div>
      </section>

      {/* TAB 1: Report & Findings */}
      {subTab === 'report' && (
        <>
          {!activeReport ? (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Globe className="w-8 h-8 text-sky-500 mx-auto" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Ready for Live Multi-Source Research
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                Enter any question above to search the internet with Google Search grounding,
                compare sources, flag outdated or conflicting details, and generate an exportable
                report.
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              {/* Left 2 Columns: Full Report */}
              <div className="lg:col-span-2 space-y-6">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{formatReportFormatLabel(activeReport.reportFormat)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(activeReport.createdAt).toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeReport.sources.length} sources verified</span>
                    </div>
                    <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {activeReport.title}
                    </h3>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {activeReport.executiveSummary}
                    </p>
                  </div>

                  {/* Key Findings */}
                  {activeReport.keyFindings.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Key Verified Findings
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                        {activeReport.keyFindings.map((finding, idx) => (
                          <div key={idx} className="py-3 space-y-1">
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                                <span className="font-mono-tabular text-xs text-slate-400 mr-2">
                                  0{idx + 1}.
                                </span>
                                {finding.claim}
                              </p>
                              <span
                                className={`text-xs font-mono-tabular font-semibold whitespace-nowrap shrink-0 capitalize ${
                                  finding.confidence === 'high'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : finding.confidence === 'medium'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {finding.confidence} confidence
                              </span>
                            </div>
                            {finding.supportingSources.length > 0 && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 pl-6">
                                Supporting sources: {finding.supportingSources.join(' · ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Detailed Report Sections */}
                  {activeReport.reportSections.length > 0 && (
                    <div className="space-y-5">
                      {activeReport.reportSections.map((sec, idx) => (
                        <article key={idx} className="space-y-2">
                          <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            {idx + 1}. {sec.heading}
                          </h4>
                          {sec.body && (
                            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                              {sec.body}
                            </p>
                          )}
                          {sec.bullets.length > 0 && (
                            <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                              {sec.bullets.map((b, bi) => (
                                <li key={bi}>{b}</li>
                              ))}
                            </ul>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                {/* Follow-up Research Leads */}
                {activeReport.followUpQuestions.length > 0 && (
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Recommended Follow-Up Research
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {activeReport.followUpQuestions.map((fq, idx) => (
                        <button
                          key={idx}
                          type="button"
                          disabled={isInvestigating}
                          onClick={() => {
                            setQuery(fq);
                            void runInvestigation({ overrideQuery: fq });
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-left text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 transition-colors"
                        >
                          {fq}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {/* Right Column: Audit Highlights + Grounded Sources */}
              <aside className="space-y-6">
                {/* Outdated / Conflict Summary Box */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Outdated & Conflict Audit
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubTab('audit')}
                      className="text-xs text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      Inspect all ({activeReport.conflictsAndOutdated.length})
                    </button>
                  </div>
                  {activeReport.conflictsAndOutdated.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No major conflicts or stale figures were detected across the retrieved
                      sources.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {activeReport.conflictsAndOutdated.slice(0, 3).map((flag, i) => (
                        <div
                          key={i}
                          className="pb-3 last:pb-0 border-b last:border-b-0 border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {flag.topic}
                            </span>
                            <span
                              className={`font-mono-tabular capitalize shrink-0 ${
                                flag.severity === 'high'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : flag.severity === 'medium'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-sky-600 dark:text-sky-400'
                              }`}
                            >
                              {flag.kind}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {flag.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Grounded Sources List */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Cited Sources ({activeReport.sources.length})
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Live Grounding
                    </span>
                  </div>

                  {activeReport.searchQueriesUsed.length > 0 && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-slate-800">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Search queries:{' '}
                      </span>
                      {activeReport.searchQueriesUsed.join(' · ')}
                    </div>
                  )}

                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {activeReport.sources.map((src, i) => {
                      const safeLink = isSafeExternalUrl(src.url);
                      return (
                        <div key={src.id || i} className="py-3 first:pt-1 last:pb-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            {safeLink ? (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 leading-snug"
                              >
                                <span>{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                {src.title}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                            <span>{src.domain}</span>
                            <span aria-hidden="true">·</span>
                            <span>{src.publishedOrFreshness}</span>
                          </div>
                          {src.summary && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {src.summary}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </aside>
            </div>
          )}
        </>
      )}

      {/* TAB 2: Multi-Source Comparison Matrix */}
      {subTab === 'compare' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Multi-Source Comparison Matrix
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Side-by-side positions across retrieved web sources, submitted URLs, and attached
                documents.
              </p>
            </div>
            {activeReport && (
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                {activeReport.sourceComparisons.length} criteria compared
              </span>
            )}
          </div>

          {!activeReport || activeReport.sourceComparisons.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Scale className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Run a research query or Comparative Analysis above to populate the multi-source
                comparison matrix.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 w-48">Criterion</th>
                    <th className="py-2.5 px-4 w-32">Consensus</th>
                    <th className="py-2.5 px-4">Source Positions & Freshness</th>
                    <th className="py-2.5 pl-4 w-64">Synthesized Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {activeReport.sourceComparisons.map((row, idx) => (
                    <tr
                      key={idx}
                      className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-4 pr-4 font-semibold text-slate-900 dark:text-slate-100">
                        {row.criterion}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold capitalize ${
                            row.consensus === 'aligned'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : row.consensus === 'mixed'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {row.consensus}
                        </span>
                      </td>
                      <td className="py-4 px-4 space-y-2.5">
                        {row.positions.map((pos, pi) => (
                          <div key={pi} className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {pos.sourceTitle}
                              </span>
                              <span className="text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                                {pos.dateOrFreshness}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {pos.stance}
                            </p>
                          </div>
                        ))}
                      </td>
                      <td className="py-4 pl-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {row.verdict}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Outdated & Conflicting Information Audit */}
      {subTab === 'audit' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Outdated & Conflicting Information Audit
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Flags contradictions across sources, stale statistics or dates, and single-source
                claims that require confirmation.
              </p>
            </div>
            {activeReport && (
              <div className="flex items-center gap-3 text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                <span>
                  {activeReport.conflictsAndOutdated.filter((f) => f.kind === 'conflict').length}{' '}
                  conflicts
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeReport.conflictsAndOutdated.filter((f) => f.kind === 'outdated').length}{' '}
                  outdated
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeReport.conflictsAndOutdated.filter((f) => f.kind === 'unverified').length}{' '}
                  unverified
                </span>
              </div>
            )}
          </div>

          {!activeReport ? (
            <div className="py-10 text-center space-y-2">
              <ShieldAlert className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Run an investigation or choose the Fact-Check Audit format to inspect outdated or
                conflicting claims.
              </p>
            </div>
          ) : activeReport.conflictsAndOutdated.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <p className="text-sm text-slate-700 dark:text-slate-300">
                All retrieved sources aligned cleanly with no outdated claims detected.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {activeReport.conflictsAndOutdated.map((flag, i) => renderAuditFlag(flag, i))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: Summarize Websites & Documents */}
      {subTab === 'summarize' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Input Form */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Summarize Websites & Documents
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Provide one or more public website URLs (read live via URL Context) and/or upload or
                paste a document to summarize and check for outdated claims.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSummarize();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Public Website URLs (one per line, https://...)
                </label>
                <textarea
                  rows={3}
                  value={sumUrlsInput}
                  onChange={(e) => setSumUrlsInput(e.target.value)}
                  placeholder="https://en.wikipedia.org/wiki/WebGPU&#10;https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Document Text {sumDocName ? `(${sumDocName})` : '(Optional)'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={sumFileInputRef}
                      type="file"
                      accept=".txt,.md,.csv,.json,.html,.xml,.log"
                      onChange={(e) => handleReadFileUpload(e, 'summarize')}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => sumFileInputRef.current?.click()}
                      className="text-xs text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload .txt / .md / .csv / .json
                    </button>
                    {sumDocText && (
                      <button
                        type="button"
                        onClick={() => {
                          setSumDocName('');
                          setSumDocText('');
                        }}
                        className="text-xs text-slate-500 hover:text-rose-600"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={sumDocText}
                  onChange={(e) => setSumDocText(e.target.value)}
                  placeholder="Paste an article, specification, policy draft, or research paper excerpt here..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Focus Question (Optional)
                </label>
                <input
                  type="text"
                  value={sumFocusPrompt}
                  onChange={(e) => setSumFocusPrompt(e.target.value)}
                  placeholder="e.g., Extract pricing limits, release dates, and any outdated claims"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>

              {sumError && (
                <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{sumError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSummarizing}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isSummarizing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Summarizing & Checking Freshness...
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    Summarize Website / Document
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Summary Output */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            {!summaryResult ? (
              <div className="py-12 text-center space-y-2">
                <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Summary Output Appears Here
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Submit public URLs or a document on the left to extract an executive summary, key
                  takeaways, structured dates/facts, and freshness checks.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div className="space-y-1">
                    <h4 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {summaryResult.title}
                    </h4>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {new Date(summaryResult.createdAt).toLocaleString()} ·{' '}
                      {summaryResult.sources.length} source(s)
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        speakText(
                          summaryResult.spokenSummary || summaryResult.executiveSummary,
                          settings.voiceProfile,
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-sky-500" />
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyMarkdown(
                          summaryResult.id,
                          buildSummaryMarkdown(summaryResult),
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1"
                    >
                      {copiedId === summaryResult.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === summaryResult.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveSummaryToWorkspace(summaryResult)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 inline-flex items-center gap-1"
                    >
                      <Archive className="w-3.5 h-3.5 text-sky-500" />
                      Save
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {summaryResult.executiveSummary}
                </p>

                {summaryResult.keyTakeaways.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Key Takeaways
                    </h5>
                    <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                      {summaryResult.keyTakeaways.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {summaryResult.structuredFacts.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Extracted Facts & Dates
                    </h5>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                      {summaryResult.structuredFacts.map((fact, i) => (
                        <div
                          key={i}
                          className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {fact.label}:{' '}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">{fact.value}</span>
                          </div>
                          <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                            {fact.freshness}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {summaryResult.outdatedOrConflictingNotes.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Freshness & Conflict Flags
                    </h5>
                    <div className="space-y-2.5">
                      {summaryResult.outdatedOrConflictingNotes.map((flag, i) =>
                        renderAuditFlag(flag, i),
                      )}
                    </div>
                  </div>
                )}

                {summaryResult.sources.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Sources Analyzed
                    </h5>
                    <div className="space-y-1">
                      {summaryResult.sources.map((s, i) => (
                        <div
                          key={s.id || i}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          {isSafeExternalUrl(s.url) ? (
                            <a
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 truncate"
                            >
                              <span className="truncate">{s.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-slate-800 dark:text-slate-200 truncate">
                              {s.title}
                            </span>
                          )}
                          <span className="text-slate-500 dark:text-slate-400 font-mono-tabular shrink-0">
                            {s.publishedOrFreshness}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 5: Saved Reports Library */}
      {subTab === 'saved' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Saved Research Reports
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Persisted locally so you can reopen, export, or compare earlier research reports.
              </p>
            </div>
            <input
              type="text"
              value={savedSearch}
              onChange={(e) => setSavedSearch(e.target.value)}
              placeholder="Filter saved reports..."
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 w-full sm:w-64"
            />
          </div>

          {filteredReports.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Archive className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {reports.length === 0
                  ? 'No research reports saved yet. Run a live research query above to create your first report.'
                  : 'No saved reports match your filter.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {filteredReports.map((rep) => (
                <div
                  key={rep.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span>{formatReportFormatLabel(rep.reportFormat)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(rep.createdAt).toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rep.sources.length} sources</span>
                      <span aria-hidden="true">·</span>
                      <span>{rep.conflictsAndOutdated.length} audit flags</span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {rep.title}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {rep.executiveSummary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReportId(rep.id);
                        setSubTab('report');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 whitespace-nowrap"
                    >
                      Open Report
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadMarkdown(rep.title, buildResearchReportMarkdown(rep))
                      }
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500"
                      title="Export Markdown"
                      aria-label="Export Markdown"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateReports((prev) => prev.filter((item) => item.id !== rep.id));
                        if (activeReportId === rep.id) setActiveReportId(null);
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800"
                      title="Delete report"
                      aria-label="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
