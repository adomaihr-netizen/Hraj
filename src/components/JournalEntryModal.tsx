import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  MoreVertical,
  Printer,
  Save,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { AppState, JournalAllocation, JournalEntry } from '../types/accounting';
import {
  LOCAL_CURRENCY,
  archiveJournalToTrash,
  buildPartyBalancesMap,
  createId,
  ensurePartyExists,
  formatBalanceLabel,
  formatDisplayDate,
  formatNum,
  getInvoiceRemaining,
  getPartyOpeningCreditRemaining,
  getPartyOpeningRemaining,
  getSessionRemaining,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  recalculateAllocations,
  round2,
  sanitizeDecimalInput,
  todayISO,
} from '../lib/accounting';
import { DateInput } from './DateInput';
import { PartyAutocomplete } from './PartyAutocomplete';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { MOVEMENT_COLORS } from '../lib/movementColors';

interface JournalEntryModalProps {
  open: boolean;
  state: AppState;
  entry?: JournalEntry | null;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onPrint?: (title: string) => void;
  onOpenJournalList?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  navIndex?: number;
  navTotal?: number;
}

interface JournalOpenTarget {
  key: string;
  partySide: 'from' | 'to';
  targetType: 'invoice' | 'session' | 'opening';
  targetId?: string;
  date: string;
  label: string;
  subLabel?: string;
  rem: number;
}

function buildInitialJournalAllocMap(entry?: JournalEntry | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!entry || !entry.allocations) return map;
  for (const a of entry.allocations) {
    if ((a.amount || 0) <= 0) continue;
    const side: 'from' | 'to' =
      a.partySide || (a.targetType === 'session' ? 'from' : 'to');
    const idPart = a.targetType === 'opening' ? '' : a.targetId || '';
    const key = `${side}:${a.targetType}:${idPart}`;
    map[key] = String(a.amount);
  }
  return map;
}

