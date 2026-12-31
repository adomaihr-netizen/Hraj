import type {
  AppState,
  CashAccount,
  CashAccountKind,
  CustomerInvoice,
  InvoiceLine,
  Party,
  PartyType,
  SupplierSession,
  SupplierSessionItem,
  Voucher,
  VoucherAllocation,
} from '../types/accounting';
import {
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  createEmptyState,
  createId,
  dedupeById,
  ensureTaxPartyExists,
  getEmptyTrash,
  isTaxPartyName,
  normalizeLegacyDate,
  normalizePartyName,
  recalculateAllocations,
  round2,
  roundTo100,
  todayISO,
} from './accounting';

const DB_NAME = 'haraj_accounting_db';
const DB_VERSION = 1;
const STORE_NAME = 'app_state';
const STATE_KEY = 'primary_state';
const MIRROR_STORAGE_KEY = 'haraj_acc_v7_react';

function openDatabase(): Promise<IDBDatabase> {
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
    }, 1200);
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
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
      req.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('IndexedDB blocked'));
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

export interface StorageStatus {
  persistent: boolean;
  isContentProtocol: boolean;
  isFileProtocol: boolean;
  idbOk: boolean;
  lsOk: boolean;
}

export async function detectStorageStatus(): Promise<StorageStatus> {
  const protocol = typeof window !== 'undefined' ? window.location.protocol : '';
  const isContentProtocol = protocol === 'content:';
  const isFileProtocol = protocol === 'file:';

  let lsOk = false;
  try {
    const testKey = '__haraj_storage_probe__';
    localStorage.setItem(testKey, '1');
    lsOk = localStorage.getItem(testKey) === '1';
    localStorage.removeItem(testKey);
  } catch {
    lsOk = false;
  }

  let idbOk = false;
  try {
    const db = await openDatabase();
    db.close();
    idbOk = true;
  } catch {
    idbOk = false;
  }

  // Android content:// URIs use an opaque origin that does not survive browser restarts
  const persistent = !isContentProtocol && (idbOk || lsOk);
  return {
    persistent,
    isContentProtocol,
    isFileProtocol,
    idbOk,
    lsOk,
  };
}

function readEmbeddedHtmlState(): { data: unknown; exportId: string | null } | null {
  try {
    if (typeof document === 'undefined') return null;
    const el = document.getElementById('haraj-embedded-state');
    if (!el || !el.textContent) return null;
    const parsed = JSON.parse(el.textContent);
    if (parsed && typeof parsed === 'object') {
      return {
        data: parsed,
        exportId: el.getAttribute('data-export-id'),
      };
    }
  } catch {
    // Ignore malformed embedded state
  }
  return null;
}

function isStateEmpty(state: AppState): boolean {
  const userParties = state.parties.filter((p) => !isTaxPartyName(p.name));
  return (
    userParties.length === 0 &&
    state.invoices.length === 0 &&
    state.supplierSessions.length === 0 &&
    state.vouchers.length === 0 &&
    (state.journalEntries?.length || 0) === 0 &&
    state.cashOpening === 0 &&
    (!state.cashAccounts || state.cashAccounts.length <= 1) &&
    (!state.trash ||
      (state.trash.parties.length === 0 &&
        state.trash.invoices.length === 0 &&
        state.trash.supplierSessions.length === 0 &&
        state.trash.vouchers.length === 0 &&
        (state.trash.journalEntries?.length || 0) === 0))
  );
}

const LAST_EMBEDDED_ID_KEY = 'haraj_last_embedded_export_id';

