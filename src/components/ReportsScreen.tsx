import React, { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Eye, EyeOff, X } from 'lucide-react';
import type { AppState, CustomerInvoice, SupplierSession } from '../types/accounting';
import {
  computeProfitBreakdown,
  formatNum,
  getDefaultCustomerHarajPct,
  getDefaultSupplierHarajPct,
  getHarajRoundingStep,
  getInvoiceRemaining,
  isDateInRange,
  looseArabicIncludes,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { PeriodFilterBar } from './PeriodFilterBar';
import { ScreenToolbar } from './ScreenToolbar';
import { FloatingPrintButton } from './FloatingPrintButton';

interface ReportsScreenProps {
  state: AppState;
  onOpenInvoice: (inv: CustomerInvoice) => void;
  onOpenSession: (sess: SupplierSession) => void;
  onPrint?: (title?: string) => void;
  privacyActive?: boolean;
  onRequestUnlockPrivacy?: () => void;
}

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  state,
  onOpenInvoice,
  onOpenSession,
  onPrint,
  privacyActive = false,
  onRequestUnlockPrivacy,
}) => {
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('daily');
  const [fromISO, setFromISO] = useState(todayISO());
  const [toISO, setToISO] = useState(todayISO());
  const [sortBy, setSortBy] = useState<'date' | 'amount' | 'name'>('date');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const profit = computeProfitBreakdown(state, fromISO, toISO);
  const defaultSuppPct = getDefaultSupplierHarajPct(state);
  const defaultCustPct = getDefaultCustomerHarajPct(state);
  const roundingStep = getHarajRoundingStep(state);

  const filteredInvoices = useMemo(() => {
    const dir = sortOrder === 'asc' ? 1 : -1;
    return state.invoices
      .filter((inv) => {
        if (!isDateInRange(inv.date, fromISO, toISO)) return false;
        if (searchQuery.trim() && !looseArabicIncludes(inv.customerName, searchQuery)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount') return ((a.total || 0) - (b.total || 0)) * dir;
        if (sortBy === 'name') return a.customerName.localeCompare(b.customerName, 'ar') * dir;
        return a.date.localeCompare(b.date) * dir;
      });
  }, [state.invoices, fromISO, toISO, searchQuery, sortBy, sortOrder]);

  const filteredSessions = useMemo(() => {
    const dir = sortOrder === 'asc' ? 1 : -1;
    return state.supplierSessions
      .filter((s) => {
        if (!isDateInRange(s.date, fromISO, toISO)) return false;
        if (searchQuery.trim() && !looseArabicIncludes(s.supplierName, searchQuery)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount') return ((a.netSupp || 0) - (b.netSupp || 0)) * dir;
        if (sortBy === 'name') return a.supplierName.localeCompare(b.supplierName, 'ar') * dir;
        return a.date.localeCompare(b.date) * dir;
      });
  }, [state.supplierSessions, fromISO, toISO, searchQuery, sortBy, sortOrder]);

  const scopeLabel =
    !fromISO && !toISO
      ? 'جميع الفترات'
      : fromISO === toISO && fromISO === todayISO()
        ? `اليوم (${fromISO})`
        : `من ${fromISO || 'البداية'} إلى ${toISO || 'النهاية'}`;

  const handleShare = async () => {
    if (privacyActive) {
      onRequestUnlockPrivacy?.();
      return;
    }
    const text = [
      `تقرير الأرباح والحسابات (${scopeLabel})`,
      `عمولة الموردين (${defaultSuppPct}%): ${formatNum(profit.suppComm4)}`,
      `عمولة الحراج من العملاء (${defaultCustPct}%): ${formatNum(profit.custComm3)}`,
      `فروقات التقريب: ${formatNum(profit.netRoundingDiff)}`,
      `الخصم المكتسب (لنا): +${formatNum(profit.totalEarnedDiscounts)}`,
      `الخصم المسموح به (علينا): -${formatNum(profit.totalAllowedDiscounts)}`,
      `المصروفات التشغيلية: -${formatNum(profit.otherExpenses)}`,
      `صافي الربح الفعلي: ${formatNum(profit.netProfit)}`,
      `رصيد حساب الضريبة: ${formatNum(profit.taxBalanceDue)}`,
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'تقارير الأرباح', text });
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ ملخص الأرباح للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  return (
    <div className="space-y-3 pb-20">
      <ScreenToolbar
        title="التقارير والأرباح"
        subtitle={scopeLabel}
        icon={<BarChart3 className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint ? onPrint(`تقرير الأرباح (${scopeLabel})`) : window.print()
        }
      />

      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="فلترة فواتير المبيعات والتوريدات بالاسم..."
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
        sortByOptions={[
          { value: 'date', label: 'ترتيب بالتاريخ' },
          { value: 'amount', label: 'ترتيب بالمبلغ' },
          { value: 'name', label: 'ترتيب بالاسم' },
        ]}
        sortByValue={sortBy}
        onSortByChange={(val) => setSortBy(val as 'date' | 'amount' | 'name')}
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
      />

      {/* Profit Breakdown Card */}
      <div className="print-clean-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="bg-blue-600 px-4 py-2.5 text-center text-sm font-bold text-white">
          ملخص الأرباح الصافية ({scopeLabel})
        </div>

        {privacyActive ? (
          <div className="divide-y divide-slate-200 text-sm font-semibold">
            <div className="flex flex-col items-center justify-center gap-3 bg-amber-50/70 px-4 py-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-200 text-amber-900">
                <EyeOff className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  وضع الخصوصية مفعّل — الأرباح والعمولات مخفية
                </div>
                <p className="mt-0.5 text-xs font-medium text-slate-600">
                  يتم إخفاء صافي الأرباح ونسب العمولات تلقائياً لحماية خصوصية التاجر أمام العملاء.
                </p>
              </div>
              {onRequestUnlockPrivacy && (
                <button
                  type="button"
                  onClick={onRequestUnlockPrivacy}
                  className="no-print inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <Eye className="h-4 w-4" />
                  <span>إظهار الأرباح الصافية</span>
                </button>
              )}
            </div>
            <div className="flex justify-between bg-white px-4 py-2.5 text-slate-700">
              <span>إجمالي الديون المتبقية عند العملاء (الحالي)</span>
              <span className="font-num text-red-700">{formatNum(profit.totalCustomerDue)}</span>
            </div>
            <div className="flex justify-between bg-white px-4 py-2.5 text-slate-700">
              <span>إجمالي المستحقات المتبقية للموردين (الحالي)</span>
              <span className="font-num text-amber-800">{formatNum(profit.totalSupplierDue)}</span>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 text-sm font-semibold">
            <div className="flex justify-between px-4 py-2.5">
              <span>عمولة الموردين (افتراضي {defaultSuppPct}% من المشتريات)</span>
              <span className="font-num">{formatNum(profit.suppComm4)}</span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span>عمولة الحراج من العملاء (افتراضي {defaultCustPct}%)</span>
              <span className="font-num">{formatNum(profit.custComm3)}</span>
            </div>
            <div className="flex justify-between bg-slate-50 px-4 py-2.5">
              <span>
                {roundingStep > 1
                  ? `فروقات التقريب لفئة ${roundingStep} (صافي)`
                  : 'فروقات التقريب (صافي)'}
              </span>
              <span className="font-num">
                {profit.netRoundingDiff > 0 ? '+' : ''}
                {formatNum(profit.netRoundingDiff)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-red-50/70 px-4 py-2.5 text-red-800">
              <div>
                <span>يخصم: إجمالي الخصم المسموح به (علينا)</span>
                {(profit.allowedToCustomers > 0 || profit.allowedOnSuppliers > 0) && (
                  <span className="block text-[11px] font-medium text-red-700/80">
                    للعملاء: {formatNum(profit.allowedToCustomers)}
                    {profit.allowedOnSuppliers > 0
                      ? ` · فرق زيادة موردين: ${formatNum(profit.allowedOnSuppliers)}`
                      : ''}
                  </span>
                )}
              </div>
              <span className="font-num">-{formatNum(profit.totalAllowedDiscounts)}</span>
            </div>
            {profit.totalEarnedDiscounts > 0 && (
              <div className="flex items-center justify-between gap-2 bg-emerald-50/70 px-4 py-2.5 text-emerald-800">
                <div>
                  <span>يضاف: إجمالي الخصم المكتسب (لنا)</span>
                  <span className="block text-[11px] font-medium text-emerald-700/80">
                    من الموردين: {formatNum(profit.earnedFromSuppliers)}
                    {profit.earnedFromCustomers > 0
                      ? ` · فرق زيادة عملاء: ${formatNum(profit.earnedFromCustomers)}`
                      : ''}
                  </span>
                </div>
                <span className="font-num">+{formatNum(profit.totalEarnedDiscounts)}</span>
              </div>
            )}
            <div className="flex justify-between bg-red-50/70 px-4 py-2.5 text-red-800">
              <span>يخصم: المصروفات التشغيلية (حسابات أخرى)</span>
              <span className="font-num">-{formatNum(profit.otherExpenses)}</span>
            </div>
            <div
              className={`flex justify-between px-4 py-3.5 text-base font-bold ${
                profit.netProfit >= 0
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'bg-red-50 text-red-900'
              }`}
            >
              <span>صافي الربح الفعلي الحقيقي</span>
              <span className="font-num">{formatNum(profit.netProfit)}</span>
            </div>
            <div className="flex justify-between bg-white px-4 py-2.5 text-slate-700">
              <span>إجمالي الديون المتبقية عند العملاء (الحالي)</span>
              <span className="font-num text-red-700">{formatNum(profit.totalCustomerDue)}</span>
            </div>
            <div className="flex justify-between bg-white px-4 py-2.5 text-slate-700">
              <span>إجمالي المستحقات المتبقية للموردين (الحالي)</span>
              <span className="font-num text-amber-800">{formatNum(profit.totalSupplierDue)}</span>
            </div>
            {(profit.taxCollected > 0 || profit.taxPaid > 0 || profit.taxBalanceDue > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/50 px-4 py-2.5 text-slate-800">
                <div>
                  <span>رصيد حساب الضريبة المتبقي للصرف (الحالي)</span>
                  {(profit.taxCollected > 0 || profit.taxPaid > 0) && (
                    <span className="block text-[11px] font-medium text-slate-500">
                      خلال الفترة: محصّل {formatNum(profit.taxCollected)} · منصرف بسند{' '}
                      {formatNum(profit.taxPaid)}
                    </span>
                  )}
                </div>
                <span className="font-num font-bold text-amber-900">
                  {formatNum(profit.taxBalanceDue)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Invoices Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800">
          فواتير المبيعات ({filteredInvoices.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-3 py-2.5 text-right font-bold">التاريخ</th>
                <th className="px-3 py-2.5 text-right font-bold">العميل</th>
                <th className="px-3 py-2.5 text-right font-bold">البيان / الموردين</th>
                <th className="px-3 py-2.5 text-center font-bold">الإجمالي</th>
                <th className="px-3 py-2.5 text-center font-bold">المسدد + الخصم</th>
                <th className="px-3 py-2.5 text-left font-bold">المتبقي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    لا توجد فواتير في هذه الفترة
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const settled = inv.paid + inv.discount;
                  const rem = getInvoiceRemaining(inv);
                  const linesText =
                    inv.lines.length > 0
                      ? inv.lines
                          .map(
                            (l) =>
                              `${l.note ? `${l.note} — ` : ''}${l.supplierName || 'مبيعات'} (${l.qty}×${l.price})`
                          )
                          .join('، ')
                      : '-';
                  const desc = inv.note ? `${linesText} — البيان: ${inv.note}` : linesText;
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => onOpenInvoice(inv)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/40"
                    >
                      <td className="font-num px-3 py-2.5 text-blue-600">{inv.date}</td>
                      <td className="px-3 py-2.5 font-bold text-slate-900">
                        {inv.customerName}
                        {inv.splitFrom ? ` (ق/${inv.splitFrom})` : ''}
                      </td>
                      <td className="max-w-xs px-3 py-2.5 text-xs text-slate-600">{desc}</td>
                      <td className="font-num px-3 py-2.5 text-center font-semibold">
                        {formatNum(inv.total)}
                      </td>
                      <td className="font-num px-3 py-2.5 text-center text-emerald-700">
                        {formatNum(settled)}
                      </td>
                      <td className="font-num px-3 py-2.5 text-left font-extrabold text-red-700">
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

      {/* Supplier Sessions Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800">
          سجل جلسات التوريد والتوزيع ({filteredSessions.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-3 py-2.5 text-right font-bold">التاريخ</th>
                <th className="px-3 py-2.5 text-right font-bold">المورد</th>
                <th className="px-3 py-2.5 text-center font-bold">الإجمالي</th>
                <th className="px-3 py-2.5 text-center font-bold">عمولة الحراج</th>
                <th className="px-3 py-2.5 text-center font-bold">الضريبة</th>
                <th className="px-3 py-2.5 text-center font-bold">سابق</th>
                <th className="px-3 py-2.5 text-left font-bold">الصافي للمورد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    لا توجد جلسات موردين في هذه الفترة
                  </td>
                </tr>
              ) : (
                filteredSessions.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => onOpenSession(s)}
                    className="cursor-pointer transition-colors hover:bg-blue-50/40"
                  >
                    <td className="font-num px-3 py-2.5 text-blue-600">{s.date}</td>
                    <td className="px-3 py-2.5 font-bold text-slate-900">{s.supplierName}</td>
                    <td className="font-num px-3 py-2.5 text-center">{formatNum(s.subTotal)}</td>
                    <td className="font-num px-3 py-2.5 text-center text-emerald-700">
                      {formatNum(s.haraj4)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-center">{formatNum(s.tax)}</td>
                    <td className="font-num px-3 py-2.5 text-center">{formatNum(s.priorDebtApplied)}</td>
                    <td className="font-num px-3 py-2.5 text-left font-extrabold text-slate-900">
                      {formatNum(s.netSupp)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <FloatingPrintButton
        onClick={() =>
          onPrint ? onPrint(`تقرير الأرباح (${scopeLabel})`) : window.print()
        }
      />
    </div>
  );
};
