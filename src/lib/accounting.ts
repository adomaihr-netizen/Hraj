import type {
  AppState,
  CashAccount,
  CashTransfer,
  CreditSettlementAllocation,
  CustomerInvoice,
  HarajRoundingStep,
  InvoiceLine,
  JournalAllocation,
  JournalEntry,
  Party,
  PartyType,
  ProfitBreakdown,
  StatementLedgerRow,
  SupplierSession,
  SupplierSessionItem,
  TrashBin,
  Voucher,
  VoucherAllocation,
  VoucherExcessMode,
} from '../types/accounting';

export const MAIN_CASH_ACCOUNT_ID = 'cash_main';
export const TAX_ACCOUNT_ID = 'pty_tax';
export const TAX_ACCOUNT_NAME = 'حساب الضريبة';
export const LOCAL_CURRENCY = 'ريال يمني';
export const CURRENCY_OPTIONS = [
  'ريال يمني',
  'ريال سعودي',
  'دولار أمريكي',
  'درهم إماراتي',
] as const;

export function isTaxPartyName(name: string): boolean {
  return normalizeArabicSearch(name) === normalizeArabicSearch(TAX_ACCOUNT_NAME);
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function dedupeById<T extends { id?: string }>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items : [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id) {
      out.push(item);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out.length === items.length ? items : out;
}

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function applyHarajRounding(n: number, step: HarajRoundingStep = 100): number {
  const val = round2(n || 0);
  if (val === 0) return 0;
  if (step <= 1) return Math.round(val);
  const sign = val < 0 ? -1 : 1;
  const absVal = Math.abs(val);
  const rem = absVal % step;
  const roundedAbs = rem >= step / 2 ? absVal - rem + step : absVal - rem;
  return sign * roundedAbs;
}

export function roundTo100(n: number): number {
  return applyHarajRounding(n, 100);
}

export function getDefaultSupplierHarajPct(state: AppState): number {
  const v = state.settings.defaultSupplierHarajPct;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50 ? v : 4;
}

export function getDefaultCustomerHarajPct(state: AppState): number {
  const v = state.settings.defaultCustomerHarajPct;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50 ? v : 3;
}

export function getHarajRoundingStep(state: AppState): HarajRoundingStep {
  const s = state.settings.harajRoundingStep;
  return s === 50 || s === 1 || s === 100 ? s : 100;
}

export function getPartyHarajPct(state: AppState, partyName: string, fallbackPct: number): number {
  const key = normalizeArabicSearch(partyName);
  const party = state.parties.find((p) => normalizeArabicSearch(p.name) === key);
  if (
    party &&
    typeof party.customHarajPct === 'number' &&
    Number.isFinite(party.customHarajPct) &&
    party.customHarajPct >= 0 &&
    party.customHarajPct <= 50
  ) {
    return party.customHarajPct;
  }
  return fallbackPct;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return `${parseInt(m[3], 10)}/${parseInt(m[2], 10)}`;
  }
  return isoDate;
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
  return isoDate;
}

