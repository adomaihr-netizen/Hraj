import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Edit3,
  FileText,
  Landmark,
  Printer,
  Search,
  Share2,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppState,
  CashAccount,
  CashAccountKind,
  CashTransfer,
  Voucher,
} from '../types/accounting';
import {
  CURRENCY_OPTIONS,
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  archiveCashTransferToTrash,
  createCashTransfer,
  createId,
  formatNum,
  getCashAccounts,
  getPeriodRangeISO,
  getVoucherCashAmount,
  getVoucherCashCurrency,
  isDateInRange,
  parseEnFloat,
  round2,
  sanitizeDecimalInput,
  toEnglishDigits,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { BottomBalanceBar } from './BottomBalanceBar';
import { DateInput } from './DateInput';

interface CashScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  onOpenVoucher: (vouch: Voucher) => void;
  onPrint?: (title?: string) => void;
  onQuickAddVoucher?: () => void;
  selectedAccountId?: string | null;
  onSelectAccount?: (accountId: string | null) => void;
  initialOpenTransfer?: boolean;
  onConsumedInitialTransfer?: () => void;
}

const CASH_SUGGESTIONS: Array<{ name: string; kind: CashAccountKind }> = [
  { name: 'صندوق الأقساط', kind: 'صندوق' },
  { name: 'بنك الكريمي', kind: 'بنك' },
  { name: 'شركة العمقي للصرافة', kind: 'صرافة' },
  { name: 'صرافة النجم', kind: 'صرافة' },
];

