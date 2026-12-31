import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileText,
  MessageCircle,
  Phone,
  Receipt,
  Send,
  Trash2,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { AppState, Party, PartyType } from '../types/accounting';
import {
  TAX_ACCOUNT_NAME,
  archivePartyToTrash,
  formatBalanceLabel,
  formatNum,
  getOverdueCustomerSummary,
  getPartyNetBalance,
  getPeriodRangeISO,
  isDateInRange,
  isTaxPartyName,
  looseArabicIncludes,
  normalizeArabicSearch,
  normalizePartyName,
  round2,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { BottomBalanceBar } from './BottomBalanceBar';
import { PeriodFilterBar } from './PeriodFilterBar';
import { QuickPartyModal } from './QuickPartyModal';
import { ScreenToolbar } from './ScreenToolbar';

interface PartiesScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  initialTypeFilter?: 'all' | 'overdue' | PartyType;
  onOpenStatement?: (partyName: string) => void;
  onPrint?: (title?: string) => void;
  onSendCustomer?: (target: { customerName: string }) => void;
  onOpenQuickVoucher?: (partyName: string, kind: 'قبض' | 'صرف') => void;
}

export const PartiesScreen: React.FC<PartiesScreenProps> = ({
  state,
  onUpdateState,
  initialTypeFilter = 'all',
  onOpenStatement,
  onPrint,
  onSendCustomer,
  onOpenQuickVoucher,
}) => {
  const defaultRange = getPeriodRangeISO('all', todayISO());
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('all');
  const [fromISO, setFromISO] = useState(defaultRange.fromISO);
  const [toISO, setToISO] = useState(defaultRange.toISO);
  const [sortBy, setSortBy] = useState<'balance' | 'name' | 'date'>('balance');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>(initialTypeFilter);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setTypeFilter(initialTypeFilter);
  }, [initialTypeFilter]);

  const overdueMap = useMemo(() => {
    const list = getOverdueCustomerSummary(state);
    return new Map(list.map((x) => [x.key, x]));
  }, [state]);

  const partyRecordCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (rawName: string) => {
      const key = normalizeArabicSearch(rawName);
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
    };

    for (const inv of state.invoices) bump(inv.customerName);
    for (const sess of state.supplierSessions) {
      bump(sess.supplierName);
      if ((sess.tax || 0) > 0) bump(TAX_ACCOUNT_NAME);
    }
    for (const v of state.vouchers) bump(v.partyName);
    for (const j of state.journalEntries || []) {
      bump(j.fromPartyName);
      bump(j.toPartyName);
    }

    return counts;
  }, [state.invoices, state.supplierSessions, state.vouchers, state.journalEntries]);

  const computePartyDetails = (party: Party) => {
    const searchKey = normalizeArabicSearch(party.name);
    const isFullRange =
      preset === 'all' && fromISO === defaultRange.fromISO && toISO === defaultRange.toISO;

    let openingVal = 0;
    if (
      party.openingBalance &&
      (isFullRange || isDateInRange(party.openingDate || '1900-01-01', fromISO, toISO))
    ) {
      openingVal = round2(party.openingBalance || 0);
    }

    let debitTotal = 0;
    let creditTotal = 0;
    let lastDate = party.openingDate || '';

    for (const inv of state.invoices) {
      if (
        normalizeArabicSearch(inv.customerName) === searchKey &&
        isDateInRange(inv.date, fromISO, toISO)
      ) {
        debitTotal = round2(debitTotal + (inv.total || 0));
        if (inv.date > lastDate) lastDate = inv.date;
      }
    }

    for (const sess of state.supplierSessions) {
      if (!isDateInRange(sess.date, fromISO, toISO)) continue;
      if (normalizeArabicSearch(sess.supplierName) === searchKey) {
        const grossCredit = round2((sess.netSupp || 0) + (sess.priorDebtApplied || 0));
        creditTotal = round2(creditTotal + grossCredit);
        if (sess.date > lastDate) lastDate = sess.date;
      }
      if (isTaxPartyName(party.name) && (sess.tax || 0) > 0) {
        creditTotal = round2(creditTotal + (sess.tax || 0));
        if (sess.date > lastDate) lastDate = sess.date;
      }
    }

    for (const v of state.vouchers) {
      if (
        normalizeArabicSearch(v.partyName) === searchKey &&
        isDateInRange(v.date, fromISO, toISO)
      ) {
        const excessDisc = v.excessMode === 'discount' ? round2(v.excessDiscount || 0) : 0;
        const netEffect = round2((v.amount || 0) + (v.discountAmount || 0) - excessDisc);
        if (v.kind === 'قبض') {
          creditTotal = round2(creditTotal + netEffect);
        } else {
          debitTotal = round2(debitTotal + netEffect);
        }
        if (v.date > lastDate) lastDate = v.date;
      }
    }

    for (const j of state.journalEntries || []) {
      if (!isDateInRange(j.date, fromISO, toISO)) continue;
      if (normalizeArabicSearch(j.fromPartyName) === searchKey) {
        debitTotal = round2(debitTotal + (j.amount || 0));
        if (j.date > lastDate) lastDate = j.date;
      }
      if (normalizeArabicSearch(j.toPartyName) === searchKey) {
        creditTotal = round2(creditTotal + (j.amount || 0));
        if (j.date > lastDate) lastDate = j.date;
      }
    }

    const netBal = isFullRange
      ? getPartyNetBalance(state, party.name)
      : round2(openingVal + debitTotal - creditTotal);

    return { openingVal, debitTotal, creditTotal, netBal, lastDate };
  };

  const partyRows = useMemo(() => {
    const q = searchQuery.trim();
    const list = state.parties
      .filter((p) => {
        if (typeFilter === 'overdue') {
          const od = overdueMap.get(normalizeArabicSearch(p.name));
          if (!od || od.netBalance <= 0) return false;
        } else if (typeFilter.startsWith('parent:')) {
          const targetParent = typeFilter.slice('parent:'.length);
          if (normalizePartyName(p.parentAccountName || '') !== normalizePartyName(targetParent)) {
            return false;
          }
        } else if (typeFilter !== 'all' && p.type !== typeFilter) {
          return false;
        }
        if (q) {
          return (
            looseArabicIncludes(p.name, q) ||
            (p.phone || '').includes(q) ||
            looseArabicIncludes(p.parentAccountName || '', q)
          );
        }
        return true;
      })
      .map((party) => {
        const stats = computePartyDetails(party);
        const linkedCount = partyRecordCounts.get(normalizeArabicSearch(party.name)) || 0;
        const overdueInfo = overdueMap.get(normalizeArabicSearch(party.name));
        return { party, ...stats, linkedCount, overdueInfo };
      });

    const dir = sortOrder === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (typeFilter === 'overdue') {
        const aOver = a.overdueInfo?.overLimit ? 1 : 0;
        const bOver = b.overdueInfo?.overLimit ? 1 : 0;
        if (aOver !== bOver) return bOver - aOver;
        const aDays = a.overdueInfo?.overdueDays || 0;
        const bDays = b.overdueInfo?.overdueDays || 0;
        if (aDays !== bDays) return bDays - aDays;
      }
      if (sortBy === 'name') {
        return a.party.name.localeCompare(b.party.name, 'ar') * dir;
      }
      if (sortBy === 'date') {
        return (a.lastDate || '').localeCompare(b.lastDate || '') * dir;
      }
      const absA = Math.abs(a.netBal);
      const absB = Math.abs(b.netBal);
      if (absA !== absB) {
        return (absA - absB) * dir;
      }
      return a.party.name.localeCompare(b.party.name, 'ar');
    });

    return list;
  }, [
    state,
    typeFilter,
    searchQuery,
    preset,
    fromISO,
    toISO,
    sortBy,
    sortOrder,
    partyRecordCounts,
    overdueMap,
  ]);

  const totals = useMemo(() => {
    let totalDebit = 0; // عليه
    let totalCredit = 0; // له
    for (const row of partyRows) {
      if (row.netBal > 0) totalDebit = round2(totalDebit + row.netBal);
      else if (row.netBal < 0) totalCredit = round2(totalCredit + Math.abs(row.netBal));
    }
    return { totalDebit, totalCredit };
  }, [partyRows]);

  const branchOptions = useMemo(() => {
    const counts = {
      all: state.parties.length,
      عميل: state.parties.filter((p) => p.type === 'عميل').length,
      مورد: state.parties.filter((p) => p.type === 'مورد').length,
      'حسابات أخرى': state.parties.filter((p) => p.type === 'حسابات أخرى').length,
    };
    const parentCounts = new Map<string, number>();
    for (const p of state.parties) {
      const pn = normalizePartyName(p.parentAccountName || '');
      if (pn) {
        parentCounts.set(pn, (parentCounts.get(pn) || 0) + 1);
      }
    }
    const parentOpts = Array.from(parentCounts.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'ar'))
      .map(([pn, c]) => ({
        value: `parent:${pn}`,
        label: `يتبع: ${pn} (${c})`,
      }));

    return [
      { value: 'all', label: `جميع الحسابات (${counts.all})` },
      { value: 'overdue', label: `متأخرين / تجاوز السقف (${overdueMap.size})` },
      { value: 'عميل', label: `العملاء (${counts['عميل']})` },
      { value: 'مورد', label: `الموردين (${counts['مورد']})` },
      { value: 'حسابات أخرى', label: `حسابات أخرى والمصاريف (${counts['حسابات أخرى']})` },
      ...parentOpts,
    ];
  }, [state.parties, overdueMap.size]);

  const handleShare = async () => {
    const lines = [
      `تقرير الحسابات (${branchOptions.find((b) => b.value === typeFilter)?.label || 'الكل'})`,
      ...partyRows.slice(0, 40).map((r) => `• ${r.party.name}: ${formatBalanceLabel(r.netBal)}`),
      `إجمالي عليه: ${formatNum(totals.totalDebit)} | إجمالي له: ${formatNum(totals.totalCredit)}`,
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'دليل الحسابات', text });
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ ملخص الحسابات للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  const handleOpenCreate = () => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setEditingParty(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (party: Party) => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setEditingParty(party);
    setModalOpen(true);
  };

  const handleConfirmDelete = (party: Party) => {
    const next = archivePartyToTrash(state, party.id);
    onUpdateState(next);
    setConfirmDeleteId(null);
    setFeedback(`تم نقل حساب (${party.name}) إلى سلة المحذوفات.`);
  };

  const renderPartyIcon = (type: PartyType) => {
    if (type === 'مورد') return <Truck className="h-4 w-4 text-amber-700" />;
    if (type === 'حسابات أخرى') return <Wallet className="h-4 w-4 text-emerald-700" />;
    return <Users className="h-4 w-4 text-blue-700" />;
  };

  return (
    <div className="space-y-3 pb-4">
      <ScreenToolbar
        title="دليل الحسابات"
        subtitle={`${partyRows.length} حساب معروض`}
        icon={<Users className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint ? onPrint('دليل الحسابات والأرصدة') : window.print()
        }
      />

      {searchOpen && (
        <div className="no-print">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم العميل أو المورد أو رقم الهاتف..."
            className="w-full rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-xs focus:border-blue-600 focus:outline-none"
          />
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
        kindOptions={branchOptions}
        kindValue={typeFilter}
        onKindChange={(val) => setTypeFilter(val)}
        sortByOptions={[
          { value: 'balance', label: 'ترتيب بالرصيد' },
          { value: 'name', label: 'ترتيب بالاسم' },
          { value: 'date', label: 'ترتيب بالتاريخ' },
        ]}
        sortByValue={sortBy}
        onSortByChange={(val) => setSortBy(val as 'balance' | 'name' | 'date')}
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
      />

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

      {/* Account Cards List matching CashScreen */}
      {partyRows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center text-sm font-semibold text-slate-500">
          لا توجد حسابات مطابقة. اضغط على زر <strong className="text-blue-700">+</strong> بالأسفل لإضافة حساب جديد.
        </div>
      ) : (
        <div className="space-y-2.5">
          {partyRows.map(({ party: p, openingVal, debitTotal, creditTotal, netBal, linkedCount, overdueInfo }) => {
            const isExpanded = Boolean(expandedIds[p.id]);
            const isConfirmingDelete = confirmDeleteId === p.id;
            const cleanPhone = (p.phone || '').replace(/[^0-9]/g, '');

            return (
              <div
                key={p.id}
                className={`overflow-hidden rounded-2xl border bg-white shadow-xs transition-all hover:border-blue-400 ${
                  overdueInfo?.overLimit ? 'border-red-400' : 'border-slate-200'
                }`}
              >
                {/* Main Clickable Row -> Opens Party Statement */}
                <button
                  type="button"
                  onClick={() => onOpenStatement?.(p.name)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-right hover:bg-slate-50/70"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                      {renderPartyIcon(p.type)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-base font-bold text-slate-900">{p.name}</span>
                        {overdueInfo?.overLimit && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-extrabold text-red-800">
                            <AlertTriangle className="h-3 w-3" />
                            <span>تجاوز السقف ({formatNum(overdueInfo.creditLimit)})</span>
                          </span>
                        )}
                        {overdueInfo && overdueInfo.overdueDays > 0 && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            منذ {overdueInfo.overdueDays} يوم
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] font-medium text-slate-500">
                        <span>{p.type}</span>
                        {p.creditLimit && p.creditLimit > 0 && !overdueInfo?.overLimit && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-num text-slate-600">
                              سقف: {formatNum(p.creditLimit)}
                            </span>
                          </>
                        )}
                        {p.parentAccountName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-blue-700">
                              يتبع: {p.parentAccountName}
                            </span>
                          </>
                        )}
                        {p.type === 'حسابات أخرى' && p.isOperatingExpense === false && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-600">(غير مصروف)</span>
                          </>
                        )}
                        {p.phone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-num">
                              {p.phone}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-num">
                          {linkedCount > 0 ? `${linkedCount} حركة` : 'بدون حركات'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-left">
                    <div
                      className={`font-num text-base font-extrabold sm:text-lg ${
                        netBal > 0
                          ? 'text-red-600'
                          : netBal < 0
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {formatNum(Math.abs(netBal))}
                      {netBal < 0 ? '-' : ''}
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        netBal > 0
                          ? 'text-red-600'
                          : netBal < 0
                            ? 'text-emerald-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {netBal > 0 ? 'عليه' : netBal < 0 ? 'له' : 'متوازن'}
                    </div>
                  </div>
                </button>

                {/* Sub-row matching CashScreen card footer */}
                <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-1.5">
                  <div className="flex items-center gap-2">
                    {onOpenStatement && (
                      <button
                        type="button"
                        onClick={() => onOpenStatement(p.name)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50"
                      >
                        <FileText className="h-4 w-4 text-amber-600" />
                        <span>كشف الحساب</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [p.id]: !isExpanded,
                        }))
                      }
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

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenQuickVoucher && !isTaxPartyName(p.name) && (
                      <button
                        type="button"
                        onClick={() => onOpenQuickVoucher(p.name, p.type === 'مورد' ? 'صرف' : 'قبض')}
                        aria-label={`سند لـ ${p.name}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
                      >
                        <Receipt className="h-3 w-3" />
                        <span>سند</span>
                      </button>
                    )}
                    {onSendCustomer && !isTaxPartyName(p.name) && (
                      <button
                        type="button"
                        onClick={() => onSendCustomer({ customerName: p.name })}
                        aria-label={`إرسال المبلغ إلى ${p.name}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                      >
                        <Send className="h-3 w-3" />
                        <span>إرسال المبلغ</span>
                      </button>
                    )}
                    {cleanPhone && (
                      <a
                        href={`tel:${cleanPhone}`}
                        aria-label={`اتصال بـ ${p.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                      >
                        <Phone className="h-3 w-3" />
                      </a>
                    )}
                    {cleanPhone && (
                      <a
                        href={`https://wa.me/${cleanPhone}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`واتساب ${p.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(p)}
                      aria-label={`تعديل ${p.name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>تعديل</span>
                    </button>
                    {!isTaxPartyName(p.name) && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : p.id)}
                        aria-label={`حذف ${p.name}`}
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
                      <div className="text-[10px] text-slate-500">رصيد سابق</div>
                      <div className="font-num font-bold text-slate-800">
                        {openingVal !== 0 ? formatBalanceLabel(openingVal) : '0'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">مدين (عليه)</div>
                      <div className="font-num font-bold text-red-700">{formatNum(debitTotal)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">دائن (له)</div>
                      <div className="font-num font-bold text-emerald-700">
                        {formatNum(creditTotal)}
                      </div>
                    </div>
                  </div>
                )}

                {isConfirmingDelete && (
                  <div className="no-print border-t border-red-200 bg-red-50 px-4 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-red-900">
                        نقل حساب ({p.name}) إلى سلة المحذوفات؟
                        {linkedCount > 0 && ` (${linkedCount} حركة مرتبطة ستبقى بالسجل)`}
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(p)}
                          className="rounded-lg bg-red-700 px-3 py-1 font-bold text-white"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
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
          })}
        </div>
      )}

      <BottomBalanceBar
        creditTotal={totals.totalCredit}
        debitTotal={totals.totalDebit}
        fabLabel="إضافة حساب جديد"
        onFabClick={handleOpenCreate}
        onPrint={() => (onPrint ? onPrint('الحسابات والأرصدة') : window.print())}
      />

      <QuickPartyModal
        open={modalOpen}
        state={state}
        editingParty={editingParty}
        defaultType={
          typeFilter === 'عميل' || typeFilter === 'مورد' || typeFilter === 'حسابات أخرى'
            ? typeFilter
            : 'عميل'
        }
        onClose={() => {
          setModalOpen(false);
          setEditingParty(null);
        }}
        onUpdateState={onUpdateState}
        onSaved={(party, mode) =>
          setFeedback(
            mode === 'edit'
              ? `تم تحديث بيانات الحساب (${party.name}) بنجاح.`
              : `تمت إضافة الحساب (${party.name}) ضمن فرع (${party.type}) بنجاح.`
          )
        }
      />
    </div>
  );
};
