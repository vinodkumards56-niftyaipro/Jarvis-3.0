import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Installed
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`jarvis-btn-chromatic inline-flex items-center gap-1.5 rounded-xl text-white font-semibold whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  if (compact && !isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/80 dark:border-indigo-800/80 bg-white/90 dark:bg-slate-900/90 px-3 py-1 text-[11px] font-semibold text-indigo-600 dark:text-sky-300 hover:border-indigo-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3 h-3" />
          Install App
        </button>
        {showGuideModal && (
          <InstallGuideModal
            isIOS={false}
            isInIframe={isInIframe}
            onClose={() => setShowGuideModal(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:text-sky-300 hover:border-indigo-400 whitespace-nowrap shrink-0 transition-colors"
      >
        {isIOS ? (
          <Smartphone className="w-3.5 h-3.5 text-indigo-500" />
        ) : (
          <Download className="w-3.5 h-3.5 text-indigo-500" />
        )}
        {isIOS ? 'Install on iPhone / iPad' : 'Install on Mobile / Desktop'}
      </button>

      {showGuideModal && (
        <InstallGuideModal
          isIOS={isIOS}
          isInIframe={isInIframe}
          onClose={() => setShowGuideModal(false)}
        />
      )}
    </>
  );
};

const InstallGuideModal: React.FC<{
  isIOS: boolean;
  isInIframe: boolean;
  onClose: () => void;
}> = ({ isIOS, isInIframe, onClose }) => {
  const [copied, setCopied] = useState(false);
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white">
            {isIOS ? 'Install Jarvis on iPhone / iPad' : 'Install Jarvis on Mobile & Desktop'}
          </h3>
          <button
            type="button"
            aria-label="Close install guide"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInIframe ? (
          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              You are viewing Jarvis inside an embedded preview window, where browsers disable the native app install prompt.
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">
                To install on your mobile phone:
              </div>
              <ol className="space-y-1.5 list-decimal list-inside">
                <li>
                  Click <strong className="text-slate-900 dark:text-white">Share</strong> or{' '}
                  <strong className="text-slate-900 dark:text-white">Publish</strong> in the top-right AI Studio bar to get your public app link.
                </li>
                <li>
                  Open that link directly on your phone in{' '}
                  <strong className="text-slate-900 dark:text-white">Chrome (Android)</strong> or{' '}
                  <strong className="text-slate-900 dark:text-white">Safari (iPhone)</strong>.
                </li>
                <li>
                  Tap <strong className="text-slate-900 dark:text-white">Install App</strong> in Jarvis (or Chrome menu ⋮ → <strong>Install app</strong> / Safari <strong>Share → Add to Home Screen</strong>).
                </li>
              </ol>
            </div>
            {appUrl && (
              <div className="flex items-center gap-2">
                <a
                  href={appUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="jarvis-btn-chromatic flex-1 rounded-xl py-2.5 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Full Tab
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        ) : isIOS ? (
          <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              1. Open Jarvis directly in <strong className="text-slate-900 dark:text-white">Safari</strong> on your iPhone or iPad.
            </li>
            <li>
              2. Tap the <strong className="text-slate-900 dark:text-white">Share</strong> button in Safari&apos;s bottom toolbar.
            </li>
            <li>
              3. Scroll down and tap{' '}
              <strong className="text-slate-900 dark:text-white">Add to Home Screen</strong>, then tap <strong className="text-slate-900 dark:text-white">Add</strong>.
            </li>
          </ol>
        ) : (
          <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              1. <strong className="text-slate-900 dark:text-white">Android (Chrome):</strong> Tap the menu (<strong className="text-slate-900 dark:text-white">⋮</strong>) in the top-right corner and tap{' '}
              <strong className="text-slate-900 dark:text-white">Install app</strong> or{' '}
              <strong className="text-slate-900 dark:text-white">Add to Home screen</strong>.
            </li>
            <li>
              2. <strong className="text-slate-900 dark:text-white">Desktop (Chrome / Edge):</strong> Click the install icon in the address bar, or open the menu (⋮) →{' '}
              <strong className="text-slate-900 dark:text-white">Install Jarvis</strong>.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          Got It
        </button>
      </div>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached data &amp; local Gemma brain active</span>
    </div>
  );
};
