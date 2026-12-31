import type { AppState } from '../types/accounting';
import { isTaxPartyName, todayISO } from './accounting';

export type AutoBackupReason =
  | 'exit'
  | 'sleep'
  | 'idle'
  | 'online'
  | 'manual'
  | 'pre_repair'
  | 'pre_migration';

export interface AutoBackupEntry {
  id: string;
  createdAtISO: string;
  reason: AutoBackupReason;
  label: string;
  partiesCount: number;
  invoicesCount: number;
  vouchersCount: number;
  sessionsCount: number;
  fingerprint: string;
  payloadJson: string;
}

const VAULT_DB_NAME = 'haraj_auto_backup_vault';
const VAULT_DB_VERSION = 1;
const SNAPSHOTS_STORE = 'snapshots';
const HANDLES_STORE = 'dir_handles';
const DIR_HANDLE_KEY = 'auto_backup_dir';
const MIRROR_KEY = 'haraj_last_auto_backup_v1';
const LAST_FP_KEY = 'haraj_last_auto_backup_fp';
const MAX_SNAPSHOTS = 30;

const REASON_LABELS: Record<AutoBackupReason, string> = {
  exit: 'عند الخروج من التطبيق',
  sleep: 'عند السكون / تصغير التطبيق',
  idle: 'بعد فترة خمول',
  online: 'حفظ تلقائي دوري',
  manual: 'نسخة يدوية / سحابية',
  pre_repair: 'نسخة أمان قبل التدقيق والإصلاح',
  pre_migration: 'نسخة أمان قبل ترحيل الحسابات',
};

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function buildCleanBackupJson(state: AppState): string {
  const cleanSettings = {
    ...state.settings,
    googleBackup: state.settings.googleBackup
      ? {
          email: state.settings.googleBackup.email,
          lastSync: state.settings.googleBackup.lastSync,
        }
      : undefined,
  };
  return JSON.stringify({ ...state, settings: cleanSettings }, null, 2);
}

export function computeStateFingerprint(state: AppState): string {
  const userParties = state.parties.filter((p) => !isTaxPartyName(p.name)).length;
  const invSum = state.invoices.reduce((s, i) => s + (i.total || 0) + (i.paid || 0), 0);
  const sessSum = state.supplierSessions.reduce((s, x) => s + (x.netSupp || 0) + (x.paid || 0), 0);
  const vSum = state.vouchers.reduce((s, v) => s + (v.amount || 0) + (v.discountAmount || 0), 0);
  const jSum = (state.journalEntries || []).reduce((s, j) => s + (j.amount || 0), 0);
  const ctSum = (state.cashTransfers || []).reduce((s, t) => s + (t.fromAmount || 0) + (t.toAmount || 0), 0);
  const cashCount = state.cashAccounts?.length || 0;
  return [
    userParties,
    state.invoices.length,
    state.supplierSessions.length,
    state.vouchers.length,
    state.journalEntries?.length || 0,
    state.cashTransfers?.length || 0,
    cashCount,
    Math.round(invSum),
    Math.round(sessSum),
    Math.round(vSum),
    Math.round(jSum),
    Math.round(ctSum),
    state.settings.companyName || '',
  ].join('|');
}

export function hasSubstantialData(state: AppState): boolean {
  const userParties = state.parties.filter((p) => !isTaxPartyName(p.name));
  return (
    userParties.length > 0 ||
    state.invoices.length > 0 ||
    state.supplierSessions.length > 0 ||
    state.vouchers.length > 0 ||
    (state.journalEntries?.length || 0) > 0 ||
    (state.cashTransfers?.length || 0) > 0
  );
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB timeout'));
      }
    }, 1000);
    try {
      const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
          db.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(HANDLES_STORE)) {
          db.createObjectStore(HANDLES_STORE);
        }
      };
      req.onsuccess = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(req.result);
        }
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(req.error || new Error('IndexedDB error'));
        }
      };
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    }
  });
}

async function writeToSavedDirectoryIfGranted(payloadJson: string): Promise<void> {
  if (!isDirectoryPickerSupported()) return;
  try {
    const db = await openVaultDb();
    const handle = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(HANDLES_STORE, 'readonly');
      const req = tx.objectStore(HANDLES_STORE).get(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    db.close();
    if (!handle) return;

    const dirHandle = handle as {
      queryPermission?: (opts: { mode: string }) => Promise<string>;
      getFileHandle: (
        name: string,
        opts: { create: boolean }
      ) => Promise<{
        createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
      }>;
    };

    if (typeof dirHandle.queryPermission === 'function') {
      const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') return;
    }

    const fileHandle = await dirHandle.getFileHandle('haraj_auto_backup_latest.json', {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(payloadJson);
    await writable.close();
  } catch {
    // Ignore permission or FS write errors silently during sleep/exit
  }
}

export async function pickAutoBackupDirectory(): Promise<string | null> {
  if (!isDirectoryPickerSupported()) return null;
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: string }) => Promise<{ name?: string }>;
    }
  ).showDirectoryPicker;
  const handle = await picker({ mode: 'readwrite' });
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLES_STORE, 'readwrite');
      tx.objectStore(HANDLES_STORE).put(handle, DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore DB store error
  }
  return handle.name || 'مجلد النسخ الاحتياطي';
}