export function normalizeLegacyDate(dateStr: string, fallbackYear = new Date().getFullYear()): string {
  const s = String(dateStr || '').trim();
  if (!s) return todayISO();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ymdSlash = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }
  const md = s.match(/^(\d{1,2})[/-](\d{1,2})/);
  if (md) {
    const month = Math.min(12, Math.max(1, parseInt(md[1], 10)));
    const day = Math.min(31, Math.max(1, parseInt(md[2], 10)));
    return `${fallbackYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return todayISO();
}

export function normalizePartyName(name: string): string {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

export function normalizeArabicSearch(name: string): string {
  return normalizePartyName(name)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .toLowerCase();
}

export function looseArabicIncludes(haystack: string, needle: string): boolean {
  const n = normalizeArabicSearch(needle);
  if (!n) return true;
  return normalizeArabicSearch(haystack).includes(n);
}

export function isDateInRange(isoDate: string, fromISO: string, toISO: string): boolean {
  if (!fromISO && !toISO) return true;
  if (!isoDate) return true;
  if (fromISO && isoDate < fromISO) return false;
  if (toISO && isoDate > toISO) return false;
  return true;
}

export function toEnglishDigits(value: string): string {
  return String(value ?? '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, '.')
    .replace(/[\u066C,]/g, '');
}

export function sanitizeDecimalInput(value: string, allowNegative = false): string {
  const en = toEnglishDigits(value);
  let out = '';
  let hasDot = false;
  for (let i = 0; i < en.length; i++) {
    const ch = en[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
      out += '.';
    } else if (allowNegative && ch === '-' && out.length === 0) {
      out += '-';
    }
  }
  return out;
}

export function parseEnFloat(value: string): number {
  const n = parseFloat(toEnglishDigits(value));
  return Number.isFinite(n) ? n : 0;
}

export function formatNum(n: number): string {
  return round2(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatBalanceLabel(amount: number): string {
  const v = round2(amount || 0);
  if (v > 0) return `${formatNum(v)} (عليه)`;
  if (v < 0) return `${formatNum(Math.abs(v))} (له)`;
  return '0';
}

export function getEmptyTrash(): TrashBin {
  return {
    parties: [],
    invoices: [],
    supplierSessions: [],
    vouchers: [],
    journalEntries: [],
    cashTransfers: [],
  };
}

export function createEmptyState(): AppState {
  return {
    version: 2,
    settings: {
      companyName: 'النظام المحاسبي للحراج والمبيعات',
      logoDataUrl: '',
      appFontFamily: 'cairo',
      appFontScale: 'normal',
      printFontFamily: 'cairo',
      printFontSize: 13,
      defaultSupplierHarajPct: 4,
      defaultCustomerHarajPct: 3,
      harajRoundingStep: 100,
      allowCustomInvoiceRates: true,
    },
    cashOpening: 0,
    cashAccounts: [
      {
        id: MAIN_CASH_ACCOUNT_ID,
        name: 'الصندوق الرئيسي',
        kind: 'صندوق',
        openingBalance: 0,
        currency: LOCAL_CURRENCY,
      },
    ],
    parties: [
      {
        id: TAX_ACCOUNT_ID,
        name: TAX_ACCOUNT_NAME,
        type: 'حسابات أخرى',
        phone: '',
        openingBalance: 0,
        openingDate: todayISO(),
        openingPaid: 0,
        openingDiscount: 0,
      },
    ],
    invoices: [],
    supplierSessions: [],
    vouchers: [],
    journalEntries: [],
    cashTransfers: [],
    trash: getEmptyTrash(),
  };
}

export function ensureTaxPartyExists(parties: Party[]): Party[] {
  const exists = parties.some(
    (p) => p.id === TAX_ACCOUNT_ID || isTaxPartyName(p.name)
  );
  if (exists) return parties;
  return [
    ...parties,
    {
      id: TAX_ACCOUNT_ID,
      name: TAX_ACCOUNT_NAME,
      type: 'حسابات أخرى',
      phone: '',
      openingBalance: 0,
      openingDate: todayISO(),
      openingPaid: 0,
      openingDiscount: 0,
    },
  ];
}

export function ensurePartyExists(
  parties: Party[],
  name: string,
  preferredType: PartyType = 'عميل',
  phone = '',
  openingBalance = 0
): { parties: Party[]; party: Party } {
  const clean = normalizePartyName(name);
  const searchKey = normalizeArabicSearch(clean);
  const existing = parties.find((p) => normalizeArabicSearch(p.name) === searchKey);
  if (existing) {
    return { parties, party: existing };
  }
  const created: Party = {
    id: isTaxPartyName(clean) ? TAX_ACCOUNT_ID : createId('pty'),
    name: clean,
    type: isTaxPartyName(clean) ? 'حسابات أخرى' : preferredType,
    phone: phone.trim(),
    openingBalance: round2(openingBalance),
    openingDate: todayISO(),
    openingPaid: 0,
    openingDiscount: 0,
  };
  return { parties: [...parties, created], party: created };
}

/**
 * Computes the net balance of any party from the single source of truth:
 * + = عليه (owes us), - = له (we owe them)
 * Guaranteed algebraically identical to buildDetailedStatement().finalBalance.
 */
export function getPartyNetBalance(state: AppState, partyName: string): number {
  const searchKey = normalizeArabicSearch(partyName);
  if (!searchKey) return 0;

  let bal = 0;
  for (const p of state.parties) {
    if (normalizeArabicSearch(p.name) === searchKey) {
      bal = round2(bal + (p.openingBalance || 0));
    }
  }

  for (const inv of state.invoices) {
    if (normalizeArabicSearch(inv.customerName) === searchKey) {
      bal = round2(bal + (inv.total || 0));
    }
  }

  const isTax = isTaxPartyName(partyName);
  for (const sess of state.supplierSessions) {
    if (normalizeArabicSearch(sess.supplierName) === searchKey) {
      const grossCredit = round2((sess.netSupp || 0) + (sess.priorDebtApplied || 0));
      bal = round2(bal - grossCredit);
    }
    if (isTax && (sess.tax || 0) > 0) {
      bal = round2(bal - (sess.tax || 0));
    }
  }

  for (const v of state.vouchers) {
    if (normalizeArabicSearch(v.partyName) === searchKey) {
      const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
      if (v.kind === 'قبض') {
        bal = round2(bal - (v.amount || 0) - (v.discountAmount || 0) + excessDisc);
      } else {
        bal = round2(bal + (v.amount || 0) + (v.discountAmount || 0) - excessDisc);
      }
    }
  }

  for (const j of state.journalEntries || []) {
    if (normalizeArabicSearch(j.fromPartyName) === searchKey) {
      bal = round2(bal + (j.amount || 0));
    }
    if (normalizeArabicSearch(j.toPartyName) === searchKey) {
      bal = round2(bal - (j.amount || 0));
    }
  }

  return bal;
}

export function getTaxAccountBalance(state: AppState): number {
  return round2(Math.max(0, -getPartyNetBalance(state, TAX_ACCOUNT_NAME)));
}

/**
 * Returns unapplied prior debt owed by a supplier (only positive if supplier currently owes us).
 */
export function getSupplierAvailablePriorDebt(state: AppState, supplierName: string): number {
  const net = getPartyNetBalance(state, supplierName);
  return net > 0 ? round2(net) : 0;
}

export function getInvoiceRemaining(inv: CustomerInvoice): number {
  return round2(Math.max(0, (inv.total || 0) - (inv.paid || 0) - (inv.discount || 0)));
}

export function getSessionRemaining(sess: SupplierSession): number {
  return round2(Math.max(0, (sess.netSupp || 0) - (sess.paid || 0) - (sess.discount || 0)));
}

export function getPartyOpeningRemaining(party: Party): number {
  if ((party.openingBalance || 0) <= 0) return 0;
  return round2(Math.max(0, party.openingBalance - (party.openingPaid || 0) - (party.openingDiscount || 0)));
}

export function getPartyOpeningCreditRemaining(party: Party): number {
  if ((party.openingBalance || 0) >= 0) return 0;
  return round2(Math.max(0, Math.abs(party.openingBalance) - (party.openingPaid || 0) - (party.openingDiscount || 0)));
}

export function findSessionAdvanceVoucher(
  vouchers: Voucher[],
  session: Pick<SupplierSession, 'id' | 'advanceVoucherId'>
): Voucher | undefined {
  return vouchers.find(
    (v) =>
      v.sourceSessionAdvanceId === session.id ||
      (Boolean(session.advanceVoucherId) && v.id === session.advanceVoucherId)
  );
}

export function syncSessionAdvanceVoucher(
  vouchers: Voucher[],
  cashAccounts: CashAccount[],
  session: SupplierSession,
  advancePaid: number,
  advanceCashAccountId?: string
): { vouchers: Voucher[]; session: SupplierSession } {
  const cleanAdvance = round2(Math.max(0, advancePaid || 0));
  const existingAdv = findSessionAdvanceVoucher(vouchers, session);

  if (cleanAdvance <= 0) {
    const filteredVouchers = existingAdv
      ? vouchers.filter((v) => v.id !== existingAdv.id)
      : vouchers;
    return {
      vouchers: filteredVouchers,
      session: {
        ...session,
        advancePaid: undefined,
        advanceCashAccountId: undefined,
        advanceVoucherId: undefined,
      },
    };
  }

  const validCashId =
    advanceCashAccountId && cashAccounts.some((c) => c.id === advanceCashAccountId)
      ? advanceCashAccountId
      : existingAdv?.cashAccountId && cashAccounts.some((c) => c.id === existingAdv.cashAccountId)
        ? existingAdv.cashAccountId
        : MAIN_CASH_ACCOUNT_ID;

  let otherCovered = 0;
  for (const v of vouchers) {
    if (existingAdv && v.id === existingAdv.id) continue;
    for (const a of v.allocations || []) {
      if (a.targetType === 'session' && a.targetId === session.id) {
        otherCovered = round2(otherCovered + (a.amount || 0) + (a.discount || 0));
      }
    }
  }

  const remainingCapacity = round2(Math.max(0, (session.netSupp || 0) - otherCovered));
  const allocToSession = round2(Math.min(cleanAdvance, remainingCapacity));
  const excess = round2(cleanAdvance - allocToSession);

  const allocations: VoucherAllocation[] = [];
  if (allocToSession > 0) {
    allocations.push({
      targetType: 'session',
      targetId: session.id,
      amount: allocToSession,
      discount: 0,
    });
  }
  if (excess > 0) {
    allocations.push({
      targetType: 'unallocated',
      amount: excess,
      discount: 0,
    });
  }

  const voucherId = existingAdv?.id || session.advanceVoucherId || createId('vch');
  const nextVoucher: Voucher = {
    id: voucherId,
    date: session.date,
    kind: 'صرف',
    partyName: session.supplierName,
    note:
      existingAdv?.note &&
      existingAdv.note.trim() &&
      !existingAdv.note.startsWith('مدفوع مقدماً - فاتورة مورد')
        ? existingAdv.note.trim()
        : 'مدفوع مقدماً - فاتورة مورد',
    amount: cleanAdvance,
    discountAmount: 0,
    excessMode: 'credit',
    excessDiscount: 0,
    cashAccountId: validCashId,
    currency: LOCAL_CURRENCY,
    foreignAmount: cleanAdvance,
    exchangeRate: 1,
    sourceSessionAdvanceId: session.id,
    allocations,
  };

  const nextVouchers = existingAdv
    ? vouchers.map((v) => (v.id === existingAdv.id ? nextVoucher : v))
    : [...vouchers, nextVoucher];

  return {
    vouchers: nextVouchers,
    session: {
      ...session,
      advancePaid: cleanAdvance,
      advanceCashAccountId: validCashId,
      advanceVoucherId: voucherId,
    },
  };
}

export function updateSupplierSessionAdvance(
  state: AppState,
  sessionId: string,
  advancePaid: number,
  advanceCashAccountId?: string
): AppState {
  const target = state.supplierSessions.find((s) => s.id === sessionId);
  if (!target) return state;
  const accounts = getCashAccounts(state);
  const synced = syncSessionAdvanceVoucher(
    state.vouchers,
    accounts,
    target,
    advancePaid,
    advanceCashAccountId ?? target.advanceCashAccountId
  );
  return recalculateAllocations({
    ...state,
    vouchers: synced.vouchers,
    supplierSessions: state.supplierSessions.map((s) =>
      s.id === sessionId ? synced.session : s
    ),
  });
}

/**
 * Rebuilds all paid/discount counters on invoices, sessions, and party opening balances
 * deterministically from voucher allocations so state can never drift out of sync.
 * Also keeps session advancePaid/advanceVoucherId synced with linked advance vouchers.
 */
export function recalculateAllocations(state: AppState): AppState {
  const uniqueVouchers = dedupeById(state.vouchers || []);
  const uniqueInvoices = dedupeById(state.invoices || []);
  const uniqueSessions = dedupeById(state.supplierSessions || []);
  const uniqueParties = dedupeById(state.parties || []);
  const uniqueJournals = dedupeById(state.journalEntries || []);

  const invoiceMap = new Map<string, { paid: number; discount: number }>();
  const sessionMap = new Map<string, { paid: number; discount: number }>();
  const openingMap = new Map<string, { paid: number; discount: number }>();
  const advVoucherBySessionId = new Map<string, Voucher>();

  for (const v of uniqueVouchers) {
    if (v.sourceSessionAdvanceId && v.kind === 'صرف') {
      advVoucherBySessionId.set(v.sourceSessionAdvanceId, v);
    }
    for (const alloc of v.allocations || []) {
      if (alloc.targetType === 'invoice' && alloc.targetId) {
        const cur = invoiceMap.get(alloc.targetId) || { paid: 0, discount: 0 };
        cur.paid = round2(cur.paid + (alloc.amount || 0));
        cur.discount = round2(cur.discount + (alloc.discount || 0));
        invoiceMap.set(alloc.targetId, cur);
      } else if (alloc.targetType === 'session' && alloc.targetId) {
        const cur = sessionMap.get(alloc.targetId) || { paid: 0, discount: 0 };
        cur.paid = round2(cur.paid + (alloc.amount || 0));
        cur.discount = round2(cur.discount + (alloc.discount || 0));
        sessionMap.set(alloc.targetId, cur);
      } else if (alloc.targetType === 'opening') {
        const key = normalizeArabicSearch(v.partyName);
        const cur = openingMap.get(key) || { paid: 0, discount: 0 };
        cur.paid = round2(cur.paid + (alloc.amount || 0));
        cur.discount = round2(cur.discount + (alloc.discount || 0));
        openingMap.set(key, cur);
      }
    }
  }

  for (const j of uniqueJournals) {
    const fromKey = normalizeArabicSearch(j.fromPartyName);
    const toKey = normalizeArabicSearch(j.toPartyName);
    for (const alloc of j.allocations || []) {
      if (alloc.targetType === 'invoice' && alloc.targetId) {
        const cur = invoiceMap.get(alloc.targetId) || { paid: 0, discount: 0 };
        cur.paid = round2(cur.paid + (alloc.amount || 0));
        cur.discount = round2(cur.discount + (alloc.discount || 0));
        invoiceMap.set(alloc.targetId, cur);
      } else if (alloc.targetType === 'session' && alloc.targetId) {
        const cur = sessionMap.get(alloc.targetId) || { paid: 0, discount: 0 };
        cur.paid = round2(cur.paid + (alloc.amount || 0));
        cur.discount = round2(cur.discount + (alloc.discount || 0));
        sessionMap.set(alloc.targetId, cur);
      } else if (alloc.targetType === 'opening') {
        const openKey = alloc.partySide === 'from' ? fromKey : toKey;
        if (openKey) {
          const cur = openingMap.get(openKey) || { paid: 0, discount: 0 };
          cur.paid = round2(cur.paid + (alloc.amount || 0));
          cur.discount = round2(cur.discount + (alloc.discount || 0));
          openingMap.set(openKey, cur);
        }
      }
    }
  }

  for (const p of uniqueParties) {
    if ((p.openingBalance || 0) === 0) continue;
    const pKey = normalizeArabicSearch(p.name);
    for (const ca of p.creditAllocations || []) {
      const amt = round2(Math.max(0, ca.amount || 0));
      if (amt <= 0 || !ca.targetId) continue;
      if (ca.targetType === 'invoice' && p.openingBalance < 0) {
        const curInv = invoiceMap.get(ca.targetId) || { paid: 0, discount: 0 };
        curInv.paid = round2(curInv.paid + amt);
        invoiceMap.set(ca.targetId, curInv);

        const curOpen = openingMap.get(pKey) || { paid: 0, discount: 0 };
        curOpen.paid = round2(curOpen.paid + amt);
        openingMap.set(pKey, curOpen);
      } else if (ca.targetType === 'session' && p.openingBalance > 0) {
        const curSess = sessionMap.get(ca.targetId) || { paid: 0, discount: 0 };
        curSess.paid = round2(curSess.paid + amt);
        sessionMap.set(ca.targetId, curSess);

        const curOpen = openingMap.get(pKey) || { paid: 0, discount: 0 };
        curOpen.paid = round2(curOpen.paid + amt);
        openingMap.set(pKey, curOpen);
      }
    }
  }

  const invoices = uniqueInvoices.map((inv) => {
    const totals = invoiceMap.get(inv.id) || { paid: 0, discount: 0 };
    const step = inv.roundingStep ?? 100;
    const total =
      inv.lines.length > 0
        ? Math.max(0, applyHarajRounding(inv.lines.reduce((s, l) => s + (l.net || 0), 0), step))
        : round2(inv.total);
    return {
      ...inv,
      total,
      paid: totals.paid,
      discount: totals.discount,
    };
  });

  const supplierSessions = uniqueSessions.map((sess) => {
    const totals = sessionMap.get(sess.id) || { paid: 0, discount: 0 };
    const subTotal =
      sess.items.length > 0
        ? round2(sess.items.reduce((s, it) => s + (it.base || 0), 0))
        : round2(sess.subTotal);
    const ratePct = sess.harajRatePct ?? 4;
    const step = sess.roundingStep ?? 100;
    const haraj4 = sess.customHaraj4
      ? round2(Math.max(0, sess.haraj4 || 0))
      : round2(subTotal * (ratePct / 100));
    const netSupp = applyHarajRounding(subTotal - haraj4 - (sess.tax || 0) - (sess.priorDebtApplied || 0), step);
    const linkedAdv =
      advVoucherBySessionId.get(sess.id) ||
      (sess.advanceVoucherId
        ? uniqueVouchers.find(
            (v) =>
              v.id === sess.advanceVoucherId &&
              v.kind === 'صرف' &&
              normalizeArabicSearch(v.partyName) === normalizeArabicSearch(sess.supplierName)
          )
        : undefined);
    const advancePaid =
      linkedAdv && normalizeArabicSearch(linkedAdv.partyName) === normalizeArabicSearch(sess.supplierName)
        ? round2(Math.max(0, linkedAdv.amount || 0))
        : undefined;
    return {
      ...sess,
      subTotal,
      haraj4,
      netSupp,
      advancePaid: advancePaid && advancePaid > 0 ? advancePaid : undefined,
      advanceCashAccountId:
        advancePaid && advancePaid > 0
          ? linkedAdv?.cashAccountId || MAIN_CASH_ACCOUNT_ID
          : undefined,
      advanceVoucherId: advancePaid && advancePaid > 0 ? linkedAdv?.id : undefined,
      paid: totals.paid,
      discount: totals.discount,
    };
  });

  const parties = uniqueParties.map((p) => {
    const op = openingMap.get(normalizeArabicSearch(p.name)) || { paid: 0, discount: 0 };
    return {
      ...p,
      openingPaid: op.paid,
      openingDiscount: op.discount,
    };
  });

  return {
    ...state,
    parties,
    invoices,
    supplierSessions,
    vouchers: uniqueVouchers,
    journalEntries: state.journalEntries ? uniqueJournals : state.journalEntries,
  };
}

/**
 * Adds a line to a customer's daily invoice (consolidating same customer + same ISO date).
 */
export function addLineToCustomerDailyInvoice(
  invoices: CustomerInvoice[],
  customerName: string,
  dateISO: string,
  line: InvoiceLine,
  splitFrom = '',
  roundingStep: HarajRoundingStep = 100,
  harajRatePct?: number
): CustomerInvoice[] {
  const cleanCust = normalizePartyName(customerName);
  const custKey = normalizeArabicSearch(cleanCust);
  const idx = invoices.findIndex(
    (inv) => normalizeArabicSearch(inv.customerName) === custKey && inv.date === dateISO
  );
  if (idx === -1) {
    const newInv: CustomerInvoice = {
      id: createId('inv'),
      customerName: cleanCust,
      date: dateISO,
      total: applyHarajRounding(line.net, roundingStep),
      paid: 0,
      discount: 0,
      harajRatePct: harajRatePct ?? line.harajRatePct,
      roundingStep,
      splitFrom: splitFrom || undefined,
      lines: [line],
    };
    return [...invoices, newInv];
  }
  const existing = invoices[idx];
  const resolvedStep = existing.roundingStep ?? roundingStep;
  const existingMatchIdx =
    line.sourceSessionId && line.sourceItemId
      ? existing.lines.findIndex(
          (l) =>
            l.sourceSessionId === line.sourceSessionId && l.sourceItemId === line.sourceItemId
        )
      : -1;
  const updatedLines =
    existingMatchIdx !== -1
      ? existing.lines.map((l, i) => (i === existingMatchIdx ? { ...line, id: l.id } : l))
      : [...existing.lines, line];
  const updatedTotal = applyHarajRounding(updatedLines.reduce((s, l) => s + (l.net || 0), 0), resolvedStep);
  const updated: CustomerInvoice = {
    ...existing,
    roundingStep: resolvedStep,
    harajRatePct: existing.harajRatePct ?? harajRatePct ?? line.harajRatePct,
    splitFrom: existing.splitFrom || splitFrom || undefined,
    lines: updatedLines,
    total: updatedTotal,
  };
  const copy = [...invoices];
  copy[idx] = updated;
  return copy;
}

/**
 * Saves a Supplier Purchase + Customer Distribution batch atomically.
 * Records priorDebtApplied permanently inside the session.
 */
export function createSupplierDistribution(
  state: AppState,
  params: {
    supplierName: string;
    dateISO: string;
    tax: number;
    haraj4?: number;
    customHaraj4?: boolean;
    supplierHarajPct?: number;
    customerHarajPct?: number;
    roundingStep?: HarajRoundingStep;
    priorDebtApplied?: number;
    advancePaid?: number;
    advanceCashAccountId?: string;
    note?: string;
    items: Array<{ qty: number; price: number; buyerName: string; note?: string; harajRatePct?: number }>;
  }
): AppState {
  const cleanSupplier = normalizePartyName(params.supplierName);
  let nextParties = state.parties;
  const ensuredSup = ensurePartyExists(nextParties, cleanSupplier, 'مورد');
  nextParties = ensuredSup.parties;
  if ((params.tax || 0) > 0) {
    nextParties = ensureTaxPartyExists(nextParties);
  }

  const stateWithParties: AppState = { ...state, parties: nextParties };
  const activeStep = params.roundingStep ?? getHarajRoundingStep(stateWithParties);
  const defaultCustPct = params.customerHarajPct ?? getDefaultCustomerHarajPct(stateWithParties);
  const activeSuppPct =
    params.supplierHarajPct ?? getPartyHarajPct(stateWithParties, cleanSupplier, getDefaultSupplierHarajPct(stateWithParties));

  const priorDebtAvailable = getSupplierAvailablePriorDebt(state, cleanSupplier);

  const sessionId = createId('sup');
  const sessionItems: SupplierSessionItem[] = params.items.map((it) => {
    const cleanBuyer = normalizePartyName(it.buyerName);
    const lineRate =
      it.harajRatePct ??
      params.customerHarajPct ??
      getPartyHarajPct(stateWithParties, cleanBuyer, defaultCustPct);
    const base = round2(it.qty * it.price);
    const haraj3 = round2(base * (lineRate / 100));
    const net = round2(base + haraj3);
    return {
      id: createId('sit'),
      qty: it.qty,
      price: it.price,
      buyerName: cleanBuyer,
      base,
      haraj3,
      net,
      harajRatePct: lineRate,
      note: it.note?.trim() || undefined,
    };
  });

  const subTotal = round2(sessionItems.reduce((s, it) => s + it.base, 0));
  const isCustomHaraj = Boolean(params.customHaraj4);
  const haraj4 = isCustomHaraj
    ? round2(Math.max(0, params.haraj4 ?? 0))
    : round2(subTotal * (activeSuppPct / 100));
  const tax = round2(params.tax || 0);
  const rawNetBeforePrior = round2(subTotal - haraj4 - tax);
  const autoPriorDebt = round2(Math.min(Math.max(0, rawNetBeforePrior), priorDebtAvailable));
  const priorDebtApplied =
    params.priorDebtApplied !== undefined
      ? round2(Math.min(Math.max(0, rawNetBeforePrior), Math.max(0, params.priorDebtApplied)))
      : autoPriorDebt;
  const netSupp = applyHarajRounding(rawNetBeforePrior - priorDebtApplied, activeStep);

  let newSession: SupplierSession = {
    id: sessionId,
    date: params.dateISO,
    supplierName: cleanSupplier,
    subTotal,
    haraj4,
    customHaraj4: isCustomHaraj || undefined,
    harajRatePct: activeSuppPct,
    roundingStep: activeStep,
    tax,
    priorDebtApplied,
    netSupp,
    paid: 0,
    discount: 0,
    note: params.note?.trim() || undefined,
    items: sessionItems,
  };

  let nextVouchers = [...state.vouchers];
  if ((params.advancePaid || 0) > 0) {
    const syncedAdv = syncSessionAdvanceVoucher(
      nextVouchers,
      getCashAccounts(stateWithParties),
      newSession,
      params.advancePaid || 0,
      params.advanceCashAccountId
    );
    nextVouchers = syncedAdv.vouchers;
    newSession = syncedAdv.session;
  }

  let nextInvoices = [...state.invoices];
  for (const item of sessionItems) {
    const ensuredBuyer = ensurePartyExists(nextParties, item.buyerName, 'عميل');
    nextParties = ensuredBuyer.parties;
    nextInvoices = addLineToCustomerDailyInvoice(
      nextInvoices,
      item.buyerName,
      params.dateISO,
      {
        id: createId('lin'),
        supplierName: cleanSupplier,
        qty: item.qty,
        price: item.price,
        base: item.base,
        haraj3: item.haraj3,
        net: item.net,
        harajRatePct: item.harajRatePct,
        sourceSessionId: sessionId,
        sourceItemId: item.id,
        note: item.note,
      },
      '',
      activeStep,
      item.harajRatePct
    );
  }

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    vouchers: nextVouchers,
    supplierSessions: [...state.supplierSessions, newSession],
  });
}

/**
 * Updates a Customer Invoice and automatically syncs any linked SupplierSession items!
 */
export function updateCustomerInvoiceAndSync(
  state: AppState,
  invoiceId: string,
  newDateISO: string,
  newLinesInput: Array<{
    id?: string;
    supplierName: string;
    qty: number;
    price: number;
    harajRatePct?: number;
    sourceSessionId?: string;
    sourceItemId?: string;
    splitFrom?: string;
    note?: string;
  }>,
  newNote?: string,
  newCustomerName?: string,
  overrideHarajRatePct?: number,
  overrideRoundingStep?: HarajRoundingStep
): AppState {
  const oldInv = state.invoices.find((i) => i.id === invoiceId);
  if (!oldInv) return state;

  const resolvedCustomerName = normalizePartyName(newCustomerName || '') || oldInv.customerName;
  const customerChanged =
    normalizeArabicSearch(resolvedCustomerName) !== normalizeArabicSearch(oldInv.customerName);
  const nextParties = ensurePartyExists(state.parties, resolvedCustomerName, 'عميل').parties;
  const activeStep = overrideRoundingStep ?? oldInv.roundingStep ?? 100;
  const defaultInvRate = overrideHarajRatePct ?? oldInv.harajRatePct ?? 3;

  const seenSourceKeys = new Set<string>();
  const newLines: InvoiceLine[] = newLinesInput
    .filter((l) => l.qty !== 0 && l.price > 0)
    .map((l) => {
      const ratePct = overrideHarajRatePct ?? l.harajRatePct ?? defaultInvRate;
      const base = round2(l.qty * l.price);
      const haraj3 = round2(base * (ratePct / 100));
      const net = round2(base + haraj3);
      let sourceSessionId = l.sourceSessionId;
      let sourceItemId = l.sourceItemId;
      if (sourceSessionId && sourceItemId) {
        const pairKey = `${sourceSessionId}::${sourceItemId}`;
        if (seenSourceKeys.has(pairKey)) {
          sourceItemId = createId('sit');
        } else {
          seenSourceKeys.add(pairKey);
        }
      } else if (sourceSessionId && !sourceItemId) {
        sourceItemId = createId('sit');
      }
      return {
        id: l.id || createId('lin'),
        supplierName: normalizePartyName(l.supplierName) || 'معدل',
        qty: l.qty,
        price: l.price,
        base,
        haraj3,
        net,
        harajRatePct: ratePct,
        sourceSessionId,
        sourceItemId,
        splitFrom: l.splitFrom,
        note: l.note?.trim() || undefined,
      };
    });

  // Sync linked supplier sessions
  const affectedSessionIds = new Set<string>();
  oldInv.lines.forEach((l) => {
    if (l.sourceSessionId) affectedSessionIds.add(l.sourceSessionId);
  });
  newLines.forEach((l) => {
    if (l.sourceSessionId) affectedSessionIds.add(l.sourceSessionId);
  });

  const nextSessions = state.supplierSessions.map((sess) => {
    if (!affectedSessionIds.has(sess.id)) return sess;
    const oldItemIdsFromThisInvoice = new Set(
      oldInv.lines.filter((l) => l.sourceSessionId === sess.id && l.sourceItemId).map((l) => l.sourceItemId!)
    );
    const keptItems = sess.items.filter((it) => !oldItemIdsFromThisInvoice.has(it.id));
    const replacementItems: SupplierSessionItem[] = newLines
      .filter((l) => l.sourceSessionId === sess.id)
      .map((l) => ({
        id: l.sourceItemId || createId('sit'),
        qty: l.qty,
        price: l.price,
        buyerName: resolvedCustomerName,
        base: l.base,
        haraj3: l.haraj3,
        net: l.net,
        harajRatePct: l.harajRatePct,
        note: l.note,
      }));
    const mergedItems = [...keptItems, ...replacementItems];
    const subTotal = round2(mergedItems.reduce((s, it) => s + it.base, 0));
    const sessRatePct = sess.harajRatePct ?? 4;
    const sessStep = sess.roundingStep ?? 100;
    const haraj4 = sess.customHaraj4
      ? (subTotal > 0 ? round2(Math.max(0, sess.haraj4 || 0)) : 0)
      : round2(subTotal * (sessRatePct / 100));
    const rawBeforePrior = round2(subTotal - haraj4 - (sess.tax || 0));
    const cappedPrior = round2(Math.min(Math.max(0, rawBeforePrior), sess.priorDebtApplied || 0));
    const netSupp = applyHarajRounding(rawBeforePrior - cappedPrior, sessStep);
    return {
      ...sess,
      items: mergedItems,
      subTotal,
      haraj4,
      priorDebtApplied: cappedPrior,
      netSupp,
    };
  });

  const resolvedCustKey = normalizeArabicSearch(resolvedCustomerName);
  const mergeTarget = state.invoices.find(
    (inv) =>
      inv.id !== invoiceId &&
      inv.date === newDateISO &&
      normalizeArabicSearch(inv.customerName) === resolvedCustKey
  );

  let nextInvoices: CustomerInvoice[];
  let mergedTargetId: string | null = null;
  if (mergeTarget) {
    mergedTargetId = mergeTarget.id;
    const combinedLines = [...mergeTarget.lines, ...newLines];
    const mergedStep = mergeTarget.roundingStep ?? activeStep;
    const mergedNote = [mergeTarget.note, newNote !== undefined ? newNote.trim() : oldInv.note]
      .filter(Boolean)
      .join(' · ') || undefined;
    nextInvoices = state.invoices
      .filter((inv) => inv.id !== invoiceId)
      .map((inv) =>
        inv.id === mergeTarget.id
          ? {
              ...inv,
              note: mergedNote,
              lines: combinedLines,
              total: applyHarajRounding(combinedLines.reduce((s, l) => s + l.net, 0), mergedStep),
            }
          : inv
      );
  } else {
    nextInvoices = state.invoices.map((inv) => {
      if (inv.id !== invoiceId) return inv;
      return {
        ...inv,
        customerName: resolvedCustomerName,
        date: newDateISO,
        harajRatePct: defaultInvRate,
        roundingStep: activeStep,
        note: newNote !== undefined ? newNote.trim() || undefined : inv.note,
        lines: newLines,
        total: applyHarajRounding(newLines.reduce((s, l) => s + l.net, 0), activeStep),
      };
    });
  }

  let nextVouchers =
    customerChanged || mergedTargetId
      ? state.vouchers.map((v) => {
          const sameParty = normalizeArabicSearch(v.partyName) === resolvedCustKey;
          let changed = false;
          const allocations = (v.allocations || []).map((a) => {
            if (a.targetType === 'invoice' && a.targetId === invoiceId) {
              if (!sameParty) {
                changed = true;
                return { targetType: 'unallocated' as const, amount: a.amount, discount: 0 };
              }
              if (mergedTargetId) {
                changed = true;
                return { ...a, targetId: mergedTargetId };
              }
            }
            return a;
          });
          return changed ? { ...v, allocations } : v;
        })
      : [...state.vouchers];

  const accounts = getCashAccounts(state);
  const syncedSessions = nextSessions.map((sess) => {
    if (!affectedSessionIds.has(sess.id)) return sess;
    const advV = findSessionAdvanceVoucher(nextVouchers, sess);
    if (!advV) return sess;
    const res = syncSessionAdvanceVoucher(nextVouchers, accounts, sess, advV.amount, advV.cashAccountId);
    nextVouchers = res.vouchers;
    return res.session;
  });

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    supplierSessions: syncedSessions,
    vouchers: nextVouchers,
  });
}

export function updateCustomerInvoiceNote(
  state: AppState,
  invoiceId: string,
  note: string
): AppState {
  const cleanNote = note.trim() || undefined;
  return {
    ...state,
    invoices: state.invoices.map((inv) =>
      inv.id === invoiceId ? { ...inv, note: cleanNote } : inv
    ),
  };
}

export function updateSupplierSessionNote(
  state: AppState,
  sessionId: string,
  note: string
): AppState {
  const cleanNote = note.trim() || undefined;
  return {
    ...state,
    supplierSessions: state.supplierSessions.map((s) =>
      s.id === sessionId ? { ...s, note: cleanNote } : s
    ),
  };
}

/**
 * Deletes a Customer Invoice and cleans up linked supplier session items & voucher allocations.
 */
export function deleteCustomerInvoiceAndSync(state: AppState, invoiceId: string): AppState {
  const target = state.invoices.find((i) => i.id === invoiceId);
  if (!target) return state;

  const linkedItemIdsBySession = new Map<string, Set<string>>();
  for (const l of target.lines) {
    if (l.sourceSessionId && l.sourceItemId) {
      if (!linkedItemIdsBySession.has(l.sourceSessionId)) {
        linkedItemIdsBySession.set(l.sourceSessionId, new Set());
      }
      linkedItemIdsBySession.get(l.sourceSessionId)!.add(l.sourceItemId);
    }
  }

  let nextVouchers = state.vouchers.map((v) => ({
    ...v,
    allocations: v.allocations.map((a) =>
      a.targetType === 'invoice' && a.targetId === invoiceId
        ? { targetType: 'unallocated' as const, amount: a.amount, discount: 0 }
        : a
    ),
  }));

  const accounts = getCashAccounts(state);
  const nextSessions = state.supplierSessions
    .map((sess) => {
      const itemIds = linkedItemIdsBySession.get(sess.id);
      if (!itemIds) return sess;
      const remainingItems = sess.items.filter((it) => !itemIds.has(it.id));
      const subTotal = round2(remainingItems.reduce((s, it) => s + it.base, 0));
      const sessRatePct = sess.harajRatePct ?? 4;
      const sessStep = sess.roundingStep ?? 100;
      const haraj4 = sess.customHaraj4
        ? (subTotal > 0 ? round2(Math.max(0, sess.haraj4 || 0)) : 0)
        : round2(subTotal * (sessRatePct / 100));
      const rawBeforePrior = round2(subTotal - haraj4 - (sess.tax || 0));
      const cappedPrior = round2(Math.min(Math.max(0, rawBeforePrior), sess.priorDebtApplied || 0));
      const netSupp = applyHarajRounding(rawBeforePrior - cappedPrior, sessStep);
      let updatedSess: SupplierSession = {
        ...sess,
        items: remainingItems,
        subTotal,
        haraj4,
        priorDebtApplied: cappedPrior,
        netSupp,
      };
      const advV = findSessionAdvanceVoucher(nextVouchers, updatedSess);
      if (advV) {
        const res = syncSessionAdvanceVoucher(nextVouchers, accounts, updatedSess, advV.amount, advV.cashAccountId);
        nextVouchers = res.vouchers;
        updatedSess = res.session;
      }
      return updatedSess;
    })
    .filter((sess) => sess.items.length > 0 || sess.paid > 0 || (sess.advancePaid || 0) > 0);

  return recalculateAllocations({
    ...state,
    invoices: state.invoices.filter((i) => i.id !== invoiceId),
    supplierSessions: nextSessions,
    vouchers: nextVouchers,
  });
}

/**
 * Splits (قسمة) items from a customer invoice to one or more recipient customers,
 * preserving supplier session links so the supplier's breakdown reflects the final buyers.
 */
export function splitCustomerInvoice(
  state: AppState,
  sourceInvoiceId: string,
  splits: Array<{ qty: number; price: number; targetBuyer: string }>
): AppState {
  const sourceInv = state.invoices.find((i) => i.id === sourceInvoiceId);
  if (!sourceInv) return state;

  const sourceStep = sourceInv.roundingStep ?? 100;
  const fallbackRate = sourceInv.harajRatePct ?? getDefaultCustomerHarajPct(state);

  let nextParties = [...state.parties];
  let nextLines = sourceInv.lines.map((l) => ({ ...l }));
  let nextInvoices = [...state.invoices];
  let nextSessions = state.supplierSessions.map((s) => ({
    ...s,
    items: s.items.map((it) => ({ ...it })),
  }));

  const sourceKey = normalizeArabicSearch(sourceInv.customerName);

  for (const sp of splits) {
    const cleanTarget = normalizePartyName(sp.targetBuyer);
    if (!cleanTarget || normalizeArabicSearch(cleanTarget) === sourceKey || sp.qty <= 0 || sp.price <= 0) {
      continue;
    }
    const ensured = ensurePartyExists(nextParties, cleanTarget, 'عميل');
    nextParties = ensured.parties;

    const matchedLineIdx = nextLines.findIndex((l) => l.price === sp.price && l.qty >= sp.qty);
    const activeRatePct =
      matchedLineIdx !== -1
        ? (nextLines[matchedLineIdx].harajRatePct ?? fallbackRate)
        : fallbackRate;

    const base = round2(sp.qty * sp.price);
    const haraj3 = round2(base * (activeRatePct / 100));
    const net = round2(base + haraj3);

    let sourceSessionId: string | undefined;
    let newSourceItemId: string | undefined;
    let matchedNote: string | undefined;
    let supplierLabel = `قسمة من ${sourceInv.customerName}`;

    if (matchedLineIdx !== -1) {
      const matchedLine = nextLines[matchedLineIdx];
      sourceSessionId = matchedLine.sourceSessionId;
      matchedNote = matchedLine.note;
      if (matchedLine.supplierName) {
        supplierLabel = `${matchedLine.supplierName} (ق/${sourceInv.customerName})`;
      }

      const remQty = round2(matchedLine.qty - sp.qty);
      if (remQty <= 0) {
        nextLines.splice(matchedLineIdx, 1);
      } else {
        const remBase = round2(remQty * matchedLine.price);
        const remHaraj3 = round2(remBase * (activeRatePct / 100));
        nextLines[matchedLineIdx] = {
          ...matchedLine,
          qty: remQty,
          base: remBase,
          haraj3: remHaraj3,
          net: round2(remBase + remHaraj3),
        };
      }

      // Sync supplier session breakdown if linked
      if (sourceSessionId) {
        const sess = nextSessions.find((s) => s.id === sourceSessionId);
        if (sess) {
          const sItemIdx = matchedLine.sourceItemId
            ? sess.items.findIndex((it) => it.id === matchedLine.sourceItemId)
            : sess.items.findIndex(
                (it) =>
                  normalizeArabicSearch(it.buyerName) === sourceKey &&
                  it.price === sp.price &&
                  it.qty >= sp.qty
              );
          if (sItemIdx !== -1) {
            const sItem = sess.items[sItemIdx];
            const itemRate = sItem.harajRatePct ?? activeRatePct;
            if (remQty <= 0) {
              sess.items[sItemIdx] = { ...sItem, buyerName: cleanTarget };
              newSourceItemId = sItem.id;
            } else {
              const remBase = round2(remQty * sItem.price);
              const remHaraj3 = round2(remBase * (itemRate / 100));
              sess.items[sItemIdx] = {
                ...sItem,
                qty: remQty,
                base: remBase,
                haraj3: remHaraj3,
                net: round2(remBase + remHaraj3),
              };
              newSourceItemId = createId('sit');
              sess.items.push({
                id: newSourceItemId,
                qty: sp.qty,
                price: sp.price,
                buyerName: cleanTarget,
                base,
                haraj3,
                net,
                harajRatePct: itemRate,
                note: sItem.note,
              });
            }
          } else {
            sourceSessionId = undefined;
          }
        } else {
          sourceSessionId = undefined;
        }
      }
    } else {
      nextLines.push({
        id: createId('lin'),
        supplierName: `قسمة محولة إلى ${cleanTarget}`,
        qty: -sp.qty,
        price: sp.price,
        base: -base,
        haraj3: -haraj3,
        harajRatePct: activeRatePct,
        net: round2(-net),
      });
    }

    // Update source invoice in nextInvoices
    const sIdx = nextInvoices.findIndex((i) => i.id === sourceInvoiceId);
    if (sIdx !== -1) {
      nextInvoices[sIdx] = {
        ...nextInvoices[sIdx],
        lines: nextLines,
        total: Math.max(0, applyHarajRounding(nextLines.reduce((s, l) => s + l.net, 0), sourceStep)),
      };
    }

    // Add to recipient customer's daily invoice
    nextInvoices = addLineToCustomerDailyInvoice(
      nextInvoices,
      cleanTarget,
      sourceInv.date,
      {
        id: createId('lin'),
        supplierName: supplierLabel,
        qty: sp.qty,
        price: sp.price,
        base,
        haraj3,
        net,
        harajRatePct: activeRatePct,
        sourceSessionId,
        sourceItemId: newSourceItemId,
        splitFrom: sourceInv.customerName,
        note: matchedNote,
      },
      sourceInv.customerName,
      sourceStep,
      activeRatePct
    );
  }

  // Clean up source invoice if 100% split away with zero payments/discounts
  nextInvoices = nextInvoices.filter(
    (inv) => !(inv.id === sourceInvoiceId && inv.lines.length === 0 && inv.paid === 0 && inv.discount === 0)
  );

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    supplierSessions: nextSessions,
  });
}

/**
 * Updates a SupplierSession and cleanly reconciles all customer invoice lines linked to it,
 * preserving any payments already made on customer invoices!
 */
export function updateSupplierSessionAndSync(
  state: AppState,
  sessionId: string,
  params: {
    supplierName: string;
    dateISO: string;
    tax: number;
    haraj4?: number;
    customHaraj4?: boolean;
    harajRatePct?: number;
    customerHarajPct?: number;
    roundingStep?: HarajRoundingStep;
    priorDebtApplied?: number;
    advancePaid?: number;
    advanceCashAccountId?: string;
    note?: string;
    items: Array<{ id?: string; qty: number; price: number; buyerName: string; note?: string; harajRatePct?: number }>;
  }
): AppState {
  const existingSess = state.supplierSessions.find((s) => s.id === sessionId);
  if (!existingSess) return state;

  const cleanSupplier = normalizePartyName(params.supplierName) || existingSess.supplierName;
  let nextParties = state.parties;
  nextParties = ensurePartyExists(nextParties, cleanSupplier, 'مورد').parties;
  if ((params.tax || 0) > 0) {
    nextParties = ensureTaxPartyExists(nextParties);
  }

  const sessStep = params.roundingStep ?? existingSess.roundingStep ?? 100;
  const sessRatePct = params.harajRatePct ?? existingSess.harajRatePct ?? 4;
  const defaultCustPct = params.customerHarajPct ?? getDefaultCustomerHarajPct(state);
  const oldItemRateMap = new Map(existingSess.items.map((x) => [x.id, x.harajRatePct]));

  const newItems: SupplierSessionItem[] = params.items.map((it) => {
    const lineRate =
      it.harajRatePct ??
      params.customerHarajPct ??
      (it.id ? oldItemRateMap.get(it.id) : undefined) ??
      defaultCustPct;
    const base = round2(it.qty * it.price);
    const haraj3 = round2(base * (lineRate / 100));
    const net = round2(base + haraj3);
    return {
      id: it.id || createId('sit'),
      qty: it.qty,
      price: it.price,
      buyerName: normalizePartyName(it.buyerName),
      base,
      haraj3,
      net,
      harajRatePct: lineRate,
      note: it.note?.trim() || undefined,
    };
  });

  // Remove old lines linked to this sessionId from customer invoices
  let nextInvoices = state.invoices
    .map((inv) => {
      const filteredLines = inv.lines.filter((l) => l.sourceSessionId !== sessionId);
      if (filteredLines.length === inv.lines.length) return inv;
      const step = inv.roundingStep ?? 100;
      return {
        ...inv,
        lines: filteredLines,
        total: applyHarajRounding(filteredLines.reduce((s, l) => s + l.net, 0), step),
      };
    })
    .filter((inv) => inv.lines.length > 0 || inv.paid > 0 || inv.discount > 0);

  // Add updated lines back
  for (const it of newItems) {
    nextParties = ensurePartyExists(nextParties, it.buyerName, 'عميل').parties;
    nextInvoices = addLineToCustomerDailyInvoice(
      nextInvoices,
      it.buyerName,
      params.dateISO,
      {
        id: createId('lin'),
        supplierName: cleanSupplier,
        qty: it.qty,
        price: it.price,
        base: it.base,
        haraj3: it.haraj3,
        net: it.net,
        harajRatePct: it.harajRatePct,
        sourceSessionId: sessionId,
        sourceItemId: it.id,
        note: it.note,
      },
      '',
      sessStep,
      it.harajRatePct
    );
  }

  const subTotal = round2(newItems.reduce((s, it) => s + it.base, 0));
  const isCustomHaraj =
    params.customHaraj4 !== undefined
      ? params.customHaraj4
      : Boolean(existingSess.customHaraj4);
  const haraj4 = isCustomHaraj
    ? round2(Math.max(0, params.haraj4 ?? existingSess.haraj4 ?? 0))
    : round2(subTotal * (sessRatePct / 100));
  const tax = round2(params.tax || 0);
  const supplierChanged =
    normalizeArabicSearch(cleanSupplier) !== normalizeArabicSearch(existingSess.supplierName);
  const basePrior =
    params.priorDebtApplied !== undefined
      ? Math.max(0, params.priorDebtApplied)
      : supplierChanged
        ? 0
        : existingSess.priorDebtApplied || 0;
  const rawBeforePrior = round2(subTotal - haraj4 - tax);
  const cappedPrior = round2(Math.min(Math.max(0, rawBeforePrior), basePrior));
  const netSupp = applyHarajRounding(rawBeforePrior - cappedPrior, sessStep);

  let updatedSession: SupplierSession = {
    ...existingSess,
    supplierName: cleanSupplier,
    date: params.dateISO,
    tax,
    priorDebtApplied: cappedPrior,
    items: newItems,
    subTotal,
    haraj4,
    customHaraj4: isCustomHaraj || undefined,
    harajRatePct: sessRatePct,
    roundingStep: sessStep,
    note: params.note !== undefined ? params.note.trim() || undefined : existingSess.note,
    netSupp,
  };

  // Detach any non-advance voucher allocations targeting invoices/session whose party no longer matches
  const activeInvoicePartyById = new Map(
    nextInvoices.map((inv) => [inv.id, normalizeArabicSearch(inv.customerName)])
  );
  const cleanSupplierKey = normalizeArabicSearch(cleanSupplier);
  const existingAdvVoucher = findSessionAdvanceVoucher(state.vouchers, existingSess);

  let nextVouchers = state.vouchers.map((v) => {
    if (existingAdvVoucher && v.id === existingAdvVoucher.id) return v;
    const vKey = normalizeArabicSearch(v.partyName);
    let changed = false;
    const allocations = (v.allocations || []).map((a) => {
      if (a.targetType === 'session' && a.targetId === sessionId && vKey !== cleanSupplierKey) {
        changed = true;
        return { targetType: 'unallocated' as const, amount: a.amount, discount: 0 };
      }
      if (a.targetType === 'invoice' && a.targetId) {
        const invParty = activeInvoicePartyById.get(a.targetId);
        if (!invParty || invParty !== vKey) {
          changed = true;
          return { targetType: 'unallocated' as const, amount: a.amount, discount: 0 };
        }
      }
      return a;
    });
    return changed ? { ...v, allocations } : v;
  });

  const targetAdvance =
    params.advancePaid !== undefined
      ? params.advancePaid
      : (existingAdvVoucher?.amount ?? existingSess.advancePaid ?? 0);
  const targetCashBox =
    params.advanceCashAccountId ?? existingAdvVoucher?.cashAccountId ?? existingSess.advanceCashAccountId;

  if (targetAdvance > 0 || existingAdvVoucher || (existingSess.advancePaid || 0) > 0) {
    const syncedAdv = syncSessionAdvanceVoucher(
      nextVouchers,
      getCashAccounts(state),
      updatedSession,
      targetAdvance,
      targetCashBox
    );
    nextVouchers = syncedAdv.vouchers;
    updatedSession = syncedAdv.session;
  }

  const nextSessions = state.supplierSessions.map((s) =>
    s.id === sessionId ? updatedSession : s
  );

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    supplierSessions: nextSessions,
    vouchers: nextVouchers,
  });
}

/**
 * Deletes a SupplierSession and removes its linked customer invoice lines & cleans up vouchers.
 */
export function deleteSupplierSessionAndSync(state: AppState, sessionId: string): AppState {
  const target = state.supplierSessions.find((s) => s.id === sessionId);
  let nextInvoices = state.invoices
    .map((inv) => {
      const remaining = inv.lines.filter((l) => l.sourceSessionId !== sessionId);
      if (remaining.length === inv.lines.length) return inv;
      const step = inv.roundingStep ?? 100;
      return {
        ...inv,
        lines: remaining,
        total: applyHarajRounding(remaining.reduce((s, l) => s + l.net, 0), step),
      };
    })
    .filter((inv) => inv.lines.length > 0 || inv.paid > 0 || inv.discount > 0);

  const advVoucher = target ? findSessionAdvanceVoucher(state.vouchers, target) : undefined;
  const nextVouchers = state.vouchers
    .filter((v) => v.sourceSessionAdvanceId !== sessionId && (!advVoucher || v.id !== advVoucher.id))
    .map((v) => ({
      ...v,
      allocations: v.allocations.map((a) =>
        a.targetType === 'session' && a.targetId === sessionId
          ? { targetType: 'unallocated' as const, amount: a.amount, discount: 0 }
          : a
      ),
    }));

  return recalculateAllocations({
    ...state,
    invoices: nextInvoices,
    supplierSessions: state.supplierSessions.filter((s) => s.id !== sessionId),
    vouchers: nextVouchers,
  });
}

/**
 * Builds automatic smart voucher allocations so excess payment cascades to other open items
 * or becomes an explicit unallocated credit instead of vanishing!
 */
export function buildVoucherAllocations(
  state: AppState,
  params: {
    kind: 'قبض' | 'صرف';
    partyName: string;
    amount: number;
    applyRemainingDiscount: boolean;
    excessMode?: VoucherExcessMode;
    preferredTarget?: { targetType: 'invoice' | 'session' | 'opening'; targetId?: string };
    preferredTargets?: Array<{ targetType: 'invoice' | 'session' | 'opening'; targetId?: string }>;
    explicitAllocations?: Array<{
      targetType: 'invoice' | 'session' | 'opening';
      targetId?: string;
      amount: number;
      discount: number;
    }>;
    unallocatedOnly?: boolean;
  }
): {
  allocations: VoucherAllocation[];
  discountAmount: number;
  excessMode: VoucherExcessMode;
  excessDiscount: number;
} {
  const searchKey = normalizeArabicSearch(params.partyName);
  const desiredExcessMode: VoucherExcessMode =
    params.excessMode === 'discount' ? 'discount' : 'credit';
  let remainingCash = round2(Math.max(0, params.amount));
  let totalDiscount = 0;
  const allocations: VoucherAllocation[] = [];

  if (params.unallocatedOnly) {
    if (remainingCash > 0) {
      allocations.push({
        targetType: 'unallocated',
        amount: remainingCash,
        discount: 0,
      });
    }
    return {
      allocations,
      discountAmount: 0,
      excessMode: 'credit',
      excessDiscount: 0,
    };
  }

  const party = state.parties.find((p) => normalizeArabicSearch(p.name) === searchKey);

  const getTargetRem = (ref: {
    targetType: 'invoice' | 'session' | 'opening';
    targetId?: string;
  }): number => {
    if (ref.targetType === 'invoice' && ref.targetId) {
      const inv = state.invoices.find((i) => i.id === ref.targetId);
      return inv ? getInvoiceRemaining(inv) : 0;
    }
    if (ref.targetType === 'session' && ref.targetId) {
      const sess = state.supplierSessions.find((s) => s.id === ref.targetId);
      return sess ? getSessionRemaining(sess) : 0;
    }
    if (ref.targetType === 'opening' && party) {
      return params.kind === 'قبض'
        ? getPartyOpeningRemaining(party)
        : getPartyOpeningCreditRemaining(party);
    }
    return 0;
  };

  if (params.explicitAllocations && params.explicitAllocations.length > 0) {
    for (const ex of params.explicitAllocations) {
      const targetRem = getTargetRem(ex);
      const maxCashForTarget = targetRem > 0 ? round2(Math.min(targetRem, ex.amount || 0)) : 0;
      const pay = round2(Math.min(remainingCash, Math.max(0, maxCashForTarget)));
      const maxDiscForTarget = round2(Math.max(0, targetRem - pay));
      const disc = round2(Math.min(maxDiscForTarget, Math.max(0, ex.discount || 0)));
      remainingCash = round2(remainingCash - pay);
      totalDiscount = round2(totalDiscount + disc);
      if (pay > 0 || disc > 0) {
        allocations.push({
          targetType: ex.targetType,
          targetId: ex.targetId,
          amount: pay,
          discount: disc,
        });
      }
    }
    if (remainingCash > 0) {
      if (desiredExcessMode === 'discount' && allocations.length > 0) {
        return {
          allocations,
          discountAmount: totalDiscount,
          excessMode: 'discount',
          excessDiscount: remainingCash,
        };
      }
      allocations.push({
        targetType: 'unallocated',
        amount: remainingCash,
        discount: 0,
      });
    }
    return {
      allocations,
      discountAmount: totalDiscount,
      excessMode: 'credit',
      excessDiscount: 0,
    };
  }

  const prefList: Array<{ targetType: 'invoice' | 'session' | 'opening'; targetId?: string }> =
    params.preferredTargets && params.preferredTargets.length > 0
      ? params.preferredTargets
      : params.preferredTarget
        ? [params.preferredTarget]
        : [];

  const isSameTarget = (
    a: { targetType: 'invoice' | 'session' | 'opening'; targetId?: string },
    b: { targetType: 'invoice' | 'session' | 'opening'; targetId?: string }
  ) => a.targetType === b.targetType && (a.targetId || '') === (b.targetId || '');

  const orderedTargets: Array<{ targetType: 'invoice' | 'session' | 'opening'; targetId?: string; rem: number }> = [];

  if (params.kind === 'قبض') {
    const openInvoices = state.invoices
      .filter((i) => normalizeArabicSearch(i.customerName) === searchKey && getInvoiceRemaining(i) > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    const allAvailable: Array<{ targetType: 'invoice' | 'opening'; targetId?: string; rem: number }> = [];
    for (const inv of openInvoices) {
      allAvailable.push({ targetType: 'invoice', targetId: inv.id, rem: getInvoiceRemaining(inv) });
    }
    if (party && getPartyOpeningRemaining(party) > 0) {
      allAvailable.push({ targetType: 'opening', rem: getPartyOpeningRemaining(party) });
    }

    for (const pref of prefList) {
      const matched = allAvailable.find((t) => isSameTarget(t, pref));
      if (matched && !orderedTargets.some((t) => isSameTarget(t, matched))) {
        orderedTargets.push(matched);
      }
    }
    for (const t of allAvailable) {
      if (!orderedTargets.some((x) => isSameTarget(x, t))) {
        orderedTargets.push(t);
      }
    }
  } else {
    const openSessions = state.supplierSessions
      .filter((s) => normalizeArabicSearch(s.supplierName) === searchKey && getSessionRemaining(s) > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    const allAvailable: Array<{ targetType: 'session' | 'opening'; targetId?: string; rem: number }> = [];
    for (const s of openSessions) {
      allAvailable.push({ targetType: 'session', targetId: s.id, rem: getSessionRemaining(s) });
    }
    if (party && getPartyOpeningCreditRemaining(party) > 0) {
      allAvailable.push({ targetType: 'opening', rem: getPartyOpeningCreditRemaining(party) });
    }

    for (const pref of prefList) {
      const matched = allAvailable.find((t) => isSameTarget(t, pref));
      if (matched && !orderedTargets.some((t) => isSameTarget(t, matched))) {
        orderedTargets.push(matched);
      }
    }
    for (const t of allAvailable) {
      if (!orderedTargets.some((x) => isSameTarget(x, t))) {
        orderedTargets.push(t);
      }
    }
  }

  const selectedCount = prefList.filter((p) => orderedTargets.some((t) => isSameTarget(t, p))).length;
  const discountTargetIdx = orderedTargets.length > 0 ? Math.max(0, (selectedCount > 0 ? selectedCount : 1) - 1) : -1;

  for (let idx = 0; idx < orderedTargets.length; idx++) {
    const t = orderedTargets[idx];
    const isDiscountHolder = params.applyRemainingDiscount && idx === discountTargetIdx;
    if (remainingCash <= 0 && !isDiscountHolder) {
      if (idx > discountTargetIdx || !params.applyRemainingDiscount) break;
      continue;
    }

    const pay = round2(Math.min(remainingCash, t.rem));
    remainingCash = round2(remainingCash - pay);
    let disc = 0;
    if (isDiscountHolder) {
      disc = round2(Math.max(0, t.rem - pay));
      totalDiscount = round2(totalDiscount + disc);
    }
    if (pay > 0 || disc > 0) {
      allocations.push({
        targetType: t.targetType,
        targetId: t.targetId,
        amount: pay,
        discount: disc,
      });
    }
    if (isDiscountHolder) {
      break;
    }
  }

  if (remainingCash > 0) {
    if (desiredExcessMode === 'discount' && allocations.length > 0) {
      return {
        allocations,
        discountAmount: totalDiscount,
        excessMode: 'discount',
        excessDiscount: remainingCash,
      };
    }
    allocations.push({
      targetType: 'unallocated',
      amount: remainingCash,
      discount: 0,
    });
  }

  return {
    allocations,
    discountAmount: totalDiscount,
    excessMode: 'credit',
    excessDiscount: 0,
  };
}

/**
 * Generates an accurate, zero-double-counting chronological statement ledger.
 * Uses exact party matching when a party is selected, or substring filter when searching.
 */
export function buildDetailedStatement(
  state: AppState,
  options: {
    nameQuery: string;
    exactParty?: boolean;
    fromISO: string;
    toISO: string;
    hideSensitiveDetails?: boolean;
  }
): {
  prevBalance: number;
  totalDebits: number;
  totalReceipts: number;
  totalPayments: number;
  totalDiscounts: number;
  finalBalance: number;
  rows: StatementLedgerRow[];
} {
  const q = normalizeArabicSearch(options.nameQuery);
  const hideSensitive = Boolean(options.hideSensitiveDetails);
  const supplierNamesSet = hideSensitive
    ? new Set([
        ...state.parties.filter((p) => p.type === 'مورد').map((p) => normalizeArabicSearch(p.name)),
        ...state.supplierSessions.map((s) => normalizeArabicSearch(s.supplierName)),
      ])
    : new Set<string>();

  const matchesParty = (candidate: string) => {
    if (!q) return true;
    const c = normalizeArabicSearch(candidate);
    return options.exactParty ? c === q : c.includes(q);
  };

  interface RawEvent {
    date: string;
    order: number;
    kindLabel: string;
    partyName: string;
    description: string;
    debit: number;
    receipt: number;
    payment: number;
    discount: number;
    excessDiscount: number;
    refType: 'opening' | 'invoice' | 'session' | 'voucher' | 'journal';
    refId?: string;
    idSuffix?: string;
  }

  const events: RawEvent[] = [];

  for (const p of state.parties) {
    if (!matchesParty(p.name)) continue;
    if ((p.openingBalance || 0) !== 0) {
      events.push({
        date: p.openingDate || '0000-01-01',
        order: 0,
        kindLabel: 'رصيد افتتاحي',
        partyName: p.name,
        description: p.openingBalance > 0 ? 'رصيد سابق عليه' : 'رصيد سابق له',
        debit: p.openingBalance > 0 ? p.openingBalance : 0,
        receipt: p.openingBalance < 0 ? Math.abs(p.openingBalance) : 0,
        payment: 0,
        discount: 0,
        excessDiscount: 0,
        refType: 'opening',
        refId: p.id,
      });
    }
  }

  for (const inv of state.invoices) {
    if (!matchesParty(inv.customerName)) continue;

    const totalHaraj = round2(inv.lines.reduce((s, l) => s + (l.haraj3 || 0), 0));
    const linesDesc =
      inv.lines.length > 0
        ? inv.lines
            .map((l, idx) => {
              const lineNote = l.note?.trim();
              if (hideSensitive) {
                const isSupplierSrc = Boolean(
                  l.sourceSessionId ||
                    l.splitFrom ||
                    supplierNamesSet.has(normalizeArabicSearch(l.supplierName))
                );
                const label = lineNote
                  ? lineNote
                  : !isSupplierSrc && l.supplierName && l.supplierName !== 'بيع مباشر'
                    ? l.supplierName
                    : `${idx + 1})`;
                return `${label} (${l.qty}×${formatNum(l.price)}=${formatNum(l.base)})`;
              }
              const baseLabel = l.supplierName || 'مبيعات';
              const fullLabel = lineNote ? `${baseLabel} [${lineNote}]` : baseLabel;
              return `${fullLabel} (${l.qty}×${formatNum(l.price)}=${formatNum(l.base)})`;
            })
            .join(' | ')
        : 'فاتورة مبيعات';
    const harajPart = inv.lines.length > 0 && totalHaraj > 0 ? ` + حراج ${formatNum(totalHaraj)}` : '';
    const desc = inv.note
      ? `${linesDesc}${harajPart} · [البيان: ${inv.note}]`
      : `${linesDesc}${harajPart}`;

    events.push({
      date: inv.date,
      order: 1,
      kindLabel: 'فاتورة مبيعات',
      partyName: inv.customerName + (!hideSensitive && inv.splitFrom ? ` (ق/${inv.splitFrom})` : ''),
      description: desc,
      debit: inv.total || 0,
      receipt: 0,
      payment: 0,
      discount: 0,
      excessDiscount: 0,
      refType: 'invoice',
      refId: inv.id,
    });
  }

  for (const sess of state.supplierSessions) {
    if (matchesParty(sess.supplierName)) {
      const creditTotal = round2((sess.netSupp || 0) + (sess.priorDebtApplied || 0));
      const baseDesc = hideSensitive
        ? `إجمالي ${formatNum(sess.subTotal)} - العمولة (${formatNum(sess.haraj4)}) - ضريبة (${formatNum(sess.tax)}) = صافي ${formatNum(creditTotal)}`
        : `إجمالي ${formatNum(sess.subTotal)} - 4% (${formatNum(sess.haraj4)}) - ضريبة (${formatNum(sess.tax)}) = صافي ${formatNum(creditTotal)}`;
      const desc = sess.note ? `${baseDesc} · [البيان: ${sess.note}]` : baseDesc;
      events.push({
        date: sess.date,
        order: 2,
        kindLabel: 'توريد مورد',
        partyName: sess.supplierName,
        description: desc,
        debit: 0,
        receipt: creditTotal,
        payment: 0,
        discount: 0,
        excessDiscount: 0,
        refType: 'session',
        refId: sess.id,
      });
    }
    if ((sess.tax || 0) > 0 && matchesParty(TAX_ACCOUNT_NAME)) {
      events.push({
        date: sess.date,
        order: 2,
        kindLabel: 'ضريبة توريد',
        partyName: TAX_ACCOUNT_NAME,
        description: `ضريبة مستقطعة من فاتورة المورد: ${sess.supplierName}`,
        debit: 0,
        receipt: sess.tax,
        payment: 0,
        discount: 0,
        excessDiscount: 0,
        refType: 'session',
        refId: `${sess.id}_tax`,
      });
    }
  }

  for (const v of state.vouchers) {
    if (!matchesParty(v.partyName)) continue;
    const isReceipt = v.kind === 'قبض';
    const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
    const isForeign = Boolean(v.currency && v.currency !== LOCAL_CURRENCY && (v.foreignAmount || 0) > 0);
    const fxNote = isForeign
      ? `(${formatNum(v.foreignAmount || 0)} ${v.currency} × ${formatNum(v.exchangeRate || 1)})`
      : '';
    const vParty = state.parties.find(
      (p) => normalizeArabicSearch(p.name) === normalizeArabicSearch(v.partyName)
    );
    const isUnallocatedOnly =
      excessDisc <= 0 &&
      (v.allocations || []).length > 0 &&
      (v.allocations || []).every((a) => a.targetType === 'unallocated');
    const isExpenseOnlyAccount =
      vParty?.type === 'حسابات أخرى' && vParty.isOperatingExpense !== false;
    const unallocTag =
      isUnallocatedOnly && !isTaxPartyName(v.partyName) && !isExpenseOnlyAccount
        ? isReceipt
          ? 'رصيد دائن (له) في الحساب'
          : 'دفعة على الحساب'
        : '';
    const discTag =
      (v.discountAmount || 0) > 0
        ? isReceipt
          ? `خصم مسموح به: ${formatNum(v.discountAmount)}`
          : `خصم مكتسب: ${formatNum(v.discountAmount)}`
        : '';
    const excessTag =
      excessDisc > 0
        ? isReceipt
          ? `خصم مكتسب (فرق زيادة): ${formatNum(excessDisc)}`
          : `خصم مسموح به (فرق زيادة): ${formatNum(excessDisc)}`
        : '';
    const baseDesc = v.note || (isReceipt ? 'سند قبض نقدي' : 'سند صرف نقدي');
    const descParts = [
      baseDesc,
      fxNote,
      discTag ? `[${discTag}]` : '',
      excessTag ? `[${excessTag}]` : '',
      unallocTag ? `[${unallocTag}]` : '',
    ].filter(Boolean);
    events.push({
      date: v.date,
      order: 3,
      kindLabel: `سند ${v.kind}`,
      partyName: v.partyName,
      description: descParts.join(' · '),
      debit: !isReceipt ? v.amount || 0 : 0,
      receipt: isReceipt ? v.amount || 0 : 0,
      payment: !isReceipt ? v.amount || 0 : 0,
      discount: v.discountAmount || 0,
      excessDiscount: excessDisc,
      refType: 'voucher',
      refId: v.id,
    });
  }

  for (const j of state.journalEntries || []) {
    const rawNote = (j.note || '').trim();
    if (matchesParty(j.fromPartyName)) {
      const toNorm = normalizeArabicSearch(j.toPartyName);
      const noteMentionsOpposite =
        toNorm.length >= 2 && normalizeArabicSearch(rawNote).includes(toNorm);
      const safeDesc = !rawNote || noteMentionsOpposite ? 'سند قيد مدين (عليه)' : rawNote;
      events.push({
        date: j.date,
        order: 4,
        kindLabel: 'سند قيد (مدين)',
        partyName: j.fromPartyName,
        description: safeDesc,
        debit: j.amount || 0,
        receipt: 0,
        payment: j.amount || 0,
        discount: 0,
        excessDiscount: 0,
        refType: 'journal',
        refId: j.id,
        idSuffix: 'from',
      });
    }
    if (matchesParty(j.toPartyName)) {
      const fromNorm = normalizeArabicSearch(j.fromPartyName);
      const noteMentionsOpposite =
        fromNorm.length >= 2 && normalizeArabicSearch(rawNote).includes(fromNorm);
      const safeDesc = !rawNote || noteMentionsOpposite ? 'سند قيد دائن (له)' : rawNote;
      events.push({
        date: j.date,
        order: 4,
        kindLabel: 'سند قيد (دائن)',
        partyName: j.toPartyName,
        description: safeDesc,
        debit: 0,
        receipt: j.amount || 0,
        payment: 0,
        discount: 0,
        excessDiscount: 0,
        refType: 'journal',
        refId: j.id,
        idSuffix: 'to',
      });
    }
  }

  events.sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return a.order - b.order;
  });

  let prevBalance = 0;
  let totalDebits = 0;
  let totalReceipts = 0;
  let totalPayments = 0;
  let totalDiscounts = 0;
  const rows: StatementLedgerRow[] = [];

  for (const ev of events) {
    const isPaymentVoucher = ev.refType === 'voucher' && ev.kindLabel === 'سند صرف';
    const delta = isPaymentVoucher
      ? round2(ev.debit + ev.discount - ev.receipt - ev.excessDiscount)
      : round2(ev.debit - ev.receipt - ev.discount + ev.excessDiscount);

    if (options.fromISO && ev.date < options.fromISO) {
      prevBalance = round2(prevBalance + delta);
      continue;
    }
    if (options.toISO && ev.date > options.toISO) {
      continue;
    }

    totalDebits = round2(totalDebits + (ev.refType === 'invoice' ? ev.debit : 0));
    if (ev.refType === 'voucher') {
      if (ev.kindLabel === 'سند قبض') totalReceipts = round2(totalReceipts + ev.receipt);
      else totalPayments = round2(totalPayments + ev.payment);
    } else if (ev.refType === 'journal') {
      if (ev.receipt > 0) totalReceipts = round2(totalReceipts + ev.receipt);
      else if (ev.payment > 0) totalPayments = round2(totalPayments + ev.payment);
    }
    totalDiscounts = round2(totalDiscounts + ev.discount + ev.excessDiscount);

    const prevRun = rows.length > 0 ? rows[rows.length - 1].runningBalance : prevBalance;
    const runningBalance = round2(prevRun + delta);

    rows.push({
      id: `${ev.refType}_${ev.idSuffix ? `${ev.idSuffix}_` : ''}${ev.refId || rows.length}`,
      date: ev.date,
      kindLabel: ev.kindLabel,
      partyName: ev.partyName,
      description: ev.description,
      debit: ev.debit,
      credit: ev.receipt,
      discount: round2(ev.discount + ev.excessDiscount),
      runningBalance,
      refType: ev.refType,
      refId: ev.refId,
    });
  }

  const finalBalance = rows.length > 0 ? rows[rows.length - 1].runningBalance : prevBalance;

  return {
    prevBalance,
    totalDebits,
    totalReceipts,
    totalPayments,
    totalDiscounts,
    finalBalance,
    rows,
  };
}

/**
 * Computes exact profit breakdown (4% + 3% + rounding diffs + earned discounts - allowed discounts - operating expenses).
 */
export function computeProfitBreakdown(state: AppState, fromISO = '', toISO = ''): ProfitBreakdown {
  let suppComm4 = 0;
  let supplierRoundingDiff = 0;
  let taxCollected = 0;
  for (const s of state.supplierSessions) {
    if (!isDateInRange(s.date, fromISO, toISO)) continue;
    suppComm4 = round2(suppComm4 + (s.haraj4 || 0));
    taxCollected = round2(taxCollected + (s.tax || 0));
    const exactNet = round2((s.subTotal || 0) - (s.haraj4 || 0) - (s.tax || 0) - (s.priorDebtApplied || 0));
    supplierRoundingDiff = round2(supplierRoundingDiff + (exactNet - (s.netSupp || 0)));
  }

  let custComm3 = 0;
  let customerRoundingDiff = 0;
  for (const inv of state.invoices) {
    if (!isDateInRange(inv.date, fromISO, toISO)) continue;
    if (inv.lines.length > 0) {
      let rawExactWithHaraj = 0;
      for (const l of inv.lines) {
        custComm3 = round2(custComm3 + (l.haraj3 || 0));
        rawExactWithHaraj = round2(rawExactWithHaraj + (l.base || 0) + (l.haraj3 || 0));
      }
      customerRoundingDiff = round2(customerRoundingDiff + ((inv.total || 0) - rawExactWithHaraj));
    }
  }

  let allowedToCustomers = 0;
  let allowedOnSuppliers = 0;
  let earnedFromSuppliers = 0;
  let earnedFromCustomers = 0;
  let otherExpenses = 0;
  let taxPaid = 0;
  const otherAccountNames = new Set(
    state.parties
      .filter(
        (p) =>
          p.type === 'حسابات أخرى' &&
          !isTaxPartyName(p.name) &&
          p.isOperatingExpense !== false
      )
      .map((p) => normalizeArabicSearch(p.name))
  );

  for (const v of state.vouchers) {
    if (!isDateInRange(v.date, fromISO, toISO)) continue;
    const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
    if (v.kind === 'قبض') {
      allowedToCustomers = round2(allowedToCustomers + (v.discountAmount || 0));
      earnedFromCustomers = round2(earnedFromCustomers + excessDisc);
    } else {
      earnedFromSuppliers = round2(earnedFromSuppliers + (v.discountAmount || 0));
      allowedOnSuppliers = round2(allowedOnSuppliers + excessDisc);
      if (isTaxPartyName(v.partyName)) {
        taxPaid = round2(taxPaid + (v.amount || 0));
      } else if (otherAccountNames.has(normalizeArabicSearch(v.partyName))) {
        otherExpenses = round2(otherExpenses + (v.amount || 0));
      }
    }
  }

  const totalEarnedDiscounts = round2(earnedFromSuppliers + earnedFromCustomers);
  const totalAllowedDiscounts = round2(allowedToCustomers + allowedOnSuppliers);
  const taxBalanceDue = getTaxAccountBalance(state);
  const grossCommissions = round2(suppComm4 + custComm3);
  const netRoundingDiff = round2(supplierRoundingDiff + customerRoundingDiff);
  const netProfit = round2(
    grossCommissions + netRoundingDiff + totalEarnedDiscounts - totalAllowedDiscounts - otherExpenses
  );

  // Deduplicate by normalizeArabicSearch across parties using single-pass balance map
  const balMap = buildPartyBalancesMap(state);
  const seenCust = new Set<string>();
  let totalCustomerDue = 0;
  for (const p of state.parties) {
    if (p.type !== 'عميل') continue;
    const key = normalizeArabicSearch(p.name);
    if (seenCust.has(key)) continue;
    seenCust.add(key);
    const b = balMap.get(key) || 0;
    if (b > 0) totalCustomerDue = round2(totalCustomerDue + b);
  }

  const seenSupp = new Set<string>();
  let totalSupplierDue = 0;
  for (const p of state.parties) {
    if (p.type !== 'مورد') continue;
    const key = normalizeArabicSearch(p.name);
    if (seenSupp.has(key)) continue;
    seenSupp.add(key);
    const b = balMap.get(key) || 0;
    if (b < 0) totalSupplierDue = round2(totalSupplierDue + Math.abs(b));
  }

  return {
    suppComm4,
    custComm3,
    grossCommissions,
    supplierRoundingDiff,
    customerRoundingDiff,
    netRoundingDiff,
    customerDiscounts: totalAllowedDiscounts,
    supplierDiscounts: totalEarnedDiscounts,
    earnedFromSuppliers,
    earnedFromCustomers,
    totalEarnedDiscounts,
    allowedToCustomers,
    allowedOnSuppliers,
    totalAllowedDiscounts,
    otherExpenses,
    taxCollected,
    taxPaid,
    taxBalanceDue,
    netProfit,
    totalCustomerDue,
    totalSupplierDue,
  };
}

export type PeriodPreset = 'daily' | 'monthly' | 'yearly' | 'all';

export function getPeriodRangeISO(
  preset: PeriodPreset,
  refISO: string = todayISO()
): { fromISO: string; toISO: string } {
  if (preset === 'all') {
    return { fromISO: '', toISO: '' };
  }
  const base = /^\d{4}-\d{2}-\d{2}$/.test(refISO) ? refISO : todayISO();
  if (preset === 'daily') {
    return { fromISO: base, toISO: base };
  }
  const [y, m] = base.split('-');
  if (preset === 'monthly') {
    const lastDay = new Date(Number(y), Number(m), 0).getDate();
    return {
      fromISO: `${y}-${m}-01`,
      toISO: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  // yearly
  return {
    fromISO: `${y}-01-01`,
    toISO: `${y}-12-31`,
  };
}

export function getTrashCount(state: AppState): number {
  const t = state.trash;
  if (!t) return 0;
  return (
    (t.parties?.length || 0) +
    (t.invoices?.length || 0) +
    (t.supplierSessions?.length || 0) +
    (t.vouchers?.length || 0) +
    (t.journalEntries?.length || 0) +
    (t.cashTransfers?.length || 0)
  );
}

export function createCashTransfer(
  state: AppState,
  params: {
    date: string;
    fromCashAccountId: string;
    toCashAccountId: string;
    fromCurrency: string;
    toCurrency: string;
    fromAmount: number;
    toAmount: number;
    exchangeRate?: number;
    note?: string;
  }
): AppState {
  const fromAmt = round2(Math.max(0, params.fromAmount));
  const toAmt = round2(Math.max(0, params.toAmount));
  if (fromAmt <= 0 || toAmt <= 0) return state;
  const computedRate =
    params.exchangeRate && params.exchangeRate > 0
      ? round2(params.exchangeRate)
      : round2(toAmt / fromAmt);

  const entry: CashTransfer = {
    id: createId('ctr'),
    date: params.date || todayISO(),
    fromCashAccountId: params.fromCashAccountId || MAIN_CASH_ACCOUNT_ID,
    toCashAccountId: params.toCashAccountId || MAIN_CASH_ACCOUNT_ID,
    fromCurrency: params.fromCurrency || LOCAL_CURRENCY,
    toCurrency: params.toCurrency || LOCAL_CURRENCY,
    fromAmount: fromAmt,
    toAmount: toAmt,
    exchangeRate: computedRate,
    note: (params.note || '').trim(),
  };

  return {
    ...state,
    cashTransfers: [...(state.cashTransfers || []), entry],
  };
}

export function archiveCashTransferToTrash(state: AppState, transferId: string): AppState {
  const list = state.cashTransfers || [];
  const target = list.find((t) => t.id === transferId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  const prevTransfers = trash.cashTransfers || [];
  return {
    ...state,
    cashTransfers: list.filter((t) => t.id !== transferId),
    trash: {
      ...trash,
      cashTransfers: [target, ...prevTransfers.filter((t) => t.id !== transferId)],
    },
  };
}

export function restoreCashTransferFromTrash(state: AppState, transferId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const prevTransfers = trash.cashTransfers || [];
  const target = prevTransfers.find((t) => t.id === transferId);
  if (!target) return state;
  return {
    ...state,
    cashTransfers: [...(state.cashTransfers || []).filter((t) => t.id !== transferId), target],
    trash: {
      ...trash,
      cashTransfers: prevTransfers.filter((t) => t.id !== transferId),
    },
  };
}

export function archiveJournalToTrash(state: AppState, journalId: string): AppState {
  const list = state.journalEntries || [];
  const target = list.find((j) => j.id === journalId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  const prevJournals = trash.journalEntries || [];
  return recalculateAllocations({
    ...state,
    journalEntries: list.filter((j) => j.id !== journalId),
    trash: {
      ...trash,
      journalEntries: [target, ...prevJournals.filter((j) => j.id !== journalId)],
    },
  });
}

export function restoreJournalFromTrash(state: AppState, journalId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const prevJournals = trash.journalEntries || [];
  const target = prevJournals.find((j) => j.id === journalId);
  if (!target) return state;
  let nextParties = ensurePartyExists(state.parties, target.fromPartyName, 'عميل').parties;
  nextParties = ensurePartyExists(nextParties, target.toPartyName, 'عميل').parties;
  return recalculateAllocations({
    ...state,
    parties: nextParties,
    journalEntries: [...(state.journalEntries || []).filter((j) => j.id !== journalId), target],
    trash: {
      ...trash,
      journalEntries: prevJournals.filter((j) => j.id !== journalId),
    },
  });
}

export function archivePartyToTrash(state: AppState, partyId: string): AppState {
  const target = state.parties.find((p) => p.id === partyId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  return recalculateAllocations({
    ...state,
    parties: state.parties.filter((p) => p.id !== partyId),
    trash: {
      ...trash,
      parties: [target, ...trash.parties.filter((p) => p.id !== partyId)],
    },
  });
}

export function archiveInvoiceToTrash(state: AppState, invoiceId: string): AppState {
  const target = state.invoices.find((i) => i.id === invoiceId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  const next = deleteCustomerInvoiceAndSync(state, invoiceId);
  return {
    ...next,
    trash: {
      ...trash,
      invoices: [target, ...trash.invoices.filter((i) => i.id !== invoiceId)],
    },
  };
}

export function archiveSessionToTrash(state: AppState, sessionId: string): AppState {
  const target = state.supplierSessions.find((s) => s.id === sessionId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  const linkedAdvVoucher = findSessionAdvanceVoucher(state.vouchers, target);
  const next = deleteSupplierSessionAndSync(state, sessionId);
  return {
    ...next,
    trash: {
      ...trash,
      supplierSessions: [target, ...trash.supplierSessions.filter((s) => s.id !== sessionId)],
      vouchers: linkedAdvVoucher
        ? [linkedAdvVoucher, ...trash.vouchers.filter((v) => v.id !== linkedAdvVoucher.id)]
        : trash.vouchers,
    },
  };
}

export function archiveVoucherToTrash(state: AppState, voucherId: string): AppState {
  const target = state.vouchers.find((v) => v.id === voucherId);
  if (!target) return state;
  const trash = state.trash || getEmptyTrash();
  const next = recalculateAllocations({
    ...state,
    vouchers: state.vouchers.filter((v) => v.id !== voucherId),
  });
  return {
    ...next,
    trash: {
      ...trash,
      vouchers: [target, ...trash.vouchers.filter((v) => v.id !== voucherId)],
    },
  };
}

export function restorePartyFromTrash(state: AppState, partyId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const target = trash.parties.find((p) => p.id === partyId);
  if (!target) return state;
  const exists = state.parties.some(
    (p) => normalizePartyName(p.name) === normalizePartyName(target.name)
  );
  return recalculateAllocations({
    ...state,
    parties: exists ? state.parties : [...state.parties, target],
    trash: {
      ...trash,
      parties: trash.parties.filter((p) => p.id !== partyId),
    },
  });
}

export function restoreInvoiceFromTrash(state: AppState, invoiceId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const target = trash.invoices.find((i) => i.id === invoiceId);
  if (!target) return state;
  const nextParties = ensurePartyExists(state.parties, target.customerName, 'عميل').parties;
  const sessionById = new Map(state.supplierSessions.map((s) => [s.id, s]));

  // Clean stale sourceSessionId / sourceItemId references that were already removed from supplierSessions
  const sanitizedLines = target.lines.map((l) => {
    if (!l.sourceSessionId) return l;
    const sess = sessionById.get(l.sourceSessionId);
    const hasItem = Boolean(
      sess && l.sourceItemId && sess.items.some((it) => it.id === l.sourceItemId && !it.archivedBuyerInvoice)
    );
    if (!hasItem) {
      return { ...l, sourceSessionId: undefined, sourceItemId: undefined };
    }
    return l;
  });

  const targetKey = normalizeArabicSearch(target.customerName);
  const existingSameDayIdx = state.invoices.findIndex(
    (inv) => inv.date === target.date && normalizeArabicSearch(inv.customerName) === targetKey
  );

  let nextInvoices: CustomerInvoice[];
  if (existingSameDayIdx !== -1) {
    const existing = state.invoices[existingSameDayIdx];
    const step = existing.roundingStep ?? target.roundingStep ?? 100;
    const mergedLines = [...existing.lines, ...sanitizedLines];
    nextInvoices = state.invoices.map((inv, idx) =>
      idx === existingSameDayIdx
        ? {
            ...inv,
            lines: mergedLines,
            total: applyHarajRounding(mergedLines.reduce((s, l) => s + l.net, 0), step),
          }
        : inv
    );
  } else {
    nextInvoices = [...state.invoices, { ...target, lines: sanitizedLines }];
  }

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    trash: {
      ...trash,
      invoices: trash.invoices.filter((i) => i.id !== invoiceId),
    },
  });
}

export function restoreSessionFromTrash(state: AppState, sessionId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const target = trash.supplierSessions.find((s) => s.id === sessionId);
  if (!target) return state;

  let nextParties = ensurePartyExists(state.parties, target.supplierName, 'مورد').parties;
  let nextInvoices = [...state.invoices];

  for (const item of target.items) {
    if (!normalizePartyName(item.buyerName)) continue;
    nextParties = ensurePartyExists(nextParties, item.buyerName, 'عميل').parties;
    const alreadyLinked = nextInvoices.some((inv) =>
      inv.lines.some((l) => l.sourceSessionId === target.id && l.sourceItemId === item.id)
    );
    if (!alreadyLinked) {
      nextInvoices = addLineToCustomerDailyInvoice(
        nextInvoices,
        item.buyerName,
        target.date,
        {
          id: createId('lin'),
          supplierName: target.supplierName,
          qty: item.qty,
          price: item.price,
          base: item.base,
          haraj3: item.haraj3,
          net: item.net,
          harajRatePct: item.harajRatePct,
          sourceSessionId: target.id,
          sourceItemId: item.id,
          note: item.note,
        },
        '',
        target.roundingStep ?? 100,
        item.harajRatePct
      );
    }
  }

  const trashedAdvVoucher = trash.vouchers.find(
    (v) =>
      v.sourceSessionAdvanceId === sessionId ||
      (Boolean(target.advanceVoucherId) && v.id === target.advanceVoucherId)
  );

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    invoices: nextInvoices,
    vouchers: trashedAdvVoucher
      ? [...state.vouchers.filter((v) => v.id !== trashedAdvVoucher.id), trashedAdvVoucher]
      : state.vouchers,
    supplierSessions: [...state.supplierSessions.filter((s) => s.id !== sessionId), target],
    trash: {
      ...trash,
      supplierSessions: trash.supplierSessions.filter((s) => s.id !== sessionId),
      vouchers: trashedAdvVoucher
        ? trash.vouchers.filter((v) => v.id !== trashedAdvVoucher.id)
        : trash.vouchers,
    },
  });
}

export function restoreVoucherFromTrash(state: AppState, voucherId: string): AppState {
  const trash = state.trash || getEmptyTrash();
  const target = trash.vouchers.find((v) => v.id === voucherId);
  if (!target) return state;
  const nextParties = ensurePartyExists(
    state.parties,
    target.partyName,
    target.kind === 'قبض' ? 'عميل' : 'مورد'
  ).parties;
  return recalculateAllocations({
    ...state,
    parties: nextParties,
    vouchers: [...state.vouchers.filter((v) => v.id !== voucherId), target],
    trash: {
      ...trash,
      vouchers: trash.vouchers.filter((v) => v.id !== voucherId),
    },
  });
}

export function getVoucherCashCurrency(v: Voucher): string {
  return v.currency && v.currency.trim() ? v.currency.trim() : LOCAL_CURRENCY;
}

export function getVoucherCashAmount(v: Voucher): number {
  const cur = getVoucherCashCurrency(v);
  if (cur !== LOCAL_CURRENCY && (v.foreignAmount || 0) > 0) {
    return round2(v.foreignAmount || 0);
  }
  return round2(v.amount || 0);
}

export function getCashAccounts(state: AppState): CashAccount[] {
  const list = Array.isArray(state.cashAccounts) ? state.cashAccounts : [];
  const main = list.find((c) => c.id === MAIN_CASH_ACCOUNT_ID);
  if (main) {
    return list.map((c) =>
      c.id === MAIN_CASH_ACCOUNT_ID
        ? {
            ...c,
            currency: c.currency || LOCAL_CURRENCY,
            openingBalance: round2(state.cashOpening ?? c.openingBalance ?? 0),
          }
        : { ...c, currency: c.currency || LOCAL_CURRENCY }
    );
  }
  return [
    {
      id: MAIN_CASH_ACCOUNT_ID,
      name: 'الصندوق الرئيسي',
      kind: 'صندوق',
      openingBalance: round2(state.cashOpening || 0),
      currency: LOCAL_CURRENCY,
    },
    ...list.map((c) => ({ ...c, currency: c.currency || LOCAL_CURRENCY })),
  ];
}

export function getTotalCashOpening(state: AppState, currency: string = LOCAL_CURRENCY): number {
  return round2(
    getCashAccounts(state)
      .filter((acc) => (acc.currency || LOCAL_CURRENCY) === currency)
      .reduce((sum, acc) => sum + (Number(acc.openingBalance) || 0), 0)
  );
}

export interface CurrencyCashSummary {
  currency: string;
  opening: number;
  inAmt: number;
  outAmt: number;
  balance: number;
  count: number;
}

export function getCashBalancesByCurrency(
  state: AppState,
  cashAccountId: 'all' | string = 'all'
): CurrencyCashSummary[] {
  const accounts = getCashAccounts(state);
  const map = new Map<string, CurrencyCashSummary>();

  const ensureCurrency = (cur: string): CurrencyCashSummary => {
    let entry = map.get(cur);
    if (!entry) {
      entry = { currency: cur, opening: 0, inAmt: 0, outAmt: 0, balance: 0, count: 0 };
      map.set(cur, entry);
    }
    return entry;
  };

  if (cashAccountId === 'all') {
    ensureCurrency(LOCAL_CURRENCY);
    for (const acc of accounts) {
      const cur = acc.currency || LOCAL_CURRENCY;
      const entry = ensureCurrency(cur);
      entry.opening = round2(entry.opening + (Number(acc.openingBalance) || 0));
    }
  } else {
    const target = accounts.find((a) => a.id === cashAccountId);
    const cur = target?.currency || LOCAL_CURRENCY;
    const entry = ensureCurrency(cur);
    entry.opening = round2(Number(target?.openingBalance) || 0);
  }

  for (const v of state.vouchers) {
    const cashAmt = getVoucherCashAmount(v);
    if (cashAmt <= 0) continue;
    if (cashAccountId !== 'all') {
      const vBox = v.cashAccountId || MAIN_CASH_ACCOUNT_ID;
      const belongs =
        vBox === cashAccountId ||
        (!accounts.some((a) => a.id === vBox) && cashAccountId === MAIN_CASH_ACCOUNT_ID);
      if (!belongs) continue;
    }
    const cur = getVoucherCashCurrency(v);
    const entry = ensureCurrency(cur);
    entry.count++;
    if (v.kind === 'قبض') entry.inAmt = round2(entry.inAmt + cashAmt);
    else entry.outAmt = round2(entry.outAmt + cashAmt);
  }

  for (const t of state.cashTransfers || []) {
    const outMatches =
      cashAccountId === 'all' ||
      t.fromCashAccountId === cashAccountId ||
      (!accounts.some((a) => a.id === t.fromCashAccountId) && cashAccountId === MAIN_CASH_ACCOUNT_ID);
    const inMatches =
      cashAccountId === 'all' ||
      t.toCashAccountId === cashAccountId ||
      (!accounts.some((a) => a.id === t.toCashAccountId) && cashAccountId === MAIN_CASH_ACCOUNT_ID);

    if (outMatches && (t.fromAmount || 0) > 0) {
      const entry = ensureCurrency(t.fromCurrency || LOCAL_CURRENCY);
      entry.count++;
      entry.outAmt = round2(entry.outAmt + (t.fromAmount || 0));
    }
    if (inMatches && (t.toAmount || 0) > 0) {
      const entry = ensureCurrency(t.toCurrency || LOCAL_CURRENCY);
      if (!outMatches || (t.fromCurrency || LOCAL_CURRENCY) !== (t.toCurrency || LOCAL_CURRENCY)) {
        entry.count++;
      }
      entry.inAmt = round2(entry.inAmt + (t.toAmount || 0));
    }
  }

  const order = new Map<string, number>(CURRENCY_OPTIONS.map((c, idx) => [c, idx]));
  return Array.from(map.values())
    .map((e) => ({ ...e, balance: round2(e.opening + e.inAmt - e.outAmt) }))
    .sort((a, b) => (order.get(a.currency) ?? 99) - (order.get(b.currency) ?? 99));
}

export function getCashAccountStats(
  state: AppState,
  cashAccountId: string
): { opening: number; inAmt: number; outAmt: number; balance: number; count: number; byCurrency: CurrencyCashSummary[] } {
  const byCurrency = getCashBalancesByCurrency(state, cashAccountId);
  const accounts = getCashAccounts(state);
  const target = accounts.find((a) => a.id === cashAccountId);
  const primaryCur = target?.currency || LOCAL_CURRENCY;
  const primary = byCurrency.find((c) => c.currency === primaryCur) || byCurrency[0] || {
    currency: LOCAL_CURRENCY,
    opening: 0,
    inAmt: 0,
    outAmt: 0,
    balance: 0,
    count: 0,
  };
  const totalCount = byCurrency.reduce((s, c) => s + c.count, 0);
  return {
    opening: primary.opening,
    inAmt: primary.inAmt,
    outAmt: primary.outAmt,
    balance: primary.balance,
    count: totalCount,
    byCurrency,
  };
}

export function buildPartyBalancesMap(state: AppState): Map<string, number> {
  const map = new Map<string, number>();
  const add = (key: string, delta: number) => {
    if (!key || !delta) return;
    map.set(key, round2((map.get(key) || 0) + delta));
  };

  for (const p of state.parties) {
    const k = normalizeArabicSearch(p.name);
    if (!k) continue;
    if (!map.has(k)) map.set(k, 0);
    if (p.openingBalance) add(k, p.openingBalance);
  }
  for (const inv of state.invoices) {
    const k = normalizeArabicSearch(inv.customerName);
    if (k) add(k, inv.total || 0);
  }
  const taxKey = normalizeArabicSearch(TAX_ACCOUNT_NAME);
  for (const s of state.supplierSessions) {
    const k = normalizeArabicSearch(s.supplierName);
    if (k) add(k, -round2((s.netSupp || 0) + (s.priorDebtApplied || 0)));
    if ((s.tax || 0) > 0 && taxKey) add(taxKey, -(s.tax || 0));
  }
  for (const v of state.vouchers) {
    const k = normalizeArabicSearch(v.partyName);
    if (!k) continue;
    const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
    if (v.kind === 'قبض') {
      add(k, -round2((v.amount || 0) + (v.discountAmount || 0) - excessDisc));
    } else {
      add(k, round2((v.amount || 0) + (v.discountAmount || 0) - excessDisc));
    }
  }
  for (const j of state.journalEntries || []) {
    const fk = normalizeArabicSearch(j.fromPartyName);
    const tk = normalizeArabicSearch(j.toPartyName);
    if (fk) add(fk, j.amount || 0);
    if (tk) add(tk, -(j.amount || 0));
  }
  return map;
}

export function findSimilarPartyNames(parties: Party[], candidateName: string): Party[] {
  const norm = normalizeArabicSearch(candidateName);
  if (norm.length < 2) return [];
  const words = norm.split(/\s+/).filter((w) => w.length >= 2);
  return parties.filter((p) => {
    const pn = normalizeArabicSearch(p.name);
    if (!pn || pn === norm) return false;
    if (pn.includes(norm) || norm.includes(pn)) return true;
    if (words.length > 0) {
      const pWords = pn.split(/\s+/).filter((w) => w.length >= 2);
      return words.some((w) => pWords.some((pw) => pw === w || pw.startsWith(w) || w.startsWith(pw)));
    }
    return false;
  });
}

export interface OverdueCustomerEntry {
  key: string;
  name: string;
  phone: string;
  netBalance: number;
  creditLimit: number;
  overLimit: boolean;
  overLimitBy: number;
  oldestUnpaidDate: string;
  overdueDays: number;
  unpaidCount: number;
}

function diffDaysISO(fromISO: string, toISO: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromISO) || !/^\d{4}-\d{2}-\d{2}$/.test(toISO)) return 0;
  const fromMs = Date.parse(`${fromISO}T00:00:00Z`);
  const toMs = Date.parse(`${toISO}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.max(0, Math.floor((toMs - fromMs) / 86_400_000));
}

