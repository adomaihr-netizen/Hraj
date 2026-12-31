import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Plus,
  Printer,
  Receipt,
  Save,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { AppState, CustomerInvoice, SupplierSession } from '../types/accounting';
import {
  MAIN_CASH_ACCOUNT_ID,
  applyHarajRounding,
  buildPartyBalancesMap,
  createId,
  createSupplierDistribution,
  ensurePartyExists,
  findSessionAdvanceVoucher,
  formatBalanceLabel,
  formatNum,
  getCashAccounts,
  getDefaultCustomerHarajPct,
  getDefaultSupplierHarajPct,
  getHarajRoundingStep,
  getPartyHarajPct,
  getPartyNetBalance,
  getSupplierAvailablePriorDebt,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  round2,
  sanitizeDecimalInput,
  todayISO,
  updateSupplierSessionAndSync,
} from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';
import { PostSaveModal } from './PostSaveModal';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { QuickPartyModal } from './QuickPartyModal';
import { DateInput } from './DateInput';

interface DistRow {
  id: string;
  qty: string;
  price: string;
  buyerName: string;
  note: string;
}

interface SupplierBuyScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  onBackHome: () => void;
  onOpenSession?: (sess: SupplierSession) => void;
  onSendCustomer?: (target: {
    customerName: string;
    invoice?: CustomerInvoice | null;
    initialFormat?: 'text' | 'image';
  }) => void;
  editingSession?: SupplierSession | null;
  onCancelEdit?: () => void;
  onOpenQuickVoucher?: (partyName?: string, kind?: 'قبض' | 'صرف') => void;
  onPrint?: (title?: string) => void;
  isModal?: boolean;
}

