export interface JarvisWorkspaceBackup {
  format: 'jarvis-workspace-backup';
  version: 1;
  exportedAt: string;
  entries: Record<string, unknown>;
}

export function exportJarvisBackup(): JarvisWorkspaceBackup {
  const entries: Record<string, unknown> = {};
  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith('jarvis_')) continue;
      const raw = window.localStorage.getItem(key);
      if (raw === null) continue;
      try {
        entries[key] = JSON.parse(raw);
      } catch {
        entries[key] = raw;
      }
    }
  }
  return {
    format: 'jarvis-workspace-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };
}

export function downloadJarvisBackupJson(): { keyCount: number; filename: string } {
  const backup = exportJarvisBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `jarvis-backup-${dateStamp}.json`;
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { keyCount: Object.keys(backup.entries).length, filename };
}

export function importJarvisBackupJson(jsonText: string): {
  restoredCount: number;
  exportedAt: string;
} {
  const parsed = JSON.parse(jsonText) as Partial<JarvisWorkspaceBackup>;
  if (
    !parsed ||
    parsed.format !== 'jarvis-workspace-backup' ||
    typeof parsed.entries !== 'object' ||
    parsed.entries === null
  ) {
    throw new Error('Invalid backup file. Please select a Jarvis JSON backup exported from Settings.');
  }

  let restoredCount = 0;
  for (const [key, value] of Object.entries(parsed.entries)) {
    if (!key.startsWith('jarvis_')) continue;
    try {
      window.localStorage.setItem(
        key,
        typeof value === 'string' ? value : JSON.stringify(value),
      );
      restoredCount += 1;
    } catch {
      // Ignore quota errors on individual keys
    }
  }

  return {
    restoredCount,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
  };
}