export async function saveAppState(state: AppState): Promise<boolean> {
  const cleanState: AppState = {
    ...state,
    version: 2,
  };
  let savedAny = false;

  try {
    localStorage.setItem(MIRROR_STORAGE_KEY, JSON.stringify(cleanState));
    savedAny = true;
  } catch {
    // localStorage may be unavailable or full; continue to IndexedDB
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(cleanState, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    savedAny = true;
  } catch {
    // IndexedDB may be unavailable on content:// or private contexts
  }

  return savedAny;
}

export async function loadAppState(): Promise<AppState> {
  const embedded = readEmbeddedHtmlState();
  if (embedded?.exportId) {
    try {
      const prevId = localStorage.getItem(LAST_EMBEDDED_ID_KEY);
      if (prevId !== embedded.exportId) {
        const migrated = normalizeOrMigrateState(embedded.data);
        const savedOk = await saveAppState(migrated);
        if (savedOk) {
          try {
            localStorage.setItem(LAST_EMBEDDED_ID_KEY, embedded.exportId);
          } catch {
            // Ignore
          }
        }
        return migrated;
      }
    } catch {
      try {
        return normalizeOrMigrateState(embedded.data);
      } catch {
        // Continue to stored fallbacks
      }
    }
  }

  let loadedState: AppState | null = null;

  try {
    const db = await openDatabase();
    const stored = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (stored && typeof stored === 'object') {
      loadedState = normalizeOrMigrateState(stored);
    }
  } catch {
    // Ignore IDB errors and fall through to localStorage
  }

  if (!loadedState) {
    const keysToTry = [MIRROR_STORAGE_KEY, 'haraj_acc_v6_clean', 'haraj_acc_v5_clean'];
    for (const key of keysToTry) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            loadedState = normalizeOrMigrateState(parsed);
            break;
          }
        }
      } catch {
        // Continue
      }
    }
  }

  if (embedded && (!loadedState || isStateEmpty(loadedState))) {
    try {
      const migrated = normalizeOrMigrateState(embedded.data);
      void saveAppState(migrated);
      return migrated;
    } catch {
      // Ignore malformed embedded state
    }
  }

  return loadedState || createEmptyState();
}

/**
 * Safely imports either our v2 AppState OR legacy HTML v5/v6 JSON backups!
 */