export const CashScreen: React.FC<CashScreenProps> = ({
  state,
  onUpdateState,
  onOpenVoucher,
  onPrint,
  onQuickAddVoucher,
  selectedAccountId: controlledAccountId,
  onSelectAccount,
  initialOpenTransfer = false,
  onConsumedInitialTransfer,
}) => {
  // Navigation between list view (الصناديق والبنوك) and single cashbox statement (كشف الصندوق)
  const [internalAccountId, setInternalAccountId] = useState<string | null>(null);
  const selectedAccountId = controlledAccountId !== undefined ? controlledAccountId : internalAccountId;
  const setSelectedAccountId = (id: string | null) => {
    if (onSelectAccount) onSelectAccount(id);
    else setInternalAccountId(id);
  };
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  // Shared / Statement Filters matching Screenshots 1 & 2
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset | 'custom'>('all');
  const [fromISO, setFromISO] = useState('');
  const [toISO, setToISO] = useState('');
  const [selectedCurrency, setSelectedCurrency] = useState<string>(LOCAL_CURRENCY);
  const [sortBy, setSortBy] = useState<'date' | 'balance' | 'name'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Statement-specific controls (Screenshot 2)
  const [includePrevBalance, setIncludePrevBalance] = useState(true);
  const [kindFilter, setKindFilter] = useState<'all' | 'قبض' | 'صرف'>('all');
  const [showReconcilePanel, setShowReconcilePanel] = useState(false);
  const [actualInput, setActualInput] = useState('');
  const [openingInput, setOpeningInput] = useState('');

  // Add / Edit Cash Account Modal state
  const [boxModalOpen, setBoxModalOpen] = useState(false);
  const [editingBox, setEditingBox] = useState<CashAccount | null>(null);
  const [boxKind, setBoxKind] = useState<CashAccountKind>('صندوق');
  const [boxName, setBoxName] = useState('');
  const [boxCurrency, setBoxCurrency] = useState<string>(LOCAL_CURRENCY);
  const [boxOpeningStr, setBoxOpeningStr] = useState('');
  const [boxAccNumber, setBoxAccNumber] = useState('');
  const [boxNotes, setBoxNotes] = useState('');
  const [boxError, setBoxError] = useState('');
  const [confirmDeleteBoxId, setConfirmDeleteBoxId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Cash Transfer / FX Exchange Modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [txDate, setTxDate] = useState(todayISO());
  const [txFromBoxId, setTxFromBoxId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [txToBoxId, setTxToBoxId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [txFromCurrency, setTxFromCurrency] = useState<string>(LOCAL_CURRENCY);
  const [txToCurrency, setTxToCurrency] = useState<string>(LOCAL_CURRENCY);
  const [txFromAmountStr, setTxFromAmountStr] = useState('');
  const [txRateStr, setTxRateStr] = useState('1');
  const [txToAmountStr, setTxToAmountStr] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState('');
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);
  const accountMap = useMemo(() => {
    const m = new Map<string, CashAccount>();
    for (const acc of cashAccounts) m.set(acc.id, acc);
    return m;
  }, [cashAccounts]);

  const activeBox = selectedAccountId ? accountMap.get(selectedAccountId) || null : null;

  const doesVoucherBelong = (v: Voucher, boxId: string): boolean => {
    const vBox = v.cashAccountId || MAIN_CASH_ACCOUNT_ID;
    if (vBox === boxId) return true;
    if (!accountMap.has(vBox) && boxId === MAIN_CASH_ACCOUNT_ID) return true;
    return false;
  };

  const doesTransferBoxMatch = (txBoxId: string, boxId: string): boolean => {
    if (txBoxId === boxId) return true;
    if (!accountMap.has(txBoxId) && boxId === MAIN_CASH_ACCOUNT_ID) return true;
    return false;
  };

  // All currencies available across accounts, vouchers, and cash transfers
  const allCurrencies = useMemo(() => {
    const set = new Set<string>([LOCAL_CURRENCY]);
    for (const acc of cashAccounts) {
      if (acc.currency) set.add(acc.currency);
    }
    for (const v of state.vouchers) {
      set.add(getVoucherCashCurrency(v));
    }
    for (const t of state.cashTransfers || []) {
      if (t.fromCurrency) set.add(t.fromCurrency);
      if (t.toCurrency) set.add(t.toCurrency);
    }
    const order = new Map<string, number>(CURRENCY_OPTIONS.map((c, idx) => [c, idx]));
    return Array.from(set).sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99));
  }, [cashAccounts, state.vouchers, state.cashTransfers]);

  const applyPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    const range = getPeriodRangeISO(preset);
    setFromISO(range.fromISO);
    setToISO(range.toISO);
  };

  // Compute period-aware stats for every cash account in the selected currency (plus other currencies)
  const accountPeriodSummaries = useMemo(() => {
    return cashAccounts.map((acc) => {
      const accPrimaryCur = acc.currency || LOCAL_CURRENCY;
      let opening = accPrimaryCur === selectedCurrency ? round2(acc.openingBalance || 0) : 0;
      let priorIn = 0;
      let priorOut = 0;
      let periodIn = 0;
      let periodOut = 0;
      let periodCount = 0;
      let lastDate = '';

      // Track extra currencies held in this cashbox
      const extraCurrencyBalances = new Map<string, number>();
      if (accPrimaryCur !== selectedCurrency && (acc.openingBalance || 0) !== 0) {
        extraCurrencyBalances.set(accPrimaryCur, round2(acc.openingBalance || 0));
      }

      for (const v of state.vouchers) {
        if (!doesVoucherBelong(v, acc.id)) continue;
        const cashAmt = getVoucherCashAmount(v);
        if (cashAmt <= 0) continue;
        const cur = getVoucherCashCurrency(v);

        if (v.date && (!lastDate || v.date > lastDate)) {
          lastDate = v.date;
        }

        if (cur === selectedCurrency) {
          if (fromISO && v.date < fromISO) {
            if (v.kind === 'قبض') priorIn = round2(priorIn + cashAmt);
            else priorOut = round2(priorOut + cashAmt);
          } else if (isDateInRange(v.date, fromISO, toISO)) {
            periodCount++;
            if (v.kind === 'قبض') periodIn = round2(periodIn + cashAmt);
            else periodOut = round2(periodOut + cashAmt);
          }
        } else if (!toISO || v.date <= toISO) {
          const prev = extraCurrencyBalances.get(cur) || 0;
          extraCurrencyBalances.set(
            cur,
            round2(prev + (v.kind === 'قبض' ? cashAmt : -cashAmt))
          );
        }
      }

      for (const t of state.cashTransfers || []) {
        const isOut = doesTransferBoxMatch(t.fromCashAccountId, acc.id);
        const isIn = doesTransferBoxMatch(t.toCashAccountId, acc.id);
        if (!isOut && !isIn) continue;
        if (t.date && (!lastDate || t.date > lastDate)) {
          lastDate = t.date;
        }
        const fromCur = t.fromCurrency || LOCAL_CURRENCY;
        const toCur = t.toCurrency || LOCAL_CURRENCY;

        if (isOut && (t.fromAmount || 0) > 0) {
          if (fromCur === selectedCurrency) {
            if (fromISO && t.date < fromISO) {
              priorOut = round2(priorOut + t.fromAmount);
            } else if (isDateInRange(t.date, fromISO, toISO)) {
              periodCount++;
              periodOut = round2(periodOut + t.fromAmount);
            }
          } else if (!toISO || t.date <= toISO) {
            const prev = extraCurrencyBalances.get(fromCur) || 0;
            extraCurrencyBalances.set(fromCur, round2(prev - t.fromAmount));
          }
        }

        if (isIn && (t.toAmount || 0) > 0) {
          if (toCur === selectedCurrency) {
            if (fromISO && t.date < fromISO) {
              priorIn = round2(priorIn + t.toAmount);
            } else if (isDateInRange(t.date, fromISO, toISO)) {
              if (!isOut || fromCur !== toCur) periodCount++;
              periodIn = round2(periodIn + t.toAmount);
            }
          } else if (!toISO || t.date <= toISO) {
            const prev = extraCurrencyBalances.get(toCur) || 0;
            extraCurrencyBalances.set(toCur, round2(prev + t.toAmount));
          }
        }
      }

      const carriedOpening = round2(opening + priorIn - priorOut);
      const endingBalance = round2(carriedOpening + periodIn - periodOut);
      const extraBalances = Array.from(extraCurrencyBalances.entries())
        .filter(([, val]) => val !== 0)
        .map(([currency, balance]) => ({ currency, balance }));

      return {
        account: acc,
        carriedOpening,
        periodIn,
        periodOut,
        endingBalance,
        periodCount,
        lastDate,
        extraBalances,
      };
    });
  }, [cashAccounts, state.vouchers, state.cashTransfers, selectedCurrency, fromISO, toISO, accountMap]);

  // Filtered and sorted cashboxes for Screenshot 1 List View
  const displayedAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = accountPeriodSummaries.filter((row) => {
      if (!q) return true;
      return (
        row.account.name.toLowerCase().includes(q) ||
        row.account.kind.toLowerCase().includes(q) ||
        (row.account.accountNumber || '').toLowerCase().includes(q)
      );
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortBy === 'balance') {
      list.sort((a, b) => (a.endingBalance - b.endingBalance) * dir);
    } else if (sortBy === 'name') {
      list.sort((a, b) => a.account.name.localeCompare(b.account.name, 'ar') * dir);
    } else {
      // sortBy === 'date'
      list.sort((a, b) => {
        if (a.account.id === MAIN_CASH_ACCOUNT_ID && sortDir === 'asc') return -1;
        if (b.account.id === MAIN_CASH_ACCOUNT_ID && sortDir === 'asc') return 1;
        return (a.lastDate || '').localeCompare(b.lastDate || '') * dir;
      });
    }
    return list;
  }, [accountPeriodSummaries, searchQuery, sortBy, sortDir]);

  const listTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let totalBal = 0;
    for (const row of displayedAccounts) {
      totalIn = round2(totalIn + row.periodIn);
      totalOut = round2(totalOut + row.periodOut);
      totalBal = round2(totalBal + row.endingBalance);
    }
    return { totalIn, totalOut, totalBal };
  }, [displayedAccounts]);

  // Statement data when inside a specific Cashbox/Bank (Screenshot 2)
  const statementData = useMemo(() => {
    if (!activeBox) return null;

    const accPrimaryCur = activeBox.currency || LOCAL_CURRENCY;
    const baseOpening =
      accPrimaryCur === selectedCurrency ? round2(activeBox.openingBalance || 0) : 0;

    let priorIn = 0;
    let priorOut = 0;

    interface LedgerEntryItem {
      id: string;
      date: string;
      direction: 'قبض' | 'صرف';
      kind: 'voucher' | 'transfer_in' | 'transfer_out';
      voucher?: Voucher;
      transfer?: CashTransfer;
      title: string;
      subtitle: string;
      extraInfo: string;
      cashAmt: number;
    }

    const matchingItems: LedgerEntryItem[] = [];
    const seenVoucherIds = new Set<string>();

    for (const v of state.vouchers) {
      if (v.id && seenVoucherIds.has(v.id)) continue;
      if (v.id) seenVoucherIds.add(v.id);
      if (!doesVoucherBelong(v, activeBox.id)) continue;
      const cashAmt = getVoucherCashAmount(v);
      if (cashAmt <= 0) continue;
      const cashCur = getVoucherCashCurrency(v);
      if (cashCur !== selectedCurrency) continue;

      if (fromISO && v.date < fromISO) {
        if (v.kind === 'قبض') priorIn = round2(priorIn + cashAmt);
        else priorOut = round2(priorOut + cashAmt);
        continue;
      }

      if (isDateInRange(v.date, fromISO, toISO)) {
        matchingItems.push({
          id: v.id,
          date: v.date,
          direction: v.kind,
          kind: 'voucher',
          voucher: v,
          title: v.partyName,
          subtitle: v.note || '',
          extraInfo:
            cashCur !== LOCAL_CURRENCY ? `للحساب: ${formatNum(v.amount)} ${LOCAL_CURRENCY}` : '',
          cashAmt,
        });
      }
    }

    for (const t of state.cashTransfers || []) {
      const fromBoxName = accountMap.get(t.fromCashAccountId)?.name || 'الصندوق الرئيسي';
      const toBoxName = accountMap.get(t.toCashAccountId)?.name || 'الصندوق الرئيسي';
      const isFx = (t.fromCurrency || LOCAL_CURRENCY) !== (t.toCurrency || LOCAL_CURRENCY);

      if (
        doesTransferBoxMatch(t.fromCashAccountId, activeBox.id) &&
        (t.fromCurrency || LOCAL_CURRENCY) === selectedCurrency &&
        (t.fromAmount || 0) > 0
      ) {
        if (fromISO && t.date < fromISO) {
          priorOut = round2(priorOut + t.fromAmount);
        } else if (isDateInRange(t.date, fromISO, toISO)) {
          matchingItems.push({
            id: `${t.id}_out`,
            date: t.date,
            direction: 'صرف',
            kind: 'transfer_out',
            transfer: t,
            title: isFx ? `مصارفة وتحويل إلى: ${toBoxName}` : `تحويل صادر إلى: ${toBoxName}`,
            subtitle: t.note || '',
            extraInfo: isFx
              ? `الوارد: ${formatNum(t.toAmount)} ${t.toCurrency} (سعر ${formatNum(t.exchangeRate)})`
              : '',
            cashAmt: t.fromAmount,
          });
        }
      }

      if (
        doesTransferBoxMatch(t.toCashAccountId, activeBox.id) &&
        (t.toCurrency || LOCAL_CURRENCY) === selectedCurrency &&
        (t.toAmount || 0) > 0
      ) {
        if (fromISO && t.date < fromISO) {
          priorIn = round2(priorIn + t.toAmount);
        } else if (isDateInRange(t.date, fromISO, toISO)) {
          matchingItems.push({
            id: `${t.id}_in`,
            date: t.date,
            direction: 'قبض',
            kind: 'transfer_in',
            transfer: t,
            title: isFx ? `مصارفة وتحويل من: ${fromBoxName}` : `تحويل وارد من: ${fromBoxName}`,
            subtitle: t.note || '',
            extraInfo: isFx
              ? `المصروف: ${formatNum(t.fromAmount)} ${t.fromCurrency} (سعر ${formatNum(t.exchangeRate)})`
              : '',
            cashAmt: t.toAmount,
          });
        }
      }
    }

    const carriedOpening = round2(baseOpening + priorIn - priorOut);

    // Chronological sort for accurate running balance calculation
    const chrono = [...matchingItems].sort((a, b) => a.date.localeCompare(b.date));

    let running = includePrevBalance ? carriedOpening : 0;
    let periodIn = 0;
    let periodOut = 0;

    interface StatementRow extends LedgerEntryItem {
      runningBalance: number;
    }

    const allLedgerRows: StatementRow[] = [];
    for (const item of chrono) {
      if (kindFilter !== 'all' && item.direction !== kindFilter) {
        continue;
      }
      if (item.direction === 'قبض') {
        periodIn = round2(periodIn + item.cashAmt);
        running = round2(running + item.cashAmt);
      } else {
        periodOut = round2(periodOut + item.cashAmt);
        running = round2(running - item.cashAmt);
      }
      allLedgerRows.push({
        ...item,
        runningBalance: running,
      });
    }

    const q = searchQuery.trim().toLowerCase();
    let visibleRows = q
      ? allLedgerRows.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.subtitle.toLowerCase().includes(q) ||
            r.direction.includes(q)
        )
      : [...allLedgerRows];

    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortBy === 'balance') {
      visibleRows.sort((a, b) => (a.cashAmt - b.cashAmt) * dir);
    } else if (sortDir === 'desc') {
      visibleRows.reverse();
    }

    const endingBalance = running;
    const receiptRows = visibleRows.filter((r) => r.direction === 'قبض');
    const paymentRows = visibleRows.filter((r) => r.direction === 'صرف');
    const receiptsTotal = round2(receiptRows.reduce((s, r) => s + r.cashAmt, 0));
    const paymentsTotal = round2(paymentRows.reduce((s, r) => s + r.cashAmt, 0));

    return {
      carriedOpening,
      periodIn,
      periodOut,
      endingBalance,
      rows: visibleRows,
      receiptRows,
      paymentRows,
      receiptsTotal,
      paymentsTotal,
    };
  }, [
    activeBox,
    selectedCurrency,
    state.vouchers,
    state.cashTransfers,
    fromISO,
    toISO,
    includePrevBalance,
    kindFilter,
    searchQuery,
    sortBy,
    sortDir,
    accountMap,
  ]);

  const actualVal = parseEnFloat(actualInput);
  const hasActual = actualInput.trim() !== '' && !Number.isNaN(actualVal);
  const diff = hasActual && statementData ? round2(actualVal - statementData.endingBalance) : 0;

  const handleOpenAccountStatement = (acc: CashAccount) => {
    setSelectedAccountId(acc.id);
    setKindFilter('all');
    setSearchQuery('');
    setSearchOpen(false);
    setActualInput('');
    setOpeningInput('');
    setShowReconcilePanel(false);
    setFeedback(null);
    // Keep selectedCurrency if account has transactions in it, otherwise switch to account primary currency
    const accCur = acc.currency || LOCAL_CURRENCY;
    const hasActivityInCurrent = state.vouchers.some(
      (v) =>
        doesVoucherBelong(v, acc.id) &&
        getVoucherCashCurrency(v) === selectedCurrency &&
        getVoucherCashAmount(v) > 0
    );
    if (!hasActivityInCurrent && accCur !== selectedCurrency) {
      setSelectedCurrency(accCur);
    }
  };

  const handleSaveOpening = () => {
    if (!activeBox) return;
    if (!openingInput.trim()) return;
    const val = parseEnFloat(openingInput);
    const rounded = round2(val);

    const updatedAccounts = cashAccounts.map((acc) =>
      acc.id === activeBox.id ? { ...acc, openingBalance: rounded } : acc
    );

    onUpdateState({
      ...state,
      cashOpening: activeBox.id === MAIN_CASH_ACCOUNT_ID ? rounded : state.cashOpening,
      cashAccounts: updatedAccounts,
    });
    setOpeningInput('');
    setFeedback(`تم تحديث الرصيد الافتتاحي لحساب (${activeBox.name}) بنجاح.`);
  };

  const handleShare = async () => {
    const lines: string[] = [];
    if (activeBox && statementData) {
      lines.push(`كشف حساب: ${activeBox.name}`);
      lines.push(`العملة: ${selectedCurrency}`);
      if (fromISO || toISO) {
        lines.push(`الفترة: من ${fromISO || 'البداية'} إلى ${toISO || 'النهاية'}`);
      }
      if (includePrevBalance) {
        lines.push(`رصيد سابق: ${formatNum(statementData.carriedOpening)}`);
      }
      lines.push(`إجمالي المقبوضات: ${formatNum(statementData.periodIn)}`);
      lines.push(`إجمالي المدفوعات: ${formatNum(statementData.periodOut)}`);
      lines.push(`الرصيد الحالي: ${formatNum(statementData.endingBalance)} ${selectedCurrency}`);
      if (statementData.rows.length > 0) {
        lines.push('--- الحركات ---');
        for (const r of statementData.rows.slice(0, 30)) {
          lines.push(
            `${r.date} | ${r.direction} | ${r.title}: ${formatNum(r.cashAmt)} (الرصيد: ${formatNum(r.runningBalance)})`
          );
        }
      }
    } else {
      lines.push(`تقرير الصناديق والبنوك (${selectedCurrency})`);
      for (const row of displayedAccounts) {
        lines.push(`• ${row.account.name}: ${formatNum(row.endingBalance)} ${selectedCurrency}`);
      }
      lines.push(`إجمالي الرصيد: ${formatNum(listTotals.totalBal)} ${selectedCurrency}`);
    }

    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({
          title: activeBox ? `كشف ${activeBox.name}` : 'الصناديق والبنوك',
          text,
        });
        return;
      }
    } catch {
      // Fallback to clipboard
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ التقرير للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  const openCreateBoxModal = () => {
    setEditingBox(null);
    setBoxKind('صندوق');
    setBoxName('');
    setBoxCurrency(LOCAL_CURRENCY);
    setBoxOpeningStr('');
    setBoxAccNumber('');
    setBoxNotes('');
    setBoxError('');
    setFeedback(null);
    setBoxModalOpen(true);
  };

  const openEditBoxModal = (acc: CashAccount) => {
    setEditingBox(acc);
    setBoxKind(acc.kind);
    setBoxName(acc.name);
    setBoxCurrency(acc.currency || LOCAL_CURRENCY);
    setBoxOpeningStr(acc.openingBalance ? String(acc.openingBalance) : '');
    setBoxAccNumber(acc.accountNumber || '');
    setBoxNotes(acc.notes || '');
    setBoxError('');
    setFeedback(null);
    setBoxModalOpen(true);
  };

  const handleSaveBox = (e: React.FormEvent) => {
    e.preventDefault();
    setBoxError('');
    const cleanName = boxName.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      setBoxError('الرجاء إدخال اسم الصندوق أو البنك أو الصرافة.');
      return;
    }

    const duplicate = cashAccounts.find(
      (c) =>
        c.id !== editingBox?.id &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setBoxError(`يوجد حساب نقدي آخر بنفس الاسم (${cleanName}).`);
      return;
    }

    const opVal = round2(parseEnFloat(boxOpeningStr));
    const chosenCurrency = boxCurrency || LOCAL_CURRENCY;

    if (editingBox) {
      const updated = cashAccounts.map((c) =>
        c.id === editingBox.id
          ? {
              ...c,
              name: cleanName,
              kind: boxKind,
              currency: chosenCurrency,
              openingBalance: opVal,
              accountNumber: boxAccNumber.trim() || undefined,
              notes: boxNotes.trim() || undefined,
            }
          : c
      );
      onUpdateState({
        ...state,
        cashOpening:
          editingBox.id === MAIN_CASH_ACCOUNT_ID ? opVal : state.cashOpening,
        cashAccounts: updated,
      });
      setSelectedCurrency(chosenCurrency);
      setBoxModalOpen(false);
      setEditingBox(null);
      setFeedback(`تم تحديث بيانات (${cleanName}) بنجاح.`);
      return;
    }

    const created: CashAccount = {
      id: createId('cash'),
      name: cleanName,
      kind: boxKind,
      currency: chosenCurrency,
      openingBalance: opVal,
      accountNumber: boxAccNumber.trim() || undefined,
      notes: boxNotes.trim() || undefined,
    };

    onUpdateState({
      ...state,
      cashAccounts: [...cashAccounts, created],
    });
    setSelectedCurrency(chosenCurrency);
    setBoxModalOpen(false);
    setFeedback(`تمت إضافة (${created.name}) ضمن الصناديق والبنوك بنجاح.`);
  };

  const handleDeleteBox = (box: CashAccount) => {
    if (box.id === MAIN_CASH_ACCOUNT_ID) return;
    const remaining = cashAccounts.filter((c) => c.id !== box.id);
    const updatedVouchers = state.vouchers.map((v) =>
      v.cashAccountId === box.id
        ? { ...v, cashAccountId: MAIN_CASH_ACCOUNT_ID }
        : v
    );
    onUpdateState({
      ...state,
      cashAccounts: remaining,
      vouchers: updatedVouchers,
    });
    if (selectedAccountId === box.id) {
      setSelectedAccountId(null);
    }
    setConfirmDeleteBoxId(null);
    setFeedback(`تم حذف (${box.name}) ونقل سنداته إلى الصندوق الرئيسي.`);
  };

  const renderBoxIcon = (kind: CashAccountKind) => {
    if (kind === 'بنك') return <Landmark className="h-4 w-4 text-blue-700" />;
    if (kind === 'صرافة') return <ArrowLeftRight className="h-4 w-4 text-amber-700" />;
    return <Wallet className="h-4 w-4 text-emerald-700" />;
  };

  const computeDefaultFxRate = (fromCur: string, toCur: string): number => {
    if (fromCur === toCur) return 1;
    const rates = state.settings.exchangeRates || {};
    const fromToLocal = fromCur === LOCAL_CURRENCY ? 1 : Number(rates[fromCur]) || 1;
    const toToLocal = toCur === LOCAL_CURRENCY ? 1 : Number(rates[toCur]) || 1;
    if (toToLocal <= 0) return 1;
    const ratio = fromToLocal / toToLocal;
    return ratio > 0 ? Number(ratio.toFixed(4)) : 1;
  };

  const openTransferModal = () => {
    const defaultFromId = activeBox?.id || MAIN_CASH_ACCOUNT_ID;
    const otherBox = cashAccounts.find((c) => c.id !== defaultFromId) || cashAccounts[0];
    const defaultToId = otherBox?.id || defaultFromId;
    const fromCur = accountMap.get(defaultFromId)?.currency || selectedCurrency || LOCAL_CURRENCY;
    const toCur =
      defaultFromId === defaultToId
        ? fromCur === LOCAL_CURRENCY
          ? 'ريال سعودي'
          : LOCAL_CURRENCY
        : accountMap.get(defaultToId)?.currency || LOCAL_CURRENCY;
    const rate = computeDefaultFxRate(fromCur, toCur);
    setTxDate(todayISO());
    setTxFromBoxId(defaultFromId);
    setTxToBoxId(defaultToId);
    setTxFromCurrency(fromCur);
    setTxToCurrency(toCur);
    setTxFromAmountStr('');
    setTxRateStr(String(rate));
    setTxToAmountStr('');
    setTxNote('');
    setTxError('');
    setTransferModalOpen(true);
  };

  useEffect(() => {
    if (initialOpenTransfer) {
      openTransferModal();
      onConsumedInitialTransfer?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOpenTransfer]);

  const handleTxCurrencyChange = (nextFromCur: string, nextToCur: string, currentFromAmtStr: string) => {
    setTxFromCurrency(nextFromCur);
    setTxToCurrency(nextToCur);
    const rate = computeDefaultFxRate(nextFromCur, nextToCur);
    setTxRateStr(String(rate));
    const amt = parseEnFloat(currentFromAmtStr);
    if (amt > 0) {
      setTxToAmountStr(String(round2(amt * rate)));
    }
  };

  const handleSaveTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setTxError('');
    const fromAmt = round2(parseEnFloat(txFromAmountStr));
    const rate = parseEnFloat(txRateStr) || 1;
    const toAmt =
      txFromCurrency === txToCurrency
        ? fromAmt
        : round2(parseEnFloat(txToAmountStr) || fromAmt * rate);

    if (fromAmt <= 0 || toAmt <= 0) {
      setTxError('الرجاء إدخال مبلغ صحيح أكبر من الصفر.');
      return;
    }
    if (txFromBoxId === txToBoxId && txFromCurrency === txToCurrency) {
      setTxError('لا يمكن التحويل إلى نفس الصندوق وبنفس العملة. اختر صندوقاً أو عملة مختلفة للمصارفة.');
      return;
    }
    const effectiveRate = fromAmt > 0 ? Number((toAmt / fromAmt).toFixed(4)) : rate;
    const nextState = createCashTransfer(state, {
      date: txDate || todayISO(),
      fromCashAccountId: txFromBoxId,
      toCashAccountId: txToBoxId,
      fromCurrency: txFromCurrency,
      toCurrency: txToCurrency,
      fromAmount: fromAmt,
      toAmount: toAmt,
      exchangeRate: effectiveRate,
      note: txNote.trim(),
    });
    onUpdateState(nextState);
    setTransferModalOpen(false);
    setFeedback(
      txFromCurrency === txToCurrency
        ? `تم تسجيل تحويل مبلغ ${formatNum(fromAmt)} ${txFromCurrency} بنجاح.`
        : `تم تسجيل عملية مصارفة (${formatNum(fromAmt)} ${txFromCurrency} ← ${formatNum(toAmt)} ${txToCurrency}) بنجاح.`
    );
  };

  const displayedTransfers = useMemo(() => {
    const list = (state.cashTransfers || []).filter((t) => {
      if (activeBox) {
        const matchesBox =
          doesTransferBoxMatch(t.fromCashAccountId, activeBox.id) ||
          doesTransferBoxMatch(t.toCashAccountId, activeBox.id);
        if (!matchesBox) return false;
      }
      if (!isDateInRange(t.date, fromISO, toISO)) return false;
      return true;
    });
    return [...list].sort((a, b) => b.date.localeCompare(a.date));
  }, [state.cashTransfers, activeBox, fromISO, toISO, accountMap]);

  const currencyLabel = (cur: string) =>
    cur === LOCAL_CURRENCY ? `عملة محلية (${LOCAL_CURRENCY})` : cur;

  return (
    <div className="space-y-3 pb-4">
      {feedback && (
        <div className="no-print flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="إخفاء"
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Screen Header Toolbar (List vs Statement) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xs">
        <div className="flex min-w-0 items-center gap-2">
          {activeBox ? (
            <button
              type="button"
              onClick={() => {
                setSelectedAccountId(null);
                setSearchQuery('');
                setSearchOpen(false);
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              <ArrowRight className="h-4 w-4" />
              <span>الصناديق والبنوك</span>
            </button>
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Wallet className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {activeBox ? activeBox.name : 'الصناديق والبنوك'}
            </h2>
            {activeBox && (
              <p className="truncate text-[11px] text-slate-500">
                {activeBox.kind}
                {activeBox.accountNumber ? ` · حساب ${activeBox.accountNumber}` : ''}
                {activeBox.notes ? ` · ${activeBox.notes}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={openTransferModal}
            className="flex min-h-[36px] items-center gap-1 rounded-xl border border-violet-300 bg-violet-50 px-2.5 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-100"
            title="تحويل بين الصناديق أو مصارفة عملة"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>تحويل / مصارفة</span>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="بحث"
            title="بحث"
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
              searchOpen
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="مشاركة"
            title="مشاركة"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <Share2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              onPrint
                ? onPrint(
                    activeBox
                      ? `كشف حساب: ${activeBox.name} (${selectedCurrency})`
                      : `الصناديق والبنوك (${selectedCurrency})`
                  )
                : window.print()
            }
            aria-label="طباعة"
            title="طباعة"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <Printer className="h-4 w-4" />
          </button>
          {activeBox ? (
            <>
              <button
                type="button"
                onClick={() => setShowReconcilePanel((v) => !v)}
                className={`flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  showReconcilePanel
                    ? 'border-amber-600 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">جرد وافتتاحي</span>
              </button>
              <button
                type="button"
                onClick={() => openEditBoxModal(activeBox)}
                aria-label="تعديل الصندوق"
                title="تعديل الصندوق"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Optional Search Input */}
      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeBox
                ? `ابحث في حركات ${activeBox.name} (اسم الحساب أو البيان)...`
                : 'ابحث عن اسم الصندوق أو البنك أو الصرافة...'
            }
            className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
      )}

      {/* Filter Bar matching Screenshots 1 & 2 */}
      <div className="no-print space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        {/* Row 1: Period Radio Presets (+ "رصيد سابق" checkbox in statement mode) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
            {(
              [
                { id: 'daily', label: 'يومي' },
                { id: 'monthly', label: 'شهري' },
                { id: 'yearly', label: 'سنوي' },
                { id: 'all', label: 'الجميع' },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm"
              >
                <input
                  type="radio"
                  name="cash-period-preset"
                  checked={periodPreset === opt.id}
                  onChange={() => applyPreset(opt.id)}
                  className="h-4 w-4 accent-blue-700"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {activeBox && (
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-bold text-blue-900">
              <input
                type="checkbox"
                checked={includePrevBalance}
                onChange={(e) => setIncludePrevBalance(e.target.checked)}
                className="h-4 w-4 accent-blue-700"
              />
              <span>رصيد سابق</span>
            </label>
          )}
        </div>

        {/* Row 2: Currency Selector Pill */}
        <div>
          <select
            value={selectedCurrency}
            onChange={(e) => setSelectedCurrency(e.target.value)}
            aria-label="اختيار العملة"
            className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
          >
            {allCurrencies.map((cur) => (
              <option key={cur} value={cur}>
                {currencyLabel(cur)}
              </option>
            ))}
          </select>
        </div>

        {/* Row 2b (Statement only): Movement Filter Dropdown */}
        {activeBox && (
          <div>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'all' | 'قبض' | 'صرف')}
              aria-label="تصفية نوع الحركة"
              className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
            >
              <option value="all">جميع الحركات والفواتير</option>
              <option value="قبض">سندات القبض فقط (الوارد)</option>
              <option value="صرف">سندات الصرف فقط (المنصرف)</option>
            </select>
          </div>
        )}

        {/* Row 3: Sort By + Asc / Desc Radios */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'balance' | 'name')}
            aria-label="ترتيب حسب"
            className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
          >
            <option value="date">ترتيب بالتاريخ</option>
            <option value="balance">{activeBox ? 'ترتيب بالمبلغ' : 'ترتيب بالرصيد'}</option>
            {!activeBox && <option value="name">ترتيب بالاسم</option>}
          </select>

          <div className="flex items-center justify-around rounded-full border border-blue-400 bg-white px-4 py-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm">
              <input
                type="radio"
                name="cash-sort-dir"
                checked={sortDir === 'asc'}
                onChange={() => setSortDir('asc')}
                className="h-4 w-4 accent-blue-700"
              />
              <span>تصاعدي</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm">
              <input
                type="radio"
                name="cash-sort-dir"
                checked={sortDir === 'desc'}
                onChange={() => setSortDir('desc')}
                className="h-4 w-4 accent-blue-700"
              />
              <span>تنازلي</span>
            </label>
          </div>
        </div>

        {/* Row 4: Blue Date Range Bar */}
        <div className="grid grid-cols-1 gap-2 rounded-2xl bg-blue-600 p-2 text-white sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 px-1 text-xs font-bold">من تاريخ</span>
            <DateInput
              value={fromISO}
              onChange={(val) => {
                setPeriodPreset('custom');
                setFromISO(val);
              }}
              allowClear
              ariaLabel="من تاريخ"
              className="min-h-[36px] min-w-0 flex-1 rounded-full bg-white px-2.5 py-1 text-center text-xs font-bold text-slate-900"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 px-1 text-xs font-bold">إلى تاريخ</span>
            <DateInput
              value={toISO}
              onChange={(val) => {
                setPeriodPreset('custom');
                setToISO(val);
              }}
              allowClear
              ariaLabel="إلى تاريخ"
              className="min-h-[36px] min-w-0 flex-1 rounded-full bg-white px-2.5 py-1 text-center text-xs font-bold text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* VIEW 1: Cashboxes & Banks List (Screenshot 1) */}
      {!activeBox && (
        <>
          <div className="space-y-2.5">
            {displayedAccounts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-500">
                لا توجد صناديق أو بنوك مطابقة للبحث.
              </div>
            ) : (
              displayedAccounts.map((row) => {
                const { account, carriedOpening, periodIn, periodOut, endingBalance, periodCount, extraBalances } =
                  row;
                const isExpanded = Boolean(expandedCardIds[account.id]);
                const isMain = account.id === MAIN_CASH_ACCOUNT_ID;
                const isConfirmDelete = confirmDeleteBoxId === account.id;

                return (
                  <div
                    key={account.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition-all hover:border-blue-300"
                  >
                    {/* Main Clickable Card Row -> Opens Statement (Screenshot 2) */}
                    <button
                      type="button"
                      onClick={() => handleOpenAccountStatement(account)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-right hover:bg-slate-50/70"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                          {renderBoxIcon(account.kind)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-base font-bold text-slate-900">
                            {account.name}
                          </div>
                          <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                            {account.kind}
                            {account.currency && account.currency !== selectedCurrency
                              ? ` · أساسي: ${account.currency}`
                              : ''}
                            {account.accountNumber ? ` · ${account.accountNumber}` : ''}
                            {' · '}
                            <span className="font-num">{periodCount} حركة</span>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-left">
                        <div
                          className={`font-num text-base font-extrabold sm:text-lg ${
                            endingBalance < 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {formatNum(Math.abs(endingBalance))}
                          {endingBalance < 0 ? '-' : ''}
                        </div>
                        {extraBalances.map((ex) => (
                          <div
                            key={ex.currency}
                            className="font-num mt-0.5 text-[11px] font-bold text-blue-700"
                          >
                            {formatNum(ex.balance)} {ex.currency}
                          </div>
                        ))}
                      </div>
                    </button>

                    {/* Sub-row matching Screenshot 1 (Statement Icon + Expand Chevron + Edit/Delete) */}
                    <div className="no-print flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-4 py-1.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenAccountStatement(account)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50"
                          title="فتح كشف حساب الصندوق"
                        >
                          <FileText className="h-4 w-4 text-amber-600" />
                          <span>كشف الحساب</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCardIds((prev) => ({
                              ...prev,
                              [account.id]: !isExpanded,
                            }))
                          }
                          aria-label="عرض الملخص"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                          <span>{isExpanded ? 'إخفاء الملخص' : 'ملخص سريع'}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditBoxModal(account)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>تعديل</span>
                        </button>
                        {!isMain && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteBoxId(isConfirmDelete ? null : account.id)
                            }
                            aria-label={`حذف ${account.name}`}
                            className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="grid grid-cols-3 divide-x divide-x-reverse divide-slate-200 border-t border-slate-200 bg-slate-50 px-2 py-2 text-center text-xs">
                        <div>
                          <div className="text-[10px] text-slate-500">رصيد سابق / افتتاحي</div>
                          <div className="font-num font-bold text-slate-800">
                            {formatNum(carriedOpening)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">المقبوضات (قبض)</div>
                          <div className="font-num font-bold text-emerald-700">
                            {formatNum(periodIn)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">المدفوعات (صرف)</div>
                          <div className="font-num font-bold text-red-700">
                            {formatNum(periodOut)}
                          </div>
                        </div>
                      </div>
                    )}

                    {isConfirmDelete && (
                      <div className="border-t border-red-200 bg-red-50 px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-red-900">
                            حذف ({account.name}) ونقل سنداته إلى الصندوق الرئيسي؟
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteBox(account)}
                              className="rounded-lg bg-red-700 px-3 py-1 font-bold text-white"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBoxId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {displayedTransfers.length > 0 && (
            <div className="rounded-2xl border border-violet-200 bg-white overflow-hidden shadow-xs">
              <div className="flex items-center justify-between border-b border-violet-100 bg-violet-50 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-extrabold text-violet-950">
                  <ArrowLeftRight className="h-4 w-4 text-violet-700" />
                  <span>التحويلات والمصارفة بين الصناديق ({displayedTransfers.length})</span>
                </div>
                <button
                  type="button"
                  onClick={openTransferModal}
                  className="rounded-lg bg-violet-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-800"
                >
                  + تحويل جديد
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {displayedTransfers.slice(0, 15).map((t) => {
                  const fromName = accountMap.get(t.fromCashAccountId)?.name || 'الصندوق الرئيسي';
                  const toName = accountMap.get(t.toCashAccountId)?.name || 'الصندوق الرئيسي';
                  const isFx = (t.fromCurrency || LOCAL_CURRENCY) !== (t.toCurrency || LOCAL_CURRENCY);
                  const isConfirm = confirmDeleteTxId === t.id;
                  return (
                    <div key={t.id} className="px-4 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">
                            {fromName} ← {toName}
                            {isFx && (
                              <span className="mr-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-extrabold text-violet-800">
                                مصارفة
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            <span className="font-num">{t.date}</span>
                            {t.note ? ` · ${t.note}` : ''}
                            {isFx ? ` · السعر: ${formatNum(t.exchangeRate)}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-left">
                            <div className="font-num font-extrabold text-rose-700">
                              - {formatNum(t.fromAmount)} {t.fromCurrency}
                            </div>
                            <div className="font-num text-[11px] font-extrabold text-emerald-700">
                              + {formatNum(t.toAmount)} {t.toCurrency}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTxId(isConfirm ? null : t.id)}
                            aria-label="حذف التحويل"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {isConfirm && (
                        <div className="mt-2 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                          <span className="font-semibold text-red-900">
                            نقل حركة التحويل إلى سلة المحذوفات؟
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateState(archiveCashTransferToTrash(state, t.id));
                                setConfirmDeleteTxId(null);
                                setFeedback('تم نقل حركة التحويل إلى سلة المحذوفات.');
                              }}
                              className="rounded-lg bg-red-700 px-3 py-1 font-bold text-white"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTxId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700"
                            >
                              إلغاء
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

          <BottomBalanceBar
            creditTotal={listTotals.totalIn}
            creditLabel={`المقبوضات (${selectedCurrency})`}
            debitTotal={listTotals.totalOut}
            debitLabel={`المدفوعات (${selectedCurrency})`}
            balanceTotal={listTotals.totalBal}
            balanceLabel={`إجمالي الأرصدة`}
            plainBalance
            fabLabel="إضافة صندوق / بنك / صرافة"
            onFabClick={openCreateBoxModal}
            onPrint={() =>
              onPrint
                ? onPrint(`أرصدة الصناديق والبنوك (${selectedCurrency})`)
                : window.print()
            }
          />
        </>
      )}

      {/* VIEW 2: Single Cashbox / Bank Statement (Screenshot 2) */}
      {activeBox && statementData && (
        <>
          {/* Optional Physical Count & Opening Balance Drawer */}
          {showReconcilePanel && (
            <div className="no-print rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  مطابقة الجرد الفعلي والرصيد الافتتاحي — {activeBox.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowReconcilePanel(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  إغلاق
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  كم المبلغ الفعلي الموجود في {activeBox.name} الآن ({selectedCurrency})؟
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  lang="en"
                  value={actualInput}
                  onChange={(e) => setActualInput(sanitizeDecimalInput(e.target.value))}
                  placeholder="أدخل المبلغ الفعلي للجرد"
                  className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                />
                {hasActual && (
                  <div
                    className={`mt-2 flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-bold ${
                      diff === 0
                        ? 'bg-emerald-100 text-emerald-900'
                        : diff > 0
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-red-100 text-red-900'
                    }`}
                  >
                    <span>
                      {diff === 0
                        ? 'مطابق تماماً'
                        : diff > 0
                          ? 'زيادة في الرصيد'
                          : 'عجز / نقص في الرصيد'}
                    </span>
                    <span className="font-num">
                      {diff === 0 ? '0 (لا يوجد فرق)' : (diff > 0 ? '+' : '') + formatNum(diff)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  lang="en"
                  value={openingInput}
                  onChange={(e) => setOpeningInput(sanitizeDecimalInput(e.target.value, true))}
                  placeholder={`تعديل الرصيد الافتتاحي لـ (${activeBox.name})`}
                  className="font-num flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleSaveOpening}
                  className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800"
                >
                  حفظ الافتتاحي
                </button>
              </div>
            </div>
          )}

          {/* Print Summary Header */}
          <div className="print-only hidden rounded-xl border border-slate-300 p-3 text-center text-sm font-bold">
            كشف حساب: {activeBox.name} — العملة: {selectedCurrency} | الرصيد:{' '}
            {formatNum(statementData.endingBalance)}
          </div>

          {/* Two-Side Split Statement: Right = سندات القبض + الإجمالي | Left = سندات الصرف + الإجمالي | Bottom = الرصيد السابق + المتبقي بالصندوق */}
          <div className="cashbox-split-report overflow-hidden rounded-2xl border-2 border-blue-700 bg-white shadow-xs">
            <div className="cashbox-split-columns grid grid-cols-2 divide-x divide-x-reverse divide-slate-300">
              {/* Right Side: سندات القبض */}
              <div className="cashbox-split-col flex min-w-0 flex-col">
                <div className="cashbox-col-header-in bg-emerald-700 px-2 py-2 text-center text-xs font-extrabold text-white sm:text-sm">
                  سندات القبض
                </div>
                <div className="flex-1">
                  <table className="w-full border-collapse text-[11px] sm:text-xs">
                    <thead>
                      <tr className="bg-emerald-50 text-emerald-950">
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-center font-bold">
                          التاريخ
                        </th>
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-right font-bold">
                          الحساب / البيان
                        </th>
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-left font-bold">
                          المبلغ
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {statementData.receiptRows.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="p-4 text-center text-[11px] text-slate-400">
                            لا توجد سندات قبض
                          </td>
                        </tr>
                      ) : (
                        statementData.receiptRows.map((row) => {
                          const v = row.voucher;
                          return (
                            <tr
                              key={row.id}
                              onClick={() => {
                                if (v) onOpenVoucher(v);
                              }}
                              className={`${v ? 'cursor-pointer' : ''} transition-colors hover:bg-emerald-50/50`}
                            >
                              <td
                                dir="ltr"
                                className="font-num whitespace-nowrap px-1.5 py-2 text-center text-[10px] text-blue-700 sm:text-xs"
                              >
                                {row.date}
                              </td>
                              <td className="min-w-0 px-1.5 py-2 text-right">
                                <div className="font-bold text-slate-900 break-words">
                                  {row.title}
                                </div>
                                {row.subtitle && (
                                  <div className="mt-0.5 text-[10px] text-slate-500 break-words">
                                    {row.subtitle}
                                  </div>
                                )}
                                {row.extraInfo && (
                                  <div className="mt-0.5 text-[10px] font-semibold text-violet-700">
                                    {row.extraInfo}
                                  </div>
                                )}
                              </td>
                              <td className="font-num whitespace-nowrap px-1.5 py-2 text-left font-bold text-emerald-700">
                                {formatNum(row.cashAmt)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="cashbox-col-total mt-auto flex items-center justify-between gap-1 border-t-2 border-emerald-600 bg-emerald-50 px-2.5 py-2 text-xs font-extrabold text-emerald-950 sm:text-sm">
                  <span>إجمالي الوارد (قبض وتحويل)</span>
                  <span className="font-num text-emerald-700">
                    {formatNum(statementData.receiptsTotal)} {selectedCurrency}
                  </span>
                </div>
              </div>

              {/* Left Side: سندات الصرف */}
              <div className="cashbox-split-col flex min-w-0 flex-col">
                <div className="cashbox-col-header-out bg-rose-700 px-2 py-2 text-center text-xs font-extrabold text-white sm:text-sm">
                  سندات الصرف
                </div>
                <div className="flex-1">
                  <table className="w-full border-collapse text-[11px] sm:text-xs">
                    <thead>
                      <tr className="bg-rose-50 text-rose-950">
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-center font-bold">
                          التاريخ
                        </th>
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-right font-bold">
                          الحساب / البيان
                        </th>
                        <th className="border-b border-slate-200 px-1.5 py-1.5 text-left font-bold">
                          المبلغ
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {statementData.paymentRows.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="p-4 text-center text-[11px] text-slate-400">
                            لا توجد سندات صرف
                          </td>
                        </tr>
                      ) : (
                        statementData.paymentRows.map((row) => {
                          const v = row.voucher;
                          return (
                            <tr
                              key={row.id}
                              onClick={() => {
                                if (v) onOpenVoucher(v);
                              }}
                              className={`${v ? 'cursor-pointer' : ''} transition-colors hover:bg-rose-50/50`}
                            >
                              <td
                                dir="ltr"
                                className="font-num whitespace-nowrap px-1.5 py-2 text-center text-[10px] text-blue-700 sm:text-xs"
                              >
                                {row.date}
                              </td>
                              <td className="min-w-0 px-1.5 py-2 text-right">
                                <div className="font-bold text-slate-900 break-words">
                                  {row.title}
                                </div>
                                {row.subtitle && (
                                  <div className="mt-0.5 text-[10px] text-slate-500 break-words">
                                    {row.subtitle}
                                  </div>
                                )}
                                {row.extraInfo && (
                                  <div className="mt-0.5 text-[10px] font-semibold text-violet-700">
                                    {row.extraInfo}
                                  </div>
                                )}
                              </td>
                              <td className="font-num whitespace-nowrap px-1.5 py-2 text-left font-bold text-rose-700">
                                {formatNum(row.cashAmt)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="cashbox-col-total mt-auto flex items-center justify-between gap-1 border-t-2 border-rose-600 bg-rose-50 px-2.5 py-2 text-xs font-extrabold text-rose-950 sm:text-sm">
                  <span>إجمالي المنصرف (صرف وتحويل)</span>
                  <span className="font-num text-rose-700">
                    {formatNum(statementData.paymentsTotal)} {selectedCurrency}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Summary directly beneath both columns: الرصيد السابق & الرصيد المتبقي بالصندوق */}
            <div className="cashbox-split-footer divide-y divide-slate-200 border-t-2 border-blue-700 bg-slate-50">
              <div className="flex items-center justify-between px-3.5 py-2.5 text-xs font-bold text-slate-800 sm:text-sm">
                <span>
                  الرصيد السابق
                  {!includePrevBalance && (
                    <span className="mr-1 text-[11px] font-normal text-slate-500">(غير مضاف)</span>
                  )}
                </span>
                <span className="font-num text-slate-900">
                  {formatNum(includePrevBalance ? statementData.carriedOpening : 0)} {selectedCurrency}
                </span>
              </div>
              <div className="flex items-center justify-between bg-blue-50 px-3.5 py-3 text-sm font-extrabold text-blue-950 sm:text-base">
                <span>الرصيد المتبقي بالصندوق</span>
                <span
                  className={`font-num ${
                    statementData.endingBalance < 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {formatNum(statementData.endingBalance)} {selectedCurrency}
                </span>
              </div>
            </div>
          </div>

          <BottomBalanceBar
            creditTotal={statementData.periodIn}
            creditLabel={`المقبوضات (${selectedCurrency})`}
            debitTotal={statementData.periodOut}
            debitLabel={`المدفوعات (${selectedCurrency})`}
            balanceTotal={statementData.endingBalance}
            balanceLabel={`الرصيد (${selectedCurrency})`}
            plainBalance
            fabLabel={onQuickAddVoucher ? 'إضافة سند جديد' : 'إضافة صندوق / بنك'}
            onFabClick={onQuickAddVoucher || openCreateBoxModal}
            onPrint={() =>
              onPrint
                ? onPrint(`كشف حساب ${activeBox.name} (${selectedCurrency})`)
                : window.print()
            }
          />
        </>
      )}

      {/* Add / Edit Cash Account Modal */}
      {boxModalOpen && (
        <div
          className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBoxModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveBox}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between bg-blue-700 px-4 py-3 text-white">
              <h3 className="text-sm font-bold">
                {editingBox ? 'تعديل حساب نقدي' : 'إضافة صندوق / بنك / صرافة'}
              </h3>
              <button
                type="button"
                onClick={() => setBoxModalOpen(false)}
                aria-label="إغلاق"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              {boxError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{boxError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">النوع</label>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
                  {(['صندوق', 'بنك', 'صرافة'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setBoxKind(k)}
                      className={`min-h-[40px] rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                        boxKind === k
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-white/70'
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">الاسم</label>
                <input
                  type="text"
                  autoFocus
                  value={boxName}
                  onChange={(e) => setBoxName(e.target.value)}
                  placeholder="مثال: بنك الكريمي، صندوق الأقساط، العمقي للصرافة..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                {!editingBox && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {CASH_SUGGESTIONS.map((s) => (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => {
                          setBoxName(s.name);
                          setBoxKind(s.kind);
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                      >
                        + {s.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">العملة</label>
                  <select
                    value={boxCurrency}
                    onChange={(e) => setBoxCurrency(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {CURRENCY_OPTIONS.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    الرصيد الافتتاحي
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={boxOpeningStr}
                    onChange={(e) => setBoxOpeningStr(sanitizeDecimalInput(e.target.value, true))}
                    placeholder="0"
                    className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center text-sm font-bold focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    رقم الحساب (اختياري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    lang="en"
                    value={boxAccNumber}
                    onChange={(e) => setBoxAccNumber(toEnglishDigits(e.target.value))}
                    placeholder="123456"
                    className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-left text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  ملاحظة (اختياري)
                </label>
                <input
                  type="text"
                  value={boxNotes}
                  onChange={(e) => setBoxNotes(e.target.value)}
                  placeholder="وصف مختصر..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-slate-50 p-3">
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
              >
                {editingBox ? 'حفظ التعديلات' : 'حفظ'}
              </button>
              <button
                type="button"
                onClick={() => setBoxModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                إغلاق
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cash Transfer & Currency Exchange Modal */}
      {transferModalOpen && (
        <div
          className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveTransfer}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between bg-violet-700 px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4" />
                <h3 className="text-sm font-bold">تحويل بين الصناديق ومصارفة عملات</h3>
              </div>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                aria-label="إغلاق"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              {txError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{txError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">التاريخ</label>
                <DateInput
                  value={txDate}
                  onChange={setTxDate}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-rose-800">من صندوق / حساب</label>
                  <select
                    value={txFromBoxId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTxFromBoxId(nextId);
                      const c = accountMap.get(nextId)?.currency || LOCAL_CURRENCY;
                      handleTxCurrencyChange(c, txToCurrency, txFromAmountStr);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-900"
                  >
                    {cashAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency || LOCAL_CURRENCY})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-emerald-800">إلى صندوق / حساب</label>
                  <select
                    value={txToBoxId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTxToBoxId(nextId);
                      const c = accountMap.get(nextId)?.currency || LOCAL_CURRENCY;
                      handleTxCurrencyChange(txFromCurrency, c, txFromAmountStr);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-900"
                  >
                    {cashAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency || LOCAL_CURRENCY})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">عملة المنصرف</label>
                  <select
                    value={txFromCurrency}
                    onChange={(e) => handleTxCurrencyChange(e.target.value, txToCurrency, txFromAmountStr)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                  >
                    {CURRENCY_OPTIONS.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">عملة المستلم</label>
                  <select
                    value={txToCurrency}
                    onChange={(e) => handleTxCurrencyChange(txFromCurrency, e.target.value, txFromAmountStr)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                  >
                    {CURRENCY_OPTIONS.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-rose-800">
                    المبلغ الخارج ({txFromCurrency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    autoFocus
                    value={txFromAmountStr}
                    onChange={(e) => {
                      const v = sanitizeDecimalInput(e.target.value);
                      setTxFromAmountStr(v);
                      const amt = parseEnFloat(v);
                      const rate = parseEnFloat(txRateStr) || 1;
                      setTxToAmountStr(
                        amt > 0
                          ? String(txFromCurrency === txToCurrency ? amt : round2(amt * rate))
                          : ''
                      );
                    }}
                    placeholder="0"
                    className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center text-sm font-bold text-slate-900"
                  />
                </div>

                {txFromCurrency !== txToCurrency ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-violet-800">
                      سعر الصرف (1 = ؟ {txToCurrency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      lang="en"
                      value={txRateStr}
                      onChange={(e) => {
                        const v = sanitizeDecimalInput(e.target.value);
                        setTxRateStr(v);
                        const rate = parseEnFloat(v);
                        const amt = parseEnFloat(txFromAmountStr);
                        if (amt > 0 && rate > 0) {
                          setTxToAmountStr(String(round2(amt * rate)));
                        }
                      }}
                      className="font-num w-full rounded-xl border border-violet-300 bg-violet-50/40 px-3 py-2.5 text-center text-sm font-bold text-violet-950"
                    />
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-xs font-bold text-slate-600">
                      تحويل بنفس العملة
                    </div>
                  </div>
                )}
              </div>

              {txFromCurrency !== txToCurrency && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-emerald-800">
                    المبلغ الصافي الداخل للصندوق المستلم ({txToCurrency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={txToAmountStr}
                    onChange={(e) => {
                      const v = sanitizeDecimalInput(e.target.value);
                      setTxToAmountStr(v);
                      const toVal = parseEnFloat(v);
                      const fromVal = parseEnFloat(txFromAmountStr);
                      if (fromVal > 0 && toVal > 0) {
                        setTxRateStr(String(Number((toVal / fromVal).toFixed(4))));
                      }
                    }}
                    placeholder="0"
                    className="font-num w-full rounded-xl border border-emerald-300 bg-emerald-50/50 px-3 py-2.5 text-center text-sm font-extrabold text-emerald-900"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">ملاحظة / بيان</label>
                <input
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="مثال: تغذية البنك أو مصارفة سعودي..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 bg-slate-50 p-3">
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-violet-700 px-4 py-2 text-xs font-bold text-white hover:bg-violet-800"
              >
                حفظ التحويل / المصارفة
              </button>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