export function getOverdueCustomerSummary(
  state: AppState,
  today = todayISO()
): OverdueCustomerEntry[] {
  const balMap = buildPartyBalancesMap(state);
  const customerMap = new Map<string, { name: string; party?: Party }>();
  const partyByKey = new Map<string, Party>();

  for (const p of state.parties) {
    const key = normalizeArabicSearch(p.name);
    if (!key) continue;
    if (!partyByKey.has(key)) partyByKey.set(key, p);
    if (p.type === 'عميل' && !customerMap.has(key)) {
      customerMap.set(key, { name: p.name, party: p });
    }
  }

  const unpaidByCust = new Map<string, { count: number; oldestDate: string }>();
  for (const inv of state.invoices) {
    const key = normalizeArabicSearch(inv.customerName);
    if (!key) continue;
    if (!customerMap.has(key)) {
      const matched = partyByKey.get(key);
      if (!matched || matched.type === 'عميل') {
        customerMap.set(key, { name: matched?.name || inv.customerName, party: matched });
      }
    }
    if (getInvoiceRemaining(inv) > 0) {
      const prev = unpaidByCust.get(key);
      const oldestDate = prev && prev.oldestDate && prev.oldestDate < inv.date ? prev.oldestDate : inv.date;
      unpaidByCust.set(key, { count: (prev?.count || 0) + 1, oldestDate });
    }
  }

  const results: OverdueCustomerEntry[] = [];
  for (const [key, entry] of customerMap.entries()) {
    const netBalance = balMap.get(key) || 0;
    if (netBalance <= 0) continue;

    const invInfo = unpaidByCust.get(key);
    let oldestUnpaidDate = invInfo?.oldestDate || '';
    const openRem = entry.party ? getPartyOpeningRemaining(entry.party) : 0;
    if (openRem > 0 && entry.party?.openingDate) {
      if (!oldestUnpaidDate || entry.party.openingDate < oldestUnpaidDate) {
        oldestUnpaidDate = entry.party.openingDate;
      }
    }

    const overdueDays = oldestUnpaidDate ? diffDaysISO(oldestUnpaidDate, today) : 0;
    const creditLimit = round2(entry.party?.creditLimit || 0);
    const overLimit = creditLimit > 0 && netBalance > creditLimit;
    const overLimitBy = overLimit ? round2(netBalance - creditLimit) : 0;

    results.push({
      key,
      name: entry.name,
      phone: entry.party?.phone || '',
      netBalance,
      creditLimit,
      overLimit,
      overLimitBy,
      oldestUnpaidDate,
      overdueDays,
      unpaidCount: (invInfo?.count || 0) + (openRem > 0 ? 1 : 0),
    });
  }

  return results.sort((a, b) => {
    if (a.overLimit !== b.overLimit) return a.overLimit ? -1 : 1;
    if (a.overdueDays !== b.overdueDays) return b.overdueDays - a.overdueDays;
    return b.netBalance - a.netBalance;
  });
}

