import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, X } from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  JournalEntry,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import {
  formatBalanceLabel,
  formatNum,
  isDateInRange,
  looseArabicIncludes,
  round2,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { MOVEMENT_COLORS, type MovementKindColorKey } from '../lib/movementColors';
import { PeriodFilterBar } from './PeriodFilterBar';
import { BottomBalanceBar } from './BottomBalanceBar';
import { ScreenToolbar } from './ScreenToolbar';

interface MovementsScreenProps {
  state: AppState;
  initialDateISO?: string | null;
  onOpenInvoice: (inv: CustomerInvoice, navIds?: string[]) => void;
  onOpenSession: (sess: SupplierSession, navIds?: string[]) => void;
  onOpenVoucher: (vouch: Voucher, navIds?: string[]) => void;
  onOpenJournal?: (entry: JournalEntry, navIds?: string[]) => void;
  onQuickAddVoucher: () => void;
  onPrint?: (title?: string) => void;
}

interface MovementEntry {
  id: string;
  date: string;
  order: number;
  kindKey: MovementKindColorKey;
  kindLabel: string;
  partyName: string;
  details: string;
  debit: number; // عليه
  credit: number; // له
  amount: number;
  runningBalance: number;
  refInvoice?: CustomerInvoice;
  refSession?: SupplierSession;
  refVoucher?: Voucher;
  refJournal?: JournalEntry;
}

export const MovementsScreen: React.FC<MovementsScreenProps> = ({
  state,
  initialDateISO,
  onOpenInvoice,
  onOpenSession,
  onOpenVoucher,
  onOpenJournal,
  onQuickAddVoucher,
  onPrint,
}) => {
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('daily');
  const [fromISO, setFromISO] = useState(initialDateISO || todayISO());
  const [toISO, setToISO] = useState(initialDateISO || todayISO());
  const [sortBy, setSortBy] = useState<'date' | 'amount' | 'name'>('date');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialDateISO) {
      setPreset('daily');
      setFromISO(initialDateISO);
      setToISO(initialDateISO);
    }
  }, [initialDateISO]);

  const rows = useMemo(() => {
    const entries: Omit<MovementEntry, 'runningBalance'>[] = [];

    for (const inv of state.invoices) {
      if (!isDateInRange(inv.date, fromISO, toISO)) continue;
      const linesSummary =
        inv.lines.length > 0
          ? inv.lines
              .map(
                (l) =>
                  `${l.note ? `${l.note} — ` : ''}${l.supplierName || 'مبيعات'} (${l.qty}×${l.price})`
              )
              .join(' · ')
          : 'فاتورة مبيعات';
      const details = inv.note ? `${linesSummary} · [البيان: ${inv.note}]` : linesSummary;
      entries.push({
        id: `inv_${inv.id}`,
        date: inv.date,
        order: 1,
        kindKey: 'invoice',
        kindLabel: 'فاتورة بيع',
        partyName: inv.customerName + (inv.splitFrom ? ` (ق/${inv.splitFrom})` : ''),
        details,
        debit: inv.total || 0,
        credit: 0,
        amount: inv.total || 0,
        refInvoice: inv,
      });
    }

    for (const sess of state.supplierSessions) {
      if (!isDateInRange(sess.date, fromISO, toISO)) continue;
      const creditTotal = round2((sess.netSupp || 0) + (sess.priorDebtApplied || 0));
      const baseDetails = `إجمالي ${formatNum(sess.subTotal)} · حراج (${formatNum(sess.haraj4)})`;
      entries.push({
        id: `sess_${sess.id}`,
        date: sess.date,
        order: 2,
        kindKey: 'session',
        kindLabel: 'توريد مورد',
        partyName: sess.supplierName,
        details: sess.note ? `${baseDetails} · [البيان: ${sess.note}]` : baseDetails,
        debit: 0,
        credit: creditTotal,
        amount: creditTotal,
        refSession: sess,
      });
    }

    for (const v of state.vouchers) {
      if (!isDateInRange(v.date, fromISO, toISO)) continue;
      const isReceipt = v.kind === 'قبض';
      const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
      const totalVal = round2((v.amount || 0) + (v.discountAmount || 0) - excessDisc);
      const discText =
        v.discountAmount > 0
          ? ` · ${isReceipt ? 'خصم مسموح به' : 'خصم مكتسب'} ${formatNum(v.discountAmount)}`
          : '';
      const excessText =
        excessDisc > 0
          ? ` · ${isReceipt ? 'خصم مكتسب (زيادة)' : 'خصم مسموح به (زيادة)'} ${formatNum(excessDisc)}`
          : '';
      entries.push({
        id: `vch_${v.id}`,
        date: v.date,
        order: 3,
        kindKey: isReceipt ? 'receipt' : 'payment',
        kindLabel: `سند ${v.kind}`,
        partyName: v.partyName,
        details: (v.note ? `${v.note}` : isReceipt ? 'قبض نقدي' : 'صرف نقدي') + discText + excessText,
        debit: isReceipt ? 0 : totalVal,
        credit: isReceipt ? totalVal : 0,
        amount: v.amount || 0,
        refVoucher: v,
      });
    }

    for (const j of state.journalEntries || []) {
      if (!isDateInRange(j.date, fromISO, toISO)) continue;
      entries.push({
        id: `jrn_${j.id}`,
        date: j.date,
        order: 4,
        kindKey: 'journal',
        kindLabel: 'سند قيد',
        partyName: `من ${j.fromPartyName} ← إلى ${j.toPartyName}`,
        details: j.note || 'تحويل بين الحسابات (بدون نقدية)',
        debit: j.amount || 0,
        credit: j.amount || 0,
        amount: j.amount || 0,
        refJournal: j,
      });
    }

    const filtered = entries.filter((e) => {
      if (kindFilter !== 'all' && e.kindKey !== kindFilter) return false;
      if (
        searchQuery.trim() &&
        !looseArabicIncludes(e.partyName, searchQuery) &&
        !looseArabicIncludes(e.details, searchQuery)
      ) {
        return false;
      }
      return true;
    });

    // Chronological pass for accurate running balance
    filtered.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    let running = 0;
    const withBalance: MovementEntry[] = filtered.map((e) => {
      running = round2(running + e.debit - e.credit);
      return { ...e, runningBalance: running };
    });

    const dir = sortOrder === 'asc' ? 1 : -1;
    if (sortBy === 'amount') {
      withBalance.sort((a, b) => (a.amount - b.amount) * dir);
    } else if (sortBy === 'name') {
      withBalance.sort((a, b) => a.partyName.localeCompare(b.partyName, 'ar') * dir);
    } else if (sortOrder === 'desc') {
      withBalance.reverse();
    }

    return withBalance;
  }, [
    state.invoices,
    state.supplierSessions,
    state.vouchers,
    state.journalEntries,
    fromISO,
    toISO,
    kindFilter,
    searchQuery,
    sortBy,
    sortOrder,
  ]);

  const totalDebit = useMemo(() => round2(rows.reduce((s, r) => s + r.debit, 0)), [rows]);
  const totalCredit = useMemo(() => round2(rows.reduce((s, r) => s + r.credit, 0)), [rows]);

  const handleRowOpen = (entry: MovementEntry) => {
    if (entry.refInvoice) {
      const ids = rows.filter((r) => r.refInvoice).map((r) => r.refInvoice!.id);
      onOpenInvoice(entry.refInvoice, ids);
    } else if (entry.refSession) {
      const ids = rows.filter((r) => r.refSession).map((r) => r.refSession!.id);
      onOpenSession(entry.refSession, ids);
    } else if (entry.refVoucher) {
      const ids = rows.filter((r) => r.refVoucher).map((r) => r.refVoucher!.id);
      onOpenVoucher(entry.refVoucher, ids);
    } else if (entry.refJournal && onOpenJournal) {
      const ids = rows.filter((r) => r.refJournal).map((r) => r.refJournal!.id);
      onOpenJournal(entry.refJournal, ids);
    }
  };

  const handleShare = async () => {
    const lines = [
      `سجل الحركات والفواتير (${rows.length})`,
      ...rows.slice(0, 30).map(
        (r) =>
          `${r.date} | ${r.kindLabel} | ${r.partyName}: ${formatNum(r.amount)} (${formatBalanceLabel(r.runningBalance)})`
      ),
      `إجمالي عليه: ${formatNum(totalDebit)} | إجمالي له: ${formatNum(totalCredit)}`,
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'مراجعة الحركات', text });
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ سجل الحركات للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  return (
    <div className="space-y-3 pb-4">
      <ScreenToolbar
        title="مراجعة الحركات والفواتير"
        subtitle={`${rows.length} حركة مسجلة`}
        icon={<ClipboardList className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint ? onPrint('مراجعة الحركات والفواتير') : window.print()
        }
      />

      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="فلترة بالاسم أو تفاصيل الحركة..."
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
        onPresetChange={(nextPreset, range) => {
          setPreset(nextPreset);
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
        kindValue={kindFilter}
        onKindChange={setKindFilter}
        kindOptions={[
          { value: 'all', label: 'جميع الحركات والفواتير' },
          { value: 'invoice', label: 'فواتير المبيعات فقط' },
          { value: 'session', label: 'توريدات الموردين فقط' },
          { value: 'receipt', label: 'سندات القبض فقط' },
          { value: 'payment', label: 'سندات الصرف فقط' },
          { value: 'journal', label: 'القيود اليومية فقط' },
        ]}
      />

      {/* Semantic Color Legend */}
      <div className="no-print flex flex-wrap items-center gap-1.5 px-1 text-[11px] font-bold">
        <span className="rounded-md border border-blue-300 bg-blue-100 px-2 py-0.5 text-blue-900">
          فاتورة بيع
        </span>
        <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-amber-900">
          توريد مورد
        </span>
        <span className="rounded-md border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-emerald-900">
          سند قبض
        </span>
        <span className="rounded-md border border-rose-300 bg-rose-100 px-2 py-0.5 text-rose-900">
          سند صرف
        </span>
        <span className="rounded-md border border-violet-300 bg-violet-100 px-2 py-0.5 text-violet-900">
          سند قيد
        </span>
      </div>

      {/* Movements Table with Semantic Row & Badge Color Coding */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-3 py-2.5 text-right font-bold">النوع</th>
                <th className="px-3 py-2.5 text-center font-bold">المبلغ</th>
                <th className="px-3 py-2.5 text-right font-bold">التفاصيل</th>
                <th className="px-3 py-2.5 text-left font-bold">الرصيد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">
                    لا توجد حركات مسجلة ضمن الفترة المحددة. جرب اختيار «شهري» أو «الجميع».
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const style = MOVEMENT_COLORS[r.kindKey];
                  const isJournal = r.kindKey === 'journal';
                  const isCreditSide = !isJournal && r.credit > 0;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => handleRowOpen(r)}
                      className={`cursor-pointer transition-colors ${style.rowAccentClass}`}
                    >
                      <td className="px-3 py-3 text-right align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${style.badgeClass}`}
                        >
                          {r.kindLabel}
                        </span>
                        <div className="mt-1 text-[10px] font-semibold text-slate-500">
                          {isJournal ? 'قيد بين حسابين' : isCreditSide ? 'له (دائن)' : 'عليه (مدين)'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center align-top whitespace-nowrap">
                        <div className={`font-num font-bold ${style.textClass}`}>
                          {formatNum(r.amount)}
                        </div>
                        <div className="font-num mt-0.5 text-[11px] text-blue-600">{r.date}</div>
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        <div className="font-bold text-slate-900">{r.partyName}</div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-slate-600">{r.details}</div>
                      </td>
                      <td
                        className={`font-num px-3 py-3 text-left align-top font-extrabold whitespace-nowrap ${
                          r.runningBalance < 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatNum(Math.abs(r.runningBalance))}
                        {r.runningBalance < 0 ? '-' : ''}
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
        creditTotal={totalCredit}
        debitTotal={totalDebit}
        fabLabel="إضافة سند جديد"
        onFabClick={onQuickAddVoucher}
        onPrint={() => (onPrint ? onPrint('سجل الحركات اليومية') : window.print())}
      />
    </div>
  );
};

