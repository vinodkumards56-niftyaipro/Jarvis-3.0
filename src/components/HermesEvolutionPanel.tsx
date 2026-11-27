import React, { useState } from 'react';
import {
  Brain,
  FileCode2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Workflow,
} from 'lucide-react';
import type {
  JarvisSettings,
  LearnedSkill,
  MemoryFact,
} from '../types/jarvis';
import {
  DEFAULT_AGENT_MD,
  DEFAULT_SOUL_MD,
  DEFAULT_USER_MD,
} from '../lib/jarvisStore';

interface HermesEvolutionPanelProps {
  soulMd: string;
  userMd: string;
  agentMd: string;
  onUpdateDocs: (docs: { soulMd?: string; userMd?: string; agentMd?: string }) => void;
  facts: MemoryFact[];
  onAddFact: (fact: string, category: MemoryFact['category']) => void;
  onDeleteFact: (id: string) => void;
  skills: LearnedSkill[];
  onAddSkill: (skill: LearnedSkill) => void;
  onDeleteSkill: (id: string) => void;
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
}

export const HermesEvolutionPanel: React.FC<HermesEvolutionPanelProps> = ({
  soulMd,
  userMd,
  agentMd,
  onUpdateDocs,
  facts,
  onAddFact,
  onDeleteFact,
  skills,
  onAddSkill,
  onDeleteSkill,
  settings,
  onUpdateSettings,
}) => {
  const [activeDoc, setActiveDoc] = useState<'soul' | 'user' | 'agent'>('soul');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // New fact state
  const [factInput, setFactInput] = useState('');
  const [factCategory, setFactCategory] = useState<MemoryFact['category']>('personal');

  // Macro recorder / custom skill state
  const [macroGoal, setMacroGoal] = useState('');
  const [macroStepsText, setMacroStepsText] = useState(
    'open_app | Calendar | Review upcoming schedule\nclick_text | Today | Focus on today agenda',
  );

  const currentDocValue =
    activeDoc === 'soul' ? soulMd : activeDoc === 'user' ? userMd : agentMd;

  const handleDocChange = (val: string) => {
    if (activeDoc === 'soul') onUpdateDocs({ soulMd: val });
    else if (activeDoc === 'user') onUpdateDocs({ userMd: val });
    else onUpdateDocs({ agentMd: val });
  };

  const handleResetDoc = () => {
    if (activeDoc === 'soul') onUpdateDocs({ soulMd: DEFAULT_SOUL_MD });
    else if (activeDoc === 'user') onUpdateDocs({ userMd: DEFAULT_USER_MD });
    else onUpdateDocs({ agentMd: DEFAULT_AGENT_MD });
    setSavedNotice('Restored default constitution document.');
    setTimeout(() => setSavedNotice(null), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Hermes Self-Evolution & Memory
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Edit live SOUL.md, USER.md, and AGENT.md identity constitutions, long-term memory facts, and distilled automation skills
          </p>
        </div>
        {savedNotice && (
          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {savedNotice}
          </span>
        )}
      </div>

      {/* Top Row: Constitution Markdown Editor + Personality Calibration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(
                [
                  { id: 'soul', label: 'SOUL.md' },
                  { id: 'user', label: 'USER.md' },
                  { id: 'agent', label: 'AGENT.md' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveDoc(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono-tabular font-medium transition-colors ${
                    activeDoc === tab.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetDoc}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedNotice(`${activeDoc.toUpperCase()}.md synced to live system prompt.`);
                  setTimeout(() => setSavedNotice(null), 2500);
                }}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                Apply Changes
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <FileCode2 className="w-3.5 h-3.5" />
            <span>
              Changes immediately shape every Chat, HUD Briefing, and Autonomous Agent planning request.
            </span>
          </div>

          <textarea
            rows={13}
            value={currentDocValue}
            onChange={(e) => handleDocChange(e.target.value)}
            className="w-full p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono-tabular leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        {/* Personality Calibration */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-500" />
              Personality Calibration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tune JARVIS conversational tone and wit register
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Formality Register
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['formal', 'balanced', 'casual'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onUpdateSettings({ personalityFormality: level })}
                  className={`py-2 rounded-lg text-xs font-medium capitalize transition-colors ${
                    settings.personalityFormality === level
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              British Wit Level
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['subtle', 'dry', 'high'] as const).map((wit) => (
                <button
                  key={wit}
                  type="button"
                  onClick={() => onUpdateSettings({ personalityWit: wit })}
                  className={`py-2 rounded-lg text-xs font-medium capitalize transition-colors ${
                    settings.personalityWit === wit
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {wit}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-400">Auto-Distill Agent Skills</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ skillsEnabled: !settings.skillsEnabled })}
                className={`px-3 py-1 rounded-md text-xs font-medium ${
                  settings.skillsEnabled
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {settings.skillsEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When enabled, completed Agent Mode sequences are saved automatically for instant replay.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Row: Long-Term Operator Memory Facts + Macro / Skill Distillation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Long-Term Memory Facts */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Brain className="w-4 h-4 text-sky-500" />
              Long-Term Operator Memory ({facts.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Auto-captured from "Remember that..."
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!factInput.trim()) return;
              onAddFact(factInput.trim(), factCategory);
              setFactInput('');
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={factInput}
              onChange={(e) => setFactInput(e.target.value)}
              placeholder="Teach JARVIS a permanent fact or preference..."
              className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
            <select
              value={factCategory}
              onChange={(e) => setFactCategory(e.target.value as MemoryFact['category'])}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="personal">Personal</option>
              <option value="preference">Preference</option>
              <option value="work">Work</option>
              <option value="habit">Habit</option>
            </select>
            <button
              type="submit"
              className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Fact
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {facts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No long-term facts stored yet. Add one above or say "Remember that..." in HUD or Chat.
              </p>
            ) : (
              facts.map((f) => (
                <div key={f.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm text-slate-900 dark:text-slate-100">{f.fact}</div>
                    <div className="text-[11px] text-slate-400 capitalize">
                      {f.category} · {new Date(f.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteFact(f.id)}
                    aria-label="Delete fact"
                    className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recorded Macros & Learned Skills */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Workflow className="w-4 h-4 text-sky-500" />
              Macro Recorder & Learned Skills ({skills.length})
            </h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!macroGoal.trim()) return;
              const parsedSteps = macroStepsText
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                  const [action = 'wait', target = '', reasoning = 'Recorded macro step'] = line
                    .split('|')
                    .map((p) => p.trim());
                  return { action, target, reasoning };
                });
              if (parsedSteps.length === 0) return;
              onAddSkill({
                id: `skill-${Date.now()}`,
                goal: macroGoal.trim(),
                createdAt: new Date().toISOString(),
                steps: parsedSteps,
              });
              setMacroGoal('');
            }}
            className="space-y-2"
          >
            <input
              type="text"
              value={macroGoal}
              onChange={(e) => setMacroGoal(e.target.value)}
              placeholder="Macro name (e.g. Evening Wrap-Up Routine)"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
            <textarea
              rows={3}
              value={macroStepsText}
              onChange={(e) => setMacroStepsText(e.target.value)}
              placeholder="One step per line: action | target | reasoning"
              className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono-tabular text-slate-800 dark:text-slate-200"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Record Macro Skill
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
            {skills.map((s) => (
              <div key={s.id} className="py-2.5 flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {s.goal}
                  </div>
                  <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                    {s.steps.length} steps · {s.steps.map((st) => st.action).join(' -> ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSkill(s.id)}
                  aria-label="Delete skill"
                  className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