export interface CreditSettlementOpenItem {
  targetType: 'invoice' | 'session';
  targetId: string;
  date: string;
  total: number;
  paid: number;
  discount: number;
  remaining: number;
  label: string;
}

export interface PartyCreditSettlementContext {
  partyName: string;
  role: 'customer' | 'supplier';
  netBalance: number;
  unallocatedVoucherCredit: number;
  unallocatedJournalCredit: number;
  openingCreditAvailable: number;
  totalAvailableCredit: number;
  openItems: CreditSettlementOpenItem[];
  totalOpenRemaining: number;
}

function getJournalSideAllocatedAmount(j: JournalEntry, side: 'from' | 'to'): number {
  let sum = 0;
  for (const a of j.allocations || []) {
    if (side === 'to') {
      if (a.targetType === 'invoice' || (a.targetType === 'opening' && a.partySide !== 'from')) {
        sum = round2(sum + (a.amount || 0));
      }
    } else {
      if (a.targetType === 'session' || (a.targetType === 'opening' && a.partySide === 'from')) {
        sum = round2(sum + (a.amount || 0));
      }
    }
  }
  return sum;
}

export function getPartyCreditSettlementContext(
  state: AppState,
  partyName: string,
  role: 'customer' | 'supplier'
): PartyCreditSettlementContext {
  const cleanName = normalizePartyName(partyName);
  const key = normalizeArabicSearch(cleanName);
  const party = state.parties.find((p) => normalizeArabicSearch(p.name) === key);
  const netBalance = getPartyNetBalance(state, cleanName);

  const voucherKind: 'قبض' | 'صرف' = role === 'customer' ? 'قبض' : 'صرف';
  let unallocatedVoucherCredit = 0;
  for (const v of state.vouchers) {
    if (v.kind !== voucherKind || normalizeArabicSearch(v.partyName) !== key) continue;
    for (const a of v.allocations || []) {
      if (a.targetType === 'unallocated' && (a.amount || 0) > 0) {
        unallocatedVoucherCredit = round2(unallocatedVoucherCredit + (a.amount || 0));
      }
    }
  }

  let unallocatedJournalCredit = 0;
  for (const j of state.journalEntries || []) {
    if (role === 'customer' && normalizeArabicSearch(j.toPartyName) === key) {
      const used = getJournalSideAllocatedAmount(j, 'to');
      const rem = round2(Math.max(0, (j.amount || 0) - used));
      unallocatedJournalCredit = round2(unallocatedJournalCredit + rem);
    } else if (role === 'supplier' && normalizeArabicSearch(j.fromPartyName) === key) {
      const used = getJournalSideAllocatedAmount(j, 'from');
      const rem = round2(Math.max(0, (j.amount || 0) - used));
      unallocatedJournalCredit = round2(unallocatedJournalCredit + rem);
    }
  }

  const openingCreditAvailable = party
    ? role === 'customer'
      ? getPartyOpeningCreditRemaining(party)
      : getPartyOpeningRemaining(party)
    : 0;

  const totalAvailableCredit = round2(
    unallocatedVoucherCredit + unallocatedJournalCredit + openingCreditAvailable
  );

  const openItems: CreditSettlementOpenItem[] =
    role === 'customer'
      ? state.invoices
          .filter((inv) => normalizeArabicSearch(inv.customerName) === key && getInvoiceRemaining(inv) > 0)
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((inv) => ({
            targetType: 'invoice' as const,
            targetId: inv.id,
            date: inv.date,
            total: inv.total,
            paid: inv.paid,
            discount: inv.discount,
            remaining: getInvoiceRemaining(inv),
            label: inv.note?.trim()
              ? `فاتورة ${formatDisplayDate(inv.date)} · ${inv.note.trim()}`
              : `فاتورة ${formatDisplayDate(inv.date)}`,
          }))
      : state.supplierSessions
          .filter((s) => normalizeArabicSearch(s.supplierName) === key && getSessionRemaining(s) > 0)
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((s) => ({
            targetType: 'session' as const,
            targetId: s.id,
            date: s.date,
            total: s.netSupp,
            paid: s.paid,
            discount: s.discount,
            remaining: getSessionRemaining(s),
            label: s.note?.trim()
              ? `توريد ${formatDisplayDate(s.date)} · ${s.note.trim()}`
              : `توريد ${formatDisplayDate(s.date)}`,
          }));

  const totalOpenRemaining = round2(openItems.reduce((s, it) => s + it.remaining, 0));

  return {
    partyName: party?.name || cleanName,
    role,
    netBalance,
    unallocatedVoucherCredit,
    unallocatedJournalCredit,
    openingCreditAvailable,
    totalAvailableCredit,
    openItems,
    totalOpenRemaining,
  };
}

