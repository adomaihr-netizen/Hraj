import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Plus,
  Printer,
  Send,
  Square,
  X,
} from 'lucide-react';
import type { AppState, Voucher, VoucherExcessMode, VoucherTargetRef } from '../types/accounting';
import {
  CURRENCY_OPTIONS,
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  TAX_ACCOUNT_NAME,
  buildPartyBalancesMap,
  buildVoucherAllocations,
  createId,
  ensurePartyExists,
  formatBalanceLabel,
  formatDisplayDate,
  formatNum,
  formatShortDate,
  getCashAccounts,
  getInvoiceRemaining,
  getPartyNetBalance,
  getPartyOpeningCreditRemaining,
  getPartyOpeningRemaining,
  getSessionRemaining,
  getTaxAccountBalance,
  isTaxPartyName,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  recalculateAllocations,
  round2,
  sanitizeDecimalInput,
  todayISO,
} from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';
import { QuickPartyModal } from './QuickPartyModal';
import { DateInput } from './DateInput';
import { MOVEMENT_COLORS } from '../lib/movementColors';

interface QuickVoucherModalProps {
  open: boolean;
  state: AppState;
  initialKind?: 'قبض' | 'صرف';
  initialPartyName?: string;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onPrintVoucher?: (voucherId: string) => void;
}

interface OpenItemRow {
  key: string;
  targetType: 'invoice' | 'session' | 'opening';
  targetId?: string;
  partyName: string;
  date: string;
  title: string;
  rem: number;
}

