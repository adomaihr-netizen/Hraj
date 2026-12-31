import React, { useMemo, useState } from 'react';
import { CheckCircle2, Send, ShoppingCart, TrendingUp, X } from 'lucide-react';
import type { AppState, CustomerInvoice, ScreenId, SupplierSession } from '../types/accounting';
import {
  formatNum,
  getInvoiceRemaining,
  getPeriodRangeISO,
  getSessionRemaining,
  isDateInRange,
  looseArabicIncludes,
  round2,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { PeriodFilterBar } from './PeriodFilterBar';
import { BottomBalanceBar } from './BottomBalanceBar';
import { ScreenToolbar } from './ScreenToolbar';

interface SalesPurchasesHubScreenProps {
  mode: 'sales' | 'purchases';
  state: AppState;
  onOpenInvoice: (inv: CustomerInvoice) => void;
  onOpenSession: (sess: SupplierSession) => void;
  onNavigate: (screen: ScreenId) => void;
  onPrint?: (title?: string) => void;
  onSendCustomer?: (target: { customerName: string; invoice?: CustomerInvoice | null }) => void;
}

export const SalesPurchasesHubScreen: React.FC<SalesPurchasesHubScreenProps> = ({
  mode,
  state,
  onOpenInvoice,
  onOpenSession,
  onNavigate,
  onPrint,
  onSendCustomer,
}) => {
  const defaultRange = getPeriodRangeISO('all', todayISO());
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('all');
  const [fromISO, setFromISO] = useState(defaultRange.fromISO);
  const [toISO, setToISO] = useState(defaultRange.toISO);
  const [sortBy, setSortBy] = useState<'date' | 'amount' | 'name'>('date');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [includeOpening, setIncludeOpening] = useState(true);
  const [salesSubFilter, setSalesSubFilter] = useState<'all' | 'distributed' | 'direct' | 'unpaid'>('all');
  const [purchaseSubFilter, setPurchaseSubFilter] = useState<'all' | 'unpaid' | 'withPrior'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // ==================== SALES HUB DATA ====================
  const salesStats = useMemo(() => {
    const inPeriod = state.invoices.filter((inv) => isDateInRange(inv.date, fromISO, toISO));
    let distributedTotal = 0;
    let distributedCount = 0;
    let directTotal = 0;
    let directCount = 0;
    let unpaidTotal = 0;
    let unpaidCount = 0;
    let settledTotal = 0;
    let grossSales = 0;
    let comm3Total = 0;

    for (const inv of inPeriod) {
      grossSales = round2(grossSales + (inv.total || 0));
      settledTotal = round2(settledTotal + (inv.paid || 0) + (inv.discount || 0));
      const rem = getInvoiceRemaining(inv);
      if (rem > 0) {
        unpaidTotal = round2(unpaidTotal + rem);
        unpaidCount++;
      }
      const hasLinkedSession = inv.lines.some((l) => Boolean(l.sourceSessionId));
      if (hasLinkedSession) {
        distributedTotal = round2(distributedTotal + (inv.total || 0));
        distributedCount++;
      } else {
        directTotal = round2(directTotal + (inv.total || 0));
        directCount++;
      }
      for (const l of inv.lines) {
        comm3Total = round2(comm3Total + (l.haraj3 || 0));
      }
    }

    const openingCustomerDue = includeOpening
      ? round2(
          state.parties
            .filter((p) => p.type === 'عميل' && (p.openingBalance || 0) > 0)
            .reduce((s, p) => s + (p.openingBalance || 0), 0)
        )
      : 0;

    const dir = sortOrder === 'asc' ? 1 : -1;
    const filteredInvoices = inPeriod
      .filter((inv) => {
        if (salesSubFilter === 'distributed' && !inv.lines.some((l) => Boolean(l.sourceSessionId))) {
          return false;
        }
        if (salesSubFilter === 'direct' && inv.lines.some((l) => Boolean(l.sourceSessionId))) {
          return false;
        }
        if (salesSubFilter === 'unpaid' && getInvoiceRemaining(inv) <= 0) {
          return false;
        }
        if (searchQuery.trim() && !looseArabicIncludes(inv.customerName, searchQuery)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount') return ((a.total || 0) - (b.total || 0)) * dir;
        if (sortBy === 'name') return a.customerName.localeCompare(b.customerName, 'ar') * dir;
        return a.date.localeCompare(b.date) * dir;
      });

    return {
      distributedTotal,
      distributedCount,
      directTotal,
      directCount,
      unpaidTotal,
      unpaidCount,
      settledTotal,
      grossSales,
      comm3Total,
      openingCustomerDue,
      filteredInvoices,
    };
  }, [
    state.invoices,
    state.parties,
    fromISO,
    toISO,
    includeOpening,
    salesSubFilter,
    searchQuery,
    sortBy,
    sortOrder,
  ]);

  // ==================== PURCHASES HUB DATA ====================
  const purchaseStats = useMemo(() => {
    const inPeriod = state.supplierSessions.filter((s) => isDateInRange(s.date, fromISO, toISO));
    let subTotalAll = 0;
    let haraj4All = 0;
    let taxAll = 0;
    let priorAppliedAll = 0;
    let netSuppAll = 0;
    let settledAll = 0;
    let unpaidAll = 0;
    let unpaidCount = 0;
    let withPriorCount = 0;

    for (const s of inPeriod) {
      subTotalAll = round2(subTotalAll + (s.subTotal || 0));
      haraj4All = round2(haraj4All + (s.haraj4 || 0));
      taxAll = round2(taxAll + (s.tax || 0));
      priorAppliedAll = round2(priorAppliedAll + (s.priorDebtApplied || 0));
      netSuppAll = round2(netSuppAll + (s.netSupp || 0));
      settledAll = round2(settledAll + (s.paid || 0) + (s.discount || 0));
      const rem = getSessionRemaining(s);
      if (rem > 0) {
        unpaidAll = round2(unpaidAll + rem);
        unpaidCount++;
      }
      if ((s.priorDebtApplied || 0) > 0) {
        withPriorCount++;
      }
    }

    const dir = sortOrder === 'asc' ? 1 : -1;
    const filteredSessions = inPeriod
      .filter((s) => {
        if (purchaseSubFilter === 'unpaid' && getSessionRemaining(s) <= 0) return false;
        if (purchaseSubFilter === 'withPrior' && (s.priorDebtApplied || 0) <= 0) return false;
        if (searchQuery.trim() && !looseArabicIncludes(s.supplierName, searchQuery)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount') return ((a.netSupp || 0) - (b.netSupp || 0)) * dir;
        if (sortBy === 'name') return a.supplierName.localeCompare(b.supplierName, 'ar') * dir;
        return a.date.localeCompare(b.date) * dir;
      });

    return {
      totalCount: inPeriod.length,
      subTotalAll,
      haraj4All,
      taxAll,
      priorAppliedAll,
      netSuppAll,
      settledAll,
      unpaidAll,
      unpaidCount,
      withPriorCount,
      filteredSessions,
    };
  }, [state.supplierSessions, fromISO, toISO, purchaseSubFilter, searchQuery, sortBy, sortOrder]);

  const handleShare = async () => {
    const lines =
      mode === 'sales'
        ? [
            `سجل المبيعات (${salesStats.filteredInvoices.length} فاتورة)`,
            `إجمالي المبيعات: ${formatNum(salesStats.grossSales)} | المتبقي: ${formatNum(salesStats.unpaidTotal)}`,
            ...salesStats.filteredInvoices.slice(0, 30).map(
              (inv) =>
                `${inv.date} | ${inv.customerName}: ${formatNum(inv.total)} (متبقي: ${formatNum(getInvoiceRemaining(inv))})`
            ),
          ]
        : [
            `سجل المشتريات والتوريد (${purchaseStats.filteredSessions.length} جلسة)`,
            `صافي المستحق: ${formatNum(purchaseStats.netSuppAll)} | المتبقي: ${formatNum(purchaseStats.unpaidAll)}`,
            ...purchaseStats.filteredSessions.slice(0, 30).map(
              (s) =>
                `${s.date} | ${s.supplierName}: ${formatNum(s.netSupp)} (متبقي: ${formatNum(getSessionRemaining(s))})`
            ),
          ];
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({
          title: mode === 'sales' ? 'سجل المبيعات' : 'سجل المشتريات',
          text,
        });
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ السجل للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  if (mode === 'sales') {
    const cards: Array<{
      id: 'all' | 'distributed' | 'direct' | 'unpaid';
      title: string;
      value: number;
      sub: string;
      tone: string;
    }> = [
      {
        id: 'all',
        title: 'إجمالي المبيعات (صافي)',
        value: salesStats.grossSales,
        sub: `الحراج: ${formatNum(salesStats.comm3Total)}`,
        tone: 'text-blue-800',
      },
      {
        id: 'distributed',
        title: 'مبيعات توزيع الموردين',
        value: salesStats.distributedTotal,
        sub: `${salesStats.distributedCount} فاتورة`,
        tone: 'text-teal-700',
      },
      {
        id: 'direct',
        title: 'فواتير البيع',
        value: salesStats.directTotal,
        sub: `${salesStats.directCount} فاتورة`,
        tone: 'text-emerald-700',
      },
      {
        id: 'unpaid',
        title: 'المتبقي غير المسدد',
        value: salesStats.unpaidTotal,
        sub: `${salesStats.unpaidCount} فاتورة مفتوحة`,
        tone: 'text-red-700',
      },
    ];

    const totalDebitWithOpening = round2(salesStats.grossSales + salesStats.openingCustomerDue);

    return (
      <div className="space-y-3 pb-4">
        <ScreenToolbar
          title="سجل وتفاصيل المبيعات"
          subtitle={`${salesStats.filteredInvoices.length} فاتورة`}
          icon={<TrendingUp className="h-5 w-5" />}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((v) => !v)}
          onShare={() => void handleShare()}
          onPrint={() =>
            onPrint ? onPrint('سجل وتفاصيل المبيعات') : window.print()
          }
        />

        {searchOpen && (
          <div className="no-print">
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم العميل..."
              className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        )}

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

        <PeriodFilterBar
          preset={preset}
          onPresetChange={(p, range) => {
            setPreset(p);
            setFromISO(range.fromISO);
            setToISO(range.toISO);
          }}
          fromISO={fromISO}
          toISO={toISO}
          onFromChange={(val) => {
            setPreset('custom');
            setFromISO(val);
          }}
          onToChange={(val) => {
            setPreset('custom');
            setToISO(val);
          }}
          kindOptions={[
            { value: 'all', label: 'جميع فواتير المبيعات' },
            { value: 'distributed', label: 'مبيعات توزيع الموردين فقط' },
            { value: 'direct', label: 'فواتير البيع فقط' },
            { value: 'unpaid', label: 'الفواتير المتبقية غير المسددة' },
          ]}
          kindValue={salesSubFilter}
          onKindChange={(val) =>
            setSalesSubFilter(val as 'all' | 'distributed' | 'direct' | 'unpaid')
          }
          sortByOptions={[
            { value: 'date', label: 'ترتيب بالتاريخ' },
            { value: 'amount', label: 'ترتيب بالمبلغ' },
            { value: 'name', label: 'ترتيب بالاسم' },
          ]}
          sortByValue={sortBy}
          onSortByChange={(val) => setSortBy(val as 'date' | 'amount' | 'name')}
          sortOrder={sortOrder}
          onSortChange={setSortOrder}
          includeOpening={includeOpening}
          onIncludeOpeningChange={setIncludeOpening}
        />

        {/* Summary Cards */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => {
            const active = salesSubFilter === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSalesSubFilter(c.id)}
                className={`flex items-center justify-between rounded-2xl border p-3.5 text-right shadow-xs transition-all sm:block ${
                  active
                    ? 'border-blue-700 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                }`}
              >
                <div>
                  <div className="text-xs font-bold text-slate-800 sm:text-sm">{c.title}</div>
                  <div className="mt-0.5 text-[11px] font-medium text-slate-500">{c.sub}</div>
                </div>
                <div className={`font-num text-base font-extrabold sm:mt-1.5 sm:text-lg ${c.tone}`}>
                  {formatNum(c.value)}
                </div>
              </button>
            );
          })}
        </div>

        {/* Unified Blue-Header Statement Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-blue-600 text-white">
                  <th className="px-3 py-2.5 text-right font-bold">النوع</th>
                  <th className="px-3 py-2.5 text-center font-bold">المبلغ</th>
                  <th className="px-3 py-2.5 text-right font-bold">التفاصيل</th>
                  <th className="px-3 py-2.5 text-left font-bold">المتبقي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {includeOpening && salesStats.openingCustomerDue > 0 && (
                  <tr className="bg-amber-50/60 font-semibold text-amber-900">
                    <td className="px-3 py-2.5 text-right font-bold">رصيد سابق</td>
                    <td className="font-num px-3 py-2.5 text-center font-bold">
                      {formatNum(salesStats.openingCustomerDue)}
                    </td>
                    <td className="px-3 py-2.5 text-right">مجموع الأرصدة الافتتاحية للعملاء</td>
                    <td className="font-num px-3 py-2.5 text-left font-extrabold">
                      {formatNum(salesStats.openingCustomerDue)}
                    </td>
                  </tr>
                )}
                {salesStats.filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">
                      لا توجد فواتير مبيعات مطابقة للفترة أو التصنيف المحدد.
                    </td>
                  </tr>
                ) : (
                  salesStats.filteredInvoices.map((inv) => {
                    const rem = getInvoiceRemaining(inv);
                    const isDistributed = inv.lines.some((l) => Boolean(l.sourceSessionId));
                    return (
                      <tr
                        key={inv.id}
                        onClick={() => onOpenInvoice(inv)}
                        className="cursor-pointer transition-colors hover:bg-blue-50/40"
                      >
                        <td className="px-3 py-3 text-right align-top whitespace-nowrap">
                          <span className="font-bold text-blue-800">
                            {isDistributed ? 'توزيع مورد' : 'فاتورة بيع'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center align-top whitespace-nowrap">
                          <div className="font-num font-bold text-slate-900">
                            {formatNum(inv.total)}
                          </div>
                          <div className="font-num mt-0.5 text-[11px] text-blue-600">
                            {inv.date}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right align-top">
                          <div className="font-bold text-slate-900">
                            {inv.customerName}
                            {inv.splitFrom ? ` (ق/${inv.splitFrom})` : ''}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                            {inv.lines
                              .map(
                                (l) =>
                                  `${l.note ? `${l.note} — ` : ''}${l.supplierName || 'مبيعات'} (${l.qty}×${l.price})`
                              )
                              .join(' · ')}
                            {inv.note ? ` · ${inv.note}` : ''}
                          </div>
                        </td>
                        <td
                          className={`font-num px-3 py-3 text-left align-top font-extrabold whitespace-nowrap ${
                            rem > 0 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          <div>{formatNum(rem)}</div>
                          {onSendCustomer && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSendCustomer({ customerName: inv.customerName, invoice: inv });
                              }}
                              aria-label={`إرسال فاتورة ${inv.customerName}`}
                              className="no-print mt-1 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              <Send className="h-3 w-3" />
                              <span>إرسال</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <BottomBalanceBar
          creditTotal={salesStats.settledTotal}
          creditLabel="المسدد والخصم"
          debitTotal={totalDebitWithOpening}
          debitLabel="إجمالي المبيعات"
          balanceLabel="المتبقي"
          fabLabel="فاتورة جديدة"
          onFabClick={() => onNavigate('buy')}
          onPrint={() => (onPrint ? onPrint('سجل وتفاصيل المبيعات') : window.print())}
        />
      </div>
    );
  }

  // ==================== PURCHASES HUB ====================
  const purchaseCards: Array<{
    id: 'all' | 'unpaid' | 'withPrior';
    title: string;
    value: number;
    sub: string;
    tone: string;
  }> = [
    {
      id: 'all',
      title: 'إجمالي المشتريات الأساسي',
      value: purchaseStats.subTotalAll,
      sub: `${purchaseStats.totalCount} جلسة توريد`,
      tone: 'text-blue-800',
    },
    {
      id: 'unpaid',
      title: 'صافي المستحق للموردين',
      value: purchaseStats.netSuppAll,
      sub: `المتبقي غير المسدد: ${formatNum(purchaseStats.unpaidAll)}`,
      tone: 'text-amber-700',
    },
    {
      id: 'withPrior',
      title: 'الحراج والضريبة',
      value: round2(purchaseStats.haraj4All + purchaseStats.taxAll),
      sub: `مبالغ سابقة مخصومة: ${formatNum(purchaseStats.priorAppliedAll)}`,
      tone: 'text-emerald-700',
    },
  ];

  return (
    <div className="space-y-3 pb-4">
      <ScreenToolbar
        title="سجل وتفاصيل المشتريات والتوريد"
        subtitle={`${purchaseStats.filteredSessions.length} فاتورة توريد`}
        icon={<ShoppingCart className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint ? onPrint('سجل المشتريات والتوريد') : window.print()
        }
      />

      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم المورد..."
            className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
      )}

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

      <PeriodFilterBar
        preset={preset}
        onPresetChange={(p, range) => {
          setPreset(p);
          setFromISO(range.fromISO);
          setToISO(range.toISO);
        }}
        fromISO={fromISO}
        toISO={toISO}
        onFromChange={(val) => {
          setPreset('custom');
          setFromISO(val);
        }}
        onToChange={(val) => {
          setPreset('custom');
          setToISO(val);
        }}
        kindOptions={[
          { value: 'all', label: 'جميع فواتير التوريد' },
          { value: 'unpaid', label: 'المستحقات المتبقية للموردين' },
          { value: 'withPrior', label: 'الفواتير المخصوم منها رصيد سابق' },
        ]}
        kindValue={purchaseSubFilter}
        onKindChange={(val) => setPurchaseSubFilter(val as 'all' | 'unpaid' | 'withPrior')}
        sortByOptions={[
          { value: 'date', label: 'ترتيب بالتاريخ' },
          { value: 'amount', label: 'ترتيب بالصافي' },
          { value: 'name', label: 'ترتيب بالاسم' },
        ]}
        sortByValue={sortBy}
        onSortByChange={(val) => setSortBy(val as 'date' | 'amount' | 'name')}
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
      />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {purchaseCards.map((c) => {
          const active = purchaseSubFilter === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setPurchaseSubFilter(c.id)}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-right shadow-xs transition-all sm:block ${
                active
                  ? 'border-blue-700 bg-blue-50/70'
                  : 'border-slate-200 bg-white hover:border-blue-300'
              }`}
            >
              <div>
                <div className="text-xs font-bold text-slate-800 sm:text-sm">{c.title}</div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-500">{c.sub}</div>
              </div>
              <div className={`font-num text-base font-extrabold sm:mt-1.5 sm:text-lg ${c.tone}`}>
                {formatNum(c.value)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Unified Blue-Header Purchases Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-3 py-2.5 text-right font-bold">المورد</th>
                <th className="px-3 py-2.5 text-center font-bold">الصافي</th>
                <th className="px-3 py-2.5 text-right font-bold">التفاصيل</th>
                <th className="px-3 py-2.5 text-left font-bold">المتبقي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {purchaseStats.filteredSessions.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">
                    لا توجد فواتير توريد في هذه الفترة.
                  </td>
                </tr>
              ) : (
                purchaseStats.filteredSessions.map((s) => {
                  const rem = getSessionRemaining(s);
                  return (
                    <tr
                      key={s.id}
                      onClick={() => onOpenSession(s)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/40"
                    >
                      <td className="px-3 py-3 text-right align-top">
                        <div className="font-bold text-slate-900">{s.supplierName}</div>
                        <div className="font-num mt-0.5 text-[11px] text-slate-500">
                          {s.items.length} عملاء
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center align-top whitespace-nowrap">
                        <div className="font-num font-bold text-slate-900">
                          {formatNum(s.netSupp)}
                        </div>
                        <div className="font-num mt-0.5 text-[11px] text-blue-600">{s.date}</div>
                      </td>
                      <td className="px-3 py-3 text-right align-top text-xs text-slate-600">
                        <div>أساسي: {formatNum(s.subTotal)}</div>
                        <div className="font-num text-[11px] text-emerald-700">
                          حراج: {formatNum(s.haraj4)}
                          {s.tax > 0 ? ` · ضريبة: ${formatNum(s.tax)}` : ''}
                        </div>
                      </td>
                      <td
                        className={`font-num px-3 py-3 text-left align-top font-extrabold whitespace-nowrap ${
                          rem > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatNum(rem)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <BottomBalanceBar
        creditTotal={purchaseStats.netSuppAll}
        creditLabel="صافي التوريدات (له)"
        debitTotal={purchaseStats.settledAll}
        debitLabel="المسدد والخصم"
        balanceTotal={round2(-purchaseStats.unpaidAll)}
        balanceLabel="المتبقي للموردين"
        fabLabel="فاتورة مورد جديدة"
        onFabClick={() => onNavigate('buy')}
        onPrint={() => (onPrint ? onPrint('سجل المشتريات والتوريد') : window.print())}
      />
    </div>
  );
};