/**
 * Applies existing credit balances (unallocated vouchers, unallocated journal entries,
 * and credit opening balances) toward specific open customer invoices or supplier sessions,
 * without touching cashboxes or party net balances.
 */
export function applyPartyCreditSettlement(
  state: AppState,
  partyName: string,
  role: 'customer' | 'supplier',
  selections: Array<{ targetType: 'invoice' | 'session'; targetId: string; amount: number }>
): AppState {
  const ctx = getPartyCreditSettlementContext(state, partyName, role);
  const key = normalizeArabicSearch(partyName);
  if (!key || ctx.totalAvailableCredit <= 0 || selections.length === 0) return state;

  const openMap = new Map(ctx.openItems.map((it) => [it.targetId, it.remaining]));
  let remainingBudget = ctx.totalAvailableCredit;
  const cleanNeeds: Array<{ targetType: 'invoice' | 'session'; targetId: string; amount: number }> = [];

  for (const sel of selections) {
    if (remainingBudget <= 0) break;
    const itemRem = openMap.get(sel.targetId) || 0;
    if (itemRem <= 0) continue;
    const req = round2(Math.min(itemRem, Math.max(0, sel.amount || 0), remainingBudget));
    if (req <= 0) continue;
    cleanNeeds.push({ targetType: sel.targetType, targetId: sel.targetId, amount: req });
    openMap.set(sel.targetId, round2(itemRem - req));
    remainingBudget = round2(remainingBudget - req);
  }

  if (cleanNeeds.length === 0) return state;

  const nextVouchers: Voucher[] = state.vouchers.map((v) => ({
    ...v,
    allocations: (v.allocations || []).map((a) => ({ ...a })),
  }));
  const nextJournals: JournalEntry[] = (state.journalEntries || []).map((j) => ({
    ...j,
    allocations: (j.allocations || []).map((a) => ({ ...a })),
  }));
  const nextParties: Party[] = state.parties.map((p) => ({
    ...p,
    creditAllocations: (p.creditAllocations || []).map((ca) => ({ ...ca })),
  }));

  const voucherKind: 'قبض' | 'صرف' = role === 'customer' ? 'قبض' : 'صرف';
  const candidateVoucherIdx = nextVouchers
    .map((v, idx) => ({ v, idx }))
    .filter(
      ({ v }) =>
        v.kind === voucherKind &&
        normalizeArabicSearch(v.partyName) === key &&
        (v.allocations || []).some((a) => a.targetType === 'unallocated' && (a.amount || 0) > 0)
    )
    .sort((a, b) => a.v.date.localeCompare(b.v.date));

  const candidateJournalIdx = nextJournals
    .map((j, idx) => ({ j, idx }))
    .filter(({ j }) => {
      if (role === 'customer') {
        return (
          normalizeArabicSearch(j.toPartyName) === key &&
          round2((j.amount || 0) - getJournalSideAllocatedAmount(j, 'to')) > 0
        );
      }
      return (
        normalizeArabicSearch(j.fromPartyName) === key &&
        round2((j.amount || 0) - getJournalSideAllocatedAmount(j, 'from')) > 0
      );
    })
    .sort((a, b) => a.j.date.localeCompare(b.j.date));

  const partyIdx = nextParties.findIndex((p) => normalizeArabicSearch(p.name) === key);
  let openingCreditLeft = ctx.openingCreditAvailable;

  const mergeVoucherAlloc = (allocs: VoucherAllocation[], targetType: 'invoice' | 'session', targetId: string, amt: number) => {
    const existing = allocs.find((a) => a.targetType === targetType && a.targetId === targetId);
    if (existing) {
      existing.amount = round2(existing.amount + amt);
    } else {
      allocs.push({ targetType, targetId, amount: amt, discount: 0 });
    }
  };

  const mergeJournalAlloc = (allocs: JournalAllocation[], targetType: 'invoice' | 'session', targetId: string, amt: number, side: 'from' | 'to') => {
    const existing = allocs.find(
      (a) => a.targetType === targetType && a.targetId === targetId && (a.partySide || side) === side
    );
    if (existing) {
      existing.amount = round2(existing.amount + amt);
    } else {
      allocs.push({ targetType, targetId, amount: amt, discount: 0, partySide: side });
    }
  };

  const mergePartyCreditAlloc = (list: CreditSettlementAllocation[], targetType: 'invoice' | 'session', targetId: string, amt: number) => {
    const existing = list.find((a) => a.targetType === targetType && a.targetId === targetId);
    if (existing) {
      existing.amount = round2(existing.amount + amt);
    } else {
      list.push({ targetType, targetId, amount: amt });
    }
  };

  for (const need of cleanNeeds) {
    let left = need.amount;

    // 1. Consume unallocated voucher credits first
    for (const { idx } of candidateVoucherIdx) {
      if (left <= 0) break;
      const v = nextVouchers[idx];
      const nextAllocs: VoucherAllocation[] = [];
      for (const a of v.allocations) {
        if (a.targetType === 'unallocated' && (a.amount || 0) > 0 && left > 0) {
          const take = round2(Math.min(a.amount, left));
          const remUnalloc = round2(a.amount - take);
          left = round2(left - take);
          mergeVoucherAlloc(nextAllocs, need.targetType, need.targetId, take);
          if (remUnalloc > 0) {
            nextAllocs.push({ targetType: 'unallocated', amount: remUnalloc, discount: 0 });
          }
        } else {
          nextAllocs.push(a);
        }
      }
      // Consolidate duplicate target allocations cleanly
      const consolidated: VoucherAllocation[] = [];
      for (const a of nextAllocs) {
        if (a.targetType === 'invoice' || a.targetType === 'session') {
          const ex = consolidated.find((x) => x.targetType === a.targetType && x.targetId === a.targetId);
          if (ex) {
            ex.amount = round2(ex.amount + a.amount);
            ex.discount = round2(ex.discount + a.discount);
          } else {
            consolidated.push({ ...a });
          }
        } else {
          consolidated.push({ ...a });
        }
      }
      v.allocations = consolidated;
    }

    // 2. Consume unallocated journal credits next
    if (left > 0) {
      const side: 'from' | 'to' = role === 'customer' ? 'to' : 'from';
      for (const { idx } of candidateJournalIdx) {
        if (left <= 0) break;
        const j = nextJournals[idx];
        const used = getJournalSideAllocatedAmount(j, side);
        const avail = round2(Math.max(0, (j.amount || 0) - used));
        if (avail <= 0) continue;
        const take = round2(Math.min(avail, left));
        left = round2(left - take);
        j.allocations = j.allocations || [];
        mergeJournalAlloc(j.allocations, need.targetType, need.targetId, take, side);
      }
    }

    // 3. Consume remaining opening credit balance last
    if (left > 0 && partyIdx !== -1 && openingCreditLeft > 0) {
      const take = round2(Math.min(openingCreditLeft, left));
      left = round2(left - take);
      openingCreditLeft = round2(openingCreditLeft - take);
      const p = nextParties[partyIdx];
      p.creditAllocations = p.creditAllocations || [];
      mergePartyCreditAlloc(p.creditAllocations, need.targetType, need.targetId, take);
    }
  }

  return recalculateAllocations({
    ...state,
    parties: nextParties,
    vouchers: nextVouchers,
    journalEntries: nextJournals,
  });
}