export const SupplierBuyScreen: React.FC<SupplierBuyScreenProps> = ({
  state,
  onUpdateState,
  onBackHome,
  onOpenSession,
  onSendCustomer,
  editingSession = null,
  onCancelEdit,
  onOpenQuickVoucher,
  onPrint,
  isModal = false,
}) => {
  const [supplierName, setSupplierName] = useState('');
  const [dateISO, setDateISO] = useState(todayISO());
  const [note, setNote] = useState('');
  const [taxStr, setTaxStr] = useState('0');
  const [harajManualStr, setHarajManualStr] = useState<string | null>(null);
  const [priorDebtManualStr, setPriorDebtManualStr] = useState<string | null>(null);
  const [advancePaidStr, setAdvancePaidStr] = useState('0');
  const [advanceCashAccountId, setAdvanceCashAccountId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [addAnotherRowModalRowId, setAddAnotherRowModalRowId] = useState<string | null>(null);
  const [rows, setRows] = useState<DistRow[]>([
    { id: createId('row'), qty: '', price: '', buyerName: '', note: '' },
  ]);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedModalMeta, setSavedModalMeta] = useState<{ title: string; message: string }>({
    title: 'تم حفظ فاتورة المورد وترحيلها',
    message: 'تم حفظ الفاتورة وترحيل المبيعات إلى كشف الحساب بنجاح.',
  });
  const [lastSavedInvoices, setLastSavedInvoices] = useState<CustomerInvoice[]>([]);
  const [quickPartyOpen, setQuickPartyOpen] = useState(false);
  const [browseIdx, setBrowseIdx] = useState(0);
  const [pendingSave, setPendingSave] = useState<{
    cleanSupplier: string;
    validItems: Array<{ id?: string; qty: number; price: number; buyerName: string; note?: string }>;
    newParties: PendingNewParty[];
  } | null>(null);

  const recentSessions = useMemo(
    () => [...state.supplierSessions].sort((a, b) => b.date.localeCompare(a.date)),
    [state.supplierSessions]
  );
  const safeBrowseIdx = recentSessions.length > 0 ? Math.min(browseIdx, recentSessions.length - 1) : 0;
  const browsedSession = recentSessions[safeBrowseIdx] || null;
  const supplierLiveBalance = supplierName.trim() ? getPartyNetBalance(state, supplierName) : 0;
  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);
  const partyByNormName = useMemo(() => {
    const m = new Map<string, (typeof state.parties)[number]>();
    for (const p of state.parties) {
      const k = normalizeArabicSearch(p.name);
      if (k && !m.has(k)) m.set(k, p);
    }
    return m;
  }, [state.parties]);

  const supplierRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const priceRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const buyerRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const noteRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const summaryBoxRef = useRef<HTMLDivElement>(null);
  const harajInputRef = useRef<HTMLInputElement>(null);
  const taxInputRef = useRef<HTMLInputElement>(null);
  const priorDebtInputRef = useRef<HTMLInputElement>(null);
  const advancePaidInputRef = useRef<HTMLInputElement>(null);
  const vouchersRef = useRef(state.vouchers);
  vouchersRef.current = state.vouchers;
  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);

  useEffect(() => {
    if (editingSession) {
      const advV = findSessionAdvanceVoucher(vouchersRef.current, editingSession);
      setSupplierName(editingSession.supplierName);
      setDateISO(editingSession.date);
      setNote(editingSession.note || '');
      setTaxStr(String(editingSession.tax || 0));
      setHarajManualStr(editingSession.customHaraj4 ? String(editingSession.haraj4 || 0) : null);
      setPriorDebtManualStr(
        editingSession.priorDebtApplied !== undefined
          ? String(editingSession.priorDebtApplied)
          : null
      );
      setAdvancePaidStr(String(editingSession.advancePaid ?? advV?.amount ?? 0));
      setAdvanceCashAccountId(
        editingSession.advanceCashAccountId ?? advV?.cashAccountId ?? MAIN_CASH_ACCOUNT_ID
      );
      setRows(
        editingSession.items.length > 0
          ? editingSession.items.map((it) => ({
              id: it.id,
              qty: String(it.qty),
              price: String(it.price),
              buyerName: it.buyerName,
              note: it.note || '',
            }))
          : [{ id: createId('row'), qty: '', price: '', buyerName: '', note: '' }]
      );
      setErrorMsg('');
    } else {
      const timer = setTimeout(() => {
        supplierRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [editingSession]);

  const focusFirstQty = () => {
    setTimeout(() => {
      const first = rows[0];
      if (first) {
        qtyRefs.current[first.id]?.focus();
        qtyRefs.current[first.id]?.select();
      }
    }, 30);
  };

  const addRow = (focusNew = false) => {
    const newRow: DistRow = { id: createId('row'), qty: '', price: '', buyerName: '', note: '' };
    setRows((prev) => [...prev, newRow]);
    if (focusNew) {
      setTimeout(() => {
        qtyRefs.current[newRow.id]?.focus();
        qtyRefs.current[newRow.id]?.select();
      }, 30);
    }
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const updateRow = (id: string, patch: Partial<DistRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  // Calculations
  const parsedRows = rows.map((r) => {
    const qty = parseEnFloat(r.qty);
    const price = parseEnFloat(r.price);
    const base = round2(qty * price);
    return { ...r, qty, price, base };
  });

  const activeStep = editingSession?.roundingStep ?? getHarajRoundingStep(state);
  const defaultSuppPct = getDefaultSupplierHarajPct(state);
  const defaultCustPct = getDefaultCustomerHarajPct(state);
  const partySuppPct = supplierName.trim()
    ? getPartyHarajPct(state, supplierName, defaultSuppPct)
    : defaultSuppPct;
  const activeSuppPct = editingSession?.harajRatePct ?? partySuppPct;
  const activeCustPct = defaultCustPct;

  const totalQty = round2(parsedRows.reduce((s, r) => s + r.qty, 0));
  const subTotal = round2(parsedRows.reduce((s, r) => s + r.base, 0));
  const autoHaraj4 = round2(subTotal * (activeSuppPct / 100));
  const isCustomHaraj = harajManualStr !== null;
  const haraj4 = isCustomHaraj ? round2(Math.max(0, parseEnFloat(harajManualStr))) : autoHaraj4;
  const tax = round2(Math.max(0, parseEnFloat(taxStr)));

  const availablePriorDebt = editingSession
    ? normalizeArabicSearch(supplierName) === normalizeArabicSearch(editingSession.supplierName)
      ? Math.max(
          editingSession.priorDebtApplied || 0,
          supplierName.trim() ? getSupplierAvailablePriorDebt(state, supplierName) : 0
        )
      : supplierName.trim()
        ? getSupplierAvailablePriorDebt(state, supplierName)
        : 0
    : supplierName.trim()
      ? getSupplierAvailablePriorDebt(state, supplierName)
      : 0;
  const rawBeforePrior = round2(subTotal - haraj4 - tax);
  const maxAllowedPrior = round2(Math.max(0, rawBeforePrior));
  const autoPriorDebtApplied = round2(Math.min(maxAllowedPrior, availablePriorDebt));
  const isCustomPriorDebt = priorDebtManualStr !== null;
  const priorDebtApplied = isCustomPriorDebt
    ? round2(Math.min(maxAllowedPrior, Math.max(0, parseEnFloat(priorDebtManualStr))))
    : autoPriorDebtApplied;
  const netSupp = applyHarajRounding(rawBeforePrior - priorDebtApplied, activeStep);
  const remainingDebtAfter = round2(Math.max(0, availablePriorDebt - priorDebtApplied));
  const showPriorDebtRow =
    availablePriorDebt > 0 || (editingSession?.priorDebtApplied || 0) > 0 || isCustomPriorDebt;
  const advancePaid = round2(Math.max(0, parseEnFloat(advancePaidStr)));
  const selectedCashAccount =
    cashAccounts.find((c) => c.id === advanceCashAccountId) || cashAccounts[0];
  const otherCoveredOnSession = useMemo(() => {
    if (!editingSession) return 0;
    const advVoucher = findSessionAdvanceVoucher(state.vouchers, editingSession);
    let total = 0;
    for (const v of state.vouchers) {
      if (advVoucher && v.id === advVoucher.id) continue;
      for (const a of v.allocations || []) {
        if (a.targetType === 'session' && a.targetId === editingSession.id) {
          total = round2(total + (a.amount || 0) + (a.discount || 0));
        }
      }
    }
    return total;
  }, [editingSession, state.vouchers]);
  const projectedRemaining = round2(Math.max(0, netSupp - otherCoveredOnSession - advancePaid));
  const advanceExcessOnAccount = round2(Math.max(0, advancePaid + otherCoveredOnSession - netSupp));

  // Per-buyer projected balance & credit limit warnings
  const creditLimitAlerts = useMemo(() => {
    const addedByKey = new Map<string, { name: string; addedNet: number }>();
    for (const r of parsedRows) {
      const cleanBuyer = normalizePartyName(r.buyerName);
      const k = normalizeArabicSearch(cleanBuyer);
      if (!k || r.base <= 0) continue;
      const buyerPct = getPartyHarajPct(state, cleanBuyer, activeCustPct);
      const lineNet = applyHarajRounding(r.base * (1 + buyerPct / 100), activeStep);
      const cur = addedByKey.get(k);
      if (cur) {
        cur.addedNet = round2(cur.addedNet + lineNet);
      } else {
        addedByKey.set(k, { name: cleanBuyer, addedNet: lineNet });
      }
    }

    const alerts = new Map<
      string,
      { name: string; currentBal: number; projectedBal: number; creditLimit: number }
    >();

    for (const [k, info] of addedByKey.entries()) {
      const party = partyByNormName.get(k);
      const limit = party?.creditLimit || 0;
      if (limit <= 0) continue;
      const currentBal = balancesByName.get(k) || 0;
      let existingInSession = 0;
      if (editingSession) {
        existingInSession = applyHarajRounding(
          editingSession.items
            .filter((it) => normalizeArabicSearch(it.buyerName) === k)
            .reduce(
              (s, it) =>
                s + round2(it.net ?? it.base * (1 + (it.harajRatePct ?? defaultCustPct) / 100)),
              0
            ),
          editingSession.roundingStep ?? activeStep
        );
      }
      const projectedBal = round2(currentBal - existingInSession + info.addedNet);
      if (projectedBal > limit) {
        alerts.set(k, {
          name: party?.name || info.name,
          currentBal,
          projectedBal,
          creditLimit: limit,
        });
      }
    }
    return alerts;
  }, [
    parsedRows,
    partyByNormName,
    balancesByName,
    editingSession,
    activeCustPct,
    activeStep,
    defaultCustPct,
    state,
  ]);

  const resetForm = () => {
    setSupplierName('');
    setDateISO(todayISO());
    setNote('');
    setTaxStr('0');
    setHarajManualStr(null);
    setPriorDebtManualStr(null);
    setAdvancePaidStr('0');
    setAdvanceCashAccountId(MAIN_CASH_ACCOUNT_ID);
    setAddAnotherRowModalRowId(null);
    setRows([{ id: createId('row'), qty: '', price: '', buyerName: '', note: '' }]);
    setErrorMsg('');
  };

  const commitSave = (
    cleanSupplier: string,
    validItems: Array<{ id?: string; qty: number; price: number; buyerName: string; note?: string }>,
    confirmedParties?: PendingNewParty[]
  ) => {
    let baseParties = state.parties;
    if (confirmedParties && confirmedParties.length > 0) {
      for (const cp of confirmedParties) {
        baseParties = ensurePartyExists(baseParties, cp.name, cp.branch).parties;
      }
    }

    if (editingSession) {
      const nextState = updateSupplierSessionAndSync(
        { ...state, parties: baseParties },
        editingSession.id,
        {
          supplierName: cleanSupplier,
          dateISO: dateISO || editingSession.date,
          tax,
          haraj4,
          customHaraj4: isCustomHaraj,
          harajRatePct: activeSuppPct,
          priorDebtApplied,
          advancePaid,
          advanceCashAccountId,
          roundingStep: activeStep,
          note,
          items: validItems,
        }
      );
      const updatedInvoices = nextState.invoices.filter((inv) =>
        inv.lines.some((l) => l.sourceSessionId === editingSession.id)
      );
      setLastSavedInvoices(updatedInvoices);
      setSavedModalMeta({
        title: 'تم حفظ تعديلات الفاتورة الأصلية',
        message: 'تم تحديث الفاتورة وحساب المورد وجميع فواتير العملاء وكشوف الحسابات تلقائياً.',
      });
      onUpdateState(nextState);
      onCancelEdit?.();
      resetForm();
      setSavedModalOpen(true);
      return;
    }

    const prevInvIds = new Set(state.invoices.map((i) => i.id));
    const nextState = createSupplierDistribution(
      { ...state, parties: baseParties },
      {
        supplierName: cleanSupplier,
        dateISO: dateISO || todayISO(),
        tax,
        haraj4,
        customHaraj4: isCustomHaraj,
        supplierHarajPct: activeSuppPct,
        priorDebtApplied,
        advancePaid,
        advanceCashAccountId,
        roundingStep: activeStep,
        note,
        items: validItems,
      }
    );

    const createdInvoices = nextState.invoices.filter((i) => !prevInvIds.has(i.id));
    setLastSavedInvoices(createdInvoices);
    setSavedModalMeta({
      title: 'تم حفظ فاتورة المورد وترحيلها',
      message: 'تم حفظ الفاتورة وترحيل المبيعات إلى كشف الحساب بنجاح.',
    });
    onUpdateState(nextState);
    resetForm();
    setSavedModalOpen(true);
  };

  const handleSave = () => {
    setErrorMsg('');
    const cleanSupplier = normalizePartyName(supplierName);
    if (!cleanSupplier) {
      setErrorMsg('الرجاء إدخال أو اختيار اسم المورد.');
      return;
    }

    const validItems: Array<{
      id?: string;
      qty: number;
      price: number;
      buyerName: string;
      note?: string;
    }> = [];
    for (const r of parsedRows) {
      if (r.qty > 0 && r.price > 0) {
        if (!normalizePartyName(r.buyerName)) {
          setErrorMsg('الرجاء كتابة اسم المشتري (العميل) بجانب كل كمية وسعر.');
          return;
        }
        validItems.push({
          id: editingSession ? r.id : undefined,
          qty: r.qty,
          price: r.price,
          buyerName: normalizePartyName(r.buyerName),
          note: r.note.trim() || undefined,
        });
      }
    }

    if (validItems.length === 0) {
      setErrorMsg('الرجاء إدخال العدد والسعر لمشترٍ واحد على الأقل.');
      return;
    }

    const existingNames = new Set(state.parties.map((p) => normalizePartyName(p.name)));
    const newPartiesMap = new Map<string, PendingNewParty>();
    if (!existingNames.has(cleanSupplier)) {
      newPartiesMap.set(cleanSupplier, { name: cleanSupplier, branch: 'مورد' });
    }
    for (const it of validItems) {
      if (!existingNames.has(it.buyerName) && !newPartiesMap.has(it.buyerName)) {
        newPartiesMap.set(it.buyerName, { name: it.buyerName, branch: 'عميل' });
      }
    }

    if (newPartiesMap.size > 0) {
      setPendingSave({
        cleanSupplier,
        validItems,
        newParties: Array.from(newPartiesMap.values()),
      });
      return;
    }

    commitSave(cleanSupplier, validItems);
  };

  return (
    <div className={isModal ? 'space-y-3' : 'space-y-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] lg:pb-20'}>
      {/* Top Header + Recent Sessions Quick Browser */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-slate-300 bg-white p-2.5 shadow-sm">
        <div className="flex items-center gap-2 px-1.5 py-1 text-sm font-bold text-slate-900">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-lg text-white ${
              editingSession ? 'bg-amber-600' : 'bg-slate-900'
            }`}
          >
            {editingSession ? <Edit3 className="h-4 w-4" /> : <Truck className="h-4 w-4" />}
          </div>
          <span>
            {editingSession
              ? `تعديل الفاتورة الأصلية: ${editingSession.supplierName}`
              : 'فاتورة بيع (مورد وتوزيع)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenQuickVoucher && (
            <button
              type="button"
              onClick={() =>
                onOpenQuickVoucher(
                  supplierName.trim() || undefined,
                  supplierName.trim() ? 'صرف' : 'قبض'
                )
              }
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>سند سريع</span>
            </button>
          )}
          {editingSession ? (
            <button
              type="button"
              onClick={() => {
                onCancelEdit?.();
                resetForm();
              }}
              className="flex min-h-[36px] items-center gap-1 rounded-xl border-2 border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
              <span>إلغاء التعديل (فاتورة جديدة)</span>
            </button>
          ) : (
            recentSessions.length > 0 &&
            onOpenSession &&
            browsedSession && (
              <div className="flex items-center gap-1 rounded-xl border-2 border-slate-300 bg-slate-50 px-2 py-1">
                <button
                  type="button"
                  disabled={safeBrowseIdx <= 0}
                  onClick={() => setBrowseIdx(Math.max(0, safeBrowseIdx - 1))}
                  aria-label="التوريد الأحدث"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-white disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenSession(browsedSession)}
                  className="flex items-center gap-1.5 px-2 py-1 text-xs font-bold text-blue-800 hover:underline whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>
                    {browsedSession.supplierName} (
                    <span className="font-num">{formatNum(browsedSession.netSupp)}</span>)
                  </span>
                </button>
                <button
                  type="button"
                  disabled={safeBrowseIdx >= recentSessions.length - 1}
                  onClick={() => setBrowseIdx(Math.min(recentSessions.length - 1, safeBrowseIdx + 1))}
                  aria-label="التوريد السابق"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-white disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            )
          )}
        </div>
      </div>

      <div
        className={`print-clean-card rounded-xl border-2 bg-white p-3.5 sm:p-4 lg:p-6 shadow-sm ${
          editingSession ? 'border-amber-500' : 'border-slate-300'
        }`}
      >
        {editingSession && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-950">
            <span>
              أنت تعدّل الآن الفاتورة الأصلية بتاريخ ({editingSession.date}) — يمكنك تغيير اسم المورد أو أي مشتري أو الأسعار والكميات، وسيتم تحديث جميع الكشوفات تلقائياً.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border-2 border-red-300 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-800">اسم المورد</label>
              <span
                className={`font-num text-xs font-bold ${
                  supplierLiveBalance > 0
                    ? 'text-red-700'
                    : supplierLiveBalance < 0
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                }`}
              >
                الرصيد: {formatBalanceLabel(supplierLiveBalance)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <PartyAutocomplete
                  value={supplierName}
                  onChange={setSupplierName}
                  onSelectParty={(name) => {
                    setSupplierName(name);
                    focusFirstQty();
                  }}
                  parties={state.parties}
                  balancesByName={balancesByName}
                  filterType="مورد"
                  placeholder="ابحث عن اسم المورد..."
                  inputRef={supplierRef}
                  onEnterKey={focusFirstQty}
                />
              </div>
              <button
                type="button"
                onClick={() => setQuickPartyOpen(true)}
                aria-label="إضافة مورد جديد"
                title="إضافة مورد جديد"
                className="no-print flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-lg border-2 border-slate-400 bg-slate-50 text-slate-800 hover:bg-blue-50 hover:text-blue-700"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-800">التاريخ</label>
            <DateInput
              value={dateISO}
              onChange={setDateISO}
              className="w-full rounded-lg border-2 border-slate-400 bg-amber-50/60 px-3 py-2.5 text-sm font-medium text-slate-900 focus-within:border-slate-900 focus-within:bg-white"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-semibold text-slate-800">
            البيان / تفاصيل وتذكير (اختياري)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="اكتب أي بيان، تذكير، أو تفاصيل خاصة بالفاتورة..."
            className="w-full rounded-lg border-2 border-slate-400 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <label className="text-sm font-bold text-slate-900">
              توزيع المشتريات على العملاء
            </label>
            <span className="text-[11px] font-semibold text-slate-600">
              العدد × السعر + المشتري + التفاصيل
            </span>
          </div>

          {/* 100% Viewport-Fitting Responsive Table / Cards (NO horizontal scroll overflow) */}
          <div className="w-full overflow-hidden rounded-xl border-2 border-slate-500 bg-white shadow-sm">
            {/* Desktop Header (6 columns side-by-side) */}
            <div className="hidden md:grid md:grid-cols-12 md:gap-2 bg-slate-900 px-3 py-2.5 text-xs font-bold text-white">
              <div className="col-span-1 text-center">العدد</div>
              <div className="col-span-2 text-center">السعر</div>
              <div className="col-span-3 text-right">اسم المشتري (العميل)</div>
              <div className="col-span-2 text-center">الأساسي</div>
              <div className="no-print col-span-3 text-right">التفاصيل (البيان)</div>
              <div className="no-print col-span-1 text-center">حذف</div>
            </div>

            {/* Mobile Header (All core numeric/buyer columns clearly visible inside viewport) */}
            <div className="grid grid-cols-12 gap-1.5 bg-slate-900 px-2 py-2 text-[11px] font-bold text-white md:hidden">
              <div className="col-span-2 text-center">العدد</div>
              <div className="col-span-3 text-center">السعر</div>
              <div className="col-span-5 text-right">اسم المشتري</div>
              <div className="col-span-2 text-center">الأساسي</div>
            </div>

            <div className="divide-y-2 divide-slate-300">
              {parsedRows.map((r, idx) => (
                <div
                  key={r.id}
                  className="grid grid-cols-12 items-center gap-1.5 bg-white p-2 md:gap-2 md:px-3 md:py-2.5"
                >
                  {/* Qty */}
                  <div className="col-span-2 md:col-span-1">
                    <input
                      ref={(el) => {
                        qtyRefs.current[r.id] = el;
                      }}
                      type="text"
                      inputMode="decimal"
                      enterKeyHint="next"
                      dir="ltr"
                      lang="en"
                      aria-label="العدد"
                      value={rows[idx].qty}
                      placeholder="0"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        updateRow(r.id, { qty: sanitizeDecimalInput(e.target.value) })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          priceRefs.current[r.id]?.focus();
                          priceRefs.current[r.id]?.select();
                        }
                      }}
                      className="font-num w-full rounded-lg border-2 border-slate-400 bg-amber-50/50 px-1 py-2 text-center text-xs sm:text-sm font-bold text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Price */}
                  <div className="col-span-3 md:col-span-2">
                    <input
                      ref={(el) => {
                        priceRefs.current[r.id] = el;
                      }}
                      type="text"
                      inputMode="decimal"
                      enterKeyHint="next"
                      dir="ltr"
                      lang="en"
                      aria-label="السعر"
                      value={rows[idx].price}
                      placeholder="0"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        updateRow(r.id, { price: sanitizeDecimalInput(e.target.value) })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          buyerRefs.current[r.id]?.focus();
                        }
                      }}
                      className="font-num w-full rounded-lg border-2 border-slate-400 bg-amber-50/50 px-1 py-2 text-center text-xs sm:text-sm font-bold text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Buyer Name */}
                  <div className="col-span-5 md:col-span-3">
                    <PartyAutocomplete
                      value={rows[idx].buyerName}
                      onChange={(val) => updateRow(r.id, { buyerName: val })}
                      onSelectParty={(val) => {
                        updateRow(r.id, { buyerName: val });
                        if (val.trim()) {
                          setAddAnotherRowModalRowId(r.id);
                        }
                      }}
                      parties={state.parties}
                      balancesByName={balancesByName}
                      filterType=""
                      placeholder="اسم العميل"
                      enterKeyHint="next"
                      inputRef={{
                        get current() {
                          return buyerRefs.current[r.id] || null;
                        },
                        set current(el) {
                          buyerRefs.current[r.id] = el;
                        },
                      }}
                      inputClassName="!py-2 !px-2 !text-xs sm:!text-sm !border-2 !border-slate-400"
                      onEnterKey={() => {
                        if (rows[idx].buyerName.trim()) {
                          setAddAnotherRowModalRowId(r.id);
                        } else {
                          noteRefs.current[r.id]?.focus();
                        }
                      }}
                    />
                  </div>

                  {/* Base Total */}
                  <div className="col-span-2 md:col-span-2 text-center">
                    <div className="font-num rounded-lg border border-slate-300 bg-slate-100 px-1 py-2 text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                      {formatNum(r.base)}
                    </div>
                  </div>

                  {/* Direct Details Input Box (replaces + toggle completely) */}
                  <div className="no-print col-span-10 md:col-span-3">
                    <input
                      ref={(el) => {
                        noteRefs.current[r.id] = el;
                      }}
                      type="text"
                      aria-label="التفاصيل"
                      value={rows[idx].note}
                      onChange={(e) => updateRow(r.id, { note: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const nextRow = rows[idx + 1];
                          if (nextRow) {
                            qtyRefs.current[nextRow.id]?.focus();
                            qtyRefs.current[nextRow.id]?.select();
                          } else {
                            addRow(true);
                          }
                        }
                      }}
                      placeholder="التفاصيل / البيان للعميل (اختياري)..."
                      className="w-full rounded-lg border-2 border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Delete Button */}
                  <div className="no-print col-span-2 md:col-span-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => removeRow(r.id)}
                      aria-label="حذف السطر"
                      title="حذف السطر"
                      className="inline-flex h-9 w-full md:w-9 items-center justify-center gap-1 rounded-lg border-2 border-red-300 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" />
                      <span className="md:hidden">حذف</span>
                    </button>
                  </div>

                  {/* Live Buyer Balance & Credit Limit Alert */}
                  {(() => {
                    const bk = normalizeArabicSearch(r.buyerName);
                    const matchedBuyer = bk ? partyByNormName.get(bk) : undefined;
                    const alertInfo = bk ? creditLimitAlerts.get(bk) : undefined;
                    const buyerBal = bk ? balancesByName.get(bk) : undefined;
                    if (!matchedBuyer && buyerBal === undefined) return null;
                    return (
                      <div className="no-print col-span-12 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]">
                        <span className="font-bold text-slate-700">
                          الرصيد الحالي لـ ({matchedBuyer?.name || r.buyerName}):{' '}
                          <span
                            className={`font-num ${
                              (buyerBal || 0) > 0
                                ? 'text-red-700'
                                : (buyerBal || 0) < 0
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatBalanceLabel(buyerBal || 0)}
                          </span>
                          {matchedBuyer?.phone ? (
                            <span dir="ltr" className="font-num mr-2 text-slate-500">
                              ({matchedBuyer.phone})
                            </span>
                          ) : null}
                        </span>
                        {alertInfo ? (
                          <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-extrabold text-red-800">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              تنبيه سقف المديونية: السقف {formatNum(alertInfo.creditLimit)} وسيصبح عليه{' '}
                              {formatNum(alertInfo.projectedBal)}
                            </span>
                          </span>
                        ) : matchedBuyer?.creditLimit ? (
                          <span className="font-num font-semibold text-slate-600">
                            السقف: {formatNum(matchedBuyer.creditLimit)}
                          </span>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => addRow(true)}
            className="no-print mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-500 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-800 hover:bg-slate-100"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة مشتري آخر من نفس المورد</span>
          </button>
        </div>

        {/* Summary Box */}
        <div
          ref={summaryBoxRef}
          className="mt-5 overflow-hidden rounded-xl border-2 border-slate-400 divide-y divide-slate-300"
        >
          <div className="flex items-center justify-between bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-800">
            <span>إجمالي العدد / القطع الموزعة</span>
            <span className="font-num text-sm text-slate-900">{formatNum(totalQty)}</span>
          </div>
          <div className="flex items-center justify-between bg-white px-4 py-3 text-sm font-semibold">
            <span className="text-slate-700">إجمالي المشتريات من المورد</span>
            <span className="font-num text-slate-900">{formatNum(subTotal)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50/70 px-4 py-2.5 text-sm font-semibold text-red-800">
            <div className="flex flex-wrap items-center gap-2">
              <span>حراج</span>
              {harajManualStr !== null && (
                <button
                  type="button"
                  onClick={() => setHarajManualStr(null)}
                  className="no-print rounded border border-red-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100"
                >
                  تلقائي
                </button>
              )}
            </div>
            <input
              ref={harajInputRef}
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              dir="ltr"
              lang="en"
              aria-label="حراج"
              value={harajManualStr !== null ? harajManualStr : String(autoHaraj4)}
              placeholder="0"
              onChange={(e) => setHarajManualStr(sanitizeDecimalInput(e.target.value))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  taxInputRef.current?.focus();
                  taxInputRef.current?.select();
                }
              }}
              className="font-num w-28 rounded-md border-2 border-red-300 bg-white px-2.5 py-1.5 text-center text-sm font-semibold text-red-900 focus:border-red-600 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50/70 px-4 py-2.5 text-sm font-semibold text-red-800">
            <span>ضريبة</span>
            <input
              ref={taxInputRef}
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              dir="ltr"
              lang="en"
              aria-label="ضريبة"
              value={taxStr}
              placeholder="0"
              onChange={(e) => setTaxStr(sanitizeDecimalInput(e.target.value))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (showPriorDebtRow && priorDebtInputRef.current) {
                    priorDebtInputRef.current.focus();
                    priorDebtInputRef.current.select();
                  } else {
                    advancePaidInputRef.current?.focus();
                    advancePaidInputRef.current?.select();
                  }
                }
              }}
              className="font-num w-28 rounded-md border-2 border-red-300 bg-white px-2.5 py-1.5 text-center text-sm font-semibold text-red-900 focus:border-red-600 focus:outline-none"
            />
          </div>
          {showPriorDebtRow && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50/70 px-4 py-2.5 text-sm font-semibold text-red-800">
              <div className="flex flex-wrap items-center gap-2">
                <span>خصم دين سابق على المورد</span>
                {priorDebtManualStr !== null && (
                  <button
                    type="button"
                    onClick={() => setPriorDebtManualStr(null)}
                    className="no-print rounded border border-red-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100"
                  >
                    تلقائي
                  </button>
                )}
                {remainingDebtAfter > 0 && (
                  <span className="text-xs font-normal text-red-700">
                    (متبقي عليه {formatNum(remainingDebtAfter)})
                  </span>
                )}
              </div>
              <input
                ref={priorDebtInputRef}
                type="text"
                inputMode="decimal"
                enterKeyHint="next"
                dir="ltr"
                lang="en"
                aria-label="خصم دين سابق على المورد"
                value={priorDebtManualStr !== null ? priorDebtManualStr : String(autoPriorDebtApplied)}
                placeholder="0"
                onChange={(e) => setPriorDebtManualStr(sanitizeDecimalInput(e.target.value))}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    advancePaidInputRef.current?.focus();
                    advancePaidInputRef.current?.select();
                  }
                }}
                className="font-num w-28 rounded-md border-2 border-red-300 bg-white px-2.5 py-1.5 text-center text-sm font-semibold text-red-900 focus:border-red-600 focus:outline-none"
              />
            </div>
          )}
          <div className="flex items-center justify-between bg-emerald-50 px-4 py-3.5 text-base font-bold text-emerald-900">
            <span>الصافي المستحق للمورد</span>
            <span className="font-num text-lg">{formatNum(netSupp)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50/70 px-4 py-2.5 text-sm font-semibold text-blue-950">
            <div className="min-w-0">
              <div className="font-bold">المدفوع مقدماً</div>
              <div className="text-[11px] font-medium text-blue-800">
                يُخصم من: {selectedCashAccount?.name || 'الصندوق الرئيسي'} · بتاريخ{' '}
                <span className="font-num font-bold">{dateISO || todayISO()}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cashAccounts.length > 1 && (
                <select
                  aria-label="الصندوق المخصوم منه"
                  value={advanceCashAccountId}
                  onChange={(e) => setAdvanceCashAccountId(e.target.value)}
                  className="no-print rounded-md border border-blue-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  {cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                ref={advancePaidInputRef}
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                dir="ltr"
                lang="en"
                aria-label="المدفوع مقدماً"
                value={advancePaidStr}
                placeholder="0"
                onChange={(e) => setAdvancePaidStr(sanitizeDecimalInput(e.target.value))}
                onFocus={(e) => e.target.select()}
                className="font-num w-28 rounded-md border-2 border-blue-400 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-blue-950 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>
          {(advancePaid > 0 || otherCoveredOnSession > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-900">
              <div>
                <span>المتبقي للمورد</span>
                {otherCoveredOnSession > 0 && (
                  <span className="mr-2 text-[11px] font-medium text-slate-600">
                    (بعد سداد/خصم آخر {formatNum(otherCoveredOnSession)})
                  </span>
                )}
                {advanceExcessOnAccount > 0 && (
                  <span className="mr-2 text-[11px] font-semibold text-emerald-700">
                    (فائض {formatNum(advanceExcessOnAccount)} دفعة على حساب المورد)
                  </span>
                )}
              </div>
              <span className="font-num text-base text-red-700">{formatNum(projectedRemaining)}</span>
            </div>
          )}
        </div>

        {creditLimitAlerts.size > 0 && (
          <div className="no-print mt-4 rounded-xl border-2 border-red-400 bg-red-50 p-3 text-xs text-red-950">
            <div className="flex items-center gap-2 font-extrabold text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>تنبيه تجاوز سقف المديونية للعملاء التاليين:</span>
            </div>
            <ul className="mt-1.5 space-y-1 pr-5 font-semibold">
              {Array.from(creditLimitAlerts.values()).map((a) => (
                <li key={a.name}>
                  <strong>{a.name}</strong>: الرصيد بعد الفاتورة{' '}
                  <span className="font-num font-bold text-red-800">{formatNum(a.projectedBal)}</span>{' '}
                  (تجاوز السقف المحدد: <span className="font-num">{formatNum(a.creditLimit)}</span>)
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Sleek Sticky Total, Save & Print Bar */}
      <div
        className={
          isModal
            ? 'no-print sticky bottom-0 z-20 -mx-3 -mb-3 border-t-2 border-blue-200 bg-white px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(15,23,42,0.08)] sm:-mx-4 sm:-mb-4'
            : 'no-print fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 z-20 border-t-2 border-slate-300 bg-white px-2.5 py-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)] sm:px-3 lg:bottom-0 lg:right-64 lg:px-6'
        }
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            <div>
              <span className="text-slate-500 font-semibold">الإجمالي: </span>
              <span className="font-num font-extrabold text-slate-900">{formatNum(subTotal)}</span>
            </div>
            <div>
              <span className="text-slate-500 font-semibold">صافي المورد: </span>
              <span className="font-num font-extrabold text-emerald-700">{formatNum(netSupp)}</span>
            </div>
            {(advancePaid > 0 || otherCoveredOnSession > 0) && (
              <div>
                <span className="text-slate-500 font-semibold">المتبقي: </span>
                <span className="font-num font-extrabold text-red-700">
                  {formatNum(projectedRemaining)}
                </span>
              </div>
            )}
            <div className="hidden sm:block">
              <span className="text-slate-500 font-semibold">الكمية: </span>
              <span className="font-num font-bold text-slate-800">{formatNum(totalQty)}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const title = supplierName.trim()
                  ? `فاتورة المورد: ${supplierName.trim()} (${dateISO})`
                  : `فاتورة بيع وتوريد (${dateISO})`;
                if (onPrint) onPrint(title);
                else window.print();
              }}
              aria-label="طباعة"
              className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-900 px-3 py-2 text-xs font-extrabold text-white whitespace-nowrap shadow-xs hover:bg-slate-800"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span>طباعة</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white whitespace-nowrap shadow-xs transition-colors sm:text-sm ${
                editingSession
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              <Save className="h-4 w-4" />
              <span>{editingSession ? 'حفظ التعديلات' : 'حفظ وترحيل'}</span>
            </button>
          </div>
        </div>
      </div>

      {addAnotherRowModalRowId && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddAnotherRowModalRowId(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border-2 border-slate-300 bg-white p-5 shadow-2xl">
            <h3 className="text-base font-extrabold text-slate-900">إضافة مشتري آخر؟</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              هل تريد فتح سطر جديد لإضافة عميل (مشتري) آخر من نفس المورد، أم الانتقال إلى نهاية الفاتورة (الحراج والضريبة والمدفوع مقدماً)؟
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setAddAnotherRowModalRowId(null);
                  addRow(true);
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                <span>نعم، إضافة مشتري آخر</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddAnotherRowModalRowId(null);
                  setTimeout(() => {
                    summaryBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                    harajInputRef.current?.focus();
                    harajInputRef.current?.select();
                  }, 50);
                }}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border-2 border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-100"
              >
                لا، الانتقال إلى آخر الصفحة
              </button>
            </div>
          </div>
        </div>
      )}

      <PostSaveModal
        open={savedModalOpen}
        title={savedModalMeta.title}
        message={savedModalMeta.message}
        savedInvoices={lastSavedInvoices}
        onSendInvoice={
          onSendCustomer
            ? (inv) => onSendCustomer({ customerName: inv.customerName, invoice: inv })
            : undefined
        }
        onBackHome={() => {
          setSavedModalOpen(false);
          onBackHome();
        }}
        onAddAnother={() => {
          setSavedModalOpen(false);
          setTimeout(() => supplierRef.current?.focus(), 40);
        }}
      />

      <QuickPartyModal
        open={quickPartyOpen}
        state={state}
        defaultType="مورد"
        defaultName={supplierName}
        onClose={() => setQuickPartyOpen(false)}
        onUpdateState={onUpdateState}
        onCreated={(p) => {
          setSupplierName(p.name);
          focusFirstQty();
        }}
      />

      <NewPartyConfirmModal
        open={Boolean(pendingSave)}
        items={pendingSave?.newParties || []}
        existingParties={state.parties}
        onConfirm={(confirmed) => {
          if (pendingSave) {
            const { cleanSupplier, validItems } = pendingSave;
            setPendingSave(null);
            commitSave(cleanSupplier, validItems, confirmed);
          }
        }}
        onCancel={() => setPendingSave(null)}
      />
    </div>
  );
};
