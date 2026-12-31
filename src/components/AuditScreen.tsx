import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import { formatNum, looseArabicIncludes, todayISO } from '../lib/accounting';
import {
  AUDIT_CATEGORY_LABELS,
  repairAuditState,
  runComprehensiveAudit,
  type AuditCategory,
  type AuditIssue,
} from '../lib/audit';
import { buildCleanBackupJson, saveAutoBackupSnapshot } from '../lib/autoBackup';
import { ScreenToolbar } from './ScreenToolbar';
import { FloatingPrintButton } from './FloatingPrintButton';

interface AuditScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  onOpenInvoice: (inv: CustomerInvoice) => void;
  onOpenSession: (sess: SupplierSession) => void;
  onOpenVoucher: (vouch: Voucher) => void;
  onOpenStatement: (partyName: string) => void;
  onBackHome: () => void;
  onPrint?: (title?: string) => void;
}

type CategoryTab = 'all' | AuditCategory;

export const AuditScreen: React.FC<AuditScreenProps> = ({
  state,
  onUpdateState,
  onOpenInvoice,
  onOpenSession,
  onOpenVoucher,
  onOpenStatement,
  onBackHome,
  onPrint,
}) => {
  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scanPulse, setScanPulse] = useState(0);
  const [pendingRepair, setPendingRepair] = useState<
    { mode: 'all' } | { mode: 'single'; issue: AuditIssue } | null
  >(null);
  const [repairBusy, setRepairBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'info'; message: string } | null>(null);

  const summary = useMemo(() => {
    void scanPulse;
    return runComprehensiveAudit(state);
  }, [state, scanPulse]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryTab, number> = {
      all: summary.issues.length,
      invoices: 0,
      discounts_vouchers: 0,
      ledgers_parties: 0,
      tax_cash_profit: 0,
    };
    for (const issue of summary.issues) {
      counts[issue.category] += 1;
    }
    return counts;
  }, [summary.issues]);

  const visibleIssues = useMemo(() => {
    return summary.issues.filter((issue) => {
      if (activeTab !== 'all' && issue.category !== activeTab) return false;
      if (searchQuery.trim()) {
        const hay = `${issue.title} ${issue.description} ${issue.partyName || ''}`;
        if (!looseArabicIncludes(hay, searchQuery)) return false;
      }
      return true;
    });
  }, [summary.issues, activeTab, searchQuery]);

  const triggerJsonDownload = (targetState: AppState) => {
    const payload = buildCleanBackupJson(targetState);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `haraj_pre_repair_backup_${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const executeGuardedRepair = async (alsoDownloadJson: boolean) => {
    if (!pendingRepair || repairBusy) return;
    setRepairBusy(true);
    try {
      await saveAutoBackupSnapshot(state, 'pre_repair', { force: true });
      if (alsoDownloadJson) {
        triggerJsonDownload(state);
      }

      const beforeCount = summary.issues.length;
      const repaired =
        pendingRepair.mode === 'all'
          ? repairAuditState(state)
          : repairAuditState(state, pendingRepair.issue.id);

      const afterSummary = runComprehensiveAudit(repaired);
      onUpdateState(repaired);
      setPendingRepair(null);
      setScanPulse((n) => n + 1);

      const resolvedCount = Math.max(0, beforeCount - afterSummary.issues.length);
      setFeedback({
        tone: 'ok',
        message:
          afterSummary.issues.length === 0
            ? `تم حفظ نسخة احتياطية قبل الإصلاح، ومعالجة ${resolvedCount} ملاحظة بنجاح. جميع الحسابات متطابقة الآن بنسبة 100%.`
            : `تم حفظ نسخة احتياطية قبل الإصلاح، ومعالجة ${resolvedCount} ملاحظة. المتبقي للمراجعة اليدوية: ${afterSummary.issues.length}.`,
      });
    } finally {
      setRepairBusy(false);
    }
  };

  const handleManualRescan = () => {
    setScanPulse((n) => n + 1);
    setFeedback({
      tone: 'info',
      message: summary.isZeroError
        ? 'تمت إعادة الفحص الشامل: جميع الفواتير والسندات والأرصدة والضريبة متطابقة (0 أخطاء).'
        : `تمت إعادة الفحص: تم رصد ${summary.issues.length} ملاحظة تتطلب المراجعة أو الإصلاح.`,
    });
  };

  const handleShare = async () => {
    const p = summary.profitBreakdown;
    const text = [
      `تقرير تدقيق الحسابات الشامل (${todayISO()})`,
      `المستندات المفحوصة: ${summary.totalScanned}`,
      `أخطاء حرجة: ${summary.criticalCount} · تنبيهات: ${summary.warningCount}`,
      `حالة التطابق: ${summary.isZeroError ? 'متطابق 100% (0 أخطاء)' : `بحاجة معالجة (${summary.issues.length})`}`,
      `الخصم المكتسب (لنا): +${formatNum(p.totalEarnedDiscounts)}`,
      `الخصم المسموح به (علينا): -${formatNum(p.totalAllowedDiscounts)}`,
      `صافي الربح الفعلي: ${formatNum(p.netProfit)}`,
      `رصيد حساب الضريبة: ${formatNum(p.taxBalanceDue)}`,
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'تقرير تدقيق الحسابات', text });
        return;
      }
    } catch {
      // Fallback to clipboard
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ tone: 'info', message: 'تم نسخ ملخص التدقيق المحاسبي للمشاركة.' });
    } catch {
      setFeedback({ tone: 'info', message: 'يمكنك استخدام زر الطباعة لحفظ تقرير التدقيق.' });
    }
  };

  const handleInspectIssue = (issue: AuditIssue) => {
    if (issue.targetType === 'invoice' && issue.targetId) {
      const inv = state.invoices.find((i) => i.id === issue.targetId);
      if (inv) {
        onOpenInvoice(inv);
        return;
      }
    }
    if (issue.targetType === 'session' && issue.targetId) {
      const sess = state.supplierSessions.find((s) => s.id === issue.targetId);
      if (sess) {
        onOpenSession(sess);
        return;
      }
    }
    if (issue.targetType === 'voucher' && issue.targetId) {
      const vouch = state.vouchers.find((v) => v.id === issue.targetId);
      if (vouch) {
        onOpenVoucher(vouch);
        return;
      }
    }
    if (issue.partyName) {
      onOpenStatement(issue.partyName);
    }
  };

  const profit = summary.profitBreakdown;

  const tabs: { id: CategoryTab; label: string }[] = [
    { id: 'all', label: 'الكل' },
    { id: 'invoices', label: AUDIT_CATEGORY_LABELS.invoices },
    { id: 'discounts_vouchers', label: AUDIT_CATEGORY_LABELS.discounts_vouchers },
    { id: 'ledgers_parties', label: AUDIT_CATEGORY_LABELS.ledgers_parties },
    { id: 'tax_cash_profit', label: AUDIT_CATEGORY_LABELS.tax_cash_profit },
  ];

  return (
    <div className="space-y-3 pb-20">
      <ScreenToolbar
        title="تدقيق الحسابات الشامل"
        subtitle={
          summary.isZeroError
            ? 'مطابقة شاملة بنسبة 100% · نسبة الخطأ تساوي صفر'
            : `تم رصد ${summary.issues.length} ملاحظة محاسبية (${summary.criticalCount} حرج)`
        }
        icon={<ShieldCheck className="h-5 w-5" />}
        backLabel="الرئيسية"
        onBack={onBackHome}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint ? onPrint(`تقرير تدقيق الحسابات (${todayISO()})`) : window.print()
        }
        extraActions={
          <button
            type="button"
            onClick={handleManualRescan}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">إعادة الفحص</span>
          </button>
        }
      />

      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في الملاحظات باسم الحساب أو نوع الخطأ..."
            className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
      )}

      {feedback && (
        <div
          className={`no-print flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            feedback.tone === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="إغلاق التنبيه"
            className="rounded-lg p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPI Grid */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">المستندات المفحوصة</div>
          <div className="font-num mt-1 text-xl font-bold text-slate-900">
            {formatNum(summary.totalScanned)}
          </div>
          <div className="font-num mt-1 text-[11px] text-slate-500">
            {summary.scannedInvoices} فاتورة · {summary.scannedSessions} توريد · {summary.scannedVouchers} سند
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">أخطاء حرجة</div>
          <div
            className={`font-num mt-1 text-xl font-bold ${
              summary.criticalCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {formatNum(summary.criticalCount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            فوارق حسابية أو تضارب أرصدة
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">تنبيهات وملاحظات</div>
          <div
            className={`font-num mt-1 text-xl font-bold ${
              summary.warningCount + summary.infoCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatNum(summary.warningCount + summary.infoCount)}
          </div>
          <div className="font-num mt-1 text-[11px] text-slate-500">
            قابل للإصلاح الآلي: {summary.autoFixableCount}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">حالة المطابقة</div>
          <div
            className={`mt-1 text-lg font-bold ${
              summary.isZeroError ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {summary.isZeroError ? 'متطابق 100%' : 'بحاجة معالجة'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary.isZeroError ? 'نسبة الخطأ = صفر' : 'استخدم الإصلاح المحمي'}
          </div>
        </div>
      </section>

      {/* Guarded Backup & Repair Banner OR Zero-Error Status */}
      {summary.issues.length > 0 ? (
        <section className="no-print rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-xs">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <h3 className="text-sm font-bold text-amber-950">
                  تم رصد {summary.issues.length} ملاحظة محاسبية في السجلات
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-900">
                  يقوم الإصلاح التلقائي بحفظ نسخة احتياطية كاملة في خزينة النظام أولاً، ثم توحيد الأسماء العربية وإعادة احتساب الفواتير والتوريدات والخصومات والأرصدة بدقة 100%.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => triggerJsonDownload(state)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <Download className="h-4 w-4" />
                <span>تنزيل نسخة JSON</span>
              </button>
              {summary.autoFixableCount > 0 && (
                <button
                  type="button"
                  onClick={() => setPendingRepair({ mode: 'all' })}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-900"
                >
                  <Wrench className="h-4 w-4" />
                  <span className="font-num">
                    نسخة احتياطية + إصلاح جميع الأخطاء ({summary.autoFixableCount})
                  </span>
                </button>
              )}
            </div>
          </div>

          {pendingRepair && (
            <div className="mt-3 rounded-xl border border-amber-400 bg-white p-3.5">
              <div className="text-xs font-bold text-slate-900">
                {pendingRepair.mode === 'all'
                  ? `تأكيد: سيتم حفظ نسخة أمان تلقائية ثم معالجة ${summary.autoFixableCount} خطأ وملاحظة قابلة للإصلاح.`
                  : `تأكيد: سيتم حفظ نسخة أمان تلقائية ثم إصلاح "${pendingRepair.issue.title}".`}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                يمكنك استعادة النسخة الاحتياطية في أي وقت من شاشة الإعدادات والنسخ الاحتياطي، أو تنزيل نسخة ملف JSON على جهازك قبل التنفيذ.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={repairBusy}
                  onClick={() => void executeGuardedRepair(false)}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{repairBusy ? 'جاري النسخ والإصلاح...' : 'حفظ نسخة أمان وإصلاح الآن'}</span>
                </button>
                <button
                  type="button"
                  disabled={repairBusy}
                  onClick={() => void executeGuardedRepair(true)}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  <span>تنزيل ملف JSON ثم الإصلاح</span>
                </button>
                <button
                  type="button"
                  disabled={repairBusy}
                  onClick={() => setPendingRepair(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div>
                <h3 className="text-sm font-bold text-emerald-950">
                  جميع الفواتير والسندات والخصومات والأرصدة متطابقة 100%
                </h3>
                <p className="mt-0.5 text-xs text-emerald-900">
                  تم فحص {formatNum(summary.totalScanned)} مستنداً وحساباً ولم يتم العثور على أي أخطاء أو فوارق محاسبية.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualRescan}
              className="no-print flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              <RefreshCw className="h-4 w-4" />
              <span>إعادة الفحص</span>
            </button>
          </div>
        </section>
      )}

      {/* Reconciled Profit, Earned/Allowed Discounts & Tax Equation */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              معادلة المطابقة الشاملة للأرباح والخصومات والضريبة
            </h3>
            <p className="text-[11px] text-slate-500">
              تظهر الأثر الفعلي لكل من الخصم المكتسب (لنا) والخصم المسموح به (علينا) على صافي الربح
            </p>
          </div>
          <span className="font-num text-xs font-bold text-slate-700">
            صافي الربح: <strong className={profit.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}>{formatNum(profit.netProfit)}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">إجمالي العمولات (4% + 3%)</span>
            <span className="font-num font-bold text-blue-800">
              +{formatNum(profit.grossCommissions)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">صافي فروقات التقريب</span>
            <span className="font-num font-bold text-slate-800">
              {profit.netRoundingDiff >= 0 ? `+${formatNum(profit.netRoundingDiff)}` : formatNum(profit.netRoundingDiff)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 text-xs">
            <div>
              <div className="font-bold text-emerald-900">خصم مكتسب (لنا)</div>
              <div className="font-num text-[10px] text-emerald-800">
                من الموردين {formatNum(profit.earnedFromSuppliers)} · زيادة عملاء {formatNum(profit.earnedFromCustomers)}
              </div>
            </div>
            <span className="font-num font-bold text-emerald-700">
              +{formatNum(profit.totalEarnedDiscounts)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/60 px-3 py-2.5 text-xs">
            <div>
              <div className="font-bold text-rose-900">خصم مسموح به (علينا)</div>
              <div className="font-num text-[10px] text-rose-800">
                للعملاء {formatNum(profit.allowedToCustomers)} · زيادة موردين {formatNum(profit.allowedOnSuppliers)}
              </div>
            </div>
            <span className="font-num font-bold text-rose-700">
              -{formatNum(profit.totalAllowedDiscounts)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">المصروفات التشغيلية</span>
            <span className="font-num font-bold text-rose-700">
              -{formatNum(profit.otherExpenses)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
            <div>
              <div className="font-bold text-slate-800">حساب الضريبة</div>
              <div className="font-num text-[10px] text-slate-500">
                مستقطع {formatNum(profit.taxCollected)} · مدفوع {formatNum(profit.taxPaid)}
              </div>
            </div>
            <span className="font-num font-bold text-slate-900">
              {formatNum(profit.taxBalanceDue)}
            </span>
          </div>
        </div>
      </section>

      {/* Category Filter Tabs */}
      {summary.issues.length > 0 && (
        <section className="no-print flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const count = categoryCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-num opacity-80">({count})</span>
              </button>
            );
          })}
        </section>
      )}

      {/* Issues List */}
      {summary.issues.length > 0 && (
        <section className="space-y-2">
          {visibleIssues.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs font-semibold text-slate-500">
              لا توجد ملاحظات مطابقة في هذا التصنيف أو البحث.
            </div>
          ) : (
            visibleIssues.map((issue) => {
              const SeverityIcon =
                issue.severity === 'critical'
                  ? AlertCircle
                  : issue.severity === 'warning'
                    ? AlertTriangle
                    : Info;
              const severityText =
                issue.severity === 'critical'
                  ? 'حرج'
                  : issue.severity === 'warning'
                    ? 'تنبيه'
                    : 'معلومة';
              const severityColor =
                issue.severity === 'critical'
                  ? 'text-red-700'
                  : issue.severity === 'warning'
                    ? 'text-amber-700'
                    : 'text-slate-600';

              const canInspect = Boolean(
                (issue.targetType === 'invoice' && issue.targetId) ||
                  (issue.targetType === 'session' && issue.targetId) ||
                  (issue.targetType === 'voucher' && issue.targetId) ||
                  issue.partyName
              );

              return (
                <div
                  key={issue.id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className={`inline-flex items-center gap-1 ${severityColor}`}>
                          <SeverityIcon className="h-3.5 w-3.5" />
                          <span>{severityText}</span>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500">
                          {AUDIT_CATEGORY_LABELS[issue.category]}
                        </span>
                        {issue.partyName && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-blue-800">{issue.partyName}</span>
                          </>
                        )}
                      </div>

                      <h4 className="mt-1 text-sm font-bold text-slate-900">{issue.title}</h4>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                        {issue.description}
                      </p>

                      {(issue.currentValue || issue.expectedValue) && (
                        <div className="mt-2 grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs sm:grid-cols-2">
                          {issue.currentValue && (
                            <div>
                              <span className="text-slate-500">القيمة الحالية: </span>
                              <span className="font-num font-bold text-red-700">
                                {issue.currentValue}
                              </span>
                            </div>
                          )}
                          {issue.expectedValue && (
                            <div>
                              <span className="text-slate-500">القيمة الصحيحة: </span>
                              <span className="font-num font-bold text-emerald-700">
                                {issue.expectedValue}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
                      {canInspect && (
                        <button
                          type="button"
                          onClick={() => handleInspectIssue(issue)}
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>
                            {issue.targetType === 'invoice'
                              ? 'فتح الفاتورة'
                              : issue.targetType === 'session'
                                ? 'فتح التوريد'
                                : issue.targetType === 'voucher'
                                  ? 'فتح السند'
                                  : 'فتح الكشف'}
                          </span>
                        </button>
                      )}
                      {issue.autoFixable && (
                        <button
                          type="button"
                          onClick={() => setPendingRepair({ mode: 'single', issue })}
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                        >
                          <Wrench className="h-3.5 w-3.5" />
                          <span>إصلاح</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      <FloatingPrintButton
        onClick={() =>
          onPrint ? onPrint(`تقرير تدقيق الحسابات (${todayISO()})`) : window.print()
        }
      />
    </div>
  );
};
