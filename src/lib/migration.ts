import type {
  AppState,
  CashAccount,
  CustomerInvoice,
  Party,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import {
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  createId,
  ensurePartyExists,
  getCashAccounts,
  getPartyNetBalance,
  getVoucherCashAmount,
  getVoucherCashCurrency,
  normalizeArabicSearch,
  recalculateAllocations,
  round2,
} from './accounting';

export type AccountMigrationMode = 'single' | 'all';

export interface AccountMigrationPreview {
  mode: AccountMigrationMode;
  cutoffDate: string;
  partyName?: string;
  partyCurrentBalance?: number;
  invoicesToArchive: number;
  sessionsToArchive: number;
  vouchersToArchive: number;
  totalRecordsToArchive: number;
  affectedPartiesCount: number;
  cashRolloverByCurrency: Array<{ currency: string; netDelta: number }>;
}

function buildPostCutoffState(
  state: AppState,
  remainingParties: Party[],
  remainingInvoices: CustomerInvoice[],
  remainingSessions: SupplierSession[],
  remainingVouchers: Voucher[]
): AppState {
  return {
    ...state,
    parties: remainingParties.map((p) => ({
      ...p,
      openingBalance: 0,
      openingPaid: 0,
      openingDiscount: 0,
    })),
    invoices: remainingInvoices,
    supplierSessions: remainingSessions,
    vouchers: remainingVouchers,
  };
}

export function previewAccountMigration(
  state: AppState,
  options: {
    mode: AccountMigrationMode;
    cutoffDate: string;
    partyName?: string;
  }
): AccountMigrationPreview {
  const cutoff = options.cutoffDate || '9999-12-31';
  const targetKey = options.mode === 'single' ? normalizeArabicSearch(options.partyName || '') : '';

  const matchParty = (name: string) =>
    options.mode === 'all' || (targetKey.length > 0 && normalizeArabicSearch(name) === targetKey);

  const archivedInvoices = state.invoices.filter(
    (inv) => (!inv.date || inv.date <= cutoff) && matchParty(inv.customerName)
  );
  const archivedSessions = state.supplierSessions.filter(
    (sess) => (!sess.date || sess.date <= cutoff) && matchParty(sess.supplierName)
  );
  const archivedVouchers = state.vouchers.filter(
    (v) => (!v.date || v.date <= cutoff) && matchParty(v.partyName)
  );

  const affectedKeys = new Set<string>();
  for (const inv of archivedInvoices) affectedKeys.add(normalizeArabicSearch(inv.customerName));
  for (const sess of archivedSessions) affectedKeys.add(normalizeArabicSearch(sess.supplierName));
  for (const v of archivedVouchers) affectedKeys.add(normalizeArabicSearch(v.partyName));
  if (options.mode === 'single' && targetKey) {
    affectedKeys.add(targetKey);
  }

  const byCurrency = new Map<string, number>();
  for (const v of archivedVouchers) {
    const amt = getVoucherCashAmount(v);
    if (amt <= 0) continue;
    const cur = getVoucherCashCurrency(v);
    const signed = v.kind === 'قبض' ? amt : -amt;
    byCurrency.set(cur, round2((byCurrency.get(cur) || 0) + signed));
  }

  const cashRolloverByCurrency = Array.from(byCurrency.entries()).map(([currency, netDelta]) => ({
    currency,
    netDelta,
  }));

  return {
    mode: options.mode,
    cutoffDate: cutoff,
    partyName: options.partyName,
    partyCurrentBalance:
      options.mode === 'single' && options.partyName
        ? getPartyNetBalance(state, options.partyName)
        : undefined,
    invoicesToArchive: archivedInvoices.length,
    sessionsToArchive: archivedSessions.length,
    vouchersToArchive: archivedVouchers.length,
    totalRecordsToArchive:
      archivedInvoices.length + archivedSessions.length + archivedVouchers.length,
    affectedPartiesCount: affectedKeys.size,
    cashRolloverByCurrency,
  };
}

/**
 * Archives old transactions up to `cutoffDate` (inclusive) for either a single account
 * or all accounts, rolling exact balances into openingBalance & cashAccount.openingBalance
 * so party statements, tax, and cashbox totals remain 100% unchanged.
 */
export function executeAccountMigration(
  state: AppState,
  options: {
    mode: AccountMigrationMode;
    cutoffDate: string;
    partyName?: string;
  }
): AppState {
  const cutoff = options.cutoffDate || '9999-12-31';
  const targetKey = options.mode === 'single' ? normalizeArabicSearch(options.partyName || '') : '';
  if (options.mode === 'single' && !targetKey) return state;

  // Ensure every party in transactions has a Party card before migrating
  let workingParties = [...state.parties];
  for (const inv of state.invoices) {
    workingParties = ensurePartyExists(workingParties, inv.customerName, 'عميل').parties;
  }
  for (const sess of state.supplierSessions) {
    workingParties = ensurePartyExists(workingParties, sess.supplierName, 'مورد').parties;
  }
  for (const v of state.vouchers) {
    workingParties = ensurePartyExists(
      workingParties,
      v.partyName,
      v.kind === 'قبض' ? 'عميل' : 'مورد'
    ).parties;
  }

  const workingState: AppState = { ...state, parties: workingParties };
  const matchParty = (name: string) =>
    options.mode === 'all' || normalizeArabicSearch(name) === targetKey;

  const isArchivedDate = (d: string) => !d || d <= cutoff;

  const archivedSessionIds = new Set(
    workingState.supplierSessions
      .filter((s) => isArchivedDate(s.date) && matchParty(s.supplierName))
      .map((s) => s.id)
  );

  const archivedVouchers = workingState.vouchers.filter(
    (v) => isArchivedDate(v.date) && matchParty(v.partyName)
  );
  const archivedVoucherIds = new Set(archivedVouchers.map((v) => v.id));

  // Keep non-archived invoices & clear sourceSessionId links pointing to archived sessions
  const remainingInvoices = workingState.invoices
    .filter((inv) => !(isArchivedDate(inv.date) && matchParty(inv.customerName)))
    .map((inv) => {
      const hasArchivedSource = inv.lines.some(
        (l) => l.sourceSessionId && archivedSessionIds.has(l.sourceSessionId)
      );
      if (!hasArchivedSource) return inv;
      return {
        ...inv,
        lines: inv.lines.map((l) =>
          l.sourceSessionId && archivedSessionIds.has(l.sourceSessionId)
            ? { ...l, sourceSessionId: undefined, sourceItemId: undefined }
            : l
        ),
      };
    });

  // Keep non-archived sessions; in single-customer mode mark archived buyer lines so audit stays 0-error
  const remainingSessions = workingState.supplierSessions
    .filter((s) => !(isArchivedDate(s.date) && matchParty(s.supplierName)))
    .map((s) => {
      if (options.mode !== 'single' || !isArchivedDate(s.date)) return s;
      const touchesTargetBuyer = s.items.some(
        (it) => normalizeArabicSearch(it.buyerName) === targetKey && !it.archivedBuyerInvoice
      );
      if (!touchesTargetBuyer) return s;
      return {
        ...s,
        items: s.items.map((it) =>
          normalizeArabicSearch(it.buyerName) === targetKey
            ? { ...it, archivedBuyerInvoice: true }
            : it
        ),
      };
    });

  const remainingVouchersRaw = workingState.vouchers.filter((v) => !archivedVoucherIds.has(v.id));

  // Compute each affected party's exact carried-forward opening balance:
  // newOpening = currentFullBalance - balanceFromRemainingPostCutoffDocs
  const postOnlyZeroOpenState = buildPostCutoffState(
    workingState,
    workingParties,
    remainingInvoices,
    remainingSessions,
    remainingVouchersRaw
  );

  const nextParties: Party[] = workingParties.map((p) => {
    if (!matchParty(p.name)) return p;
    const fullBal = getPartyNetBalance(workingState, p.name);
    const postOnlyBal = getPartyNetBalance(postOnlyZeroOpenState, p.name);
    const newOpening = round2(fullBal - postOnlyBal);
    return {
      ...p,
      openingBalance: newOpening,
      openingDate: cutoff,
      openingPaid: 0,
      openingDiscount: 0,
      creditAllocations: undefined,
    };
  });

  // Roll archived vouchers' cash into cash account opening balances (preserving every currency)
  const nextCashAccounts: CashAccount[] = getCashAccounts(workingState).map((c) => ({ ...c }));
  const applyCashDelta = (requestedId: string, cur: string, delta: number) => {
    let targetBox = nextCashAccounts.find(
      (c) => c.id === requestedId && (c.currency || LOCAL_CURRENCY) === cur
    );
    if (!targetBox) {
      targetBox = nextCashAccounts.find((c) => (c.currency || LOCAL_CURRENCY) === cur);
    }
    if (!targetBox) {
      targetBox = {
        id: createId('cash'),
        name: `صندوق (${cur})`,
        kind: 'صندوق',
        openingBalance: 0,
        currency: cur,
      };
      nextCashAccounts.push(targetBox);
    }
    targetBox.openingBalance = round2((targetBox.openingBalance || 0) + delta);
  };

  for (const v of archivedVouchers) {
    const amt = getVoucherCashAmount(v);
    if (amt <= 0) continue;
    const cur = getVoucherCashCurrency(v);
    const signed = v.kind === 'قبض' ? amt : -amt;
    applyCashDelta(v.cashAccountId || MAIN_CASH_ACCOUNT_ID, cur, signed);
  }

  let remainingCashTransfers = workingState.cashTransfers || [];
  if (options.mode === 'all') {
    const archivedTransfers = remainingCashTransfers.filter((t) => isArchivedDate(t.date));
    const archivedTransferIds = new Set(archivedTransfers.map((t) => t.id));
    for (const t of archivedTransfers) {
      if ((t.fromAmount || 0) > 0) {
        applyCashDelta(t.fromCashAccountId || MAIN_CASH_ACCOUNT_ID, t.fromCurrency || LOCAL_CURRENCY, -(t.fromAmount || 0));
      }
      if ((t.toAmount || 0) > 0) {
        applyCashDelta(t.toCashAccountId || MAIN_CASH_ACCOUNT_ID, t.toCurrency || LOCAL_CURRENCY, t.toAmount || 0);
      }
    }
    remainingCashTransfers = remainingCashTransfers.filter((t) => !archivedTransferIds.has(t.id));
  }

  const mainCash = nextCashAccounts.find((c) => c.id === MAIN_CASH_ACCOUNT_ID);
  const nextCashOpening = round2(mainCash ? mainCash.openingBalance : workingState.cashOpening || 0);

  // Clean dangling allocation refs on remaining vouchers pointing to archived invoices/sessions
  const remInvIds = new Set(remainingInvoices.map((i) => i.id));
  const remSessIds = new Set(remainingSessions.map((s) => s.id));
  const cleanedVouchers = remainingVouchersRaw.map((v) => {
    const hasDeadRef = (v.allocations || []).some(
      (a) =>
        (a.targetType === 'invoice' && (!a.targetId || !remInvIds.has(a.targetId))) ||
        (a.targetType === 'session' && (!a.targetId || !remSessIds.has(a.targetId)))
    );
    if (!hasDeadRef) return v;
    const nextAllocs = (v.allocations || []).map((a) => {
      if (
        (a.targetType === 'invoice' && (!a.targetId || !remInvIds.has(a.targetId))) ||
        (a.targetType === 'session' && (!a.targetId || !remSessIds.has(a.targetId)))
      ) {
        return {
          targetType: 'unallocated' as const,
          amount: a.amount,
          discount: 0,
        };
      }
      return a;
    });
    return {
      ...v,
      discountAmount: round2(nextAllocs.reduce((s, a) => s + (a.discount || 0), 0)),
      allocations: nextAllocs,
    };
  });

  const cleanedParties = nextParties.map((p) => {
    if (!p.creditAllocations || p.creditAllocations.length === 0) return p;
    const filtered = p.creditAllocations.filter(
      (ca) =>
        (ca.targetType === 'invoice' && remInvIds.has(ca.targetId)) ||
        (ca.targetType === 'session' && remSessIds.has(ca.targetId))
    );
    return filtered.length === p.creditAllocations.length
      ? p
      : { ...p, creditAllocations: filtered.length > 0 ? filtered : undefined };
  });

  const cleanedJournals = (workingState.journalEntries || []).map((j) => {
    if (!j.allocations || j.allocations.length === 0) return j;
    const nextAllocs = j.allocations.filter(
      (a) =>
        !(a.targetType === 'invoice' && (!a.targetId || !remInvIds.has(a.targetId))) &&
        !(a.targetType === 'session' && (!a.targetId || !remSessIds.has(a.targetId)))
    );
    return nextAllocs.length === j.allocations.length
      ? j
      : { ...j, allocations: nextAllocs.length > 0 ? nextAllocs : undefined };
  });

  // Prune matching old items in trash as well
  const nextTrash = workingState.trash
    ? {
        parties: workingState.trash.parties,
        invoices: workingState.trash.invoices.filter(
          (inv) => !(isArchivedDate(inv.date) && matchParty(inv.customerName))
        ),
        supplierSessions: workingState.trash.supplierSessions.filter(
          (s) => !(isArchivedDate(s.date) && matchParty(s.supplierName))
        ),
        vouchers: workingState.trash.vouchers.filter(
          (v) => !(isArchivedDate(v.date) && matchParty(v.partyName))
        ),
        journalEntries: workingState.trash.journalEntries || [],
        cashTransfers:
          options.mode === 'all'
            ? (workingState.trash.cashTransfers || []).filter((t) => !isArchivedDate(t.date))
            : workingState.trash.cashTransfers || [],
      }
    : undefined;

  return recalculateAllocations({
    ...workingState,
    cashOpening: nextCashOpening,
    cashAccounts: nextCashAccounts,
    parties: cleanedParties,
    invoices: remainingInvoices,
    supplierSessions: remainingSessions,
    vouchers: cleanedVouchers,
    journalEntries: cleanedJournals,
    cashTransfers: remainingCashTransfers,
    trash: nextTrash,
  });
}
