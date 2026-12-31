import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  FilePlus2,
  Receipt,
  FileSpreadsheet,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Phone,
  MessageCircle,
  Clock,
  Users,
  Truck,
  TrendingUp,
  ShoppingCart,
  Wallet,
  BarChart3,
  Settings,
  Trash2,
  Search,
  Cloud,
} from 'lucide-react';
import type { AppState, PartyType, ScreenId } from '../types/accounting';
import {
  LOCAL_CURRENCY,
  computeProfitBreakdown,
  formatNum,
  getCashAccounts,
  getCashBalancesByCurrency,
  getOverdueCustomerSummary,
  getTrashCount,
  normalizeArabicSearch,
  round2,
  todayISO,
} from '../lib/accounting';
import { runComprehensiveAudit } from '../lib/audit';

export type HomeGroupModalId =
  | 'parties'
  | 'trades'
  | 'cashMovements'
  | 'reportsExpenses'
  | 'auditTrash'
  | 'settingsBackup';

interface HomeScreenProps {
  state: AppState;
  onNavigate: (screen: ScreenId) => void;
  onOpenParties: (filter: 'all' | 'overdue' | PartyType) => void;
  onOpenQuickInvoice?: () => void;
  onOpenQuickVoucher: (partyName?: string, kind?: 'قبض' | 'صرف') => void;
  onOpenQuickJournal?: () => void;
  onOpenQuickStatement: () => void;
  onOpenQuickCash?: () => void;
  onOpenSearch?: () => void;
  onOpenMovementsForDate: (dateISO: string) => void;
  onSendCustomer?: (target: { customerName: string }) => void;
  privacyActive?: boolean;
  activeGroupModal?: HomeGroupModalId | null;
  onChangeGroupModal?: (next: HomeGroupModalId | null) => void;
}

