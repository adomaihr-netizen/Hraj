import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type {
  AppSettings,
  AppState,
  CashAccount,
  CashTransfer,
  CustomerInvoice,
  JournalEntry,
  Party,
  SupplierSession,
  TrashBin,
  Voucher,
} from '../types/accounting';
import { computeStateFingerprint } from './autoBackup';
import { getEmptyTrash, isTaxPartyName } from './accounting';
import { normalizeOrMigrateState } from './storage';
import {
  getFirebaseInstances,
  handleFirestoreError,
  isFirebaseEnvironmentSupported,
  OperationType,
} from './firebase';

export const LIVE_VAULT_ID = 'vault_live_primary';
const SHARD_CHUNK_SIZE = 80;

export type ShardType =
  | 'parties'
  | 'invoices'
  | 'supplierSessions'
  | 'vouchers'
  | 'journalEntries'
  | 'cashTransfers'
  | 'cashAccounts'
  | 'archive'
  | 'trash';

export interface CloudVaultSummary {
  id: string;
  title: string;
  vaultKind: 'live' | 'snapshot';
  deviceLabel: string;
  fingerprint: string;
  companyName: string;
  shardCount: number;
  updatedAtMs: number;
  createdAtMs: number;
  stats: {
    partiesCount?: number;
    invoicesCount?: number;
    sessionsCount?: number;
    vouchersCount?: number;
    journalsCount?: number;
    transfersCount?: number;
    cashAccountsCount?: number;
    trashCount?: number;
  };
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'متصفح الويب';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'أندرويد';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'آيفون / آيباد';
  if (/Windows/i.test(ua)) return 'ويندوز';
  if (/Mac/i.test(ua)) return 'ماك';
  return 'متصفح الويب';
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

/**
 * Recursively strips undefined values from objects/arrays because Firestore
 * rejects `undefined` inside native Maps and Lists.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function buildCompactSettingsForCloud(settings: AppSettings): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    companyName: (settings.companyName || 'محاسب حراج القات').slice(0, 120),
    appFontFamily: settings.appFontFamily || 'cairo',
    appFontScale: settings.appFontScale || 'normal',
    printFontFamily: settings.printFontFamily || 'cairo',
    printFontSize: Number(settings.printFontSize) || 12,
    autoBackupEnabled: Boolean(settings.autoBackupEnabled),
    defaultSupplierHarajPct:
      typeof settings.defaultSupplierHarajPct === 'number' ? settings.defaultSupplierHarajPct : 4,
    defaultCustomerHarajPct:
      typeof settings.defaultCustomerHarajPct === 'number' ? settings.defaultCustomerHarajPct : 3,
    harajRoundingStep: settings.harajRoundingStep || 100,
    allowCustomInvoiceRates: Boolean(settings.allowCustomInvoiceRates),
    cloudAutoSyncEnabled: Boolean(settings.cloudAutoSyncEnabled),
  };

  if (settings.exchangeRates && typeof settings.exchangeRates === 'object') {
    clean.exchangeRates = stripUndefinedDeep(settings.exchangeRates);
  }
  if (settings.lastCloudSyncAt) {
    clean.lastCloudSyncAt = settings.lastCloudSyncAt;
  }
  if (settings.lastCloudFingerprint) {
    clean.lastCloudFingerprint = settings.lastCloudFingerprint;
  }

  return stripUndefinedDeep(clean);
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  if (arr.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export async function ensureCloudUserAccount(user: User, customDevice?: string): Promise<void> {
  if (!isFirebaseEnvironmentSupported()) return;
  const { db } = getFirebaseInstances();
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const deviceLabel = (customDevice || getDeviceLabel()).slice(0, 120);
  const email = (user.email || `${user.uid}@user.local`).slice(0, 200);
  const displayName = (user.displayName || email.split('@')[0] || 'المستخدم').slice(0, 120);

  let userExists = false;
  try {
    const snap = await getDoc(userRef);
    userExists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  try {
    if (userExists) {
      await updateDoc(userRef, {
        email,
        displayName,
        lastDevice: deviceLabel,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        ownerId: user.uid,
        email,
        displayName,
        lastDevice: deviceLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, userExists ? OperationType.UPDATE : OperationType.CREATE, userPath);
  }
}

interface ShardWriteSpec {
  shardId: string;
  shardType: ShardType;
  shardIndex: number;
  items: Array<Record<string, unknown>>;
}

function buildShardsFromState(state: AppState): ShardWriteSpec[] {
  const specs: ShardWriteSpec[] = [];

  const pushTyped = (shardType: ShardType, list: unknown[]) => {
    const cleanItems = list
      .filter((item) => item && typeof item === 'object')
      .map((item) => stripUndefinedDeep(item as Record<string, unknown>));
    const chunks = chunkArray(cleanItems, SHARD_CHUNK_SIZE);
    chunks.forEach((chunk, idx) => {
      specs.push({
        shardId: `${shardType}_${idx}`,
        shardType,
        shardIndex: idx,
        items: chunk,
      });
    });
  };

  pushTyped('parties', state.parties || []);
  pushTyped('invoices', state.invoices || []);
  pushTyped('supplierSessions', state.supplierSessions || []);
  pushTyped('vouchers', state.vouchers || []);
  pushTyped('journalEntries', state.journalEntries || []);
  pushTyped('cashTransfers', state.cashTransfers || []);
  pushTyped('cashAccounts', state.cashAccounts || []);

  if (state.settings.logoDataUrl && state.settings.logoDataUrl.length <= 450_000) {
    specs.push({
      shardId: 'archive_0',
      shardType: 'archive',
      shardIndex: 0,
      items: [
        {
          id: 'company_logo',
          kind: 'logoDataUrl',
          dataUrl: state.settings.logoDataUrl,
        },
      ],
    });
  }

  const trash = state.trash || getEmptyTrash();
  const trashHasData =
    (trash.parties?.length || 0) > 0 ||
    (trash.invoices?.length || 0) > 0 ||
    (trash.supplierSessions?.length || 0) > 0 ||
    (trash.vouchers?.length || 0) > 0 ||
    (trash.journalEntries?.length || 0) > 0 ||
    (trash.cashTransfers?.length || 0) > 0;

  if (trashHasData) {
    const trashBuckets: Array<{ bucket: string; entries: unknown[] }> = [
      { bucket: 'parties', entries: trash.parties || [] },
      { bucket: 'invoices', entries: trash.invoices || [] },
      { bucket: 'supplierSessions', entries: trash.supplierSessions || [] },
      { bucket: 'vouchers', entries: trash.vouchers || [] },
      { bucket: 'journalEntries', entries: trash.journalEntries || [] },
      { bucket: 'cashTransfers', entries: trash.cashTransfers || [] },
    ];
    let trashIdx = 0;
    for (const b of trashBuckets) {
      const chunks = chunkArray(
        b.entries.map((entry) =>
          stripUndefinedDeep({
            bucket: b.bucket,
            payload: entry,
          })
        ),
        SHARD_CHUNK_SIZE
      );
      for (const chunk of chunks) {
        specs.push({
          shardId: `trash_${trashIdx}`,
          shardType: 'trash',
          shardIndex: trashIdx,
          items: chunk,
        });
        trashIdx++;
      }
    }
  }

  return specs;
}

export async function uploadCloudVault(
  state: AppState,
  user: User,
  options: {
    vaultId?: string;
    vaultKind: 'live' | 'snapshot';
    title: string;
    deviceLabel?: string;
  }
): Promise<{ vaultId: string; fingerprint: string; syncedAtISO: string }> {
  if (!isFirebaseEnvironmentSupported()) {
    throw new Error('المزامنة السحابية غير متاحة في وضع الملف المحلي');
  }
  if (!user.emailVerified) {
    throw new Error('حساب Google غير موثق البريد الإلكتروني');
  }

  const { db } = getFirebaseInstances();
  const vaultId = options.vaultId || `snap_${Date.now().toString(36)}`;
  const deviceLabel = (options.deviceLabel || getDeviceLabel()).slice(0, 120);
  const fingerprint = computeStateFingerprint(state).slice(0, 160);
  const syncedAtISO = new Date().toISOString();

  await ensureCloudUserAccount(user, deviceLabel);

  const shards = buildShardsFromState(state);
  const vaultPath = `users/${user.uid}/vaults/${vaultId}`;
  const vaultRef = doc(db, 'users', user.uid, 'vaults', vaultId);

  const trashCount =
    (state.trash?.parties?.length || 0) +
    (state.trash?.invoices?.length || 0) +
    (state.trash?.supplierSessions?.length || 0) +
    (state.trash?.vouchers?.length || 0) +
    (state.trash?.journalEntries?.length || 0) +
    (state.trash?.cashTransfers?.length || 0);

  const stats = {
    partiesCount: state.parties.filter((p) => !isTaxPartyName(p.name)).length,
    invoicesCount: state.invoices.length,
    sessionsCount: state.supplierSessions.length,
    vouchersCount: state.vouchers.length,
    journalsCount: state.journalEntries?.length || 0,
    transfersCount: state.cashTransfers?.length || 0,
    cashAccountsCount: state.cashAccounts?.length || 0,
    trashCount,
  };

  let vaultExists = false;
  try {
    const existingSnap = await getDoc(vaultRef);
    vaultExists = existingSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, vaultPath);
  }

  const compactSettings = buildCompactSettingsForCloud({
    ...state.settings,
    lastCloudSyncAt: syncedAtISO,
    lastCloudFingerprint: fingerprint,
  });
  const cleanTitle = (options.title || 'نسخة سحابية').slice(0, 120);
  const cleanCompanyName = (state.settings.companyName || 'محاسب حراج القات').slice(0, 140);
  const cleanCashOpening = Number(state.cashOpening) || 0;

  try {
    if (vaultExists) {
      await updateDoc(vaultRef, {
        title: cleanTitle,
        vaultKind: options.vaultKind,
        deviceLabel,
        fingerprint,
        companyName: cleanCompanyName,
        cashOpening: cleanCashOpening,
        shardCount: shards.length,
        stats,
        settings: compactSettings,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(vaultRef, {
        ownerId: user.uid,
        title: cleanTitle,
        vaultKind: options.vaultKind,
        deviceLabel,
        fingerprint,
        companyName: cleanCompanyName,
        cashOpening: cleanCashOpening,
        shardCount: shards.length,
        stats,
        settings: compactSettings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, vaultExists ? OperationType.UPDATE : OperationType.CREATE, vaultPath);
  }

  // Fetch any existing shards under this vault so updates preserve createdAt and stale excess shards are deleted
  const existingShardIds = new Set<string>();
  const shardsPath = `${vaultPath}/shards`;
  try {
    const existingQ = query(
      collection(db, 'users', user.uid, 'vaults', vaultId, 'shards'),
      where('ownerId', '==', user.uid),
      where('vaultId', '==', vaultId),
      limit(500)
    );
    const existingShardsSnap = await getDocs(existingQ);
    existingShardsSnap.forEach((d) => {
      existingShardIds.add(d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, shardsPath);
  }

  const nextShardIds = new Set(shards.map((s) => s.shardId));
  const toDeleteIds = Array.from(existingShardIds).filter((id) => !nextShardIds.has(id));

  // Write + prune shards in bounded batches (<= 350 operations per batch)
  let batch = writeBatch(db);
  let opCount = 0;

  const commitBatchIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (force || opCount >= 350) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  try {
    for (const s of shards) {
      const sRef = doc(db, 'users', user.uid, 'vaults', vaultId, 'shards', s.shardId);
      if (existingShardIds.has(s.shardId)) {
        batch.update(sRef, {
          shardType: s.shardType,
          shardIndex: s.shardIndex,
          items: s.items,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(sRef, {
          ownerId: user.uid,
          vaultId,
          shardType: s.shardType,
          shardIndex: s.shardIndex,
          items: s.items,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      opCount++;
      await commitBatchIfNeeded();
    }

    for (const delId of toDeleteIds) {
      const dRef = doc(db, 'users', user.uid, 'vaults', vaultId, 'shards', delId);
      batch.delete(dRef);
      opCount++;
      await commitBatchIfNeeded();
    }

    await commitBatchIfNeeded(true);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, shardsPath);
  }

  return { vaultId, fingerprint, syncedAtISO };
}

export async function listCloudVaults(uid: string): Promise<CloudVaultSummary[]> {
  if (!isFirebaseEnvironmentSupported() || !uid) return [];
  const { db } = getFirebaseInstances();
  const vaultsPath = `users/${uid}/vaults`;
  try {
    const q = query(
      collection(db, 'users', uid, 'vaults'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    const results: CloudVaultSummary[] = [];
    snap.forEach((d) => {
      const data = d.data();
      results.push({
        id: d.id,
        title: String(data.title || d.id),
        vaultKind: data.vaultKind === 'snapshot' ? 'snapshot' : 'live',
        deviceLabel: String(data.deviceLabel || ''),
        fingerprint: String(data.fingerprint || ''),
        companyName: String(data.companyName || ''),
        shardCount: Number(data.shardCount || 0),
        updatedAtMs: toMillis(data.updatedAt),
        createdAtMs: toMillis(data.createdAt),
        stats: (data.stats as CloudVaultSummary['stats']) || {},
      });
    });
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, vaultsPath);
  }
}

export function subscribeToLiveCloudVault(
  uid: string,
  onSummary: (summary: CloudVaultSummary | null) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirebaseEnvironmentSupported() || !uid) {
    return () => {};
  }
  const { db } = getFirebaseInstances();
  const vaultPath = `users/${uid}/vaults/${LIVE_VAULT_ID}`;
  const vaultRef = doc(db, 'users', uid, 'vaults', LIVE_VAULT_ID);

  return onSnapshot(
    vaultRef,
    (d) => {
      if (!d.exists()) {
        onSummary(null);
        return;
      }
      const data = d.data();
      onSummary({
        id: d.id,
        title: String(data.title || d.id),
        vaultKind: data.vaultKind === 'snapshot' ? 'snapshot' : 'live',
        deviceLabel: String(data.deviceLabel || ''),
        fingerprint: String(data.fingerprint || ''),
        companyName: String(data.companyName || ''),
        shardCount: Number(data.shardCount || 0),
        updatedAtMs: toMillis(data.updatedAt),
        createdAtMs: toMillis(data.createdAt),
        stats: (data.stats as CloudVaultSummary['stats']) || {},
      });
    },
    (err: unknown) => {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (
        code === 'permission-denied' ||
        msg.includes('Missing or insufficient permissions')
      ) {
        handleFirestoreError(err, OperationType.GET, vaultPath);
      }
      onError?.(err);
    }
  );
}

export async function restoreCloudVault(
  uid: string,
  vaultId: string,
  currentLocalState: AppState
): Promise<AppState> {
  if (!isFirebaseEnvironmentSupported()) {
    throw new Error('المزامنة السحابية غير متاحة محلياً');
  }
  const { db } = getFirebaseInstances();
  const vaultPath = `users/${uid}/vaults/${vaultId}`;
  const vaultRef = doc(db, 'users', uid, 'vaults', vaultId);

  let vaultData: Record<string, unknown> | null = null;
  try {
    const vSnap = await getDoc(vaultRef);
    if (!vSnap.exists()) {
      throw new Error('النسخة السحابية غير موجودة');
    }
    vaultData = vSnap.data();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, vaultPath);
  }

  const shardsPath = `${vaultPath}/shards`;
  const shardsList: Array<{ shardType: ShardType; shardIndex: number; items: unknown[] }> = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'vaults', vaultId, 'shards'),
      where('ownerId', '==', uid),
      where('vaultId', '==', vaultId),
      limit(500)
    );
    const snap = await getDocs(q);
    snap.forEach((d) => {
      const data = d.data();
      shardsList.push({
        shardType: data.shardType as ShardType,
        shardIndex: Number(data.shardIndex || 0),
        items: Array.isArray(data.items) ? data.items : [],
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, shardsPath);
  }

  shardsList.sort((a, b) => a.shardIndex - b.shardIndex);

  const parties: Party[] = [];
  const invoices: CustomerInvoice[] = [];
  const supplierSessions: SupplierSession[] = [];
  const vouchers: Voucher[] = [];
  const journalEntries: JournalEntry[] = [];
  const cashTransfers: CashTransfer[] = [];
  const cashAccounts: CashAccount[] = [];
  const trash: TrashBin = getEmptyTrash();
  let restoredLogoDataUrl = currentLocalState.settings.logoDataUrl || '';

  for (const s of shardsList) {
    switch (s.shardType) {
      case 'parties':
        parties.push(...(s.items as Party[]));
        break;
      case 'invoices':
        invoices.push(...(s.items as CustomerInvoice[]));
        break;
      case 'supplierSessions':
        supplierSessions.push(...(s.items as SupplierSession[]));
        break;
      case 'vouchers':
        vouchers.push(...(s.items as Voucher[]));
        break;
      case 'journalEntries':
        journalEntries.push(...(s.items as JournalEntry[]));
        break;
      case 'cashTransfers':
        cashTransfers.push(...(s.items as CashTransfer[]));
        break;
      case 'cashAccounts':
        cashAccounts.push(...(s.items as CashAccount[]));
        break;
      case 'archive':
        for (const item of s.items as Array<{ kind?: string; dataUrl?: string }>) {
          if (item?.kind === 'logoDataUrl' && typeof item.dataUrl === 'string') {
            restoredLogoDataUrl = item.dataUrl;
          }
        }
        break;
      case 'trash':
        for (const item of s.items as Array<{ bucket?: string; payload?: unknown }>) {
          if (!item || !item.payload) continue;
          if (item.bucket === 'parties') trash.parties.push(item.payload as Party);
          else if (item.bucket === 'invoices') trash.invoices.push(item.payload as CustomerInvoice);
          else if (item.bucket === 'supplierSessions')
            trash.supplierSessions.push(item.payload as SupplierSession);
          else if (item.bucket === 'vouchers') trash.vouchers.push(item.payload as Voucher);
          else if (item.bucket === 'journalEntries') {
            trash.journalEntries = trash.journalEntries || [];
            trash.journalEntries.push(item.payload as JournalEntry);
          } else if (item.bucket === 'cashTransfers') {
            trash.cashTransfers = trash.cashTransfers || [];
            trash.cashTransfers.push(item.payload as CashTransfer);
          }
        }
        break;
    }
  }

  const vaultSettings = (vaultData?.settings as Partial<AppSettings>) || {};
  const mergedSettings: AppSettings = {
    ...currentLocalState.settings,
    ...vaultSettings,
    logoDataUrl: restoredLogoDataUrl,
    // Keep local device PIN & lock settings untouched on device restore
    pinHash: currentLocalState.settings.pinHash,
    pinSalt: currentLocalState.settings.pinSalt,
    lockOnStartup: currentLocalState.settings.lockOnStartup,
    autoLockMinutes: currentLocalState.settings.autoLockMinutes,
    privacyHideProfitsDefault: currentLocalState.settings.privacyHideProfitsDefault,
    firebaseUid: uid,
    lastCloudSyncAt: new Date().toISOString(),
    lastCloudFingerprint: String(vaultData?.fingerprint || ''),
  };

  return normalizeOrMigrateState({
    version: 2,
    settings: mergedSettings,
    cashOpening: Number(vaultData?.cashOpening || 0),
    cashAccounts,
    parties,
    invoices,
    supplierSessions,
    vouchers,
    journalEntries,
    cashTransfers,
    trash,
  });
}

export async function deleteCloudVault(uid: string, vaultId: string): Promise<void> {
  if (!isFirebaseEnvironmentSupported() || !uid || !vaultId) return;
  const { db } = getFirebaseInstances();
  const vaultPath = `users/${uid}/vaults/${vaultId}`;
  const shardsPath = `${vaultPath}/shards`;

  try {
    const q = query(
      collection(db, 'users', uid, 'vaults', vaultId, 'shards'),
      where('ownerId', '==', uid),
      where('vaultId', '==', vaultId),
      limit(500)
    );
    const snap = await getDocs(q);
    let batch = writeBatch(db);
    let count = 0;
    for (const d of snap.docs) {
      batch.delete(d.ref);
      count++;
      if (count >= 350) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'vaults', vaultId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, shardsPath);
  }
}
