import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  Mic,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { JarvisSettings, VoiceLockSensitivity } from '../types/jarvis';
import {
  ENROLLMENT_PHRASES,
  SENSITIVITY_THRESHOLDS,
  buildVoiceprintProfile,
  recordVoiceSample,
  verifySampleAgainstProfile,
  type CapturedVoiceSample,
  type VoiceVerificationResult,
} from '../lib/voiceBiometrics';

interface VoiceLockModalProps {
  open: boolean;
  settings: JarvisSettings;
  onUpdateSettings: (patch: Partial<JarvisSettings>) => void;
  onClose: () => void;
}

export const VoiceLockModal: React.FC<VoiceLockModalProps> = ({
  open,
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const [ownerName, setOwnerName] = useState(settings.voiceprint?.ownerName ?? 'Primary Operator');
  const [samples, setSamples] = useState<(CapturedVoiceSample | null)[]>([null, null, null]);
  const [recordingIndex, setRecordingIndex] = useState<number | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [recordPct, setRecordPct] = useState(0);
  const [voicedCount, setVoicedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Live Verification Test state
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<VoiceVerificationResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setRecordingIndex(null);
      setTesting(false);
      setAudioLevel(0);
      setRecordPct(0);
      setError(null);
    } else {
      setOwnerName(settings.voiceprint?.ownerName ?? 'Primary Operator');
      setTestResult(null);
      setError(null);
    }
  }, [open, settings.voiceprint?.ownerName]);

  if (!open) return null;

  const isEnrolled = Boolean(settings.voiceprint);
  const recordedCount = samples.filter(Boolean).length;

  const handleRecordSample = async (idx: number) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRecordingIndex(idx);
    setError(null);
    setTestResult(null);
    setAudioLevel(0);
    setRecordPct(0);
    setVoicedCount(0);

    try {
      const sample = await recordVoiceSample({
        durationMs: 3200,
        minVoicedFrames: 10,
        signal: controller.signal,
        onProgress: ({ level, progressPct, voicedFrames }) => {
          setAudioLevel(level);
          setRecordPct(progressPct);
          setVoicedCount(voicedFrames);
        },
      });
      setSamples((prev) => {
        const next = [...prev];
        next[idx] = sample;
        return next;
      });
    } catch (err) {
      if ((err as Error).message !== 'Recording cancelled.') {
        setError(err instanceof Error ? err.message : 'Unable to capture microphone sample.');
      }
    } finally {
      setRecordingIndex(null);
      setAudioLevel(0);
      setRecordPct(0);
    }
  };

  const handleSaveVoiceprint = () => {
    const validSamples = samples.filter((s): s is CapturedVoiceSample => s !== null);
    if (validSamples.length < ENROLLMENT_PHRASES.length) {
      setError('Please record all 3 enrollment phrases so Jarvis can accurately lock onto your voice.');
      return;
    }
    try {
      const profile = buildVoiceprintProfile(ownerName, validSamples);
      onUpdateSettings({
        voiceprint: profile,
        voiceLockEnabled: true,
      });
      setSamples([null, null, null]);
      setError(null);
      setTestResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save voiceprint.');
    }
  };

  const handleLiveTest = async () => {
    if (!settings.voiceprint) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setTesting(true);
    setTestResult(null);
    setError(null);
    setAudioLevel(0);
    setRecordPct(0);

    try {
      const sample = await recordVoiceSample({
        durationMs: 2600,
        minVoicedFrames: 8,
        signal: controller.signal,
        onProgress: ({ level, progressPct }) => {
          setAudioLevel(level);
          setRecordPct(progressPct);
        },
      });
      const result = verifySampleAgainstProfile(
        sample,
        settings.voiceprint,
        settings.voiceLockSensitivity,
      );
      setTestResult(result);
    } catch (err) {
      if ((err as Error).message !== 'Recording cancelled.') {
        setError(err instanceof Error ? err.message : 'Voice test failed.');
      }
    } finally {
      setTesting(false);
      setAudioLevel(0);
      setRecordPct(0);
    }
  };

  const handleDeleteVoiceprint = () => {
    onUpdateSettings({
      voiceprint: null,
      voiceLockEnabled: false,
    });
    setSamples([null, null, null]);
    setTestResult(null);
    setError(null);
  };

  const sensitivities: { id: VoiceLockSensitivity; label: string; desc: string }[] = [
    {
      id: 'relaxed',
      label: 'Relaxed (70%)',
      desc: 'Better in noisy environments',
    },
    {
      id: 'balanced',
      label: 'Balanced (78%)',
      desc: 'Recommended everyday lock',
    },
    {
      id: 'strict',
      label: 'Strict (85%)',
      desc: 'Highest speaker isolation',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Voice Recognition Setup"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-sky-500 shrink-0" />
              Owner Voice Recognition (Voice Lock)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              100% on-device voiceprint — Jarvis verifies your voice before executing spoken commands
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice lock modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Active Voiceprint Status & Controls (when enrolled) */}
          {isEnrolled && settings.voiceprint && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    Voiceprint Enrolled: {settings.voiceprint.ownerName}
                  </div>
                  <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                    {settings.voiceprint.sampleCount} samples · Baseline pitch{' '}
                    {settings.voiceprint.meanPitchHz > 0
                      ? `${settings.voiceprint.meanPitchHz} Hz`
                      : 'Adaptive'}{' '}
                    · Stored locally on device
                  </div>
                </div>

                {/* Owner-Only Lock Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.voiceLockEnabled}
                  onClick={() =>
                    onUpdateSettings({ voiceLockEnabled: !settings.voiceLockEnabled })
                  }
                  className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  <span>{settings.voiceLockEnabled ? 'Voice Lock Active' : 'Voice Lock Paused'}</span>
                  <span
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 inline-flex ${
                      settings.voiceLockEnabled ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        settings.voiceLockEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              </div>

              {/* Sensitivity Selector */}
              <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Verification Strictness
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {sensitivities.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ voiceLockSensitivity: opt.id })}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        settings.voiceLockSensitivity === opt.id
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-sky-400'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          settings.voiceLockSensitivity === opt.id
                            ? 'text-sky-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Test & Delete Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={testing || recordingIndex !== null}
                  onClick={() => void handleLiveTest()}
                  className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" />
                  )}
                  {testing ? `Listening... ${recordPct}%` : 'Test My Voice (2.5s)'}
                </button>

                <button
                  type="button"
                  disabled={testing || recordingIndex !== null}
                  onClick={handleDeleteVoiceprint}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Voiceprint
                </button>
              </div>

              {testing && (
                <div className="space-y-1">
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Speak naturally now (e.g., "Hey Jarvis, verify my voice")...
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-500 transition-all duration-75"
                      style={{ width: `${Math.max(6, Math.round(audioLevel * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              {testResult && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                    testResult.verified
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                      : 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {testResult.verified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {testResult.verified ? 'Owner Voice Confirmed' : 'Access Denied — Voice Not Recognized'}
                    </div>
                    <div className="font-mono-tabular">
                      Match score: {Math.round(testResult.score * 100)}% (threshold{' '}
                      {Math.round(testResult.threshold * 100)}%)
                      {testResult.detectedPitchHz ? ` · Pitch: ${testResult.detectedPitchHz} Hz` : ''}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Enrollment / Re-enrollment Wizard */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isEnrolled ? 'Re-Enroll Voiceprint (3 Phrases)' : 'Enroll Your Voice (3 Short Phrases)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Record each phrase in your normal speaking voice so Jarvis learns your unique vocal signature.
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {recordedCount}/{ENROLLMENT_PHRASES.length} recorded
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Owner Label
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g. Vinod / Primary Operator"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2.5">
              {ENROLLMENT_PHRASES.map((phrase, idx) => {
                const captured = samples[idx];
                const isRec = recordingIndex === idx;
                return (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Phrase {idx + 1} of {ENROLLMENT_PHRASES.length}
                          {captured
                            ? ` · Captured (${captured.voicedFrames} frames${captured.meanPitchHz > 60 ? `, ${Math.round(captured.meanPitchHz)} Hz` : ''})`
                            : ''}
                        </div>
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          "{phrase}"
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={testing || (recordingIndex !== null && !isRec)}
                        onClick={() => void handleRecordSample(idx)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 ${
                          isRec
                            ? 'bg-rose-600 text-white'
                            : captured
                              ? 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                              : 'bg-sky-600 hover:bg-sky-700 text-white'
                        }`}
                      >
                        {isRec ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Recording {recordPct}%
                          </>
                        ) : captured ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            Re-record
                          </>
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5" />
                            Record
                          </>
                        )}
                      </button>
                    </div>

                    {isRec && (
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-sky-500 transition-all duration-75"
                            style={{ width: `${Math.max(5, Math.round(audioLevel * 100))}%` }}
                          />
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          Read the phrase aloud clearly · {voicedCount} speech frames captured
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Voiceprint stays strictly on this device (threshold {Math.round(SENSITIVITY_THRESHOLDS[settings.voiceLockSensitivity] * 100)}%).
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Close
            </button>
            <button
              type="button"
              disabled={recordedCount < ENROLLMENT_PHRASES.length || recordingIndex !== null}
              onClick={handleSaveVoiceprint}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {isEnrolled ? 'Update Voiceprint & Lock' : 'Save Voiceprint & Enable Lock'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