function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  state,
  onNavigate,
  onOpenParties,
  onOpenQuickInvoice,
  onOpenQuickVoucher,
  onOpenQuickJournal,
  onOpenQuickStatement,
  onOpenQuickCash,
  onOpenSearch,
  onOpenMovementsForDate,
  onSendCustomer,
  privacyActive = false,
  activeGroupModal: controlledGroupModal,
  onChangeGroupModal,
}) => {
  const today = todayISO();
  const [chartMonth, setChartMonth] = useState(() => today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<number>(() => Number(today.slice(8, 10)) || 1);

  const profit = useMemo(() => computeProfitBreakdown(state), [state]);
  const [deferredAudit, setDeferredAudit] = useState<ReturnType<typeof runComprehensiveAudit> | null>(
    null
  );
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDeferredAudit(runComprehensiveAudit(state));
    }, 60);
    return () => window.clearTimeout(t);
  }, [state]);
  const auditSummary = deferredAudit ?? { isZeroError: true, issues: [] as Array<unknown> };
  const overdueList = useMemo(() => getOverdueCustomerSummary(state, today), [state, today]);
  const overdueHighlights = useMemo(
    () => overdueList.filter((x) => x.overLimit || x.overdueDays >= 1 || x.netBalance > 0).slice(0, 4),
    [overdueList]
  );
  const overLimitCount = useMemo(
    () => overdueList.filter((x) => x.overLimit).length,
    [overdueList]
  );

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);
  const cashByCurrency = useMemo(() => getCashBalancesByCurrency(state, 'all'), [state]);
  const primaryCashSummary =
    cashByCurrency.find((c) => c.currency === LOCAL_CURRENCY) || cashByCurrency[0];
  const cashBalance = primaryCashSummary ? primaryCashSummary.balance : 0;
  const foreignCashSummaries = cashByCurrency.filter(
    (c) => c.currency !== LOCAL_CURRENCY && c.balance !== 0
  );

  const totalSales = useMemo(
    () => round2(state.invoices.reduce((s, inv) => s + (inv.total || 0), 0)),
    [state.invoices]
  );
  const totalPurchases = useMemo(
    () => round2(state.supplierSessions.reduce((s, sess) => s + (sess.netSupp || 0), 0)),
    [state.supplierSessions]
  );

  const customerCount = useMemo(
    () => state.parties.filter((p) => p.type === 'عميل').length,
    [state.parties]
  );
  const supplierCount = useMemo(
    () => state.parties.filter((p) => p.type === 'مورد').length,
    [state.parties]
  );
  const expenseAccountCount = useMemo(
    () => state.parties.filter((p) => p.type === 'حسابات أخرى').length,
    [state.parties]
  );
  const totalMovementsCount =
    state.invoices.length +
    state.supplierSessions.length +
    state.vouchers.length +
    (state.journalEntries?.length || 0);
  const trashCount = useMemo(() => getTrashCount(state), [state]);

  // Daily 1..N cash chart data for the selected month (incoming cash strictly from customers)
  const dailyChart = useMemo(() => {
    const [yStr, mStr] = chartMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || 1;
    const daysCount = new Date(year, month, 0).getDate();

    const partyTypeByName = new Map<string, PartyType>();
    for (const p of state.parties) {
      const k = normalizeArabicSearch(p.name);
      if (k) partyTypeByName.set(k, p.type);
    }
    const invoiceCustomerKeys = new Set(
      state.invoices.map((inv) => normalizeArabicSearch(inv.customerName)).filter(Boolean)
    );
    const isCustomerParty = (partyName: string): boolean => {
      const key = normalizeArabicSearch(partyName);
      if (!key) return false;
      const declaredType = partyTypeByName.get(key);
      if (declaredType) return declaredType === 'عميل';
      return invoiceCustomerKeys.has(key);
    };

    const days = Array.from({ length: daysCount }, (_, idx) => {
      const dayNum = idx + 1;
      const iso = `${chartMonth}-${String(dayNum).padStart(2, '0')}`;
      return { dayNum, iso, inAmt: 0, outAmt: 0 };
    });

    for (const v of state.vouchers) {
      if (!v.date || !v.date.startsWith(chartMonth)) continue;
      const dNum = parseInt(v.date.slice(8, 10), 10);
      if (dNum >= 1 && dNum <= daysCount) {
        if (v.kind === 'قبض') {
          if (isCustomerParty(v.partyName)) {
            days[dNum - 1].inAmt = round2(days[dNum - 1].inAmt + (v.amount || 0));
          }
        } else {
          days[dNum - 1].outAmt = round2(days[dNum - 1].outAmt + (v.amount || 0));
        }
      }
    }

    const maxIn = Math.max(1, ...days.map((d) => d.inAmt));
    const monthIn = round2(days.reduce((s, d) => s + d.inAmt, 0));
    const monthOut = round2(days.reduce((s, d) => s + d.outAmt, 0));

    return { days, maxIn, monthIn, monthOut, daysCount };
  }, [chartMonth, state.vouchers, state.parties, state.invoices]);

  const activeDayData =
    dailyChart.days[Math.min(selectedDay - 1, dailyChart.daysCount - 1)] || dailyChart.days[0];

  const [internalGroupModal, setInternalGroupModal] = useState<HomeGroupModalId | null>(null);
  const activeGroupModal =
    controlledGroupModal !== undefined ? controlledGroupModal : internalGroupModal;
  const setActiveGroupModal = (next: HomeGroupModalId | null) => {
    if (onChangeGroupModal) onChangeGroupModal(next);
    else setInternalGroupModal(next);
  };

  const quickActions = [
    {
      id: 'new-invoice',
      label: 'الفواتير',
      icon: FilePlus2,
      tone: 'border-blue-400 bg-blue-50/95 hover:border-blue-600 hover:bg-blue-100 text-blue-700',
      onClick: () => (onOpenQuickInvoice ? onOpenQuickInvoice() : onNavigate('buy')),
    },
    {
      id: 'voucher',
      label: 'السندات',
      icon: Receipt,
      tone: 'border-emerald-400 bg-emerald-50/95 hover:border-emerald-600 hover:bg-emerald-100 text-emerald-700',
      onClick: () => onOpenQuickVoucher(),
    },
    {
      id: 'journal',
      label: 'القيود',
      icon: ArrowLeftRight,
      tone: 'border-violet-400 bg-violet-50/95 hover:border-violet-600 hover:bg-violet-100 text-violet-700',
      onClick: () => (onOpenQuickJournal ? onOpenQuickJournal() : onNavigate('journal')),
    },
    {
      id: 'statement',
      label: 'كشف الحساب',
      icon: FileSpreadsheet,
      tone: 'border-cyan-400 bg-cyan-50/95 hover:border-cyan-600 hover:bg-cyan-100 text-cyan-700',
      onClick: onOpenQuickStatement,
    },
  ];

  return (
    <div className="space-y-4">
      {/* First Viewport Section: Compact Actions + Cashbox + Category Squares */}
      <div className="flex min-h-[calc(100dvh-148px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col gap-2.5 lg:min-h-0">
        {/* 1. Compact Quick Actions Row (4 small buttons) */}
        <section aria-label="إجراءات سريعة">
          <div className="grid grid-cols-4 gap-2">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={act.onClick}
                  className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-1.5 py-1.5 text-center shadow-xs transition-all active:scale-[0.97] ${act.tone}`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="text-[11px] font-extrabold text-slate-900 sm:text-xs whitespace-nowrap">
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Cashbox Banner Showing Live Balance (opens QuickCashModal) */}
        <section aria-label="رصيد الصندوق">
          <button
            type="button"
            onClick={() => (onOpenQuickCash ? onOpenQuickCash() : setActiveGroupModal('cashMovements'))}
            className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl border-2 border-blue-500 bg-gradient-to-l from-blue-50 to-white px-3.5 py-2.5 text-right shadow-xs transition-all hover:border-blue-700 hover:bg-blue-50 active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-xs">
                <Wallet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 sm:text-sm">
                  {cashAccounts.length > 1 ? 'الصناديق والبنوك' : 'الصندوق'}
                </div>
                <div className="text-[11px] font-semibold text-slate-500 truncate">
                  {cashAccounts.length > 1
                    ? `${cashAccounts.length} حسابات نقدية`
                    : cashAccounts[0]?.name || 'الصندوق الرئيسي'}
                  {foreignCashSummaries.length > 0 &&
                    ` · ${foreignCashSummaries
                      .map((f) => `${formatNum(f.balance)} ${f.currency}`)
                      .join(' | ')}`}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="text-left">
                <div
                  className={`font-num text-base font-black sm:text-lg ${
                    cashBalance >= 0 ? 'text-blue-800' : 'text-red-700'
                  }`}
                >
                  {formatNum(cashBalance)}
                </div>
                <div className="text-[10px] font-bold text-slate-500">{LOCAL_CURRENCY}</div>
              </div>
              <ChevronLeft className="h-4 w-4 text-blue-700" />
            </div>
          </button>
        </section>

        {/* 3. Main Category Squares Grid (fills rest of initial viewport) */}
        <section
          aria-label="الأقسام الرئيسية"
          className="grid flex-1 grid-cols-2 grid-rows-3 gap-2.5 lg:flex-none lg:grid-cols-3 lg:grid-rows-2"
        >
          {/* Square 1: العملاء والموردين */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('parties')}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white p-3 text-center shadow-sm transition-all hover:border-sky-600 hover:bg-sky-50/50 active:scale-[0.98] lg:min-h-[126px]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-100 text-sky-700">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">العملاء والموردين</div>
              <div className="font-num mt-0.5 text-[11px] font-bold text-slate-500">
                {customerCount} عميل · {supplierCount} مورد
              </div>
            </div>
          </button>

          {/* Square 2: المبيعات والمشتريات */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('trades')}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white p-3 text-center shadow-sm transition-all hover:border-emerald-600 hover:bg-emerald-50/50 active:scale-[0.98] lg:min-h-[126px]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <TrendingUp className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">المبيعات والمشتريات</div>
              <div className="font-num mt-0.5 text-[11px] font-bold text-slate-500">
                {state.invoices.length} بيع · {state.supplierSessions.length} توريد
              </div>
            </div>
          </button>

          {/* Square 3: الصندوق والحركات */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('cashMovements')}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white p-3 text-center shadow-sm transition-all hover:border-blue-600 hover:bg-blue-50/50 active:scale-[0.98] lg:min-h-[126px]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">الصندوق والحركات</div>
              <div className="font-num mt-0.5 text-[11px] font-bold text-slate-500">
                {totalMovementsCount} حركة مسجلة
              </div>
            </div>
          </button>

          {/* Square 4: التقارير والمصاريف */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('reportsExpenses')}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white p-3 text-center shadow-sm transition-all hover:border-rose-600 hover:bg-rose-50/40 active:scale-[0.98] lg:min-h-[126px]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">التقارير والمصاريف</div>
              <div
                className={`font-num mt-0.5 text-[11px] font-extrabold ${
                  privacyActive
                    ? 'text-amber-700'
                    : profit.netProfit >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                }`}
              >
                {privacyActive ? '•••••• (الخصوصية)' : `الصافي: ${formatNum(profit.netProfit)}`}
              </div>
            </div>
          </button>

          {/* Square 5: التدقيق والمحذوفات */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('auditTrash')}
            className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 p-3 text-center shadow-sm transition-all active:scale-[0.98] lg:min-h-[126px] ${
              auditSummary.isZeroError
                ? 'border-emerald-400 bg-emerald-50/60 hover:border-emerald-600'
                : 'border-amber-500 bg-amber-50/80 hover:border-amber-700'
            }`}
          >
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                auditSummary.isZeroError
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-200 text-amber-900'
              }`}
            >
              {auditSummary.isZeroError ? (
                <ShieldCheck className="h-6 w-6" />
              ) : (
                <ShieldAlert className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">التدقيق والمحذوفات</div>
              <div
                className={`mt-0.5 text-[11px] font-bold ${
                  auditSummary.isZeroError ? 'text-emerald-800' : 'text-amber-900'
                }`}
              >
                {auditSummary.isZeroError
                  ? 'متطابق 100%'
                  : `${auditSummary.issues.length} ملاحظة`}
                {trashCount > 0 ? ` · ${trashCount} محذوف` : ''}
              </div>
            </div>
          </button>

          {/* Square 6: الإعدادات والنسخ */}
          <button
            type="button"
            onClick={() => setActiveGroupModal('settingsBackup')}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white p-3 text-center shadow-sm transition-all hover:border-indigo-600 hover:bg-indigo-50/50 active:scale-[0.98] lg:min-h-[126px]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              <Settings className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900">الإعدادات والنسخ</div>
              <div className="font-num mt-0.5 text-[11px] font-bold text-slate-500">
                النسخ والخطوط والأمان
              </div>
            </div>
          </button>
        </section>
      </div>

      {/* Category Group Drill-Down Sub-Squares Modal */}
      {activeGroupModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setActiveGroupModal(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="text-sm font-extrabold text-slate-900">
                {activeGroupModal === 'parties' && 'العملاء والموردين'}
                {activeGroupModal === 'trades' && 'المبيعات والمشتريات'}
                {activeGroupModal === 'cashMovements' && 'الصندوق والحركات'}
                {activeGroupModal === 'reportsExpenses' && 'التقارير والمصاريف'}
                {activeGroupModal === 'auditTrash' && 'التدقيق والمحذوفات'}
                {activeGroupModal === 'settingsBackup' && 'الإعدادات والنسخ'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveGroupModal(null)}
                className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
              >
                رجوع
              </button>
            </div>

            {activeGroupModal === 'parties' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenParties('عميل')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-sky-300 bg-sky-50/70 p-4 text-center transition-all hover:border-sky-600 hover:bg-sky-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-600 text-white">
                      <Users className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      العملاء ({customerCount})
                    </span>
                    <span className="font-num text-sm font-black text-red-700">
                      {formatNum(profit.totalCustomerDue)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenParties('مورد')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-4 text-center transition-all hover:border-amber-600 hover:bg-amber-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-600 text-white">
                      <Truck className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      الموردين ({supplierCount})
                    </span>
                    <span className="font-num text-sm font-black text-amber-800">
                      {formatNum(profit.totalSupplierDue)}
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenParties('all')}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    جميع الحسابات ({state.parties.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenParties('overdue')}
                    className="min-h-[40px] rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    المتأخرين ({overdueList.length})
                  </button>
                </div>
              </div>
            )}

            {activeGroupModal === 'trades' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('salesHub')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 text-center transition-all hover:border-emerald-600 hover:bg-emerald-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                      <TrendingUp className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      المبيعات ({state.invoices.length})
                    </span>
                    <span className="font-num text-sm font-black text-emerald-800">
                      {formatNum(totalSales)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('purchasesHub')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-cyan-300 bg-cyan-50/70 p-4 text-center transition-all hover:border-cyan-600 hover:bg-cyan-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-600 text-white">
                      <ShoppingCart className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      المشتريات ({state.supplierSessions.length})
                    </span>
                    <span className="font-num text-sm font-black text-cyan-800">
                      {formatNum(totalPurchases)}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => (onOpenQuickInvoice ? onOpenQuickInvoice() : onNavigate('buy'))}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <FilePlus2 className="h-4 w-4" />
                  <span>+ إدخال فاتورة بيع جديدة (مورد وتوزيع)</span>
                </button>
              </div>
            )}

            {activeGroupModal === 'cashMovements' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('cash')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-blue-300 bg-blue-50/70 p-4 text-center transition-all hover:border-blue-600 hover:bg-blue-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-700 text-white">
                      <Wallet className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      {cashAccounts.length > 1 ? 'الصناديق والبنوك' : 'الصندوق'}
                    </span>
                    <span
                      className={`font-num text-sm font-black ${
                        cashBalance >= 0 ? 'text-blue-800' : 'text-red-700'
                      }`}
                    >
                      {formatNum(cashBalance)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('movements')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-violet-300 bg-violet-50/70 p-4 text-center transition-all hover:border-violet-600 hover:bg-violet-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-700 text-white">
                      <ClipboardList className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">مراجعة الحركات</span>
                    <span className="font-num text-sm font-black text-violet-800">
                      {totalMovementsCount} حركة
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('vouch')}
                    className="min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    سجل السندات ({state.vouchers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('journal')}
                    className="min-h-[40px] rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-900 hover:bg-violet-100"
                  >
                    سجل القيود ({state.journalEntries?.length || 0})
                  </button>
                </div>
              </div>
            )}

            {activeGroupModal === 'reportsExpenses' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 text-center transition-all hover:border-emerald-600 hover:bg-emerald-100 active:scale-[0.98]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-700 text-white">
                    <BarChart3 className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-extrabold text-slate-900">التقارير والأرباح</span>
                  <span
                    className={`font-num text-sm font-black ${
                      privacyActive
                        ? 'text-amber-700'
                        : profit.netProfit >= 0
                          ? 'text-emerald-800'
                          : 'text-red-700'
                    }`}
                  >
                    {privacyActive ? '••••••' : formatNum(profit.netProfit)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenParties('حسابات أخرى')}
                  className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-rose-300 bg-rose-50/70 p-4 text-center transition-all hover:border-rose-600 hover:bg-rose-100 active:scale-[0.98]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-700 text-white">
                    <Receipt className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-extrabold text-slate-900">
                    المصاريف ({expenseAccountCount})
                  </span>
                  <span className="font-num text-sm font-black text-rose-800">
                    {formatNum(profit.otherExpenses)}
                  </span>
                </button>
              </div>
            )}

            {activeGroupModal === 'auditTrash' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('audit')}
                  className={`flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 p-4 text-center transition-all active:scale-[0.98] ${
                    auditSummary.isZeroError
                      ? 'border-emerald-300 bg-emerald-50/70 hover:border-emerald-600 hover:bg-emerald-100'
                      : 'border-amber-400 bg-amber-50/80 hover:border-amber-600 hover:bg-amber-100'
                  }`}
                >
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white ${
                      auditSummary.isZeroError ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}
                  >
                    {auditSummary.isZeroError ? (
                      <ShieldCheck className="h-6 w-6" />
                    ) : (
                      <ShieldAlert className="h-6 w-6" />
                    )}
                  </div>
                  <span className="text-sm font-extrabold text-slate-900">تدقيق الحسابات</span>
                  <span
                    className={`text-xs font-black ${
                      auditSummary.isZeroError ? 'text-emerald-800' : 'text-amber-900'
                    }`}
                  >
                    {auditSummary.isZeroError
                      ? 'متطابق 100%'
                      : `${auditSummary.issues.length} ملاحظة`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('trash')}
                  className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-slate-300 bg-slate-50/80 p-4 text-center transition-all hover:border-red-500 hover:bg-red-50/60 active:scale-[0.98]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-700 text-white">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-extrabold text-slate-900">سلة المحذوفات</span>
                  <span className="font-num text-sm font-black text-slate-700">
                    {trashCount} عنصر
                  </span>
                </button>
              </div>
            )}

            {activeGroupModal === 'settingsBackup' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-indigo-300 bg-indigo-50/70 p-4 text-center transition-all hover:border-indigo-600 hover:bg-indigo-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-700 text-white">
                      <Settings className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      إعدادات التطبيق
                    </span>
                    <span className="text-[11px] font-bold text-indigo-800">
                      النسب والخطوط والقفل
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-sky-300 bg-sky-50/70 p-4 text-center transition-all hover:border-sky-600 hover:bg-sky-100 active:scale-[0.98]"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-700 text-white">
                      <Cloud className="h-6 w-6" />
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">
                      النسخ والسحابة
                    </span>
                    <span className="text-[11px] font-bold text-sky-800">
                      حفظ محلي و Google
                    </span>
                  </button>
                </div>
                {onOpenSearch && (
                  <button
                    type="button"
                    onClick={onOpenSearch}
                    className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    <Search className="h-4 w-4 text-blue-700" />
                    <span>بحث شامل في جميع البيانات</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daily Cash Bar Chart + Summary */}
      <section aria-label="الإجمالي اليومي للدفعات النقدية الواردة من العملاء">
        <div className="rounded-2xl border-2 border-slate-300 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <div>
              <h2 className="text-xs font-bold text-slate-900 sm:text-sm">
                الإجمالي اليومي للدفعات النقدية الواردة من العملاء
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span>
                  وارد العملاء بالشهر:{' '}
                  <strong className="font-num text-emerald-700">{formatNum(dailyChart.monthIn)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  صادر الشهر:{' '}
                  <strong className="font-num text-rose-700">{formatNum(dailyChart.monthOut)}</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1">
              <button
                type="button"
                onClick={() => setChartMonth((m) => shiftYearMonth(m, -1))}
                aria-label="الشهر السابق"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="font-num px-1.5 text-xs font-bold text-slate-800">{chartMonth}</span>
              <button
                type="button"
                onClick={() => setChartMonth((m) => shiftYearMonth(m, 1))}
                aria-label="الشهر التالي"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 1..31 Day Vertical Bars */}
          <div className="mt-3 overflow-x-auto pb-1">
            <div className="flex h-28 min-w-[480px] items-end gap-1 border-b border-slate-200 px-1 pb-1">
              {dailyChart.days.map((d) => {
                const heightPct = d.inAmt > 0 ? Math.max(10, Math.round((d.inAmt / dailyChart.maxIn) * 100)) : 4;
                const isSelected = d.dayNum === activeDayData.dayNum;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => setSelectedDay(d.dayNum)}
                    title={`${d.iso}: وارد ${formatNum(d.inAmt)}`}
                    className="group flex h-full flex-1 flex-col items-center justify-end gap-1 focus:outline-none"
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[14px] rounded-t-sm transition-colors ${
                        d.inAmt > 0
                          ? isSelected
                            ? 'bg-blue-700'
                            : 'bg-blue-500/80 group-hover:bg-blue-600'
                          : isSelected
                            ? 'bg-slate-400'
                            : 'bg-slate-200'
                      }`}
                    />
                    <span
                      className={`font-num text-[9px] leading-none ${
                        isSelected ? 'font-bold text-blue-800' : 'text-slate-500'
                      }`}
                    >
                      {d.dayNum}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Breakdown + Quick Drill */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-num font-bold text-slate-800">{activeDayData.iso}</span>
              <span className="text-slate-600">
                الوارد:{' '}
                <strong className="font-num text-emerald-700">{formatNum(activeDayData.inAmt)}</strong>
              </span>
              <span className="text-slate-600">
                الصادر:{' '}
                <strong className="font-num text-rose-700">{formatNum(activeDayData.outAmt)}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenMovementsForDate(activeDayData.iso)}
              className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              عرض حركات اليوم
            </button>
          </div>
        </div>
      </section>

      {/* Overdue & Credit Limit Follow-up */}
      {overdueHighlights.length > 0 && (
        <section aria-label="متابعة المتأخرين وسقف المديونية">
          <div className="rounded-2xl border-2 border-amber-400 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-300 bg-amber-50 text-amber-800">
                  <Clock className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-xs font-extrabold text-slate-900 sm:text-sm">
                    متابعة المتأخرين وأعلى المديونيات
                  </h2>
                  <p className="text-[11px] font-semibold text-slate-600">
                    {overLimitCount > 0
                      ? `${overLimitCount} عميل متجاوز لسقف المديونية · `
                      : ''}
                    {overdueList.length} عميل عليه رصيد متبقٍ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenParties('overdue')}
                className="rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                عرض الكل ({overdueList.length})
              </button>
            </div>

            <div className="mt-2.5 divide-y divide-slate-200">
              {overdueHighlights.map((item) => {
                const cleanPhone = item.phone.replace(/[^0-9]/g, '');
                return (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-slate-900">
                          {item.name}
                        </span>
                        {item.overLimit && (
                          <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-extrabold text-red-800">
                            <AlertTriangle className="h-3 w-3" />
                            <span>تجاوز السقف</span>
                          </span>
                        )}
                        {item.overdueDays > 0 && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            منذ {item.overdueDays} يوم
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs font-bold">
                        <span className="font-num text-red-700">
                          عليه: {formatNum(item.netBalance)}
                        </span>
                        {item.creditLimit > 0 && (
                          <span className="font-num text-[11px] font-semibold text-slate-500">
                            (السقف: {formatNum(item.creditLimit)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {cleanPhone && (
                        <a
                          href={`tel:${cleanPhone}`}
                          aria-label={`اتصال بـ ${item.name}`}
                          title="اتصال"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-200"
                        >
                          <Phone className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {onSendCustomer && (
                        <button
                          type="button"
                          onClick={() => onSendCustomer({ customerName: item.name })}
                          aria-label={`واتساب تذكير ${item.name}`}
                          title="تذكير واتساب"
                          className="flex h-8 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>واتساب</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenQuickVoucher(item.name, 'قبض')}
                        className="flex h-8 items-center gap-1 rounded-lg bg-blue-700 px-2.5 text-[11px] font-bold text-white hover:bg-blue-800"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        <span>سند قبض</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