export const QuickVoucherModal: React.FC<QuickVoucherModalProps> = ({
  open,
  state,
  initialKind = 'قبض',
  initialPartyName = '',
  onClose,
  onUpdateState,
  onPrintVoucher,
}) => {
  const [kind, setKind] = useState<'قبض' | 'صرف'>(initialKind);
  const [partyName, setPartyName] = useState(initialPartyName);
  const [dateISO, setDateISO] = useState(todayISO());
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [discountCheck, setDiscountCheck] = useState(false);
  const [excessMode, setExcessMode] = useState<VoucherExcessMode>('credit');
  const [closeAfterSave, setCloseAfterSave] = useState(true);
  const [allocMap, setAllocMap] = useState<
    Record<string, { amountStr: string; discountStr: string }>
  >({});
  const [unselectedAction, setUnselectedAction] = useState<'save' | 'whatsapp' | 'print' | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [quickPartyOpen, setQuickPartyOpen] = useState(false);
  const [cashAccountId, setCashAccountId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [currency, setCurrency] = useState<string>(LOCAL_CURRENCY);
  const [exchangeRateStr, setExchangeRateStr] = useState('');

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);

  const partyInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setKind(initialKind);
      setPartyName(initialPartyName);
      setDateISO(todayISO());
      setAmountStr('');
      setNote('');
      setDiscountCheck(false);
      setExcessMode('credit');
      setAllocMap({});
      setUnselectedAction(null);
      setCashAccountId(MAIN_CASH_ACCOUNT_ID);
      setCurrency(LOCAL_CURRENCY);
      setExchangeRateStr('');
      setErrorMsg('');
      setSavedNotice('');
    }
  }, [open, initialKind, initialPartyName]);

  const cleanParty = normalizePartyName(partyName);

  const allSearchParties = useMemo(() => {
    const map = new Map(state.parties.map((p) => [normalizePartyName(p.name), p]));
    for (const inv of state.invoices) {
      const n = normalizePartyName(inv.customerName);
      if (n && !map.has(n)) {
        map.set(n, {
          id: `virt_${n}`,
          name: n,
          type: 'عميل',
          phone: '',
          openingBalance: 0,
          openingDate: inv.date,
          openingPaid: 0,
          openingDiscount: 0,
        });
      }
    }
    for (const s of state.supplierSessions) {
      const n = normalizePartyName(s.supplierName);
      if (n && !map.has(n)) {
        map.set(n, {
          id: `virt_${n}`,
          name: n,
          type: 'مورد',
          phone: '',
          openingBalance: 0,
          openingDate: s.date,
          openingPaid: 0,
          openingDiscount: 0,
        });
      }
    }
    return Array.from(map.values());
  }, [state.parties, state.invoices, state.supplierSessions]);

  const resolvedPartyName = useMemo(() => {
    if (!cleanParty) return '';
    const norm = normalizeArabicSearch(cleanParty);
    const match = allSearchParties.find((p) => normalizeArabicSearch(p.name) === norm);
    return match ? match.name : cleanParty;
  }, [cleanParty, allSearchParties]);

  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);

  const currentPartyBalance = useMemo(() => {
    if (!resolvedPartyName) return 0;
    return getPartyNetBalance(state, resolvedPartyName);
  }, [state, resolvedPartyName]);

  const partyOpenItems: OpenItemRow[] = useMemo(() => {
    if (!resolvedPartyName) return [];
    const norm = normalizeArabicSearch(resolvedPartyName);
    const rows: OpenItemRow[] = [];
    const party = state.parties.find((p) => normalizeArabicSearch(p.name) === norm);

    if (kind === 'قبض') {
      if (party && getPartyOpeningRemaining(party) > 0) {
        rows.push({
          key: `opening:${norm}`,
          targetType: 'opening',
          partyName: party.name,
          date: party.openingDate || '0000-01-01',
          title: 'رصيد افتتاحي / سابق',
          rem: getPartyOpeningRemaining(party),
        });
      }
      state.invoices
        .filter((i) => normalizeArabicSearch(i.customerName) === norm && getInvoiceRemaining(i) > 0)
        .sort((a, b) => a.date.localeCompare(b.date))
        .forEach((inv) => {
          rows.push({
            key: `invoice:${inv.id}`,
            targetType: 'invoice',
            targetId: inv.id,
            partyName: inv.customerName,
            date: inv.date,
            title: `فاتورة ${formatShortDate(inv.date)}`,
            rem: getInvoiceRemaining(inv),
          });
        });
    } else {
      if (party && getPartyOpeningCreditRemaining(party) > 0) {
        rows.push({
          key: `opening:${norm}`,
          targetType: 'opening',
          partyName: party.name,
          date: party.openingDate || '0000-01-01',
          title: 'رصيد سابق له',
          rem: getPartyOpeningCreditRemaining(party),
        });
      }
      state.supplierSessions
        .filter((s) => normalizeArabicSearch(s.supplierName) === norm && getSessionRemaining(s) > 0)
        .sort((a, b) => a.date.localeCompare(b.date))
        .forEach((s) => {
          rows.push({
            key: `session:${s.id}`,
            targetType: 'session',
            targetId: s.id,
            partyName: s.supplierName,
            date: s.date,
            title: `توريد ${formatShortDate(s.date)}`,
            rem: getSessionRemaining(s),
          });
        });
    }
    return rows;
  }, [resolvedPartyName, kind, state.parties, state.invoices, state.supplierSessions]);

  const effectiveSelectedItems = useMemo(() => {
    if (partyOpenItems.length === 0) return [];
    return partyOpenItems.filter((item) => Boolean(allocMap[item.key]));
  }, [partyOpenItems, allocMap]);

  const selectedTotalRem = round2(effectiveSelectedItems.reduce((s, x) => s + x.rem, 0));
  const isForeignCurrency = currency !== LOCAL_CURRENCY;
  const enteredForeignAmount = round2(parseEnFloat(amountStr));
  const exchangeRate = isForeignCurrency ? parseEnFloat(exchangeRateStr) : 1;
  const localEquivalentAmount = isForeignCurrency
    ? round2(enteredForeignAmount * exchangeRate)
    : enteredForeignAmount;

  const explicitDiscountTotal = round2(
    effectiveSelectedItems.reduce(
      (s, it) => s + Math.max(0, parseEnFloat(allocMap[it.key]?.discountStr || '0')),
      0
    )
  );
  const explicitAmountTotal = round2(
    effectiveSelectedItems.reduce(
      (s, it) => s + Math.max(0, parseEnFloat(allocMap[it.key]?.amountStr || '0')),
      0
    )
  );

  const totalCapableOnSelected = round2(
    effectiveSelectedItems.reduce((s, it) => {
      const rowDisc = discountCheck
        ? 0
        : Math.max(0, parseEnFloat(allocMap[it.key]?.discountStr || '0'));
      return s + Math.max(0, it.rem - rowDisc);
    }, 0)
  );
  const overpayExcess =
    effectiveSelectedItems.length > 0 && localEquivalentAmount > totalCapableOnSelected
      ? round2(localEquivalentAmount - totalCapableOnSelected)
      : 0;

  const previewDiscount =
    explicitDiscountTotal > 0
      ? explicitDiscountTotal
      : discountCheck && effectiveSelectedItems.length > 0
        ? round2(Math.max(0, selectedTotalRem - localEquivalentAmount))
        : 0;

  const isTaxSelected = isTaxPartyName(resolvedPartyName || cleanParty);
  const taxAvailBalance = isTaxSelected ? getTaxAccountBalance(state) : 0;

  if (!open) return null;

  const vTheme = kind === 'قبض' ? MOVEMENT_COLORS.receipt : MOVEMENT_COLORS.payment;
  const isReceipt = kind === 'قبض';

  const syncMainAmountFromMap = (
    nextMap: Record<string, { amountStr: string; discountStr: string }>,
    rateOverride = exchangeRate,
    foreignOverride = isForeignCurrency
  ) => {
    const sumLocal = round2(
      Object.values(nextMap).reduce(
        (s, d) => s + Math.max(0, parseEnFloat(d.amountStr || '0')),
        0
      )
    );
    if (sumLocal <= 0) {
      setAmountStr('');
    } else if (foreignOverride && rateOverride > 0) {
      setAmountStr(String(round2(sumLocal / rateOverride)));
    } else {
      setAmountStr(String(sumLocal));
    }
  };

  const handleCurrencyChange = (nextCur: string) => {
    const nextIsForeign = nextCur !== LOCAL_CURRENCY;
    const cached = nextIsForeign ? state.settings.exchangeRates?.[nextCur] || 0 : 1;
    setCurrency(nextCur);
    if (!nextIsForeign) {
      setExchangeRateStr('');
    } else {
      setExchangeRateStr(cached > 0 ? String(cached) : '');
    }
    const matchingBox = cashAccounts.find((c) => (c.currency || LOCAL_CURRENCY) === nextCur);
    if (matchingBox) {
      setCashAccountId(matchingBox.id);
    }
    if (Object.keys(allocMap).length > 0) {
      syncMainAmountFromMap(allocMap, cached, nextIsForeign);
    }
  };

  const toggleItemSelection = (item: OpenItemRow) => {
    if (allocMap[item.key]) {
      const nextMap = { ...allocMap };
      delete nextMap[item.key];
      setAllocMap(nextMap);
      if (Object.keys(nextMap).length > 0) {
        syncMainAmountFromMap(nextMap);
      } else {
        setAmountStr('');
      }
    } else {
      const alreadyAssigned = round2(
        Object.values(allocMap).reduce(
          (s, d) => s + Math.max(0, parseEnFloat(d.amountStr || '0')),
          0
        )
      );
      const unassigned = round2(Math.max(0, localEquivalentAmount - alreadyAssigned));
      const fillAmt = unassigned > 0 ? round2(Math.min(item.rem, unassigned)) : item.rem;
      const nextMap = {
        ...allocMap,
        [item.key]: { amountStr: String(fillAmt), discountStr: '' },
      };
      setAllocMap(nextMap);
      if (unassigned <= 0) {
        syncMainAmountFromMap(nextMap);
      }
    }
  };

  const handleRowAmountChange = (item: OpenItemRow, rawVal: string) => {
    const val = sanitizeDecimalInput(rawVal);
    const numVal = Math.max(0, parseEnFloat(val));
    const existing = allocMap[item.key] || { amountStr: '', discountStr: '' };
    const nextMap = {
      ...allocMap,
      [item.key]: {
        amountStr: val,
        discountStr: discountCheck
          ? String(round2(Math.max(0, item.rem - numVal)))
          : existing.discountStr,
      },
    };
    setAllocMap(nextMap);
    syncMainAmountFromMap(nextMap);
  };

  const handleRowDiscountChange = (item: OpenItemRow, rawVal: string) => {
    const val = sanitizeDecimalInput(rawVal);
    const existing = allocMap[item.key] || { amountStr: '0', discountStr: '' };
    setAllocMap({
      ...allocMap,
      [item.key]: { ...existing, discountStr: val },
    });
  };

  const handleRowFillRemainingDiscount = (item: OpenItemRow) => {
    const existing = allocMap[item.key] || { amountStr: '0', discountStr: '' };
    const rowAmt = Math.max(0, parseEnFloat(existing.amountStr));
    const remDisc = round2(Math.max(0, item.rem - rowAmt));
    setAllocMap({
      ...allocMap,
      [item.key]: { ...existing, discountStr: remDisc > 0 ? String(remDisc) : '' },
    });
  };

  const handleMainAmountChange = (rawVal: string) => {
    const val = sanitizeDecimalInput(rawVal);
    setAmountStr(val);
    if (effectiveSelectedItems.length === 0) return;
    const rawNum = parseEnFloat(val);
    let remLocal = isForeignCurrency ? round2(rawNum * exchangeRate) : round2(rawNum);
    const nextMap: Record<string, { amountStr: string; discountStr: string }> = {};
    for (const item of effectiveSelectedItems) {
      const take = round2(Math.min(item.rem, Math.max(0, remLocal)));
      remLocal = round2(remLocal - take);
      nextMap[item.key] = {
        amountStr: take > 0 ? String(take) : '0',
        discountStr: allocMap[item.key]?.discountStr || '',
      };
    }
    setAllocMap(nextMap);
  };

  const resetEntryOnly = () => {
    setPartyName('');
    setAmountStr('');
    setNote('');
    setDiscountCheck(false);
    setExcessMode('credit');
    setAllocMap({});
    setUnselectedAction(null);
    setErrorMsg('');
  };

  const validateAndCheckSelection = (action: 'save' | 'whatsapp' | 'print'): boolean => {
    setErrorMsg('');
    setSavedNotice('');
    if (!cleanParty) {
      setErrorMsg('الرجاء اختيار أو كتابة اسم الحساب.');
      return false;
    }
    if (isForeignCurrency && enteredForeignAmount > 0 && exchangeRate <= 0) {
      setErrorMsg(`الرجاء إدخال سعر الصرف لـ (${currency}) مقابل الريال اليمني.`);
      return false;
    }
    if (localEquivalentAmount <= 0 && !discountCheck && explicitDiscountTotal <= 0) {
      setErrorMsg('الرجاء إدخال المبلغ.');
      return false;
    }
    if (discountCheck && effectiveSelectedItems.length === 0) {
      setErrorMsg('الرجاء وضع علامة صح على الفاتورة المراد احتساب خصم المتبقي عليها.');
      return false;
    }
    if (partyOpenItems.length > 0 && effectiveSelectedItems.length === 0) {
      setUnselectedAction(action);
      return false;
    }
    return true;
  };

  const saveVoucherRecord = (
    unallocatedOnly = false
  ): { voucher: Voucher; nextState: AppState } | null => {
    const targetName = resolvedPartyName || cleanParty;
    const baseParties = ensurePartyExists(
      state.parties,
      targetName,
      kind === 'قبض' ? 'عميل' : 'مورد'
    ).parties;

    const useExplicit = !unallocatedOnly && effectiveSelectedItems.length > 0;
    const preferredTargets: VoucherTargetRef[] = effectiveSelectedItems.map((it) => ({
      targetType: it.targetType,
      targetId: it.targetId,
    }));

    const explicitAllocations = useExplicit
      ? effectiveSelectedItems.map((it, idx) => {
          const draft = allocMap[it.key];
          const rowAmt = Math.max(0, parseEnFloat(draft?.amountStr || '0'));
          let rowDisc = Math.max(0, parseEnFloat(draft?.discountStr || '0'));
          if (
            discountCheck &&
            rowDisc === 0 &&
            idx === effectiveSelectedItems.length - 1
          ) {
            rowDisc = round2(Math.max(0, it.rem - rowAmt));
          }
          return {
            targetType: it.targetType,
            targetId: it.targetId,
            amount: rowAmt,
            discount: rowDisc,
          };
        })
      : undefined;

    const {
      allocations,
      discountAmount,
      excessMode: savedExcessMode,
      excessDiscount,
    } = buildVoucherAllocations(state, {
      kind,
      partyName: targetName,
      amount: localEquivalentAmount,
      applyRemainingDiscount: discountCheck,
      excessMode,
      preferredTargets,
      explicitAllocations,
      unallocatedOnly,
    });

    const newVoucher: Voucher = {
      id: createId('vch'),
      date: dateISO || todayISO(),
      kind,
      partyName: targetName,
      note: note.trim(),
      amount: localEquivalentAmount,
      discountAmount,
      excessMode: savedExcessMode,
      excessDiscount,
      cashAccountId: cashAccountId || MAIN_CASH_ACCOUNT_ID,
      currency,
      foreignAmount: isForeignCurrency ? enteredForeignAmount : localEquivalentAmount,
      exchangeRate: isForeignCurrency ? exchangeRate : 1,
      allocations,
    };

    const nextRates =
      isForeignCurrency && exchangeRate > 0
        ? { ...(state.settings.exchangeRates || {}), [currency]: exchangeRate }
        : state.settings.exchangeRates;

    const next = recalculateAllocations({
      ...state,
      settings: {
        ...state.settings,
        exchangeRates: nextRates,
      },
      parties: baseParties,
      vouchers: [...state.vouchers, newVoucher],
    });

    onUpdateState(next);
    return { voucher: newVoucher, nextState: next };
  };

  const executeAction = (action: 'save' | 'whatsapp' | 'print', unallocatedOnly = false) => {
    const res = saveVoucherRecord(unallocatedOnly);
    if (!res) return;
    if (action === 'save') {
      if (closeAfterSave) {
        onClose();
      } else {
        resetEntryOnly();
        setSavedNotice(`تم حفظ سند ${res.voucher.kind} لحساب (${res.voucher.partyName}) بنجاح.`);
        setTimeout(() => partyInputRef.current?.focus(), 40);
      }
    } else if (action === 'print') {
      onClose();
      onPrintVoucher?.(res.voucher.id);
    } else {
      const { voucher, nextState } = res;
      const afterBal = getPartyNetBalance(nextState, voucher.partyName);
      const party = nextState.parties.find(
        (p) => normalizePartyName(p.name) === normalizePartyName(voucher.partyName)
      );
      const cleanPhone = party?.phone ? party.phone.replace(/[^0-9]/g, '') : '';
      const lines = [
        `*${nextState.settings.companyName}*`,
        `سند ${voucher.kind}: *${voucher.partyName}*`,
        `التاريخ: ${formatDisplayDate(voucher.date)}`,
        `المبلغ: *${formatNum(voucher.amount)}*`,
        voucher.discountAmount > 0
          ? `${voucher.kind === 'قبض' ? 'خصم مسموح به' : 'خصم مكتسب'}: *${formatNum(voucher.discountAmount)}*`
          : '',
        voucher.excessMode === 'discount' && (voucher.excessDiscount || 0) > 0
          ? `${voucher.kind === 'قبض' ? 'خصم مكتسب (فرق زيادة)' : 'خصم مسموح به (فرق زيادة)'}: *${formatNum(voucher.excessDiscount || 0)}*`
          : '',
        voucher.note ? `التفاصيل: ${voucher.note}` : '',
        `الرصيد بعد السند: *${formatBalanceLabel(afterBal)}*`,
      ].filter(Boolean);

      const url = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`
        : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (closeAfterSave) {
        onClose();
      } else {
        resetEntryOnly();
        setSavedNotice(`تم حفظ سند ${voucher.kind} وتجهيز رسالة واتساب.`);
      }
    }
  };

  const handleSave = () => {
    if (!validateAndCheckSelection('save')) return;
    executeAction('save');
  };

  const handleSaveAndPrint = () => {
    if (!validateAndCheckSelection('print')) return;
    executeAction('print');
  };

  const handleSaveAndWhatsApp = () => {
    if (!validateAndCheckSelection('whatsapp')) return;
    executeAction('whatsapp');
  };

  return (
    <>
      <div
        className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className={`max-h-[93dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl ${vTheme.modalBorderClass}`}
        >
          {/* Modal Top Strip — Unified Document Color */}
          <div
            className={`flex items-center justify-between px-4 py-3 text-white ${vTheme.headerBgClass}`}
          >
            <h3 className="text-sm font-extrabold">
              {isReceipt ? 'إضافة سند قبض (استلام نقدي)' : 'إضافة سند صرف (دفع نقدي)'}
            </h3>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-white/90">
              <input
                type="checkbox"
                checked={closeAfterSave}
                onChange={(e) => setCloseAfterSave(e.target.checked)}
                className="h-4 w-4 accent-white"
              />
              <span>الإغلاق بعد الحفظ</span>
            </label>
          </div>

          <div className="space-y-3 p-4">
            {errorMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {savedNotice && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{savedNotice}</span>
              </div>
            )}

            {/* Date & Kind Quick Row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">التاريخ</label>
                <DateInput
                  value={dateISO}
                  onChange={setDateISO}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-900 focus-within:border-blue-600 focus-within:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">نوع السند</label>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setKind('قبض');
                      setExcessMode('credit');
                      setAllocMap({});
                    }}
                    className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                      kind === 'قبض' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-700'
                    }`}
                  >
                    قبض
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKind('صرف');
                      setExcessMode('credit');
                      setAllocMap({});
                    }}
                    className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                      kind === 'صرف' ? 'bg-rose-700 text-white shadow-xs' : 'text-slate-700'
                    }`}
                  >
                    صرف
                  </button>
                </div>
              </div>
            </div>

            {/* Account Search + Inline + Add */}
            <div>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <PartyAutocomplete
                    value={partyName}
                    onChange={(val) => {
                      setPartyName(val);
                      setExcessMode('credit');
                      setAllocMap({});
                    }}
                    onSelectParty={(name) => {
                      setPartyName(name);
                      setExcessMode('credit');
                      setAllocMap({});
                    }}
                    parties={allSearchParties}
                    balancesByName={balancesByName}
                    placeholder="ابحث عن حساب أو حساب الضريبة..."
                    inputRef={partyInputRef}
                    onEnterKey={() => amountInputRef.current?.focus()}
                    inputClassName="!rounded-xl !bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setQuickPartyOpen(true)}
                  aria-label="إضافة حساب جديد"
                  title="إضافة حساب جديد"
                  className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-800 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>

              {/* Live Account Balance */}
              <div className="mt-1.5 flex items-center justify-between px-1 text-xs font-bold">
                <span className="text-slate-500">الرصيد الحالي:</span>
                <span
                  className={`font-num ${
                    !resolvedPartyName
                      ? 'text-slate-400'
                      : currentPartyBalance > 0
                        ? 'text-red-700'
                        : currentPartyBalance < 0
                          ? 'text-emerald-700'
                          : 'text-slate-700'
                  }`}
                >
                  {resolvedPartyName ? formatBalanceLabel(currentPartyBalance) : '0'}
                </span>
              </div>

              {isTaxSelected && kind === 'صرف' && taxAvailBalance > 0 && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-950">
                  <span>متاح في {TAX_ACCOUNT_NAME}: {formatNum(taxAvailBalance)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (isForeignCurrency && exchangeRate > 0) {
                        setAmountStr(String(round2(taxAvailBalance / exchangeRate)));
                      } else {
                        setAmountStr(String(taxAvailBalance));
                      }
                    }}
                    className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                  >
                    تعبئة
                  </button>
                </div>
              )}
            </div>

            {/* Open Invoices Selector when applicable */}
            {partyOpenItems.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-slate-700">
                  <span>
                    الفواتير المفتوحة ({partyOpenItems.length}) · ضع علامة صح على الفاتورة المسددة
                  </span>
                  <div className="flex items-center gap-2">
                    {effectiveSelectedItems.length > 0 && (
                      <span className="font-num text-blue-700">
                        موزّع: {formatNum(explicitAmountTotal)}
                        {explicitDiscountTotal > 0 ? ` · خصم ${formatNum(explicitDiscountTotal)}` : ''}
                      </span>
                    )}
                    {selectedTotalRem > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const nextMap: Record<string, { amountStr: string; discountStr: string }> = {};
                          for (const it of effectiveSelectedItems) {
                            nextMap[it.key] = {
                              amountStr: String(it.rem),
                              discountStr: allocMap[it.key]?.discountStr || '',
                            };
                          }
                          setAllocMap(nextMap);
                          syncMainAmountFromMap(nextMap);
                        }}
                        className="text-blue-700 hover:underline"
                      >
                        تعبئة المحدد ({formatNum(selectedTotalRem)})
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-48 space-y-1.5 overflow-y-auto">
                  {partyOpenItems.map((item) => {
                    const isSelected = Boolean(allocMap[item.key]);
                    const draft = allocMap[item.key];
                    return (
                      <div
                        key={item.key}
                        className={`rounded-lg border ${
                          isSelected
                            ? isReceipt
                              ? 'border-emerald-600 bg-emerald-50/70'
                              : 'border-rose-600 bg-rose-50/70'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleItemSelection(item)}
                          className={`flex w-full items-center justify-between px-2.5 py-2 text-xs ${
                            isSelected
                              ? isReceipt
                                ? 'text-emerald-900 font-bold'
                                : 'text-rose-900 font-bold'
                              : 'text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {isSelected ? (
                              <CheckSquare
                                className={`h-3.5 w-3.5 ${isReceipt ? 'text-emerald-700' : 'text-rose-700'}`}
                              />
                            ) : (
                              <Square className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            <span>{item.title}</span>
                          </span>
                          <span className="font-num font-bold text-red-700">{formatNum(item.rem)}</span>
                        </button>
                        {isSelected && (
                          <div className="grid grid-cols-12 items-center gap-1.5 border-t border-blue-200/70 bg-white/85 px-2 py-1.5">
                            <div className="col-span-5">
                              <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                                المبلغ للفاتورة
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                lang="en"
                                value={draft?.amountStr ?? ''}
                                onChange={(e) => handleRowAmountChange(item, e.target.value)}
                                onFocus={(e) => e.target.select()}
                                placeholder="0"
                                className="font-num w-full rounded-md border border-blue-300 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900"
                              />
                            </div>
                            <div className="col-span-4">
                              <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                                الخصم
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                lang="en"
                                value={draft?.discountStr ?? ''}
                                onChange={(e) => handleRowDiscountChange(item, e.target.value)}
                                onFocus={(e) => e.target.select()}
                                placeholder="0"
                                className="font-num w-full rounded-md border border-amber-300 bg-amber-50/40 px-2 py-1 text-center text-xs font-bold text-slate-900"
                              />
                            </div>
                            <div className="col-span-3 flex justify-end pt-3.5">
                              <button
                                type="button"
                                onClick={() => handleRowFillRemainingDiscount(item)}
                                className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                              >
                                خصم الباقي
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Currency & Exchange Rate ABOVE Amount */}
            <div className={`grid gap-2 ${isForeignCurrency ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">العملة</label>
                <select
                  value={currency}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {CURRENCY_OPTIONS.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur === LOCAL_CURRENCY ? `${cur} (المحلية)` : cur}
                    </option>
                  ))}
                </select>
              </div>
              {isForeignCurrency && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    سعر الصرف (بالريال اليمني)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={exchangeRateStr}
                    onChange={(e) => setExchangeRateStr(sanitizeDecimalInput(e.target.value))}
                    placeholder={`1 ${currency} = ؟`}
                    className="font-num w-full rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Amount + Discount */}
            <div className="flex gap-2">
              <input
                ref={amountInputRef}
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={amountStr}
                onChange={(e) => handleMainAmountChange(e.target.value)}
                placeholder={isForeignCurrency ? `المبلغ بـ ${currency}` : 'المبلغ'}
                className="font-num flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center text-base font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <label className="flex min-h-[46px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={discountCheck}
                  onChange={(e) => setDiscountCheck(e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
                <span>خصم المتبقي ({kind === 'قبض' ? 'مسموح به' : 'مكتسب'})</span>
              </label>
            </div>

            {isForeignCurrency && (enteredForeignAmount > 0 || exchangeRate > 0) && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-950 space-y-1">
                <div className="flex items-center justify-between">
                  <span>المضاف لحساب الطرف (محلي):</span>
                  <span className="font-num font-bold text-blue-800">
                    {formatNum(localEquivalentAmount)} {LOCAL_CURRENCY}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>المسجل في الصندوق ({kind === 'قبض' ? 'وارد' : 'صادر'}):</span>
                  <span className="font-num font-bold text-emerald-800">
                    {formatNum(enteredForeignAmount)} {currency}
                  </span>
                </div>
              </div>
            )}

            {previewDiscount > 0 && (
              <div className="flex items-center justify-between rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-800">
                <span>
                  {kind === 'قبض'
                    ? 'خصم مسموح به (يُخصم من الأرباح):'
                    : 'خصم مكتسب (يُضاف للأرباح):'}
                </span>
                <span className="font-num">{formatNum(previewDiscount)}</span>
              </div>
            )}

            {overpayExcess > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs">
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
                    {kind === 'قبض'
                      ? 'رصيد دائن (له) في الحساب'
                      : 'دفعة على الحساب (عليه)'}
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

            {cashAccounts.length > 1 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  الصندوق / البنك / الصرافة
                </label>
                <select
                  value={cashAccountId}
                  onChange={(e) => setCashAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.kind})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Details / Note */}
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="التفاصيل / البيان (اختياري)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* 4-Button Sticky Bottom Footer matching unified document theme */}
          <div className="sticky bottom-0 z-10 grid grid-cols-4 gap-2 border-t border-slate-200 bg-slate-50 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleSave}
              className={`min-h-[42px] rounded-xl px-2 py-2 text-xs font-bold text-white ${vTheme.saveBtnClass}`}
            >
              حفظ
            </button>
            <button
              type="button"
              onClick={handleSaveAndWhatsApp}
              className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-teal-600 px-2 py-2 text-xs font-bold text-white hover:bg-teal-700"
            >
              <Send className="h-3.5 w-3.5" />
              <span>إرسال</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAndPrint}
              className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>طباعة</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-slate-700 px-2 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              <span>إغلاق</span>
            </button>
          </div>
        </div>
      </div>

      {unselectedAction && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUnselectedAction(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">لم تقم باختيار الفاتورة</h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {kind === 'قبض'
                    ? `توجد فواتير مفتوحة على (${resolvedPartyName || cleanParty}) ولم تضع علامة صح على أي فاتورة.`
                    : `توجد فواتير مفتوحة للمورد (${resolvedPartyName || cleanParty}) ولم تضع علامة صح على أي فاتورة.`}
                </p>
              </div>
            </div>
            <div className="mt-3.5 space-y-2">
              <button
                type="button"
                onClick={() => setUnselectedAction(null)}
                className="min-h-[42px] w-full rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800"
              >
                اختيار الفاتورة (وضع علامة صح)
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = unselectedAction;
                  setUnselectedAction(null);
                  executeAction(act, true);
                }}
                className="min-h-[42px] w-full rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
              >
                {kind === 'قبض'
                  ? 'حفظ كرصيد دائن (له) في الحساب'
                  : 'حفظ كدفعة على الحساب للمورد'}
              </button>
            </div>
          </div>
        </div>
      )}

      <QuickPartyModal
        open={quickPartyOpen}
        state={state}
        defaultType={kind === 'قبض' ? 'عميل' : 'مورد'}
        defaultName={partyName}
        onClose={() => setQuickPartyOpen(false)}
        onUpdateState={onUpdateState}
        onCreated={(party) => {
          setPartyName(party.name);
          setAllocMap({});
        }}
      />
    </>
  );
};