export function normalizeOrMigrateState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object') return createEmptyState();
  const obj = raw as Record<string, unknown>;

  // Check if already v2 format
  if (obj.version === 2 && Array.isArray(obj.parties) && Array.isArray(obj.vouchers)) {
    const typed = obj as unknown as AppState;
    return recalculateAllocations({
      version: 2,
      settings: {
        companyName: typed.settings?.companyName || 'النظام المحاسبي للحراج والمبيعات',
        logoDataUrl: typed.settings?.logoDataUrl || '',
        googleBackup: typed.settings?.googleBackup,
        appFontFamily: typed.settings?.appFontFamily || 'cairo',
        appFontScale: typed.settings?.appFontScale || 'normal',
        printFontFamily: typed.settings?.printFontFamily || 'cairo',
        printFontSize: Number(typed.settings?.printFontSize) || 13,
        exchangeRates: typed.settings?.exchangeRates,
        autoBackupEnabled: typed.settings?.autoBackupEnabled !== false,
        defaultSupplierHarajPct:
          typeof typed.settings?.defaultSupplierHarajPct === 'number'
            ? typed.settings.defaultSupplierHarajPct
            : 4,
        defaultCustomerHarajPct:
          typeof typed.settings?.defaultCustomerHarajPct === 'number'
            ? typed.settings.defaultCustomerHarajPct
            : 3,
        harajRoundingStep:
          typed.settings?.harajRoundingStep === 50 ||
          typed.settings?.harajRoundingStep === 1 ||
          typed.settings?.harajRoundingStep === 100
            ? typed.settings.harajRoundingStep
            : 100,
        allowCustomInvoiceRates: typed.settings?.allowCustomInvoiceRates !== false,
        pinHash: typed.settings?.pinHash || undefined,
        pinSalt: typed.settings?.pinSalt || undefined,
        lockOnStartup: Boolean(typed.settings?.lockOnStartup),
        autoLockMinutes:
          typeof typed.settings?.autoLockMinutes === 'number'
            ? typed.settings.autoLockMinutes
            : 0,
        privacyHideProfitsDefault: Boolean(typed.settings?.privacyHideProfitsDefault),
        cloudAutoSyncEnabled: typed.settings?.cloudAutoSyncEnabled !== false,
        firebaseUid: typed.settings?.firebaseUid || undefined,
        lastCloudSyncAt: typed.settings?.lastCloudSyncAt || undefined,
        lastCloudFingerprint: typed.settings?.lastCloudFingerprint || undefined,
      },
      cashOpening: round2(Number(typed.cashOpening) || 0),
      cashAccounts: (() => {
        const cashOp = round2(Number(typed.cashOpening) || 0);
        const rawList = Array.isArray(typed.cashAccounts) ? typed.cashAccounts : [];
        const normalized: CashAccount[] = rawList
          .filter((c) => c && typeof c === 'object' && String(c.name || '').trim())
          .map((c) => {
            const validKind: CashAccountKind =
              c.kind === 'بنك' || c.kind === 'صرافة' ? c.kind : 'صندوق';
            return {
              id: c.id || createId('cash'),
              name: String(c.name).trim(),
              kind: validKind,
              openingBalance:
                c.id === MAIN_CASH_ACCOUNT_ID ? cashOp : round2(Number(c.openingBalance) || 0),
              currency: c.currency ? String(c.currency).trim() : LOCAL_CURRENCY,
              accountNumber: c.accountNumber ? String(c.accountNumber).trim() : undefined,
              notes: c.notes ? String(c.notes).trim() : undefined,
            };
          });
        if (!normalized.some((c) => c.id === MAIN_CASH_ACCOUNT_ID)) {
          normalized.unshift({
            id: MAIN_CASH_ACCOUNT_ID,
            name: 'الصندوق الرئيسي',
            kind: 'صندوق',
            openingBalance: cashOp,
            currency: LOCAL_CURRENCY,
          });
        }
        return dedupeById(normalized);
      })(),
      parties: dedupeById(
        ensureTaxPartyExists(
          (typed.parties || []).map((p) => ({
            ...p,
            id: p.id || createId('pty'),
            name: normalizePartyName(p.name),
            openingBalance: round2(Number(p.openingBalance) || 0),
            openingDate: p.openingDate || todayISO(),
            openingPaid: round2(Number(p.openingPaid) || 0),
            openingDiscount: round2(Number(p.openingDiscount) || 0),
            creditAllocations: Array.isArray(p.creditAllocations)
              ? p.creditAllocations
                  .filter((ca) => ca && (ca.targetType === 'invoice' || ca.targetType === 'session') && ca.targetId && Number(ca.amount) > 0)
                  .map((ca) => ({
                    targetType: ca.targetType,
                    targetId: String(ca.targetId),
                    amount: round2(Math.max(0, Number(ca.amount) || 0)),
                  }))
              : undefined,
            parentAccountId: p.parentAccountId || undefined,
            parentAccountName: p.parentAccountName ? normalizePartyName(p.parentAccountName) : undefined,
            parentAccountKind: p.parentAccountKind || undefined,
            isOperatingExpense:
              typeof p.isOperatingExpense === 'boolean' ? p.isOperatingExpense : undefined,
            customHarajPct:
              typeof p.customHarajPct === 'number' && Number.isFinite(p.customHarajPct)
                ? p.customHarajPct
                : undefined,
          }))
        )
      ),
      invoices: dedupeById(
        (typed.invoices || []).map((inv) => ({
          ...inv,
          id: inv.id || createId('inv'),
          note: inv.note ? String(inv.note).trim() || undefined : undefined,
          lines: (inv.lines || []).map((l) => ({
            ...l,
            note: l.note ? String(l.note).trim() || undefined : undefined,
          })),
        }))
      ),
      supplierSessions: dedupeById(
        (typed.supplierSessions || []).map((sess) => ({
          ...sess,
          id: sess.id || createId('sup'),
          advancePaid:
            typeof sess.advancePaid === 'number' && Number.isFinite(sess.advancePaid)
              ? round2(Math.max(0, sess.advancePaid))
              : undefined,
          advanceCashAccountId: sess.advanceCashAccountId || undefined,
          advanceVoucherId: sess.advanceVoucherId || undefined,
          note: sess.note ? String(sess.note).trim() || undefined : undefined,
          items: (sess.items || []).map((it) => ({
            ...it,
            note: it.note ? String(it.note).trim() || undefined : undefined,
          })),
        }))
      ),
      vouchers: dedupeById(
        (typed.vouchers || []).map((v) => ({
          ...v,
          id: v.id || createId('vch'),
          sourceSessionAdvanceId: v.sourceSessionAdvanceId || undefined,
        }))
      ),
      journalEntries: Array.isArray(typed.journalEntries)
        ? dedupeById(
            typed.journalEntries.map((j) => ({
              ...j,
              id: j.id || createId('jrn'),
              fromPartyName: normalizePartyName(j.fromPartyName),
              toPartyName: normalizePartyName(j.toPartyName),
              amount: round2(Number(j.amount) || 0),
              note: String(j.note || '').trim(),
              allocations: Array.isArray(j.allocations)
                ? j.allocations
                    .filter((a) => a && Number(a.amount) >= 0)
                    .map((a) => ({
                      targetType: a.targetType,
                      ...(a.targetId ? { targetId: String(a.targetId) } : {}),
                      amount: round2(Math.max(0, Number(a.amount) || 0)),
                      discount: round2(Math.max(0, Number(a.discount) || 0)),
                      ...(a.partySide === 'from' || a.partySide === 'to' ? { partySide: a.partySide } : {}),
                    }))
                : undefined,
            }))
          )
        : [],
      cashTransfers: Array.isArray(typed.cashTransfers)
        ? dedupeById(
            typed.cashTransfers.map((t) => ({
              ...t,
              id: t.id || createId('ctr'),
              date: t.date || todayISO(),
              fromCashAccountId: t.fromCashAccountId || MAIN_CASH_ACCOUNT_ID,
              toCashAccountId: t.toCashAccountId || MAIN_CASH_ACCOUNT_ID,
              fromCurrency: t.fromCurrency || LOCAL_CURRENCY,
              toCurrency: t.toCurrency || LOCAL_CURRENCY,
              fromAmount: round2(Number(t.fromAmount) || 0),
              toAmount: round2(Number(t.toAmount) || 0),
              exchangeRate: Number(t.exchangeRate) > 0 ? round2(Number(t.exchangeRate)) : 1,
              note: String(t.note || '').trim(),
            }))
          )
        : [],
      trash: {
        parties: dedupeById(Array.isArray(typed.trash?.parties) ? typed.trash.parties : []),
        invoices: dedupeById(Array.isArray(typed.trash?.invoices) ? typed.trash.invoices : []),
        supplierSessions: dedupeById(Array.isArray(typed.trash?.supplierSessions) ? typed.trash.supplierSessions : []),
        vouchers: dedupeById(Array.isArray(typed.trash?.vouchers) ? typed.trash.vouchers : []),
        journalEntries: dedupeById(Array.isArray(typed.trash?.journalEntries) ? typed.trash.journalEntries : []),
        cashTransfers: dedupeById(Array.isArray(typed.trash?.cashTransfers) ? typed.trash.cashTransfers : []),
      },
    });
  }

  // Legacy HTML v5 / v6 format migration
  const settingsObj = (obj.settings as Record<string, unknown>) || {};
  const cashObj = (obj.cash as Record<string, unknown>) || {};
  const rawParties = Array.isArray(obj.parties) ? (obj.parties as Array<Record<string, unknown>>) : [];
  const rawInvoices = Array.isArray(obj.invoices) ? (obj.invoices as Array<Record<string, unknown>>) : [];
  const rawSessions = Array.isArray(obj.supplierSessions)
    ? (obj.supplierSessions as Array<Record<string, unknown>>)
    : [];
  const rawLedger = Array.isArray(cashObj.ledger)
    ? (cashObj.ledger as Array<Record<string, unknown>>)
    : [];

  const partiesMap = new Map<string, Party>();
  for (const rp of rawParties) {
    const clean = normalizePartyName(String(rp.name || ''));
    if (!clean || partiesMap.has(clean)) continue;
    const t = String(rp.type || 'عميل');
    const validType: PartyType =
      t === 'مورد' || t === 'حسابات أخرى' ? (t as PartyType) : 'عميل';
    partiesMap.set(clean, {
      id: createId('pty'),
      name: clean,
      type: validType,
      phone: String(rp.phone || '').trim(),
      openingBalance: round2(Number(rp.debt) || 0),
      openingDate: todayISO(),
      openingPaid: 0,
      openingDiscount: 0,
    });
  }

  const supplierSessions: SupplierSession[] = rawSessions.map((rs) => {
    const sName = normalizePartyName(String(rs.supplier || ''));
    if (sName && !partiesMap.has(sName)) {
      partiesMap.set(sName, {
        id: createId('pty'),
        name: sName,
        type: 'مورد',
        phone: '',
        openingBalance: 0,
        openingDate: todayISO(),
        openingPaid: 0,
        openingDiscount: 0,
      });
    }
    const itemsRaw = Array.isArray(rs.items) ? (rs.items as Array<Record<string, unknown>>) : [];
    const items: SupplierSessionItem[] = itemsRaw.map((it) => {
      const qty = Number(it.qty) || 0;
      const price = Number(it.price) || 0;
      const base = round2(it.base !== undefined ? Number(it.base) : qty * price);
      const haraj3 = round2(it.haraj3 !== undefined ? Number(it.haraj3) : base * 0.03);
      const net = roundTo100(it.net !== undefined ? Number(it.net) : base + haraj3);
      return {
        id: createId('sit'),
        qty,
        price,
        buyerName: normalizePartyName(String(it.buyer || '')),
        base,
        haraj3,
        net,
        note: it.note ? String(it.note).trim() || undefined : undefined,
      };
    });
    const subTotal = items.length > 0 ? round2(items.reduce((a, b) => a + b.base, 0)) : round2(Number(rs.subTotal) || 0);
    const haraj4 = round2(subTotal * 0.04);
    const tax = round2(Number(rs.tax) || 0);
    const netSupp = roundTo100(subTotal - haraj4 - tax);
    return {
      id: createId('sup'),
      date: normalizeLegacyDate(String(rs.date || '')),
      supplierName: sName,
      subTotal,
      haraj4,
      tax,
      priorDebtApplied: 0,
      netSupp,
      paid: round2(Number(rs.paid) || 0),
      discount: round2(Number(rs.discount) || 0),
      note: rs.note ? String(rs.note).trim() || undefined : undefined,
      items,
    };
  });

  const invoices: CustomerInvoice[] = rawInvoices.map((ri) => {
    const cName = normalizePartyName(String(ri.customer || ''));
    if (cName && !partiesMap.has(cName)) {
      partiesMap.set(cName, {
        id: createId('pty'),
        name: cName,
        type: 'عميل',
        phone: '',
        openingBalance: 0,
        openingDate: todayISO(),
        openingPaid: 0,
        openingDiscount: 0,
      });
    }
    const linesRaw = Array.isArray(ri.lines) ? (ri.lines as Array<Record<string, unknown>>) : [];
    const lines: InvoiceLine[] = linesRaw.map((rl) => {
      const qty = Number(rl.qty) || 0;
      const price = Number(rl.price) || 0;
      const base = round2(rl.base !== undefined ? Number(rl.base) : qty * price);
      const haraj3 = round2(rl.haraj3 !== undefined ? Number(rl.haraj3) : base * 0.03);
      const net = roundTo100(rl.net !== undefined ? Number(rl.net) : base + haraj3);
      return {
        id: createId('lin'),
        supplierName: normalizePartyName(String(rl.supplier || '')),
        qty,
        price,
        base,
        haraj3,
        net,
        note: rl.note ? String(rl.note).trim() || undefined : undefined,
      };
    });
    const total =
      lines.length > 0
        ? roundTo100(lines.reduce((s, l) => s + l.net, 0))
        : round2(Number(ri.total) || 0);
    return {
      id: createId('inv'),
      customerName: cName,
      date: normalizeLegacyDate(String(ri.date || '')),
      total,
      paid: round2(Number(ri.paid) || 0),
      discount: round2(Number(ri.discount) || 0),
      splitFrom: ri.splitFrom ? String(ri.splitFrom) : undefined,
      note: ri.note ? String(ri.note).trim() || undefined : undefined,
      lines,
    };
  });

  // Migrate cash ledger entries into Vouchers and link allocations cleanly
  const vouchers: Voucher[] = [];
  for (const entry of rawLedger) {
    const kind = entry.kind === 'صرف' ? 'صرف' : 'قبض';
    const partyName = normalizePartyName(String(entry.partyName || entry.party || ''));
    const amount = round2(Number(entry.amount) || 0);
    const dateISO = normalizeLegacyDate(String(entry.date || ''));
    const allocations: VoucherAllocation[] = [];

    if (kind === 'قبض') {
      let rem = amount;
      for (const inv of invoices) {
        if (rem <= 0) break;
        if (inv.customerName === partyName && inv.paid > 0) {
          // Allocate up to inv.paid that hasn't been allocated yet
          const alreadyAllocated = vouchers.reduce(
            (s, v) =>
              s +
              v.allocations
                .filter((a) => a.targetType === 'invoice' && a.targetId === inv.id)
                .reduce((x, a) => x + a.amount, 0),
            0
          );
          const need = round2(Math.max(0, inv.paid - alreadyAllocated));
          if (need > 0) {
            const take = round2(Math.min(rem, need));
            allocations.push({ targetType: 'invoice', targetId: inv.id, amount: take, discount: 0 });
            rem = round2(rem - take);
          }
        }
      }
      if (rem > 0) {
        allocations.push({ targetType: 'unallocated', amount: rem, discount: 0 });
      }
    } else {
      let rem = amount;
      for (const sess of supplierSessions) {
        if (rem <= 0) break;
        if (sess.supplierName === partyName && sess.paid > 0) {
          const alreadyAllocated = vouchers.reduce(
            (s, v) =>
              s +
              v.allocations
                .filter((a) => a.targetType === 'session' && a.targetId === sess.id)
                .reduce((x, a) => x + a.amount, 0),
            0
          );
          const need = round2(Math.max(0, sess.paid - alreadyAllocated));
          if (need > 0) {
            const take = round2(Math.min(rem, need));
            allocations.push({ targetType: 'session', targetId: sess.id, amount: take, discount: 0 });
            rem = round2(rem - take);
          }
        }
      }
      if (rem > 0) {
        allocations.push({ targetType: 'unallocated', amount: rem, discount: 0 });
      }
    }

    vouchers.push({
      id: createId('vch'),
      date: dateISO,
      kind,
      partyName,
      note: String(entry.note || '').trim(),
      amount,
      discountAmount: 0,
      allocations,
    });
  }

  // Preserve any legacy invoice discounts if they existed without voucher records
  for (const inv of invoices) {
    if (inv.discount > 0) {
      vouchers.push({
        id: createId('vch'),
        date: inv.date,
        kind: 'قبض',
        partyName: inv.customerName,
        note: 'خصم مسجل سابقاً',
        amount: 0,
        discountAmount: inv.discount,
        allocations: [{ targetType: 'invoice', targetId: inv.id, amount: 0, discount: inv.discount }],
      });
    }
  }

  return recalculateAllocations({
    version: 2,
    settings: {
      companyName: String(settingsObj.companyName || 'النظام المحاسبي للحراج والمبيعات'),
      logoDataUrl: String(settingsObj.logoDataUrl || ''),
      googleBackup:
        settingsObj.googleBackup && typeof settingsObj.googleBackup === 'object'
          ? {
              email: String((settingsObj.googleBackup as Record<string, unknown>).email || ''),
              lastSync: (settingsObj.googleBackup as Record<string, unknown>).lastSync
                ? String((settingsObj.googleBackup as Record<string, unknown>).lastSync)
                : undefined,
              cloudSnapshot: (settingsObj.googleBackup as Record<string, unknown>).cloudSnapshot
                ? String((settingsObj.googleBackup as Record<string, unknown>).cloudSnapshot)
                : undefined,
            }
          : undefined,
    },
    cashOpening: round2(Number(cashObj.opening) || 0),
    parties: ensureTaxPartyExists(Array.from(partiesMap.values())),
    invoices,
    supplierSessions,
    vouchers,
    journalEntries: [],
    trash: getEmptyTrash(),
  });
}
