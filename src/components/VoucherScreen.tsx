import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckSquare, Save, Square } from 'lucide-react';
import type { AppState, Voucher, VoucherExcessMode, VoucherTargetRef } from '../types/accounting';
import {
  CURRENCY_OPTIONS,
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  TAX_ACCOUNT_NAME,
  buildVoucherAllocations,
  createId,
  ensurePartyExists,
  formatNum,
  formatShortDate,
  getCashAccounts,
  getInvoiceRemaining,
  getPartyOpeningCreditRemaining,
  getPartyOpeningRemaining,
  getSessionRemaining,
  getTaxAccountBalance,
  isTaxPartyName,
  looseArabicIncludes,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  recalculateAllocations,
  round2,
  sanitizeDecimalInput,
  todayISO,
} from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';
import { PostSaveModal } from './PostSaveModal';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { DateInput } from './DateInput';

interface VoucherScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  onBackHome: () => void;
}

interface OpenItemRow {
  key: string;
  targetType: 'invoice' | 'session' | 'opening';
  targetId?: string;
  partyName: string;
  date: string;
  title: string;
  subtitle: string;
  rem: number;
}

export const VoucherScreen: React.FC<VoucherScreenProps> = ({
  state,
  onUpdateState,
  onBackHome,
}) => {
  const [kind, setKind] = useState<'قبض' | 'صرف'>('قبض');
  const [partyName, setPartyName] = useState('');
  const [dateISO, setDateISO] = useState(todayISO());
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [discountCheck, setDiscountCheck] = useState(false);
  const [excessMode, setExcessMode] = useState<VoucherExcessMode>('credit');
  const [allocMap, setAllocMap] = useState<
    Record<string, { amountStr: string; discountStr: string }>
  >({});
  const [errorMsg, setErrorMsg] = useState('');
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [unselectedModalOpen, setUnselectedModalOpen] = useState(false);
  const [pendingNewParties, setPendingNewParties] = useState<PendingNewParty[] | null>(null);
  const [cashAccountId, setCashAccountId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [currency, setCurrency] = useState<string>(LOCAL_CURRENCY);
  const [exchangeRateStr, setExchangeRateStr] = useState('');

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);

  const partyRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const cleanParty = normalizePartyName(partyName);

  // Merge parties from invoices/sessions so even deleted cards still show in autocomplete if they have records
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

  // All open items for the current voucher kind
  const allOpenItemsForKind: OpenItemRow[] = useMemo(() => {
    const rows: OpenItemRow[] = [];
    if (kind === 'قبض') {
      for (const p of state.parties) {
        const opRem = getPartyOpeningRemaining(p);
        if (opRem > 0) {
          rows.push({
            key: `opening:${normalizePartyName(p.name)}`,
            targetType: 'opening',
            partyName: p.name,
            date: p.openingDate || '0000-01-01',
            title: 'رصيد افتتاحي / سابق',
            subtitle: `القيمة الأصلية: ${formatNum(p.openingBalance || 0)}`,
            rem: opRem,
          });
        }
      }
      const openInvs = state.invoices
        .filter((i) => getInvoiceRemaining(i) > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      for (const inv of openInvs) {
        rows.push({
          key: `invoice:${inv.id}`,
          targetType: 'invoice',
          targetId: inv.id,
          partyName: inv.customerName,
          date: inv.date,
          title: `فاتورة بتاريخ ${formatShortDate(inv.date)} (${inv.date})`,
          subtitle: `إجمالي الفاتورة: ${formatNum(inv.total)}`,
          rem: getInvoiceRemaining(inv),
        });
      }
    } else {
      for (const p of state.parties) {
        const opCreditRem = getPartyOpeningCreditRemaining(p);
        if (opCreditRem > 0) {
          rows.push({
            key: `opening:${normalizePartyName(p.name)}`,
            targetType: 'opening',
            partyName: p.name,
            date: p.openingDate || '0000-01-01',
            title: 'رصيد افتتاحي مستحق له',
            subtitle: `القيمة الأصلية: ${formatNum(Math.abs(p.openingBalance || 0))}`,
            rem: opCreditRem,
          });
        }
      }
      const openSess = state.supplierSessions
        .filter((s) => getSessionRemaining(s) > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      for (const s of openSess) {
        rows.push({
          key: `session:${s.id}`,
          targetType: 'session',
          targetId: s.id,
          partyName: s.supplierName,
          date: s.date,
          title: `فاتورة مورد بتاريخ ${formatShortDate(s.date)} (${s.date})`,
          subtitle: `الصافي المستحق: ${formatNum(s.netSupp)}`,
          rem: getSessionRemaining(s),
        });
      }
    }
    return rows;
  }, [kind, state.parties, state.invoices, state.supplierSessions]);

  // Filter open items by typed party name (exact match first, then loose Arabic match while typing)
  const matchingOpenItems: OpenItemRow[] = useMemo(() => {
    if (!cleanParty) return allOpenItemsForKind;
    const normSearch = normalizeArabicSearch(cleanParty);
    const exactMatches = allOpenItemsForKind.filter(
      (r) => normalizeArabicSearch(r.partyName) === normSearch
    );
    if (exactMatches.length > 0) return exactMatches;
    return allOpenItemsForKind.filter((r) => looseArabicIncludes(r.partyName, cleanParty));
  }, [cleanParty, allOpenItemsForKind]);

  // Check if party input refers to one resolved party (exact match)
  const resolvedPartyName = useMemo(() => {
    if (!cleanParty) return '';
    const normSearch = normalizeArabicSearch(cleanParty);
    const exactInOpen = allOpenItemsForKind.find(
      (r) => normalizeArabicSearch(r.partyName) === normSearch
    );
    if (exactInOpen) return exactInOpen.partyName;
    const exactParty = state.parties.find((p) => normalizeArabicSearch(p.name) === normSearch);
    return exactParty ? exactParty.name : cleanParty;
  }, [cleanParty, allOpenItemsForKind, state.parties]);

  const partyOpenItems = useMemo(() => {
    if (!cleanParty) return [];
    const norm = normalizeArabicSearch(resolvedPartyName);
    return allOpenItemsForKind.filter((r) => normalizeArabicSearch(r.partyName) === norm);
  }, [cleanParty, resolvedPartyName, allOpenItemsForKind]);

  // Explicitly checked items only (never auto-selected!)
  const effectiveSelectedItems: OpenItemRow[] = useMemo(() => {
    if (partyOpenItems.length === 0) return [];
    return partyOpenItems.filter((item) => Boolean(allocMap[item.key]));
  }, [partyOpenItems, allocMap]);

  const selectedTotalRem = round2(effectiveSelectedItems.reduce((s, x) => s + x.rem, 0));
  const partyAllOpenTotal = round2(partyOpenItems.reduce((s, x) => s + x.rem, 0));
  const isForeignCurrency = currency !== LOCAL_CURRENCY;
  const enteredForeignAmount = parseEnFloat(amountStr);
  const exchangeRate = isForeignCurrency ? parseEnFloat(exchangeRateStr) : 1;
  const localEquivalentAmount = isForeignCurrency
    ? round2(enteredForeignAmount * exchangeRate)
    : round2(enteredForeignAmount);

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
  const previewDiscount =
    explicitDiscountTotal > 0
      ? explicitDiscountTotal
      : discountCheck && effectiveSelectedItems.length > 0
        ? round2(Math.max(0, selectedTotalRem - localEquivalentAmount))
        : 0;
  const previewExcess =
    effectiveSelectedItems.length > 0 && localEquivalentAmount > totalCapableOnSelected
      ? round2(localEquivalentAmount - totalCapableOnSelected)
      : 0;

  const isTaxSelected = isTaxPartyName(resolvedPartyName || cleanParty);
  const taxAvailBalance = isTaxSelected ? getTaxAccountBalance(state) : 0;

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

  const handleCurrencyChange = (nextCurrency: string) => {
    const nextIsForeign = nextCurrency !== LOCAL_CURRENCY;
    const savedRate = nextIsForeign ? state.settings?.exchangeRates?.[nextCurrency] || 0 : 1;
    setCurrency(nextCurrency);
    if (!nextIsForeign) {
      setExchangeRateStr('');
    } else {
      setExchangeRateStr(savedRate > 0 ? String(savedRate) : '');
    }
    const matchingBox = cashAccounts.find(
      (c) => (c.currency || LOCAL_CURRENCY) === nextCurrency
    );
    if (matchingBox) {
      setCashAccountId(matchingBox.id);
    }
    if (Object.keys(allocMap).length > 0) {
      syncMainAmountFromMap(allocMap, savedRate, nextIsForeign);
    }
  };

  const toggleItemSelection = (item: OpenItemRow) => {
    // If clicking an invoice from the all-accounts overview (no exact party selected yet), select its party & that invoice
    if (!cleanParty || normalizeArabicSearch(resolvedPartyName) !== normalizeArabicSearch(item.partyName)) {
      const nextMap = {
        [item.key]: { amountStr: String(item.rem), discountStr: '' },
      };
      setPartyName(item.partyName);
      setAllocMap(nextMap);
      if (enteredForeignAmount <= 0) {
        syncMainAmountFromMap(nextMap);
      }
      return;
    }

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
      const prevDisc = allocMap[item.key]?.discountStr || '';
      nextMap[item.key] = {
        amountStr: take > 0 ? String(take) : '0',
        discountStr: prevDisc,
      };
    }
    setAllocMap(nextMap);
  };

  const resetForm = () => {
    setPartyName('');
    setDateISO(todayISO());
    setAmountStr('');
    setNote('');
    setDiscountCheck(false);
    setExcessMode('credit');
    setAllocMap({});
    setErrorMsg('');
    setCurrency(LOCAL_CURRENCY);
    setExchangeRateStr('');
    setUnselectedModalOpen(false);
  };

  const finalizeSave = (options?: {
    confirmedParties?: PendingNewParty[];
    unallocatedOnly?: boolean;
  }) => {
    let baseParties = state.parties;
    const targetName = resolvedPartyName || cleanParty;

    if (options?.confirmedParties && options.confirmedParties.length > 0) {
      for (const cp of options.confirmedParties) {
        baseParties = ensurePartyExists(baseParties, cp.name, cp.branch).parties;
      }
    } else {
      baseParties = ensurePartyExists(
        baseParties,
        targetName,
        kind === 'قبض' ? 'عميل' : 'مورد'
      ).parties;
    }

    const useExplicit = !options?.unallocatedOnly && effectiveSelectedItems.length > 0;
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
      unallocatedOnly: Boolean(options?.unallocatedOnly),
    });

    const newVoucher: Voucher = {
      id: createId('vch'),
      date: dateISO || todayISO(),
      kind,
      partyName: targetName,
      note: note.trim(),
      amount: localEquivalentAmount,
      currency,
      foreignAmount: isForeignCurrency ? round2(enteredForeignAmount) : localEquivalentAmount,
      exchangeRate: isForeignCurrency ? exchangeRate : 1,
      discountAmount,
      excessMode: savedExcessMode,
      excessDiscount,
      cashAccountId: cashAccountId || MAIN_CASH_ACCOUNT_ID,
      allocations,
    };

    const nextSettings =
      isForeignCurrency && exchangeRate > 0
        ? {
            ...state.settings,
            exchangeRates: {
              ...(state.settings?.exchangeRates || {}),
              [currency]: exchangeRate,
            },
          }
        : state.settings;

    const next = recalculateAllocations({
      ...state,
      settings: nextSettings,
      parties: baseParties,
      vouchers: [...state.vouchers, newVoucher],
    });

    onUpdateState(next);
    resetForm();
    setSavedModalOpen(true);
  };

  const handleSave = () => {
    setErrorMsg('');
    if (!cleanParty) {
      setErrorMsg('الرجاء اختيار أو كتابة اسم الحساب.');
      return;
    }
    if (enteredForeignAmount <= 0 && !discountCheck && explicitDiscountTotal <= 0) {
      setErrorMsg('الرجاء إدخال المبلغ.');
      return;
    }
    if (isForeignCurrency && enteredForeignAmount > 0 && exchangeRate <= 0) {
      setErrorMsg(`الرجاء إدخال سعر الصرف لعملة (${currency}).`);
      return;
    }
    if (discountCheck && effectiveSelectedItems.length === 0) {
      setErrorMsg('الرجاء وضع علامة صح على الفاتورة المراد احتساب خصم المتبقي عليها.');
      return;
    }

    // If account has open invoices/sessions and user did not check any box -> ask!
    if (partyOpenItems.length > 0 && effectiveSelectedItems.length === 0) {
      setUnselectedModalOpen(true);
      return;
    }

    const targetName = resolvedPartyName || cleanParty;
    const existingParty = state.parties.find((p) => normalizePartyName(p.name) === normalizePartyName(targetName));
    if (!existingParty) {
      setPendingNewParties([
        {
          name: targetName,
          branch: kind === 'قبض' ? 'عميل' : 'مورد',
        },
      ]);
      return;
    }

    finalizeSave();
  };

  const showAllPreview = !cleanParty || partyOpenItems.length === 0;
  const displayList = showAllPreview ? matchingOpenItems : partyOpenItems;

  return (
    <div className="space-y-4 pb-24 lg:pb-20">
      <div
        className={`print-clean-card rounded-xl border-2 bg-white p-4 lg:p-6 ${
          kind === 'قبض' ? 'border-emerald-400' : 'border-rose-400'
        }`}
      >
        {errorMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-800">نوع السند</label>
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as 'قبض' | 'صرف');
                setExcessMode('credit');
                setAllocMap({});
              }}
              className={`w-full rounded-lg border-2 px-3 py-2.5 text-sm font-bold focus:outline-none ${
                kind === 'قبض'
                  ? 'border-emerald-400 bg-emerald-50/70 text-emerald-950 focus:border-emerald-700'
                  : 'border-rose-400 bg-rose-50/70 text-rose-950 focus:border-rose-700'
              }`}
            >
              <option value="قبض">سند قبض (استلام من عميل — يُضاف للصندوق)</option>
              <option value="صرف">سند صرف (دفع لمورد / مصاريف / ضريبة — يُخصم من الصندوق)</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-800">التاريخ</label>
            <DateInput
              value={dateISO}
              onChange={setDateISO}
              className="w-full rounded-lg border border-slate-300 bg-amber-50/60 px-3 py-2.5 text-sm font-medium text-slate-900 focus-within:border-slate-900 focus-within:bg-white"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-semibold text-slate-800">اسم الحساب</label>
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
            placeholder="ابحث عن اسم العميل أو المورد أو حساب الضريبة..."
            inputRef={partyRef}
            onEnterKey={() => amountRef.current?.focus()}
          />
        </div>

        {isTaxSelected && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
            <div>
              رصيد {TAX_ACCOUNT_NAME} المتاح للصرف:{' '}
              <span className="font-num text-sm font-bold text-emerald-800">
                {formatNum(taxAvailBalance)} {LOCAL_CURRENCY}
              </span>
            </div>
            {kind === 'صرف' && taxAvailBalance > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (isForeignCurrency && exchangeRate > 0) {
                    setAmountStr(String(round2(taxAvailBalance / exchangeRate)));
                  } else {
                    setAmountStr(String(taxAvailBalance));
                  }
                }}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
              >
                تعبئة رصيد الضريبة ({formatNum(taxAvailBalance)})
              </button>
            )}
          </div>
        )}

        {/* Open Invoices / Sessions Selection & Per-Invoice Split Calculation */}
        <div className="mt-4">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700">
              {kind === 'قبض'
                ? 'الفواتير المفتوحة (ضع علامة صح على الفاتورة المسددة أو حدد جزءاً والخصم)'
                : 'فواتير المورد المفتوحة (ضع علامة صح على الفاتورة المسددة أو حدد جزءاً والخصم)'}
            </label>
            {partyOpenItems.length > 0 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextMap: Record<string, { amountStr: string; discountStr: string }> = {};
                    for (const it of partyOpenItems) {
                      nextMap[it.key] = { amountStr: String(it.rem), discountStr: '' };
                    }
                    setAllocMap(nextMap);
                    syncMainAmountFromMap(nextMap);
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  تحديد الكل ({partyOpenItems.length})
                </button>
                {effectiveSelectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAllocMap({});
                      setAmountStr('');
                    }}
                    className="text-xs font-semibold text-slate-500 hover:underline"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>
            )}
          </div>

          {displayList.length === 0 ? (
            <div className="rounded-lg bg-slate-50 p-3 text-center text-xs font-semibold text-slate-600">
              {isTaxSelected
                ? 'عند حفظ سند الصرف على حساب الضريبة سيُخصم تلقائياً من رصيد الضرائب المستقطعة'
                : cleanParty
                  ? kind === 'قبض'
                    ? 'لا توجد فواتير متبقية — أي مبلغ مقبوض سيُسجل كرصيد دائن (له) في حسابه'
                    : 'لا توجد فواتير مفتوحة — سيتم خصم الدفعة النقدية من رصيد الحساب / الصندوق مباشرة'
                  : kind === 'قبض'
                    ? 'لا توجد فواتير عملاء متبقية حالياً'
                    : 'لا توجد مستحقات موردين مفتوحة حالياً'}
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2">
              {displayList.map((item) => {
                const isSelected = !showAllPreview && Boolean(allocMap[item.key]);
                const draft = allocMap[item.key];
                const rowAmtVal = parseEnFloat(draft?.amountStr || '0');
                const rowDiscVal = parseEnFloat(draft?.discountStr || '0');
                const rowRemAfter = round2(Math.max(0, item.rem - rowAmtVal - rowDiscVal));
                return (
                  <div
                    key={item.key}
                    className={`rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-2 border-teal-700 bg-teal-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItemSelection(item)}
                      className="flex w-full items-center justify-between gap-3 p-3 text-right"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-teal-700" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-slate-900">
                            {showAllPreview ? `${item.partyName} · ${item.title}` : item.title}
                          </div>
                          <div className="text-xs text-slate-500">{item.subtitle}</div>
                        </div>
                      </div>
                      <span className="font-num shrink-0 text-sm font-bold text-red-700">
                        المتبقي: {formatNum(item.rem)}
                      </span>
                    </button>

                    {isSelected && (
                      <div className="border-t border-teal-200/80 bg-white/80 px-3 py-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
                          <div className="sm:col-span-5">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              المبلغ المخصص ({LOCAL_CURRENCY})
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
                              className="font-num w-full rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-slate-900 focus:border-teal-700 focus:outline-none"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              الخصم للفاتورة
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
                              className="font-num w-full rounded-lg border border-amber-300 bg-amber-50/40 px-2.5 py-1.5 text-center text-sm font-bold text-slate-900 focus:border-amber-700 focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:flex-col sm:items-end">
                            <button
                              type="button"
                              onClick={() => handleRowFillRemainingDiscount(item)}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                            >
                              خصم المتبقي
                            </button>
                            <span className="font-num text-[11px] font-semibold text-slate-500">
                              سيبقى: {formatNum(rowRemAfter)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {partyOpenItems.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div className="space-y-0.5">
                {effectiveSelectedItems.length > 0 ? (
                  <div className="font-bold text-slate-800">
                    المحدد ({effectiveSelectedItems.length}):{' '}
                    <span className="font-num text-teal-800">
                      سداد {formatNum(explicitAmountTotal)}
                    </span>
                    {explicitDiscountTotal > 0 && (
                      <span className="font-num text-red-700">
                        {' '}
                        · خصم {formatNum(explicitDiscountTotal)}
                      </span>
                    )}
                    <span className="text-slate-500 font-normal">
                      {' '}
                      (أصل المتبقي: {formatNum(selectedTotalRem)})
                    </span>
                  </div>
                ) : (
                  <div className="font-semibold text-amber-800">
                    لم يتم وضع علامة صح على أي فاتورة بعد (يمكنك اختيار فاتورة أو الحفظ كرصيد دائن)
                  </div>
                )}
                <div className="text-slate-500">
                  إجمالي كافة الفواتير المتبقية على الحساب:{' '}
                  <span className="font-num font-semibold">{formatNum(partyAllOpenTotal)}</span>
                </div>
              </div>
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
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  تعبئة المحدد ({formatNum(selectedTotalRem)})
                </button>
              )}
            </div>
          )}
        </div>

        {/* Currency & Exchange Rate ABOVE Amount */}
        <div className={`mt-4 grid gap-3 ${isForeignCurrency ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-800">العملة</label>
            <select
              value={currency}
              onChange={(e) => handleCurrencyChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-amber-50/60 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            >
              {CURRENCY_OPTIONS.map((cur) => (
                <option key={cur} value={cur}>
                  {cur === LOCAL_CURRENCY ? `${cur} (العملة المحلية)` : cur}
                </option>
              ))}
            </select>
          </div>
          {isForeignCurrency && (
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                سعر الصرف (مقابل 1 {currency} بالريال اليمني)
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={exchangeRateStr}
                onChange={(e) => setExchangeRateStr(sanitizeDecimalInput(e.target.value))}
                placeholder={`أدخل سعر الصرف لـ ${currency}`}
                className="font-num w-full rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2.5 text-center text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Amount + Discount (Available for BOTH قبض & صرف) */}
        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-semibold text-slate-800">
            {isForeignCurrency ? `المبلغ (${currency})` : 'المبلغ المدفوع'}
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <input
              ref={amountRef}
              type="text"
              inputMode="decimal"
              dir="ltr"
              lang="en"
              value={amountStr}
              onChange={(e) => handleMainAmountChange(e.target.value)}
              placeholder={isForeignCurrency ? `أدخل المبلغ بـ ${currency}` : 'أدخل المبلغ'}
              className="font-num flex-1 rounded-lg border border-slate-300 bg-amber-50/60 px-3 py-2.5 text-base font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-900 whitespace-nowrap">
              <input
                type="checkbox"
                checked={discountCheck}
                onChange={(e) => setDiscountCheck(e.target.checked)}
                className="h-5 w-5 accent-emerald-700"
              />
              <span>خصم المتبقي ({kind === 'قبض' ? 'مسموح به' : 'مكتسب'})</span>
            </label>
          </div>
        </div>

        {isForeignCurrency && (enteredForeignAmount > 0 || exchangeRate > 0) && (
          <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2.5 text-xs font-semibold text-blue-950 space-y-1">
            <div className="flex items-center justify-between">
              <span>المعادل المضاف لحساب العميل/المورد (بالعملة المحلية):</span>
              <span className="font-num text-sm font-bold text-blue-800">
                {formatNum(localEquivalentAmount)} {LOCAL_CURRENCY}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-700">
              <span>المبلغ المسجل في الصندوق ({kind === 'قبض' ? 'قبض' : 'صرف'} أجنبي):</span>
              <span className="font-num text-sm font-bold text-emerald-800">
                {formatNum(enteredForeignAmount)} {currency}
              </span>
            </div>
          </div>
        )}

        {previewDiscount > 0 && (
          <div className="mt-3 flex items-center justify-between rounded-lg bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-800">
            <span>
              {kind === 'قبض'
                ? 'سيتم احتساب المتبقي كخصم مسموح به للعميل (يُخصم من الأرباح):'
                : 'سيتم احتساب المتبقي كخصم مكتسب من المورد (يُضاف للأرباح):'}
            </span>
            <span className="font-num">{formatNum(previewDiscount)}</span>
          </div>
        )}

        {previewExcess > 0 && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/75 p-3.5 text-xs">
            <div className="mb-2.5 flex items-center justify-between font-bold text-emerald-950">
              <span>المبلغ يزيد عن الفواتير المحددة بمقدار:</span>
              <span className="font-num text-sm text-emerald-800">{formatNum(previewExcess)}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setExcessMode('credit')}
                className={`min-h-[42px] rounded-xl border px-3 py-2 text-right font-bold transition-colors ${
                  excessMode === 'credit'
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {kind === 'قبض'
                  ? 'ترحيل الزيادة كرصيد دائن (له) في الحساب'
                  : 'ترحيل الزيادة كدفعة على الحساب (عليه)'}
              </button>
              <button
                type="button"
                onClick={() => setExcessMode('discount')}
                className={`min-h-[42px] rounded-xl border px-3 py-2 text-right font-bold transition-colors ${
                  excessMode === 'discount'
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {kind === 'قبض'
                  ? 'اعتماد الزيادة كخصم مكتسب (لنا — يضاف للأرباح)'
                  : 'اعتماد الزيادة كخصم مسموح به (علينا — يُخصم من الأرباح)'}
              </button>
            </div>
          </div>
        )}

        {cashAccounts.length > 1 && (
          <div className="mt-4">
            <label className="mb-1.5 block text-sm font-semibold text-slate-800">
              الصندوق / البنك / الصرافة
            </label>
            <select
              value={cashAccountId}
              onChange={(e) => setCashAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-amber-50/60 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            >
              {cashAccounts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.kind})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-semibold text-slate-800">
            ملاحظة / بيان (اختياري)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="مثال: دفعة نقدية / رواتب / إيجارات / مصاريف..."
            className="w-full rounded-lg border border-slate-300 bg-amber-50/60 px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

      </div>

      {/* Floating Save Bar */}
      <div className="no-print fixed bottom-16 left-0 right-0 z-20 border-t-2 border-slate-300 bg-white/95 px-3 py-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)] backdrop-blur-md lg:bottom-0 lg:right-64 lg:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            <span
              className={`rounded-md px-2 py-0.5 font-extrabold ${
                kind === 'قبض' ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
              }`}
            >
              سند {kind}
            </span>
            <div>
              <span className="font-semibold text-slate-500">المبلغ: </span>
              <span className="font-num font-extrabold text-slate-900">
                {formatNum(localEquivalentAmount)} {LOCAL_CURRENCY}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSave}
            className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white whitespace-nowrap shadow-xs transition-colors sm:text-sm ${
              kind === 'قبض'
                ? 'bg-emerald-700 hover:bg-emerald-800'
                : 'bg-rose-700 hover:bg-rose-800'
            }`}
          >
            <Save className="h-4 w-4" />
            <span>اعتماد وحفظ السند</span>
          </button>
        </div>
      </div>

      {/* Unselected Invoice Alert Modal */}
      {unselectedModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUnselectedModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  لم تقم بتحديد أي فاتورة للسداد
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {kind === 'قبض'
                    ? `توجد فواتير مفتوحة على حساب (${resolvedPartyName || cleanParty}) ولم تضع علامة صح على أي فاتورة. اختر الفاتورة أولاً أو احفظ المبلغ كرصيد دائن (له) يظهر في كشف الحساب.`
                    : `توجد فواتير مفتوحة لحساب المورد (${resolvedPartyName || cleanParty}) ولم تضع علامة صح على أي فاتورة. اختر الفاتورة أولاً أو احفظ الدفعة على الحساب لتظهر في كشف الحساب.`}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => setUnselectedModalOpen(false)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                اختيار الفاتورة (وضع علامة صح)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnselectedModalOpen(false);
                  const targetName = resolvedPartyName || cleanParty;
                  const existingParty = state.parties.find(
                    (p) => normalizePartyName(p.name) === normalizePartyName(targetName)
                  );
                  if (!existingParty) {
                    setPendingNewParties([
                      { name: targetName, branch: kind === 'قبض' ? 'عميل' : 'مورد' },
                    ]);
                    return;
                  }
                  finalizeSave({ unallocatedOnly: true });
                }}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
              >
                {kind === 'قبض'
                  ? 'حفظ المبلغ كرصيد دائن (له) في حساب العميل'
                  : 'حفظ المبلغ كدفعة على الحساب للمورد'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PostSaveModal
        open={savedModalOpen}
        title="تم اعتماد السند بنجاح"
        message="تم تحديث الصندوق وكشف الحساب وتوزيع الدفعات والخصومات بدقة."
        onBackHome={() => {
          setSavedModalOpen(false);
          onBackHome();
        }}
        onAddAnother={() => {
          setSavedModalOpen(false);
          setTimeout(() => partyRef.current?.focus(), 40);
        }}
      />

      <NewPartyConfirmModal
        open={Boolean(pendingNewParties && pendingNewParties.length > 0)}
        items={pendingNewParties || []}
        onConfirm={(confirmed) => {
          setPendingNewParties(null);
          finalizeSave({
            confirmedParties: confirmed,
            unallocatedOnly: effectiveSelectedItems.length === 0,
          });
        }}
        onCancel={() => setPendingNewParties(null)}
      />
    </div>
  );
};