export const JournalEntryModal: React.FC<JournalEntryModalProps> = ({
  open,
  state,
  entry,
  onClose,
  onUpdateState,
  onPrint,
  onOpenJournalList,
  onPrev,
  onNext,
  navIndex,
  navTotal,
}) => {
  const isEditing = Boolean(entry?.id);
  const [date, setDate] = useState(entry?.date || todayISO());
  const [fromPartyName, setFromPartyName] = useState(entry?.fromPartyName || '');
  const [toPartyName, setToPartyName] = useState(entry?.toPartyName || '');
  const [amountStr, setAmountStr] = useState(entry ? String(entry.amount) : '');
  const [note, setNote] = useState(entry?.note || '');
  const [allocMap, setAllocMap] = useState<Record<string, string>>(() =>
    buildInitialJournalAllocMap(entry)
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingNewParties, setPendingNewParties] = useState<PendingNewParty[] | null>(null);

  const [syncKey, setSyncKey] = useState('');
  const currentKey = open ? (entry?.id || '__new__') : '';
  if (currentKey !== syncKey) {
    setSyncKey(currentKey);
    if (open) {
      setDate(entry?.date || todayISO());
      setFromPartyName(entry?.fromPartyName || '');
      setToPartyName(entry?.toPartyName || '');
      setAmountStr(entry ? String(entry.amount) : '');
      setNote(entry?.note || '');
      setAllocMap(buildInitialJournalAllocMap(entry));
      setErrorMsg('');
      setMoreOpen(false);
      setConfirmDelete(false);
    }
  }

  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);

  // Exclude the entry currently being edited so its settled invoices remain visible/editable
  const preEntryState = useMemo(() => {
    if (!entry?.id) return state;
    return recalculateAllocations({
      ...state,
      journalEntries: (state.journalEntries || []).filter((j) => j.id !== entry.id),
    });
  }, [state, entry]);

  const toOpenTargets = useMemo<JournalOpenTarget[]>(() => {
    const clean = normalizeArabicSearch(toPartyName);
    if (!clean) return [];
    const list: JournalOpenTarget[] = [];
    const party = preEntryState.parties.find((p) => normalizeArabicSearch(p.name) === clean);
    if (party && getPartyOpeningRemaining(party) > 0) {
      list.push({
        key: 'to:opening:',
        partySide: 'to',
        targetType: 'opening',
        date: party.openingDate || '',
        label: 'رصيد سابق / افتتاحي (عليه)',
        rem: getPartyOpeningRemaining(party),
      });
    }
    const openInvs = preEntryState.invoices
      .filter((inv) => normalizeArabicSearch(inv.customerName) === clean && getInvoiceRemaining(inv) > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const inv of openInvs) {
      list.push({
        key: `to:invoice:${inv.id}`,
        partySide: 'to',
        targetType: 'invoice',
        targetId: inv.id,
        date: inv.date,
        label: `فاتورة مبيعات ${formatDisplayDate(inv.date)}`,
        subLabel: inv.note?.trim() || (inv.lines.length > 0 ? `${inv.lines.length} أصناف` : undefined),
        rem: getInvoiceRemaining(inv),
      });
    }
    return list;
  }, [preEntryState, toPartyName]);

  const fromOpenTargets = useMemo<JournalOpenTarget[]>(() => {
    const clean = normalizeArabicSearch(fromPartyName);
    if (!clean) return [];
    const list: JournalOpenTarget[] = [];
    const party = preEntryState.parties.find((p) => normalizeArabicSearch(p.name) === clean);
    if (party && getPartyOpeningCreditRemaining(party) > 0) {
      list.push({
        key: 'from:opening:',
        partySide: 'from',
        targetType: 'opening',
        date: party.openingDate || '',
        label: 'رصيد سابق مستحق له',
        rem: getPartyOpeningCreditRemaining(party),
      });
    }
    const openSess = preEntryState.supplierSessions
      .filter((s) => normalizeArabicSearch(s.supplierName) === clean && getSessionRemaining(s) > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const s of openSess) {
      list.push({
        key: `from:session:${s.id}`,
        partySide: 'from',
        targetType: 'session',
        targetId: s.id,
        date: s.date,
        label: `فاتورة مورد ${formatDisplayDate(s.date)}`,
        subLabel: s.note?.trim() || undefined,
        rem: getSessionRemaining(s),
      });
    }
    return list;
  }, [preEntryState, fromPartyName]);

  if (!open) return null;

  const amountVal = round2(parseEnFloat(amountStr));
  const cleanFrom = normalizePartyName(fromPartyName);
  const cleanTo = normalizePartyName(toPartyName);
  const fromKey = normalizeArabicSearch(cleanFrom);
  const toKey = normalizeArabicSearch(cleanTo);

  const toSumSelected = round2(
    toOpenTargets.reduce((s, t) => s + round2(Math.max(0, parseEnFloat(allocMap[t.key] || '0'))), 0)
  );
  const fromSumSelected = round2(
    fromOpenTargets.reduce((s, t) => s + round2(Math.max(0, parseEnFloat(allocMap[t.key] || '0'))), 0)
  );

  // Visual balance delta preview before save
  const currentFromBal = fromKey ? balancesByName.get(fromKey) || 0 : 0;
  const currentToBal = toKey ? balancesByName.get(toKey) || 0 : 0;
  const prevEffectFrom =
    entry && normalizeArabicSearch(entry.fromPartyName) === fromKey ? entry.amount : 0;
  const prevEffectFromCredit =
    entry && normalizeArabicSearch(entry.toPartyName) === fromKey ? -entry.amount : 0;
  const prevEffectToCredit =
    entry && normalizeArabicSearch(entry.toPartyName) === toKey ? -entry.amount : 0;
  const prevEffectToDebit =
    entry && normalizeArabicSearch(entry.fromPartyName) === toKey ? entry.amount : 0;

  const projectedFromBal = round2(
    currentFromBal - prevEffectFrom - prevEffectFromCredit + amountVal
  );
  const projectedToBal = round2(
    currentToBal - prevEffectToCredit - prevEffectToDebit - amountVal
  );

  const buildCurrentAllocations = (): JournalAllocation[] => {
    const out: JournalAllocation[] = [];
    for (const t of [...toOpenTargets, ...fromOpenTargets]) {
      const val = round2(Math.max(0, parseEnFloat(allocMap[t.key] || '0')));
      if (val <= 0) continue;
      out.push({
        targetType: t.targetType,
        ...(t.targetId ? { targetId: t.targetId } : {}),
        amount: round2(Math.min(t.rem, val)),
        discount: 0,
        partySide: t.partySide,
      });
    }
    return out;
  };

  const currentAllocs = buildCurrentAllocations();
  const prevAllocSig = JSON.stringify(
    (entry?.allocations || []).map((a) => `${a.partySide || ''}:${a.targetType}:${a.targetId || ''}:${a.amount}`)
  );
  const nextAllocSig = JSON.stringify(
    currentAllocs.map((a) => `${a.partySide || ''}:${a.targetType}:${a.targetId || ''}:${a.amount}`)
  );

  const hasChanges =
    !entry ||
    date !== entry.date ||
    normalizeArabicSearch(cleanFrom) !== normalizeArabicSearch(entry.fromPartyName) ||
    normalizeArabicSearch(cleanTo) !== normalizeArabicSearch(entry.toPartyName) ||
    Math.abs(amountVal - entry.amount) > 0.005 ||
    note.trim() !== (entry.note || '').trim() ||
    prevAllocSig !== nextAllocSig;

  const handleSwap = () => {
    setFromPartyName(toPartyName);
    setToPartyName(fromPartyName);
    setAllocMap({});
  };

  const toggleTarget = (target: JournalOpenTarget) => {
    setErrorMsg('');
    const isSelected = allocMap[target.key] !== undefined;
    const nextMap = { ...allocMap };

    if (isSelected) {
      delete nextMap[target.key];
      // If user hasn't fixed a manual amount or previous amount matched selected sum, keep in sync if empty
      setAllocMap(nextMap);
      return;
    }

    const sideTargets = target.partySide === 'to' ? toOpenTargets : fromOpenTargets;
    const otherSelectedSum = round2(
      sideTargets.reduce(
        (s, t) =>
          t.key === target.key
            ? s
            : s + round2(Math.max(0, parseEnFloat(nextMap[t.key] || '0'))),
        0
      )
    );

    let suggested = target.rem;
    if (amountVal > 0) {
      const remainingBudget = round2(Math.max(0, amountVal - otherSelectedSum));
      if (remainingBudget > 0) {
        suggested = round2(Math.min(target.rem, remainingBudget));
      } else {
        suggested = target.rem;
      }
    }

    nextMap[target.key] = String(suggested);
    setAllocMap(nextMap);

    // If amountStr is empty/0, auto-fill journal amount to match selected invoice(s)
    if (amountVal <= 0) {
      const newSum = round2(otherSelectedSum + suggested);
      if (newSum > 0) setAmountStr(String(newSum));
    }
  };

  const autoDistributeSide = (side: 'to' | 'from') => {
    const sideTargets = side === 'to' ? toOpenTargets : fromOpenTargets;
    if (sideTargets.length === 0) return;
    let budget = amountVal > 0 ? amountVal : round2(sideTargets.reduce((s, t) => s + t.rem, 0));
    const nextMap = { ...allocMap };
    for (const t of sideTargets) {
      delete nextMap[t.key];
    }
    for (const t of sideTargets) {
      if (budget <= 0) break;
      const take = round2(Math.min(t.rem, budget));
      if (take > 0) {
        nextMap[t.key] = String(take);
        budget = round2(budget - take);
      }
    }
    setAllocMap(nextMap);
    if (amountVal <= 0) {
      const totalAssigned = round2(
        sideTargets.reduce((s, t) => s + round2(parseEnFloat(nextMap[t.key] || '0')), 0)
      );
      if (totalAssigned > 0) setAmountStr(String(totalAssigned));
    }
  };

  const clearSideSelection = (side: 'to' | 'from') => {
    const sideTargets = side === 'to' ? toOpenTargets : fromOpenTargets;
    const nextMap = { ...allocMap };
    for (const t of sideTargets) delete nextMap[t.key];
    setAllocMap(nextMap);
  };

  const commitSave = (confirmedParties?: PendingNewParty[]) => {
    let nextParties = state.parties;
    if (confirmedParties && confirmedParties.length > 0) {
      for (const cp of confirmedParties) {
        nextParties = ensurePartyExists(nextParties, cp.name, cp.branch).parties;
      }
    } else {
      nextParties = ensurePartyExists(nextParties, cleanFrom, 'عميل').parties;
      nextParties = ensurePartyExists(nextParties, cleanTo, 'مورد').parties;
    }

    const existingList = state.journalEntries || [];
    const savedEntry: JournalEntry = {
      id: entry?.id || createId('jrn'),
      date: date || todayISO(),
      fromPartyName: cleanFrom,
      toPartyName: cleanTo,
      amount: amountVal,
      note: note.trim(),
      ...(currentAllocs.length > 0 ? { allocations: currentAllocs } : {}),
    };

    const nextEntries = isEditing
      ? existingList.map((j) => (j.id === savedEntry.id ? savedEntry : j))
      : [savedEntry, ...existingList];

    onUpdateState(
      recalculateAllocations({
        ...state,
        parties: nextParties,
        journalEntries: nextEntries,
      })
    );
    onClose();
  };

  const handleSave = () => {
    setErrorMsg('');
    if (!cleanFrom) {
      setErrorMsg('الرجاء اختيار أو كتابة حساب المدين (من حساب).');
      return;
    }
    if (!cleanTo) {
      setErrorMsg('الرجاء اختيار أو كتابة حساب الدائن (إلى حساب).');
      return;
    }
    if (fromKey === toKey) {
      setErrorMsg('لا يمكن عمل قيد بين نفس الحساب؛ اختر حسابين مختلفين.');
      return;
    }
    if (amountVal <= 0) {
      setErrorMsg('الرجاء إدخال مبلغ القيد أكبر من صفر.');
      return;
    }
    if (toSumSelected > amountVal + 0.01) {
      setErrorMsg(
        `مجموع الفواتير المحددة على الدائن (${formatNum(toSumSelected)}) أكبر من مبلغ القيد (${formatNum(amountVal)}). عدّل المبالغ أو حدّث مبلغ القيد.`
      );
      return;
    }
    if (fromSumSelected > amountVal + 0.01) {
      setErrorMsg(
        `مجموع التوريدات المحددة على المدين (${formatNum(fromSumSelected)}) أكبر من مبلغ القيد (${formatNum(amountVal)}).`
      );
      return;
    }

    const missing: PendingNewParty[] = [];
    if (!state.parties.some((p) => normalizeArabicSearch(p.name) === fromKey)) {
      missing.push({ name: cleanFrom, branch: 'عميل' });
    }
    if (
      toKey !== fromKey &&
      !state.parties.some((p) => normalizeArabicSearch(p.name) === toKey)
    ) {
      missing.push({ name: cleanTo, branch: 'مورد' });
    }
    if (missing.length > 0) {
      setPendingNewParties(missing);
      return;
    }

    commitSave();
  };

  const handleDelete = () => {
    if (!entry) return;
    onUpdateState(archiveJournalToTrash(state, entry.id));
    onClose();
  };

  const renderOpenTargetsSection = (
    side: 'to' | 'from',
    partyLabel: string,
    targets: JournalOpenTarget[],
    selectedSum: number
  ) => {
    if (targets.length === 0) return null;
    const isTo = side === 'to';
    const borderCls = isTo ? 'border-emerald-200 bg-emerald-50/35' : 'border-amber-200 bg-amber-50/35';
    const titleCls = isTo ? 'text-emerald-950' : 'text-amber-950';
    const overBudget = amountVal > 0 && selectedSum > amountVal + 0.01;

    return (
      <div className={`no-print rounded-xl border p-3 space-y-2 ${borderCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className={`text-xs font-extrabold ${titleCls}`}>
              {isTo
                ? `الفواتير المتبقية على حساب (${partyLabel}) — اختر المسدد بالقيد`
                : `التوريدات/الأرصدة المستحقة على (${partyLabel}) — اختر المسدد بالقيد`}
            </div>
            <div className="text-[11px] text-slate-600">
              تحديد الفواتير يغلقها تلقائياً من كشف الفواتير المتبقية دون التأثير على الصندوق
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => autoDistributeSide(side)}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-violet-300 bg-white px-2.5 py-1 text-[11px] font-bold text-violet-900 hover:bg-violet-50"
            >
              <Wand2 className="h-3 w-3" />
              <span>توزيع بالأقدم</span>
            </button>
            {selectedSum > 0 && (
              <button
                type="button"
                onClick={() => clearSideSelection(side)}
                className="inline-flex min-h-[30px] items-center rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
              >
                مسح
              </button>
            )}
          </div>
        </div>

        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
          {targets.map((t) => {
            const checked = allocMap[t.key] !== undefined;
            return (
              <div
                key={t.key}
                className={`rounded-xl border px-2.5 py-2 transition-colors ${
                  checked
                    ? 'border-violet-400 bg-white shadow-2xs'
                    : 'border-slate-200 bg-white/80 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleTarget(t)}
                    className="flex min-h-[34px] flex-1 items-center gap-2 text-right"
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-violet-700" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-slate-900">{t.label}</div>
                      {t.subLabel && (
                        <div className="truncate text-[10px] text-slate-500">{t.subLabel}</div>
                      )}
                    </div>
                  </button>
                  <div className="shrink-0 text-left">
                    <div className="text-[10px] font-semibold text-slate-500">المتبقي</div>
                    <div className="font-num text-xs font-extrabold text-red-700">
                      {formatNum(t.rem)}
                    </div>
                  </div>
                </div>

                {checked && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    <span className="text-[11px] font-bold text-slate-700">المسدد من هذه الفاتورة:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={allocMap[t.key] ?? ''}
                        onChange={(e) => {
                          setErrorMsg('');
                          setAllocMap((prev) => ({
                            ...prev,
                            [t.key]: sanitizeDecimalInput(e.target.value),
                          }));
                        }}
                        className="font-num w-28 rounded-lg border border-violet-300 bg-violet-50/40 px-2.5 py-1 text-center text-xs font-extrabold text-violet-950 focus:border-violet-600 focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAllocMap((prev) => ({ ...prev, [t.key]: String(t.rem) }))
                        }
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        كامل
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-1.5 text-[11px] font-bold">
          <span className={overBudget ? 'text-red-700' : 'text-slate-700'}>
            المحدد للسداد:{' '}
            <span className="font-num">{formatNum(selectedSum)}</span> {LOCAL_CURRENCY}
          </span>
          {selectedSum > 0 && Math.abs(selectedSum - amountVal) > 0.01 && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setAmountStr(String(selectedSum));
              }}
              className="rounded-lg bg-violet-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-800"
            >
              ضبط مبلغ القيد = {formatNum(selectedSum)}
            </button>
          )}
        </div>
      </div>
    );
  };

  const showNav = Boolean(onPrev || onNext);
  const jTheme = MOVEMENT_COLORS.journal;

  return (
    <div
      className="print-modal-backdrop fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`print-modal-box flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl sm:pb-0 ${jTheme.modalBorderClass}`}
      >
        {/* Bottom-sheet grab bar on mobile */}
        <div className={`no-print flex justify-center pt-2 sm:hidden ${jTheme.headerBgClass}`}>
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        {/* Sticky Colored Header with Spaced Prev (right) / Next (left) Arrows */}
        <div className={`no-print shrink-0 px-4 py-3 ${jTheme.headerBgClass}`}>
          {showNav && (
            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onPrev}
                disabled={!onPrev}
                className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
                <span>السابق</span>
              </button>
              {typeof navIndex === 'number' && typeof navTotal === 'number' && (
                <span className="font-num text-xs font-bold text-white/90">
                  {navIndex + 1} / {navTotal}
                </span>
              )}
              <button
                type="button"
                onClick={onNext}
                disabled={!onNext}
                className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-35"
              >
                <span>التالي</span>
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
                <ArrowLeftRight className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded-md border border-white/35 bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white">
                    سند قيد يومي
                  </span>
                  <h3 className="truncate text-sm font-bold text-white sm:text-base">
                    {isEditing ? 'تعديل قيد تحويل' : 'إدخال قيد بين حسابين'}
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-violet-100">
                  ترحيل مباشر من حساب إلى حساب آخر بدون التأثير على الصندوق النقدي
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
          {/* Print header */}
          <div className="print-only hidden border-b-2 border-slate-900 pb-3 text-center">
            <h2 className="text-lg font-bold">{state.settings.companyName}</h2>
            <p className="text-xs text-slate-700">سند قيد يومي · {date}</p>
          </div>

          {errorMsg && (
            <div className="no-print flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">التاريخ</label>
              <DateInput
                value={date}
                onChange={setDate}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                المبلغ ({LOCAL_CURRENCY})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(sanitizeDecimalInput(e.target.value))}
                placeholder="0"
                className="font-num w-full rounded-xl border-2 border-violet-300 bg-violet-50/40 px-3 py-2.5 text-base font-extrabold text-violet-950 focus:border-violet-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* From Party (Debit / عليه +) */}
          <div className="rounded-xl border border-red-200 bg-red-50/40 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-red-900">
                من حساب (مدين / يُقَيَّد عليه +)
              </label>
              {cleanFrom && (
                <span className="font-num text-[11px] font-bold text-slate-600">
                  الحالي: {formatBalanceLabel(currentFromBal)}
                </span>
              )}
            </div>
            <PartyAutocomplete
              value={fromPartyName}
              onChange={(val) => {
                setFromPartyName(val);
              }}
              parties={state.parties}
              balancesByName={balancesByName}
              placeholder="اسم الحساب الذي عليه المبلغ..."
            />
          </div>

          <div className="no-print flex justify-center -my-1">
            <button
              type="button"
              onClick={handleSwap}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-1 text-xs font-bold text-violet-900 hover:bg-violet-100"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>عكس الحسابين</span>
            </button>
          </div>

          {/* To Party (Credit / له -) */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-emerald-900">
                إلى حساب (دائن / يُقَيَّد له -)
              </label>
              {cleanTo && (
                <span className="font-num text-[11px] font-bold text-slate-600">
                  الحالي: {formatBalanceLabel(currentToBal)}
                </span>
              )}
            </div>
            <PartyAutocomplete
              value={toPartyName}
              onChange={(val) => {
                setToPartyName(val);
              }}
              parties={state.parties}
              balancesByName={balancesByName}
              placeholder="اسم الحساب المستفيد (له)..."
            />
          </div>

          {/* Open Invoices / Sessions Settlement Selection */}
          {cleanTo && renderOpenTargetsSection('to', cleanTo, toOpenTargets, toSumSelected)}
          {cleanFrom && renderOpenTargetsSection('from', cleanFrom, fromOpenTargets, fromSumSelected)}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">البيان / سبب القيد</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: تسوية حساب / ترحيل رصيد..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-violet-600 focus:outline-none"
            />
          </div>

          {/* Visual Confirmation Preview before Saving */}
          {(cleanFrom || cleanTo) && amountVal > 0 && hasChanges && (
            <div className="no-print rounded-xl border-2 border-violet-300 bg-violet-50/80 p-3 text-xs space-y-1.5">
              <div className="font-extrabold text-violet-950">
                تأكيد الأثر قبل {isEditing ? 'تعديل القيد' : 'اعتماد القيد'}:
              </div>
              {cleanFrom && (
                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                  <span className="font-bold">{cleanFrom} (عليه):</span>
                  <span className="font-num font-bold">
                    <span className="text-slate-500">{formatBalanceLabel(currentFromBal)}</span>
                    {' ← '}
                    <span className="text-red-700">{formatBalanceLabel(projectedFromBal)}</span>
                  </span>
                </div>
              )}
              {cleanTo && (
                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                  <span className="font-bold">{cleanTo} (له):</span>
                  <span className="font-num font-bold">
                    <span className="text-slate-500">{formatBalanceLabel(currentToBal)}</span>
                    {' ← '}
                    <span className="text-emerald-700">{formatBalanceLabel(projectedToBal)}</span>
                  </span>
                </div>
              )}
            </div>
          )}

          {confirmDelete && isEditing && (
            <div className="no-print rounded-xl border border-red-300 bg-red-50 p-3 text-xs space-y-2">
              <p className="font-bold text-red-900">
                هل تريد نقل سند القيد هذا إلى سلة المحذوفات؟
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  className="min-h-[38px] rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white"
                >
                  نعم، حذف القيد
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  تراجع
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Simplified Footer */}
        <div className="no-print shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center gap-2 rounded-b-none sm:rounded-b-2xl">
          <button
            type="button"
            onClick={handleSave}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-bold text-white whitespace-nowrap hover:bg-violet-800"
          >
            <Save className="h-4 w-4" />
            <span>{isEditing ? 'حفظ التعديلات' : 'حفظ القيد'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onPrint
                ? onPrint(`سند قيد - ${cleanFrom} إلى ${cleanTo}`)
                : window.print()
            }
            className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 whitespace-nowrap hover:bg-slate-100"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة</span>
          </button>

          {!isEditing && onOpenJournalList && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenJournalList();
              }}
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-900 whitespace-nowrap hover:bg-violet-100"
            >
              <ClipboardList className="h-4 w-4" />
              <span>سجل القيود</span>
            </button>
          )}

          {isEditing && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="المزيد"
                className="flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {moreOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>حذف القيد</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <NewPartyConfirmModal
        open={Boolean(pendingNewParties)}
        items={pendingNewParties || []}
        existingParties={state.parties}
        onCancel={() => setPendingNewParties(null)}
        onConfirm={(confirmed) => {
          setPendingNewParties(null);
          commitSave(confirmed);
        }}
      />
    </div>
  );
};
