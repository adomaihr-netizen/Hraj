import React, { useMemo, useState } from 'react';
import {
  X,
  Printer,
  Trash2,
  AlertCircle,
  CheckSquare,
  Square,
  Receipt,
  ChevronRight,
  ChevronLeft,
  MoreVertical,
  Link2,
} from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  SupplierSession,
  Voucher,
  VoucherExcessMode,
  VoucherTargetRef,
} from '../types/accounting';
import {
  CURRENCY_OPTIONS,
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  archiveVoucherToTrash,
  buildPartyBalancesMap,
  buildVoucherAllocations,
  ensurePartyExists,
  formatBalanceLabel,
  formatNum,
  formatShortDate,
  getCashAccounts,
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
import { PartyAutocomplete } from './PartyAutocomplete';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { DateInput } from './DateInput';
import { MOVEMENT_COLORS } from '../lib/movementColors';

interface VoucherModalProps {
  state: AppState;
  voucher: Voucher | null;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onPrint?: (title: string) => void;
  onOpenQuickVoucher?: (partyName: string, kind: 'قبض' | 'صرف') => void;
  onOpenLinkedInvoice?: (invoice: CustomerInvoice) => void;
  onOpenLinkedSession?: (session: SupplierSession) => void;
  onPrev?: () => void;
  onNext?: () => void;
  navIndex?: number;
  navTotal?: number;
}

export const VoucherModal: React.FC<VoucherModalProps> = ({
  state,
  voucher,
  onClose,
  onUpdateState,
  onPrint,
  onOpenQuickVoucher,
  onOpenLinkedInvoice,
  onOpenLinkedSession,
  onPrev,
  onNext,
  navIndex,
  navTotal,
}) => {
  const [kind, setKind] = useState<'قبض' | 'صرف'>(voucher?.kind || 'قبض');
  const [date, setDate] = useState(voucher?.date || todayISO());
  const [partyName, setPartyName] = useState(voucher?.partyName || '');
  const [note, setNote] = useState(voucher?.note || '');
  const [currency, setCurrency] = useState<string>(voucher?.currency || LOCAL_CURRENCY);
  const [exchangeRateStr, setExchangeRateStr] = useState(
    voucher?.exchangeRate && voucher.exchangeRate !== 1 ? String(voucher.exchangeRate) : ''
  );
  const [amountStr, setAmountStr] = useState(
    String(
      voucher?.currency && voucher.currency !== LOCAL_CURRENCY
        ? (voucher.foreignAmount ?? voucher.amount ?? 0)
        : (voucher?.amount ?? 0)
    )
  );
  const buildInitialAllocMap = (v: Voucher | null) => {
    const map: Record<string, { amountStr: string; discountStr: string }> = {};
    if (!v) return map;
    for (const a of v.allocations || []) {
      if (a.targetType === 'unallocated') continue;
      const key = `${a.targetType}:${a.targetType === 'opening' ? '' : a.targetId || ''}`;
      map[key] = {
        amountStr: String(a.amount || 0),
        discountStr: a.discount > 0 ? String(a.discount) : '',
      };
    }
    return map;
  };

  const [keepDiscount, setKeepDiscount] = useState((voucher?.discountAmount || 0) > 0);
  const [excessMode, setExcessMode] = useState<VoucherExcessMode>(
    voucher?.excessMode === 'discount' ? 'discount' : 'credit'
  );
  const [allocMap, setAllocMap] = useState<
    Record<string, { amountStr: string; discountStr: string }>
  >(() => buildInitialAllocMap(voucher));
  const [unselectedModalOpen, setUnselectedModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingNewParties, setPendingNewParties] = useState<PendingNewParty[] | null>(null);
  const [cashAccountId, setCashAccountId] = useState(
    voucher?.cashAccountId || MAIN_CASH_ACCOUNT_ID
  );

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);
  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);

  // Sync local state when voucher prop changes
  const [prevVoucherId, setPrevVoucherId] = useState<string | null>(voucher?.id || null);
  if ((voucher?.id || null) !== prevVoucherId) {
    setPrevVoucherId(voucher?.id || null);
    if (voucher) {
      const vCur = voucher.currency || LOCAL_CURRENCY;
      setKind(voucher.kind);
      setDate(voucher.date);
      setPartyName(voucher.partyName);
      setNote(voucher.note);
      setCurrency(vCur);
      setExchangeRateStr(
        vCur !== LOCAL_CURRENCY && voucher.exchangeRate ? String(voucher.exchangeRate) : ''
      );
      setAmountStr(
        String(
          vCur !== LOCAL_CURRENCY ? (voucher.foreignAmount ?? voucher.amount) : voucher.amount
        )
      );
      setKeepDiscount(voucher.discountAmount > 0);
      setExcessMode(voucher.excessMode === 'discount' ? 'discount' : 'credit');
      setCashAccountId(voucher.cashAccountId || MAIN_CASH_ACCOUNT_ID);
      setAllocMap(buildInitialAllocMap(voucher));
      setUnselectedModalOpen(false);
      setConfirmDelete(false);
      setMoreOpen(false);
      setErrorMsg('');
    }
  }

  // Pre-voucher open targets so user can see/pick the invoice while editing
  const preVoucherState = useMemo(() => {
    if (!voucher) return state;
    return recalculateAllocations({
      ...state,
      vouchers: state.vouchers.filter((v) => v.id !== voucher.id),
    });
  }, [state, voucher]);

  const openTargetsForParty = useMemo(() => {
    const clean = normalizeArabicSearch(partyName);
    if (!clean) return [];
    const list: Array<{ targetType: 'invoice' | 'session' | 'opening'; targetId?: string; label: string; rem: number }> = [];
    const party = preVoucherState.parties.find((p) => normalizeArabicSearch(p.name) === clean);

    if (kind === 'قبض') {
      if (party && getPartyOpeningRemaining(party) > 0) {
        list.push({
          targetType: 'opening',
          label: 'رصيد سابق / افتتاحي',
          rem: getPartyOpeningRemaining(party),
        });
      }
      for (const inv of preVoucherState.invoices) {
        if (normalizeArabicSearch(inv.customerName) === clean && getInvoiceRemaining(inv) > 0) {
          list.push({
            targetType: 'invoice',
            targetId: inv.id,
            label: `فاتورة ${formatShortDate(inv.date)} (${inv.date})`,
            rem: getInvoiceRemaining(inv),
          });
        }
      }
    } else {
      if (party && getPartyOpeningCreditRemaining(party) > 0) {
        list.push({
          targetType: 'opening',
          label: 'رصيد سابق مستحق له',
          rem: getPartyOpeningCreditRemaining(party),
        });
      }
      for (const s of preVoucherState.supplierSessions) {
        if (normalizeArabicSearch(s.supplierName) === clean && getSessionRemaining(s) > 0) {
          list.push({
            targetType: 'session',
            targetId: s.id,
            label: `فاتورة مورد ${formatShortDate(s.date)} (${s.date})`,
            rem: getSessionRemaining(s),
          });
        }
      }
    }
    return list;
  }, [preVoucherState, partyName, kind]);

  // Linked Invoices & Sessions allocated by this voucher
  const linkedDocs = useMemo(() => {
    if (!voucher) return [];
    const list: Array<{
      key: string;
      kind: 'invoice' | 'session' | 'opening';
      title: string;
      sub: string;
      amount: number;
      discount: number;
      invoice?: CustomerInvoice;
      session?: SupplierSession;
    }> = [];
    for (let idx = 0; idx < (voucher.allocations || []).length; idx++) {
      const a = voucher.allocations[idx];
      if (a.targetType === 'invoice' && a.targetId) {
        const inv = state.invoices.find((i) => i.id === a.targetId);
        if (inv) {
          list.push({
            key: `inv-${inv.id}-${idx}`,
            kind: 'invoice',
            title: `فاتورة بيع · ${inv.customerName}`,
            sub: inv.date,
            amount: a.amount,
            discount: a.discount,
            invoice: inv,
          });
        }
      } else if (a.targetType === 'session' && a.targetId) {
        const sess = state.supplierSessions.find((s) => s.id === a.targetId);
        if (sess) {
          list.push({
            key: `sess-${sess.id}-${idx}`,
            kind: 'session',
            title: `فاتورة مورد · ${sess.supplierName}`,
            sub: sess.date,
            amount: a.amount,
            discount: a.discount,
            session: sess,
          });
        }
      } else if (a.targetType === 'opening') {
        list.push({
          key: `open-${idx}`,
          kind: 'opening',
          title: 'تسديد من الرصيد الافتتاحي / السابق',
          sub: voucher.partyName,
          amount: a.amount,
          discount: a.discount,
        });
      }
    }
    return list;
  }, [voucher, state.invoices, state.supplierSessions]);

  const linkedAdvanceSession = useMemo(
    () =>
      voucher?.sourceSessionAdvanceId
        ? state.supplierSessions.find((s) => s.id === voucher.sourceSessionAdvanceId)
        : undefined,
    [voucher?.sourceSessionAdvanceId, state.supplierSessions]
  );

  if (!voucher) return null;

  const isForeign = currency !== LOCAL_CURRENCY;
  const enteredForeignAmt = round2(parseEnFloat(amountStr));
  const rateVal = isForeign ? parseEnFloat(exchangeRateStr) : 1;
  const localAmountVal = isForeign ? round2(enteredForeignAmt * rateVal) : enteredForeignAmt;

  const targetKey = (t: { targetType: 'invoice' | 'session' | 'opening'; targetId?: string }) =>
    `${t.targetType}:${t.targetType === 'opening' ? '' : t.targetId || ''}`;

  const selectedTargets = openTargetsForParty.filter((t) => Boolean(allocMap[targetKey(t)]));
  const explicitDiscountTotal = round2(
    selectedTargets.reduce(
      (s, t) => s + Math.max(0, parseEnFloat(allocMap[targetKey(t)]?.discountStr || '0')),
      0
    )
  );
  const totalCapableOnSelected = round2(
    selectedTargets.reduce((s, t) => {
      const rowDisc = keepDiscount
        ? 0
        : Math.max(0, parseEnFloat(allocMap[targetKey(t)]?.discountStr || '0'));
      return s + Math.max(0, t.rem - rowDisc);
    }, 0)
  );
  const overpayExcess =
    selectedTargets.length > 0 && localAmountVal > totalCapableOnSelected
      ? round2(localAmountVal - totalCapableOnSelected)
      : 0;

  const syncAmountFromAlloc = (nextMap: Record<string, { amountStr: string; discountStr: string }>) => {
    const sumLocal = round2(
      Object.values(nextMap).reduce(
        (s, d) => s + Math.max(0, parseEnFloat(d.amountStr || '0')),
        0
      )
    );
    if (sumLocal <= 0) {
      setAmountStr('');
    } else if (isForeign && rateVal > 0) {
      setAmountStr(String(round2(sumLocal / rateVal)));
    } else {
      setAmountStr(String(sumLocal));
    }
  };

  const toggleTarget = (t: (typeof openTargetsForParty)[number]) => {
    const k = targetKey(t);
    if (allocMap[k]) {
      const next = { ...allocMap };
      delete next[k];
      setAllocMap(next);
      if (Object.keys(next).length > 0) {
        syncAmountFromAlloc(next);
      }
    } else {
      const alreadyAssigned = round2(
        Object.values(allocMap).reduce(
          (s, d) => s + Math.max(0, parseEnFloat(d.amountStr || '0')),
          0
        )
      );
      const unassigned = round2(Math.max(0, localAmountVal - alreadyAssigned));
      const fill = unassigned > 0 ? round2(Math.min(t.rem, unassigned)) : t.rem;
      const next = { ...allocMap, [k]: { amountStr: String(fill), discountStr: '' } };
      setAllocMap(next);
      if (unassigned <= 0) {
        syncAmountFromAlloc(next);
      }
    }
  };

  const handleMainAmountChange = (rawVal: string) => {
    const val = sanitizeDecimalInput(rawVal);
    setAmountStr(val);
    if (selectedTargets.length === 0) return;
    const rawNum = parseEnFloat(val);
    let remLocal = isForeign ? round2(rawNum * rateVal) : round2(rawNum);
    const nextMap = { ...allocMap };
    for (const t of selectedTargets) {
      const k = targetKey(t);
      const prevDisc = nextMap[k]?.discountStr || '';
      const discNum = Math.max(0, parseEnFloat(prevDisc));
      const maxCap = round2(Math.max(0, t.rem - discNum));
      const take = round2(Math.min(maxCap, Math.max(0, remLocal)));
      remLocal = round2(remLocal - take);
      nextMap[k] = {
        amountStr: take > 0 ? String(take) : '0',
        discountStr: prevDisc,
      };
    }
    setAllocMap(nextMap);
  };

  const commitSave = (options?: {
    confirmedParties?: PendingNewParty[];
    unallocatedOnly?: boolean;
  }) => {
    const cleanParty = normalizePartyName(partyName);

    let nextParties = preVoucherState.parties;
    if (options?.confirmedParties && options.confirmedParties.length > 0) {
      for (const cp of options.confirmedParties) {
        nextParties = ensurePartyExists(nextParties, cp.name, cp.branch).parties;
      }
    } else {
      nextParties = ensurePartyExists(
        nextParties,
        cleanParty,
        kind === 'قبض' ? 'عميل' : 'مورد'
      ).parties;
    }

    const useExplicit = !options?.unallocatedOnly && selectedTargets.length > 0;
    const preferredTargets: VoucherTargetRef[] = selectedTargets.map((t) => ({
      targetType: t.targetType,
      targetId: t.targetId,
    }));
    const explicitAllocations = useExplicit
      ? selectedTargets.map((t, idx) => {
          const d = allocMap[targetKey(t)];
          const amt = Math.max(0, parseEnFloat(d?.amountStr || '0'));
          let disc = Math.max(0, parseEnFloat(d?.discountStr || '0'));
          if (keepDiscount && disc === 0 && idx === selectedTargets.length - 1) {
            disc = round2(Math.max(0, t.rem - amt));
          }
          return {
            targetType: t.targetType,
            targetId: t.targetId,
            amount: amt,
            discount: disc,
          };
        })
      : undefined;

    const {
      allocations,
      discountAmount,
      excessMode: savedExcessMode,
      excessDiscount,
    } = buildVoucherAllocations(preVoucherState, {
      kind,
      partyName: cleanParty,
      amount: localAmountVal,
      applyRemainingDiscount: keepDiscount,
      excessMode,
      preferredTargets,
      explicitAllocations,
      unallocatedOnly: Boolean(options?.unallocatedOnly),
    });

    const keepAdvanceLink =
      Boolean(voucher.sourceSessionAdvanceId) &&
      Boolean(linkedAdvanceSession) &&
      kind === 'صرف' &&
      normalizeArabicSearch(cleanParty) ===
        normalizeArabicSearch(linkedAdvanceSession!.supplierName) &&
      localAmountVal > 0;

    const updatedVoucher: Voucher = {
      ...voucher,
      date: date || voucher.date,
      kind,
      partyName: cleanParty,
      note: note.trim(),
      amount: localAmountVal,
      discountAmount,
      excessMode: savedExcessMode,
      excessDiscount,
      cashAccountId: cashAccountId || MAIN_CASH_ACCOUNT_ID,
      currency,
      foreignAmount: isForeign ? enteredForeignAmt : localAmountVal,
      exchangeRate: isForeign ? rateVal : 1,
      sourceSessionAdvanceId: keepAdvanceLink ? voucher.sourceSessionAdvanceId : undefined,
      allocations,
    };

    const nextRates =
      isForeign && rateVal > 0
        ? { ...(preVoucherState.settings.exchangeRates || {}), [currency]: rateVal }
        : preVoucherState.settings.exchangeRates;

    const next = recalculateAllocations({
      ...preVoucherState,
      settings: {
        ...preVoucherState.settings,
        exchangeRates: nextRates,
      },
      parties: nextParties,
      vouchers: [...preVoucherState.vouchers, updatedVoucher],
    });

    onUpdateState(next);
    onClose();
  };

  const handleSave = () => {
    setErrorMsg('');
    const cleanParty = normalizePartyName(partyName);
    if (!cleanParty) {
      setErrorMsg('الرجاء إدخال اسم الحساب.');
      return;
    }
    if (isForeign && enteredForeignAmt > 0 && rateVal <= 0) {
      setErrorMsg(`الرجاء إدخال سعر الصرف لـ (${currency}) مقابل الريال اليمني.`);
      return;
    }
    if (localAmountVal <= 0 && !keepDiscount && explicitDiscountTotal <= 0) {
      setErrorMsg('الرجاء إدخال مبلغ أكبر من صفر.');
      return;
    }

    if (openTargetsForParty.length > 0 && selectedTargets.length === 0) {
      setUnselectedModalOpen(true);
      return;
    }

    const existing = state.parties.find((p) => normalizePartyName(p.name) === cleanParty);
    if (!existing) {
      setPendingNewParties([
        {
          name: cleanParty,
          branch: kind === 'قبض' ? 'عميل' : 'مورد',
        },
      ]);
      return;
    }

    commitSave();
  };

  const handleDelete = () => {
    const next = archiveVoucherToTrash(state, voucher.id);
    onUpdateState(next);
    onClose();
  };

  const handlePrintClick = () => {
    const title = `سند ${voucher.kind} - ${voucher.partyName} (${voucher.date})`;
    if (onPrint) onPrint(title);
    else window.print();
  };

  const showNav = Boolean(onPrev || onNext);

  // Visual diff preview values
  const oldPartyKey = normalizeArabicSearch(voucher.partyName);
  const cleanDraftParty = normalizePartyName(partyName);
  const newPartyKey = normalizeArabicSearch(cleanDraftParty);
  const partyRenamed = Boolean(newPartyKey && newPartyKey !== oldPartyKey);
  const oldPartyCurrentBal = balancesByName.get(oldPartyKey) || 0;
  const newPartyCurrentBal = balancesByName.get(newPartyKey) || 0;
  const oldNetVoucherEffect = round2(
    (voucher.amount || 0) +
      (voucher.discountAmount || 0) -
      (voucher.excessMode === 'discount' ? voucher.excessDiscount || 0 : 0)
  );
  const oldSignedEffect = voucher.kind === 'قبض' ? -oldNetVoucherEffect : oldNetVoucherEffect;
  const draftNetEffect = round2(localAmountVal + explicitDiscountTotal);
  const draftSignedEffect = kind === 'قبض' ? -draftNetEffect : draftNetEffect;
  const hasVisualDiff =
    kind !== voucher.kind ||
    partyRenamed ||
    Math.abs(localAmountVal - voucher.amount) > 0.009 ||
    Math.abs(explicitDiscountTotal - (voucher.discountAmount || 0)) > 0.009;
  const oldPartyProjectedBal = round2(oldPartyCurrentBal - oldSignedEffect);
  const targetPartyProjectedBal = partyRenamed
    ? round2(newPartyCurrentBal + draftSignedEffect)
    : round2(oldPartyCurrentBal - oldSignedEffect + draftSignedEffect);

  const vTheme = kind === 'قبض' ? MOVEMENT_COLORS.receipt : MOVEMENT_COLORS.payment;

  return (
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`print-modal-box flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl sm:pb-0 ${vTheme.modalBorderClass}`}
      >
        {/* Bottom-Sheet Drag Handle on Mobile */}
        <div className={`no-print flex justify-center pt-2 sm:hidden ${vTheme.headerBgClass}`}>
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        {/* Sticky Colored Header + Spaced Prev/Next Navigation */}
        <div className={`no-print shrink-0 px-4 py-3 ${vTheme.headerBgClass}`}>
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
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md border border-white/35 bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white">
                  سند {kind}
                </span>
                <h3 className="truncate text-base font-bold text-white">{voucher.partyName}</h3>
              </div>
              <p className="mt-0.5 text-xs text-white/85">
                التاريخ: <span className="font-num">{voucher.date}</span> · المبلغ:{' '}
                <span className="font-num font-bold text-white">
                  {formatNum(voucher.amount)} {LOCAL_CURRENCY}
                </span>
                {voucher.currency && voucher.currency !== LOCAL_CURRENCY && (
                  <span>
                    {' '}
                    ({formatNum(voucher.foreignAmount || 0)} {voucher.currency} ×{' '}
                    {formatNum(voucher.exchangeRate || 1)})
                  </span>
                )}
                {voucher.discountAmount > 0 && (
                  <span> · الخصم: {formatNum(voucher.discountAmount)}</span>
                )}
              </p>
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

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {/* Print-only company header */}
          <div className="print-only mb-4 hidden border-b-2 border-slate-900 pb-3 text-center">
            <div className="flex items-center justify-center gap-3">
              {state.settings.logoDataUrl && (
                <img
                  src={state.settings.logoDataUrl}
                  alt={state.settings.companyName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-lg border border-slate-300 object-cover"
                />
              )}
              <div>
                <h2 className="text-lg font-bold">{state.settings.companyName}</h2>
                <p className="text-xs text-slate-700">
                  سند {voucher.kind} · {voucher.partyName} · {voucher.date}
                </p>
              </div>
            </div>
          </div>

          {/* Linked Documents Section */}
          {linkedDocs.length > 0 && (
            <div className="no-print mb-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                <Link2 className="h-3.5 w-3.5 text-teal-700" />
                <span>الفواتير والمستندات المرتبطة ({linkedDocs.length})</span>
              </div>
              <div className="space-y-1.5">
                {linkedDocs.map((doc) => {
                  const clickable =
                    (doc.kind === 'invoice' && doc.invoice && onOpenLinkedInvoice) ||
                    (doc.kind === 'session' && doc.session && onOpenLinkedSession);
                  return (
                    <button
                      key={doc.key}
                      type="button"
                      disabled={!clickable}
                      onClick={() => {
                        if (doc.kind === 'invoice' && doc.invoice && onOpenLinkedInvoice) {
                          onOpenLinkedInvoice(doc.invoice);
                        } else if (doc.kind === 'session' && doc.session && onOpenLinkedSession) {
                          onOpenLinkedSession(doc.session);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-right text-xs transition-colors ${
                        doc.kind === 'invoice'
                          ? 'border-blue-200 bg-blue-50/70 hover:bg-blue-100'
                          : doc.kind === 'session'
                            ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100'
                            : 'border-slate-200 bg-white'
                      } disabled:cursor-default disabled:hover:bg-white`}
                    >
                      <div className="min-w-0">
                        <span
                          className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                            doc.kind === 'invoice'
                              ? 'bg-blue-700'
                              : doc.kind === 'session'
                                ? 'bg-amber-600'
                                : 'bg-slate-600'
                          }`}
                        >
                          {doc.kind === 'invoice'
                            ? 'فاتورة بيع'
                            : doc.kind === 'session'
                              ? 'فاتورة مورد'
                              : 'رصيد سابق'}
                        </span>
                        <span className="font-bold text-slate-900">{doc.title}</span>
                        <span className="font-num mr-1.5 text-slate-500">({doc.sub})</span>
                      </div>
                      <div className="font-num shrink-0 font-extrabold text-slate-900">
                        {formatNum(doc.amount)}
                        {doc.discount > 0 && (
                          <span className="mr-1 text-[10px] text-amber-800">
                            (خصم {formatNum(doc.discount)})
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {linkedAdvanceSession && (
            <div className="no-print mb-3 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-semibold text-blue-950">
              هذا السند مرتبط بـ <strong>المدفوع مقدماً</strong> في فاتورة المورد ({linkedAdvanceSession.supplierName} ·{' '}
              <span className="font-num">{linkedAdvanceSession.date}</span>). أي تعديل في المبلغ أو الصندوق أو الحذف ينعكس تلقائياً على الفاتورة والصندوق.
            </div>
          )}

          {errorMsg && (
            <div className="no-print mb-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">نوع السند</label>
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as 'قبض' | 'صرف');
                  setExcessMode('credit');
                  setAllocMap({});
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
              >
                <option value="قبض">قبض</option>
                <option value="صرف">صرف</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">التاريخ</label>
              <DateInput
                value={date}
                onChange={setDate}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-medium text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">اسم الحساب</label>
            <PartyAutocomplete
              value={partyName}
              onChange={(val) => {
                setPartyName(val);
                setExcessMode('credit');
                setAllocMap({});
              }}
              parties={state.parties}
              balancesByName={balancesByName}
              placeholder="اسم الحساب"
            />
          </div>

          {openTargetsForParty.length > 0 && (
            <div className="no-print">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                الفواتير المحتسب منها (ضع علامة صح وحدد المبلغ والخصم لكل فاتورة):
              </label>
              <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                {openTargetsForParty.map((t) => {
                  const k = targetKey(t);
                  const active = Boolean(allocMap[k]);
                  const draft = allocMap[k];
                  return (
                    <div
                      key={k}
                      className={`rounded-lg border ${
                        active ? 'border-teal-700 bg-teal-50/70' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleTarget(t)}
                        className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {active ? (
                            <CheckSquare className="h-3.5 w-3.5 text-teal-700" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span>{t.label}</span>
                        </span>
                        <span className="font-num text-red-700">المتبقي: {formatNum(t.rem)}</span>
                      </button>
                      {active && (
                        <div className="grid grid-cols-2 gap-2 border-t border-teal-200/70 bg-white/85 px-2.5 py-1.5">
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                              المبلغ للفاتورة
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              lang="en"
                              value={draft?.amountStr ?? ''}
                              onChange={(e) => {
                                const next = {
                                  ...allocMap,
                                  [k]: {
                                    amountStr: sanitizeDecimalInput(e.target.value),
                                    discountStr: draft?.discountStr || '',
                                  },
                                };
                                setAllocMap(next);
                                syncAmountFromAlloc(next);
                              }}
                              className="font-num w-full rounded-md border border-teal-300 bg-white px-2 py-1 text-center text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                              الخصم للفاتورة
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              dir="ltr"
                              lang="en"
                              value={draft?.discountStr ?? ''}
                              onChange={(e) => {
                                setAllocMap({
                                  ...allocMap,
                                  [k]: {
                                    amountStr: draft?.amountStr || '0',
                                    discountStr: sanitizeDecimalInput(e.target.value),
                                  },
                                });
                              }}
                              className="font-num w-full rounded-md border border-amber-300 bg-amber-50/40 px-2 py-1 text-center text-xs font-bold"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="no-print grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">العملة</label>
              <select
                value={currency}
                onChange={(e) => {
                  const nextCur = e.target.value;
                  setCurrency(nextCur);
                  if (nextCur === LOCAL_CURRENCY) {
                    setExchangeRateStr('');
                  } else if (!exchangeRateStr) {
                    const cached = state.settings.exchangeRates?.[nextCur];
                    if (cached) setExchangeRateStr(String(cached));
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
              >
                {CURRENCY_OPTIONS.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur === LOCAL_CURRENCY ? `${cur} (المحلية)` : cur}
                  </option>
                ))}
              </select>
            </div>
            {isForeign && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  سعر الصرف (بالريال اليمني)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  lang="en"
                  value={exchangeRateStr}
                  onChange={(e) => setExchangeRateStr(sanitizeDecimalInput(e.target.value))}
                  className="font-num w-full rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-center text-sm font-semibold"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {isForeign ? `المبلغ (${currency})` : 'المبلغ'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={amountStr}
                onChange={(e) => handleMainAmountChange(e.target.value)}
                className="font-num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">البيان / الملاحظة</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          {isForeign && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-950 flex items-center justify-between">
              <span>المعادل المضاف لحساب الطرف (محلي):</span>
              <span className="font-num font-bold text-blue-800">
                {formatNum(localAmountVal)} {LOCAL_CURRENCY}
              </span>
            </div>
          )}

          {cashAccounts.length > 1 && (
            <div className="no-print">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                الصندوق / البنك / الصرافة
              </label>
              <select
                value={cashAccountId}
                onChange={(e) => setCashAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
              >
                {cashAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.kind})
                  </option>
                ))}
              </select>
            </div>
          )}

          {overpayExcess > 0 && (
            <div className="no-print rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs">
              <div className="mb-2 flex items-center justify-between font-bold text-emerald-950">
                <span>المبلغ يزيد عن الفواتير المحددة بمقدار:</span>
                <span className="font-num text-sm text-emerald-800">{formatNum(overpayExcess)}</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setExcessMode('credit')}
                  className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-right text-[11px] font-bold transition-colors ${
                    excessMode === 'credit'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {kind === 'قبض' ? 'رصيد دائن (له) في الحساب' : 'دفعة على الحساب (عليه)'}
                </button>
                <button
                  type="button"
                  onClick={() => setExcessMode('discount')}
                  className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-right text-[11px] font-bold transition-colors ${
                    excessMode === 'discount'
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {kind === 'قبض'
                    ? 'اعتماد الزيادة كخصم مكتسب (لنا)'
                    : 'اعتماد الزيادة كخصم مسموح به (علينا)'}
                </button>
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            <input
              type="checkbox"
              checked={keepDiscount}
              onChange={(e) => setKeepDiscount(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            <span>
              {kind === 'قبض'
                ? 'احتساب المتبقي من الفاتورة كخصم مسموح به (علينا)'
                : 'احتساب المتبقي من الفاتورة كخصم مكتسب (لنا)'}
            </span>
          </label>
        </div>

          {/* Visual Diff Confirmation Banner before Save */}
          {hasVisualDiff && (
            <div className="no-print mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs space-y-1.5">
              <div className="font-extrabold text-amber-950">معاينة أثر التعديل قبل الحفظ:</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-amber-900">
                <span>
                  المبلغ: <span className="font-num line-through text-slate-500">{formatNum(voucher.amount)}</span>{' '}
                  ← <strong className="font-num text-amber-950">{formatNum(localAmountVal)}</strong>
                </span>
                {kind !== voucher.kind && (
                  <span>
                    النوع: <span className="line-through text-slate-500">{voucher.kind}</span> ←{' '}
                    <strong>{kind}</strong>
                  </span>
                )}
              </div>
              {partyRenamed ? (
                <div className="space-y-1 border-t border-amber-200 pt-1.5">
                  <div className="flex items-center justify-between text-slate-700">
                    <span>رصيد ({voucher.partyName}) بعد النقل:</span>
                    <span className="font-num font-bold">{formatBalanceLabel(oldPartyProjectedBal)}</span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-900">
                    <span>رصيد ({cleanDraftParty}) الجديد:</span>
                    <span className="font-num font-bold">{formatBalanceLabel(targetPartyProjectedBal)}</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between border-t border-amber-200 pt-1.5 text-slate-800">
                  <span>رصيد ({voucher.partyName}):</span>
                  <span className="font-num">
                    <span className="line-through text-slate-500">{formatBalanceLabel(oldPartyCurrentBal)}</span> ←{' '}
                    <strong className="text-amber-950">{formatBalanceLabel(targetPartyProjectedBal)}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {confirmDelete && (
            <div className="no-print mt-4 rounded-xl border border-red-300 bg-red-50 p-3.5">
              <p className="text-xs font-bold text-red-900">
                هل تريد حذف هذا السند نهائياً؟ سيتم عكس أثره من الصندوق والفواتير والخصومات تلقائياً.
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  className="rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                >
                  تأكيد الحذف
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  تراجع
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Simplified Sticky Footer Bar */}
        <div className="no-print shrink-0 border-t border-slate-200 bg-slate-50 px-3 py-3 sm:rounded-b-2xl">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleSave}
              className={`flex min-h-[42px] flex-1 items-center justify-center rounded-xl px-3 py-2 text-xs font-bold text-white whitespace-nowrap ${vTheme.saveBtnClass}`}
            >
              حفظ التعديلات
            </button>
            {onOpenQuickVoucher && (
              <button
                type="button"
                onClick={() => onOpenQuickVoucher(partyName || voucher?.partyName || '', kind)}
                className={`flex min-h-[42px] items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-white whitespace-nowrap ${
                  kind === 'قبض' ? 'bg-emerald-800 hover:bg-emerald-900' : 'bg-rose-800 hover:bg-rose-900'
                }`}
              >
                <Receipt className="h-3.5 w-3.5 shrink-0" />
                <span>سند جديد</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintClick}
              aria-label="طباعة"
              className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-900 px-3 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>طباعة</span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="المزيد من الإجراءات"
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {moreOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl z-20 divide-y divide-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setConfirmDelete((v) => !v);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>حذف السند</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {unselectedModalOpen && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUnselectedModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
            <h4 className="text-sm font-bold text-slate-900">لم تقم باختيار الفاتورة</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              توجد فواتير مفتوحة لهذا الحساب ولم تضع علامة صح على أي فاتورة. اختر فاتورة أو احفظه كرصيد دائن (له) في الحساب.
            </p>
            <div className="mt-3.5 space-y-2">
              <button
                type="button"
                onClick={() => setUnselectedModalOpen(false)}
                className="min-h-[40px] w-full rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white"
              >
                اختيار الفاتورة الآن
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnselectedModalOpen(false);
                  commitSave({ unallocatedOnly: true });
                }}
                className="min-h-[40px] w-full rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900"
              >
                {kind === 'قبض'
                  ? 'حفظ كرصيد دائن (له) في الحساب'
                  : 'حفظ كدفعة على الحساب للمورد'}
              </button>
            </div>
          </div>
        </div>
      )}

      <NewPartyConfirmModal
        open={Boolean(pendingNewParties && pendingNewParties.length > 0)}
        items={pendingNewParties || []}
        existingParties={state.parties}
        onConfirm={(confirmed) => {
          setPendingNewParties(null);
          commitSave({ confirmedParties: confirmed, unallocatedOnly: selectedTargets.length === 0 });
        }}
        onCancel={() => setPendingNewParties(null)}
      />
    </div>
  );
};