export async function getLinkedBackupDirectoryName(): Promise<string | null> {
  if (!isDirectoryPickerSupported()) return null;
  try {
    const db = await openVaultDb();
    const handle = await new Promise<{ name?: string } | null>((resolve) => {
      const tx = db.transaction(HANDLES_STORE, 'readonly');
      const req = tx.objectStore(HANDLES_STORE).get(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as { name?: string }) || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return handle?.name || null;
  } catch {
    return null;
  }
}

export async function saveAutoBackupSnapshot(
  state: AppState,
  reason: AutoBackupReason,
  options?: { force?: boolean }
): Promise<AutoBackupEntry | null> {
  if (state.settings.autoBackupEnabled === false && !options?.force) return null;
  if (!hasSubstantialData(state) && !options?.force) return null;

  const fp = computeStateFingerprint(state);
  try {
    const prevFp = localStorage.getItem(LAST_FP_KEY);
    if (!options?.force && prevFp === fp) {
      return null;
    }
  } catch {
    // Ignore localStorage error
  }

  const nowIso = new Date().toISOString();
  const payloadJson = buildCleanBackupJson(state);
  const entry: AutoBackupEntry = {
    id: `ab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAtISO: nowIso,
    reason,
    label: REASON_LABELS[reason],
    partiesCount: state.parties.filter((p) => !isTaxPartyName(p.name)).length,
    invoicesCount: state.invoices.length,
    vouchersCount: state.vouchers.length,
    sessionsCount: state.supplierSessions.length,
    fingerprint: fp,
    payloadJson,
  };

  // Synchronous localStorage mirror first (survives immediate tab close/exit)
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(entry));
    localStorage.setItem(LAST_FP_KEY, fp);
  } catch {
    // Ignore quota limits
  }

  // Android native backup bridge if configured
  const email = state.settings.googleBackup?.email?.trim();
  if (email && typeof window !== 'undefined' && window.AndroidGoogleBackup?.uploadBackup) {
    try {
      window.AndroidGoogleBackup.uploadBackup(
        email,
        `haraj_auto_${todayISO()}.json`,
        payloadJson
      );
    } catch {
      // Ignore bridge errors
    }
  }

  // Optional Chrome File System directory write
  void writeToSavedDirectoryIfGranted(payloadJson);

  // Rolling IndexedDB backup vault
  try {
    const db = await openVaultDb();
    const existing = await new Promise<AutoBackupEntry[]>((resolve) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as AutoBackupEntry[]) || []);
      req.onerror = () => resolve([]);
    });

    const sorted = [...existing, entry].sort((a, b) =>
      b.createdAtISO.localeCompare(a.createdAtISO)
    );
    const keepIds = new Set(sorted.slice(0, MAX_SNAPSHOTS).map((x) => x.id));

    await new Promise<void>((resolve) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
      const store = tx.objectStore(SNAPSHOTS_STORE);
      store.put(entry);
      for (const old of sorted.slice(MAX_SNAPSHOTS)) {
        if (!keepIds.has(old.id)) {
          store.delete(old.id);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore IDB errors
  }

  return entry;
}

export async function listAutoBackups(): Promise<AutoBackupEntry[]> {
  const results: AutoBackupEntry[] = [];
  try {
    const db = await openVaultDb();
    const rows = await new Promise<AutoBackupEntry[]>((resolve) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as AutoBackupEntry[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    results.push(...rows);
  } catch {
    // Fall back to localStorage mirror
  }

  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AutoBackupEntry;
      if (parsed && parsed.id && !results.some((r) => r.id === parsed.id)) {
        results.push(parsed);
      }
    }
  } catch {
    // Ignore
  }

  return results.sort((a, b) => b.createdAtISO.localeCompare(a.createdAtISO));
}

export async function deleteAutoBackup(id: string): Promise<void> {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AutoBackupEntry;
      if (parsed?.id === id) {
        localStorage.removeItem(MIRROR_KEY);
      }
    }
  } catch {
    // Ignore
  }
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
      tx.objectStore(SNAPSHOTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}
