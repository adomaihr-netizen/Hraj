import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Maximize2,
  Receipt,
  RotateCcw,
  Search,
  Send,
  Wallet,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppState, CustomerInvoice, JournalEntry, Party, PartyType, SupplierSession, Voucher } from '../types/accounting';
import {
  buildDetailedStatement,
  buildPartyBalancesMap,
  formatBalanceLabel,
  formatDisplayDate,
  formatNum,
  getInvoiceRemaining,
  getPartyCreditSettlementContext,
  getPartyNetBalance,
  getPartyOpeningRemaining,
  getSessionRemaining,
  looseArabicIncludes,
  normalizeArabicSearch,
  normalizePartyName,
  round2,
  type PeriodPreset,
} from '../lib/accounting';
import { MOVEMENT_COLORS, inferMovementColorKey } from '../lib/movementColors';
import { renderStatementShareImageBlob, shareOrDownloadPng } from '../lib/shareImage';
import { CreditSettlementModal } from './CreditSettlementModal';
import { PartyAutocomplete } from './PartyAutocomplete';
import { PeriodFilterBar } from './PeriodFilterBar';
import { ScreenToolbar } from './ScreenToolbar';
import { FloatingPrintButton } from './FloatingPrintButton';

interface StatementScreenProps {
  state: AppState;
  onUpdateState?: (next: AppState) => void;
  onOpenInvoice: (inv: CustomerInvoice) => void;
  onOpenSession: (sess: SupplierSession) => void;
  onOpenVoucher: (vouch: Voucher) => void;
  onOpenJournal?: (entry: JournalEntry) => void;
  initialPartyName?: string | null;
  initialTab?: 'remaining' | 'totals' | 'custom';
  onPrint?: (title?: string) => void;
  onSendCustomer?: (target: {
    customerName: string;
    invoice?: CustomerInvoice | null;
    initialFormat?: 'text' | 'image';
  }) => void;
  onOpenQuickVoucher?: (partyName?: string, kind?: 'قبض' | 'صرف') => void;
}

interface ZoomableStatementViewportProps {
  resetKey: string;
  autoFitWide?: boolean;
  children: React.ReactNode;
}

const MAX_ZOOM = 2.2;
const MIN_READABLE_ZOOM = 0.45;

const ZoomableStatementViewport: React.FC<ZoomableStatementViewportProps> = ({
  resetKey,
  autoFitWide = false,
  children,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [naturalWidth, setNaturalWidth] = useState(0);
  const [scale, setScale] = useState(1);
  const [userAdjusted, setUserAdjusted] = useState(false);

  const scaleRef = useRef(1);
  scaleRef.current = scale;

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startScale: number;
  }>({ active: false, startDist: 0, startScale: 1 });

  const measureContainer = useCallback(() => {
    const outer = outerRef.current;
    if (!outer) return;
    setContainerWidth(outer.clientWidth);
  }, []);

  const measureNaturalWidth = useCallback(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    setContainerWidth(outer.clientWidth);

    const tableEl = inner.querySelector('table');
    const target = tableEl || inner;
    const rectW = target.getBoundingClientRect().width;
    const curScale = scaleRef.current || 1;
    const unscaledRectW = rectW > 0 ? Math.round(rectW / curScale) : 0;
    const nWidth = Math.max(target.offsetWidth || 0, unscaledRectW);
    if (nWidth > 0) {
      setNaturalWidth(nWidth);
    }
  }, []);

  useLayoutEffect(() => {
    setUserAdjusted(false);
    setScale(1);
    scaleRef.current = 1;
    setNaturalWidth(0);
    const id = requestAnimationFrame(() => measureNaturalWidth());
    return () => cancelAnimationFrame(id);
  }, [measureNaturalWidth, resetKey]);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureContainer());
    ro.observe(outer);
    return () => ro.disconnect();
  }, [measureContainer]);

  // Base fit limit: fits 100% of columns cleanly without shrinking into unreadable microscopic stripes
  const minFitScale = useMemo(() => {
    if (containerWidth <= 0 || naturalWidth <= 0) return 1;
    if (naturalWidth <= containerWidth) return 1;
    return Math.max(
      MIN_READABLE_ZOOM,
      Math.floor(((containerWidth - 4) / naturalWidth) * 100) / 100
    );
  }, [containerWidth, naturalWidth]);

  useEffect(() => {
    if (autoFitWide && !userAdjusted && minFitScale < 0.99) {
      setScale(minFitScale);
    } else {
      setScale((prev) => Math.min(MAX_ZOOM, Math.max(minFitScale, prev)));
    }
  }, [autoFitWide, userAdjusted, minFitScale]);

  const clampScale = useCallback(
    (next: number) => Math.min(MAX_ZOOM, Math.max(minFitScale, Math.round(next * 100) / 100)),
    [minFitScale]
  );

  // Non-passive touch listeners so two-finger pinch zooms smoothly without RTL coordinate jumps
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const getDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        pinchRef.current = {
          active: true,
          startDist: getDist(e.touches[0], e.touches[1]),
          startScale: scaleRef.current,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current.active && pinchRef.current.startDist > 0) {
        e.preventDefault();
        const dist = getDist(e.touches[0], e.touches[1]);
        const next = pinchRef.current.startScale * (dist / pinchRef.current.startDist);
        setUserAdjusted(true);
        setScale(clampScale(next));
      } else if (pinchRef.current.active && e.touches.length === 1) {
        // Ignore single-finger remainder right after lifting one pinch finger
        e.preventDefault();
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        pinchRef.current.active = false;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [clampScale]);

  const canFitOut = minFitScale < 0.99;
  const isScaled = Math.abs(scale - 1) > 0.005;

  return (
    <div className="space-y-2">
      {/* Sticky Zoom Control Bar */}
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-xs shadow-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setUserAdjusted(true);
              setScale((s) => clampScale(s - 0.1));
            }}
            disabled={scale <= minFitScale + 0.005}
            aria-label="تصغير العرض"
            title="تصغير العرض"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="font-num min-w-[46px] text-center font-bold text-slate-800">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setUserAdjusted(true);
              setScale((s) => clampScale(s + 0.1));
            }}
            disabled={scale >= MAX_ZOOM - 0.005}
            aria-label="تكبير العرض"
            title="تكبير العرض"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {canFitOut && (
            <button
              type="button"
              onClick={() => {
                setUserAdjusted(true);
                setScale(minFitScale);
              }}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                Math.abs(scale - minFitScale) < 0.02
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>إظهار كامل الكشف</span>
            </button>
          )}
          {isScaled && (
            <button
              type="button"
              onClick={() => {
                setUserAdjusted(true);
                setScale(1);
              }}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3 w-3" />
              <span>100%</span>
            </button>
          )}
        </div>
      </div>

      {/* Native RTL Scroll Container using crisp CSS zoom */}
      <div
        ref={outerRef}
        className="w-full overflow-x-auto touch-pan-x touch-pan-y"
      >
        <div
          ref={innerRef}
          dir="rtl"
          className="print-zoom-inner w-full"
          style={isScaled ? { zoom: scale } : undefined}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export const StatementScreen: React.FC<StatementScreenProps> = ({
  state,
  onUpdateState,
  onOpenInvoice,
  onOpenSession,
  onOpenVoucher,
  onOpenJournal,
  initialPartyName,
  initialTab,
  onPrint,
  onSendCustomer,
  onOpenQuickVoucher,
}) => {
  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);
  const [selectedTypes, setSelectedTypes] = useState<PartyType[]>(['عميل']);
  const [tab, setTab] = useState<'remaining' | 'totals' | 'custom'>(initialTab || 'remaining');

  const toggleSelectedType = (type: PartyType) => {
    setSelectedTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  // Custom / Unified Filter Bar state
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('all');
  const [searchName, setSearchName] = useState('');
  const [exactParty, setExactParty] = useState(false);
  const [fromISO, setFromISO] = useState('');
  const [toISO, setToISO] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [includePrevBalance, setIncludePrevBalance] = useState(true);
  const [customMode, setCustomMode] = useState<'detailed' | 'summary'>('detailed');
  const [searchOpen, setSearchOpen] = useState(false);
  const [showOwnerDetails, setShowOwnerDetails] = useState(false);
  const [hideZeroOrCreditAccounts, setHideZeroOrCreditAccounts] = useState(false);
  const [creditSettleTarget, setCreditSettleTarget] = useState<{
    partyName: string;
    role: 'customer' | 'supplier';
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const openPartyCustom = (name: string) => {
    setSearchName(name);
    setExactParty(true);
    setPreset('all');
    setFromISO('');
    setToISO('');
    setCustomMode('detailed');
    setTab('custom');
  };

  useEffect(() => {
    if (initialPartyName) {
      openPartyCustom(initialPartyName);
    } else if (initialTab) {
      setTab(initialTab);
      if (initialTab === 'custom') {
        setSearchName('');
        setExactParty(false);
      }
    }
  }, [initialPartyName, initialTab]);

  // Combined autocomplete pool across customers, suppliers & other accounts (including virtual names from records)
  const allSearchParties = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of state.parties) {
      map.set(normalizeArabicSearch(p.name), p);
    }
    for (const inv of state.invoices) {
      const n = normalizePartyName(inv.customerName);
      const key = normalizeArabicSearch(n);
      if (n && !map.has(key)) {
        map.set(key, {
          id: `virt_c_${key}`,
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
      const key = normalizeArabicSearch(n);
      if (n && !map.has(key)) {
        map.set(key, {
          id: `virt_s_${key}`,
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
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [state.parties, state.invoices, state.supplierSessions]);

  // When selecting an account in search: keep the active tab (especially 'remaining'!) and auto-ensure its type is checked
  const handleSelectAccountInSearch = (name: string) => {
    const norm = normalizeArabicSearch(name);
    setSearchName(name);
    setExactParty(true);

    if (tab === 'remaining' || tab === 'totals') {
      const matchedParty = state.parties.find((p) => normalizeArabicSearch(p.name) === norm);
      const hasCust =
        state.invoices.some((i) => normalizeArabicSearch(i.customerName) === norm) ||
        matchedParty?.type === 'عميل';
      const hasSupp =
        state.supplierSessions.some((s) => normalizeArabicSearch(s.supplierName) === norm) ||
        matchedParty?.type === 'مورد';
      const isOther = matchedParty?.type === 'حسابات أخرى';

      setSelectedTypes((prev) => {
        const next = new Set(prev);
        if (hasCust) next.add('عميل');
        if (hasSupp) next.add('مورد');
        if (isOther) next.add('حسابات أخرى');
        return Array.from(next);
      });
    }
  };

  const clearSelectedSearch = () => {
    setSearchName('');
    setExactParty(false);
  };

  const selectedTypesLabel =
    selectedTypes.length === 0
      ? 'بدون تحديد'
      : selectedTypes
          .map((t) => (t === 'عميل' ? 'العملاء' : t === 'مورد' ? 'الموردين' : 'حسابات أخرى'))
          .join(' + ');

  const inferVoucherKindForSearch = (): 'قبض' | 'صرف' => {
    const clean = normalizeArabicSearch(searchName);
    if (!clean) return 'قبض';
    const matched = state.parties.find((p) => normalizeArabicSearch(p.name) === clean);
    if (matched?.type === 'مورد') return 'صرف';
    if (
      !matched &&
      state.supplierSessions.some((s) => normalizeArabicSearch(s.supplierName) === clean)
    ) {
      return 'صرف';
    }
    return 'قبض';
  };

  const handleShare = async () => {
    const detailed = buildDetailedStatement(state, {
      nameQuery: searchName,
      exactParty,
      fromISO,
      toISO,
      hideSensitiveDetails: true,
    });
    const title = searchName ? `كشف حساب: ${searchName}` : `كشف حساب (${selectedTypesLabel})`;
    const lines = [
      title,
      `رصيد سابق: ${formatBalanceLabel(detailed.prevBalance)}`,
      `المبيعات (عليه): ${formatNum(detailed.totalDebits)}`,
      `إجمالي سندات القبض والقيود الدائنة: ${formatNum(detailed.totalReceipts)}`,
      `إجمالي سندات الصرف والقيود المدينة: ${formatNum(detailed.totalPayments)}`,
      `الخصومات: ${formatNum(detailed.totalDiscounts)}`,
      `الرصيد النهائي: ${formatBalanceLabel(detailed.finalBalance)}`,
    ];
    if (detailed.rows.length > 0) {
      lines.push('--- الحركات ---');
      for (const r of detailed.rows.slice(0, 25)) {
        lines.push(
          `${r.date} | ${r.kindLabel} | ${r.partyName}${r.description ? ` (${r.description})` : ''} | الرصيد: ${formatBalanceLabel(r.runningBalance)}`
        );
      }
    }
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return;
      }
    } catch {
      // Fallback
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('تم نسخ الكشف للمشاركة بنجاح.');
    } catch {
      setFeedback('تعذر النسخ التلقائي، يمكنك استخدام زر الطباعة.');
    }
  };

  const handleShareStatementImage = async (targetPartyName: string) => {
    const cleanTarget = normalizePartyName(targetPartyName);
    if (!cleanTarget) return;
    if (onSendCustomer) {
      onSendCustomer({ customerName: cleanTarget, initialFormat: 'image' });
      return;
    }
    try {
      const detailed = buildDetailedStatement(state, {
        nameQuery: cleanTarget,
        exactParty: true,
        fromISO,
        toISO,
        hideSensitiveDetails: true,
      });
      const blob = await renderStatementShareImageBlob(state, {
        partyName: cleanTarget,
        rows: detailed.rows,
      });
      const res = await shareOrDownloadPng(
        blob,
        `كشف_حساب_${cleanTarget}.png`,
        `كشف حساب: ${cleanTarget}`,
        `كشف حساب ${cleanTarget}`
      );
      setFeedback(
        res === 'shared'
          ? 'تم فتح المشاركة لإرسال صورة الكشف.'
          : 'تم تنزيل صورة كشف الحساب بنجاح.'
      );
    } catch {
      setFeedback('تعذر إنشاء صورة الكشف.');
    }
  };

  const matchesSearchFilter = (candidateName: string): boolean => {
    const q = searchName.trim();
    if (!q) return true;
    if (exactParty) {
      return normalizeArabicSearch(candidateName) === normalizeArabicSearch(q);
    }
    return looseArabicIncludes(candidateName, q);
  };

  // ==================== Tab 1: Matrix (5-column Excel-style wrapped grid) ====================
  const renderMatrix = () => {
    if (selectedTypes.length === 0) {
      return (
        <div className="rounded-2xl border-2 border-slate-300 bg-white p-6 text-center text-sm font-semibold text-slate-600">
          الرجاء وضع علامة صح على خيار واحد على الأقل (العملاء / الموردين / حسابات أخرى) لعرض الفواتير المتبقية.
        </div>
      );
    }

    const showCust = selectedTypes.includes('عميل');
    const showSupp = selectedTypes.includes('مورد');
    const showOther = selectedTypes.includes('حسابات أخرى');
    const multiSections = selectedTypes.length > 1;

    const renderCustomerMatrixSection = () => {
      const custMap = new Map<string, string>();
      for (const p of state.parties) {
        if (p.type !== 'عميل') continue;
        const k = normalizeArabicSearch(p.name);
        if (k && !custMap.has(k)) custMap.set(k, p.name);
      }
      for (const i of state.invoices) {
        const k = normalizeArabicSearch(i.customerName);
        if (k && !custMap.has(k)) custMap.set(k, i.customerName);
      }
      const customerNames = Array.from(custMap.values()).filter(matchesSearchFilter);

      type MatrixCell =
        | { kind: 'invoice'; date: string; amount: number; splitFrom?: string; invoice: CustomerInvoice }
        | { kind: 'opening'; date: string; amount: number; party: Party };

      const activeRows: Array<{
        name: string;
        cells: MatrixCell[];
        totalRem: number;
        netBal: number;
        availableCredit: number;
      }> = [];
      const creditCandidates: Array<{
        name: string;
        netBal: number;
        totalRem: number;
        availableCredit: number;
      }> = [];
      let maxCells = 1;

      for (const name of customerNames) {
        const key = normalizeArabicSearch(name);
        const party = state.parties.find((p) => normalizeArabicSearch(p.name) === key);
        const cells: MatrixCell[] = [];
        if (party && getPartyOpeningRemaining(party) > 0) {
          cells.push({
            kind: 'opening',
            date: party.openingDate || '',
            amount: getPartyOpeningRemaining(party),
            party,
          });
        }
        const openInvs = state.invoices
          .filter((i) => normalizeArabicSearch(i.customerName) === key && getInvoiceRemaining(i) > 0)
          .sort((a, b) => a.date.localeCompare(b.date));
        for (const inv of openInvs) {
          cells.push({
            kind: 'invoice',
            date: inv.date,
            amount: getInvoiceRemaining(inv),
            splitFrom: inv.splitFrom,
            invoice: inv,
          });
        }
        const totalRem = round2(cells.reduce((s, c) => s + c.amount, 0));
        if (totalRem > 0 && cells.length > 0) {
          const netBal = getPartyNetBalance(state, name);
          const creditCtx = getPartyCreditSettlementContext(state, name, 'customer');
          const availableCredit = creditCtx.totalAvailableCredit;
          if (netBal <= 0 || availableCredit > 0) {
            creditCandidates.push({ name, netBal, totalRem, availableCredit });
          }
          if (hideZeroOrCreditAccounts && netBal <= 0) {
            continue;
          }
          activeRows.push({ name, cells, totalRem, netBal, availableCredit });
          if (cells.length > maxCells) maxCells = cells.length;
        }
      }

      if (activeRows.length === 0) {
        return (
          <div className="space-y-3">
            {creditCandidates.length > 0 && onUpdateState && (
              <div className="no-print rounded-2xl border border-emerald-300 bg-emerald-50/80 p-3 space-y-2">
                <div className="text-xs font-extrabold text-emerald-950">
                  حسابات رصيدها صفر أو لها رصيد دائن/افتتاحي مع فواتير متبقية ({creditCandidates.length}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {creditCandidates.map((c) => (
                    <button
                      key={`cc_empty_${c.name}`}
                      type="button"
                      onClick={() => setCreditSettleTarget({ partyName: c.name, role: 'customer' })}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                    >
                      <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                      <span>
                        {c.name} ({c.netBal === 0 ? 'رصيده 0' : formatBalanceLabel(c.netBal)})
                        {c.availableCredit > 0 ? ` — اختيار المسدد (${formatNum(c.availableCredit)})` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2 rounded-2xl border-2 border-slate-300 bg-white p-5 text-center text-sm text-slate-600">
              <p className="font-semibold">
                {searchName.trim()
                  ? `لا توجد فواتير متبقية مفتوحة للعميل (${searchName}) حالياً.`
                  : 'لا توجد فواتير متبقية على العملاء حالياً.'}
              </p>
              {searchName.trim() && !multiSections && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openPartyCustom(searchName.trim())}
                    className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                  >
                    عرض الكشف التفصيلي لـ {searchName}
                  </button>
                  <button
                    type="button"
                    onClick={clearSelectedSearch}
                    className="rounded-xl border-2 border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    عرض كل الحسابات
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      }

      const slotsPerRow = exactParty ? Math.min(5, Math.max(1, maxCells)) : 5;

      return (
        <div className="space-y-2">
          {creditCandidates.length > 0 && onUpdateState && (
            <div className="no-print rounded-2xl border border-emerald-300 bg-emerald-50/80 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-emerald-950">
                    حسابات رصيدها صفر أو لها رصيد دائن/افتتاحي مع فواتير ظاهرة ({creditCandidates.length})
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    اضغط على أي حساب لاختيار الفواتير المتبقية التي تم تسديدها كرصيد دائن وإزالتها من الكشف
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {creditCandidates.map((c) => (
                  <button
                    key={`cc_${c.name}`}
                    type="button"
                    onClick={() => setCreditSettleTarget({ partyName: c.name, role: 'customer' })}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 shadow-2xs hover:bg-emerald-100"
                  >
                    <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                    <span>
                      {c.name} · {c.netBal === 0 ? 'صافي 0' : formatBalanceLabel(c.netBal)}
                      {c.availableCredit > 0 ? ` | تصفية (${formatNum(c.availableCredit)})` : ' | مراجعة'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {multiSections && (
            <h3 className="text-xs font-extrabold text-blue-900 px-1">
              الفواتير المتبقية — العملاء
            </h3>
          )}
          <ZoomableStatementViewport
            autoFitWide
            resetKey={`cust_${slotsPerRow}_${activeRows.length}_${exactParty ? searchName : 'all'}_${hideZeroOrCreditAccounts}`}
          >
            <div className="w-full overflow-hidden rounded-2xl border-2 border-slate-700 bg-white shadow-sm">
              <table
                className={`w-full border-collapse text-center text-xs sm:text-sm font-bold ${
                  slotsPerRow <= 2 ? 'min-w-[300px]' : 'min-w-[430px]'
                }`}
              >
                <thead>
                  <tr className="bg-blue-700 text-white text-xs">
                    <th className="w-[22%] border border-slate-600 px-2 py-2 font-bold">العميل</th>
                    <th colSpan={slotsPerRow} className="border border-slate-600 px-2 py-2 font-bold">
                      الفواتير المتبقية (التاريخ والمبلغ)
                    </th>
                    <th className="w-[15%] border border-slate-600 px-2 py-2 font-bold">الإجمالي</th>
                  </tr>
                </thead>
                {activeRows.map((row) => {
                  const totalBands = Math.max(1, Math.ceil(row.cells.length / slotsPerRow));
                  const rowSpan = totalBands * 2;

                  return (
                    <tbody
                      key={row.name}
                      data-print-group="block"
                      className="border-b-2 border-slate-700"
                    >
                      {Array.from({ length: totalBands }).map((_, bandIdx) => {
                        const slice = row.cells.slice(
                          bandIdx * slotsPerRow,
                          (bandIdx + 1) * slotsPerRow
                        );
                        const isLastBand = bandIdx === totalBands - 1;

                        return (
                          <React.Fragment key={bandIdx}>
                            <tr>
                              {bandIdx === 0 && (
                                <td
                                  rowSpan={rowSpan}
                                  className="border-l-2 border-slate-700 bg-white px-2 py-1.5 text-xs sm:text-sm font-bold text-slate-900 align-middle"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSearchName(row.name);
                                      setExactParty(true);
                                    }}
                                    className="hover:text-blue-700 hover:underline leading-snug"
                                    title="اضغط لعرض جدول هذا الحساب فقط"
                                  >
                                    {row.name}
                                  </button>
                                  {(row.netBal <= 0 || row.availableCredit > 0) && (
                                    <div className="no-print mt-1 text-[10px] font-bold text-emerald-800">
                                      {row.netBal === 0
                                        ? 'الرصيد الصافي: 0'
                                        : row.netBal < 0
                                          ? `له رصيد دائن: ${formatNum(Math.abs(row.netBal))}`
                                          : `رصيد دائن للتسوية: ${formatNum(row.availableCredit)}`}
                                    </div>
                                  )}
                                  {row.availableCredit > 0 && onUpdateState && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCreditSettleTarget({
                                          partyName: row.name,
                                          role: 'customer',
                                        });
                                      }}
                                      className="no-print mx-auto mt-1 flex items-center justify-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                                      title="اختيار الفواتير المسددة من الرصيد الدائن أو الافتتاحي"
                                    >
                                      <Wallet className="h-2.5 w-2.5" />
                                      <span>تصفية من الرصيد</span>
                                    </button>
                                  )}
                                  {onSendCustomer && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onSendCustomer({ customerName: row.name });
                                      }}
                                      className="no-print mx-auto mt-1 flex items-center justify-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                                      title="إرسال المبالغ والفواتير المتبقية للعميل"
                                    >
                                      <Send className="h-2.5 w-2.5" />
                                      <span>إرسال</span>
                                    </button>
                                  )}
                                </td>
                              )}

                              {Array.from({ length: slotsPerRow }).map((__, colIdx) => {
                                const cell = slice[colIdx];
                                return (
                                  <td
                                    key={colIdx}
                                    dir="ltr"
                                    className={`font-num whitespace-nowrap border border-slate-400 bg-slate-200/80 px-1 py-0.5 text-[9px] sm:text-[10px] font-semibold tracking-tight leading-tight text-slate-700 ${
                                      bandIdx > 0 ? 'border-t border-dashed border-t-slate-400' : ''
                                    }`}
                                  >
                                    {cell ? (cell.kind === 'opening' ? 'سابق' : formatDisplayDate(cell.date)) : ''}
                                  </td>
                                );
                              })}

                              {bandIdx === 0 && (
                                <td
                                  rowSpan={rowSpan}
                                  className="font-num border-r-2 border-slate-700 bg-amber-50 px-2 py-1.5 text-xs sm:text-sm font-extrabold text-red-700 whitespace-nowrap align-middle"
                                >
                                  {formatNum(row.totalRem)}
                                </td>
                              )}
                            </tr>

                            <tr>
                              {Array.from({ length: slotsPerRow }).map((__, colIdx) => {
                                const cell = slice[colIdx];
                                const bottomBorder = isLastBand
                                  ? 'border-b-2 border-b-slate-700'
                                  : 'border-b border-slate-400';

                                if (!cell) {
                                  return (
                                    <td
                                      key={colIdx}
                                      className={`border border-slate-400 bg-white px-1.5 py-1.5 ${bottomBorder}`}
                                    />
                                  );
                                }
                                if (cell.kind === 'opening') {
                                  return (
                                    <td
                                      key={colIdx}
                                      onClick={() => openPartyCustom(row.name)}
                                      className={`font-num cursor-pointer border border-slate-400 bg-white px-1.5 py-1.5 text-amber-800 hover:bg-amber-50 whitespace-nowrap ${bottomBorder}`}
                                      title="رصيد سابق - اضغط لعرض الكشف"
                                    >
                                      {formatNum(cell.amount)}
                                    </td>
                                  );
                                }
                                return (
                                  <td
                                    key={colIdx}
                                    onClick={() => onOpenInvoice(cell.invoice)}
                                    className={`font-num cursor-pointer border border-slate-400 bg-white px-1.5 py-1.5 text-slate-900 hover:bg-blue-50 whitespace-nowrap ${bottomBorder}`}
                                    title="اضغط لعرض تفاصيل الفاتورة"
                                  >
                                    {formatNum(cell.amount)}
                                  </td>
                                );
                              })}
                            </tr>
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </ZoomableStatementViewport>
        </div>
      );
    };

    const renderSupplierMatrixSection = () => {
      const supMap = new Map<string, string>();
      for (const p of state.parties) {
        if (p.type !== 'مورد') continue;
        const k = normalizeArabicSearch(p.name);
        if (k && !supMap.has(k)) supMap.set(k, p.name);
      }
      for (const s of state.supplierSessions) {
        const k = normalizeArabicSearch(s.supplierName);
        if (k && !supMap.has(k)) supMap.set(k, s.supplierName);
      }
      const supplierNames = Array.from(supMap.values()).filter(matchesSearchFilter);

      const activeSupRows: Array<{
        name: string;
        sessions: SupplierSession[];
        totalRem: number;
        netBal: number;
        availableCredit: number;
      }> = [];
      const supCreditCandidates: Array<{
        name: string;
        netBal: number;
        availableCredit: number;
      }> = [];
      let maxSupCells = 1;

      for (const name of supplierNames) {
        const key = normalizeArabicSearch(name);
        const openSess = state.supplierSessions
          .filter(
            (s) => normalizeArabicSearch(s.supplierName) === key && getSessionRemaining(s) > 0
          )
          .sort((a, b) => a.date.localeCompare(b.date));
        const totalRem = round2(openSess.reduce((s, x) => s + getSessionRemaining(x), 0));
        if (totalRem > 0 && openSess.length > 0) {
          const netBal = getPartyNetBalance(state, name);
          const creditCtx = getPartyCreditSettlementContext(state, name, 'supplier');
          const availableCredit = creditCtx.totalAvailableCredit;
          if (netBal >= 0 || availableCredit > 0) {
            supCreditCandidates.push({ name, netBal, availableCredit });
          }
          if (hideZeroOrCreditAccounts && netBal >= 0) {
            continue;
          }
          activeSupRows.push({ name, sessions: openSess, totalRem, netBal, availableCredit });
          if (openSess.length > maxSupCells) maxSupCells = openSess.length;
        }
      }

      if (activeSupRows.length === 0) {
        return (
          <div className="space-y-3">
            {supCreditCandidates.length > 0 && onUpdateState && (
              <div className="no-print rounded-2xl border border-amber-300 bg-amber-50/80 p-3 space-y-2">
                <div className="text-xs font-extrabold text-amber-950">
                  موردون رصيدهم صفر أو لديهم دفعات مقدمة/سابقة مع فواتير مفتوحة ({supCreditCandidates.length}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {supCreditCandidates.map((c) => (
                    <button
                      key={`sc_empty_${c.name}`}
                      type="button"
                      onClick={() => setCreditSettleTarget({ partyName: c.name, role: 'supplier' })}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <Wallet className="h-3.5 w-3.5 text-amber-700" />
                      <span>
                        {c.name} ({c.netBal === 0 ? 'صافي 0' : formatBalanceLabel(c.netBal)})
                        {c.availableCredit > 0 ? ` — تصفية (${formatNum(c.availableCredit)})` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2 rounded-2xl border-2 border-slate-300 bg-white p-5 text-center text-sm text-slate-600">
              <p className="font-semibold">
                {searchName.trim()
                  ? `لا توجد مستحقات مفتوحة لحساب المورد (${searchName}) حالياً.`
                  : 'لا توجد مستحقات متبقية للموردين حالياً.'}
              </p>
              {searchName.trim() && !multiSections && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openPartyCustom(searchName.trim())}
                    className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                  >
                    عرض الكشف التفصيلي لـ {searchName}
                  </button>
                  <button
                    type="button"
                    onClick={clearSelectedSearch}
                    className="rounded-xl border-2 border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    عرض كل الحسابات
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      }

      const supSlotsPerRow = exactParty ? Math.min(5, Math.max(1, maxSupCells)) : 5;

      return (
        <div className="space-y-2">
          {supCreditCandidates.length > 0 && onUpdateState && (
            <div className="no-print rounded-2xl border border-amber-300 bg-amber-50/80 p-3 space-y-2">
              <div className="text-xs font-extrabold text-amber-950">
                موردون رصيدهم صفر أو لديهم رصيد مقدم/افتتاحي مع فواتير توريد مفتوحة ({supCreditCandidates.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {supCreditCandidates.map((c) => (
                  <button
                    key={`sc_${c.name}`}
                    type="button"
                    onClick={() => setCreditSettleTarget({ partyName: c.name, role: 'supplier' })}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    <Wallet className="h-3.5 w-3.5 text-amber-700" />
                    <span>
                      {c.name} · {c.netBal === 0 ? 'صافي 0' : formatBalanceLabel(c.netBal)}
                      {c.availableCredit > 0 ? ` | تصفية (${formatNum(c.availableCredit)})` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {multiSections && (
            <h3 className="text-xs font-extrabold text-amber-900 px-1">
              الفواتير المتبقية — الموردين
            </h3>
          )}
          <ZoomableStatementViewport
            autoFitWide
            resetKey={`supp_${supSlotsPerRow}_${activeSupRows.length}_${exactParty ? searchName : 'all'}_${hideZeroOrCreditAccounts}`}
          >
            <div className="w-full overflow-hidden rounded-2xl border-2 border-slate-700 bg-white shadow-sm">
              <table
                className={`w-full border-collapse text-center text-xs sm:text-sm font-bold ${
                  supSlotsPerRow <= 2 ? 'min-w-[300px]' : 'min-w-[430px]'
                }`}
              >
                <thead>
                  <tr className="bg-blue-700 text-white text-xs">
                    <th className="w-[22%] border border-slate-600 px-2 py-2 font-bold">المورد</th>
                    <th colSpan={supSlotsPerRow} className="border border-slate-600 px-2 py-2 font-bold">
                      الفواتير المتبقية (التاريخ والمبلغ)
                    </th>
                    <th className="w-[15%] border border-slate-600 px-2 py-2 font-bold">الإجمالي</th>
                  </tr>
                </thead>
                {activeSupRows.map((row) => {
                  const totalBands = Math.max(1, Math.ceil(row.sessions.length / supSlotsPerRow));
                  const rowSpan = totalBands * 2;

                  return (
                    <tbody
                      key={row.name}
                      data-print-group="block"
                      className="border-b-2 border-slate-700"
                    >
                      {Array.from({ length: totalBands }).map((_, bandIdx) => {
                        const slice = row.sessions.slice(
                          bandIdx * supSlotsPerRow,
                          (bandIdx + 1) * supSlotsPerRow
                        );
                        const isLastBand = bandIdx === totalBands - 1;

                        return (
                          <React.Fragment key={bandIdx}>
                            <tr>
                              {bandIdx === 0 && (
                                <td
                                  rowSpan={rowSpan}
                                  className="border-l-2 border-slate-700 bg-white px-2 py-1.5 text-xs sm:text-sm font-bold text-slate-900 align-middle"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSearchName(row.name);
                                      setExactParty(true);
                                    }}
                                    className="hover:text-blue-700 hover:underline leading-snug"
                                    title="اضغط لعرض جدول هذا الحساب فقط"
                                  >
                                    {row.name}
                                  </button>
                                  {(row.netBal >= 0 || row.availableCredit > 0) && (
                                    <div className="no-print mt-1 text-[10px] font-bold text-amber-800">
                                      {row.netBal === 0
                                        ? 'الرصيد الصافي: 0'
                                        : row.netBal > 0
                                          ? `عليه رصيد: ${formatNum(row.netBal)}`
                                          : `متاح للتسوية: ${formatNum(row.availableCredit)}`}
                                    </div>
                                  )}
                                  {row.availableCredit > 0 && onUpdateState && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCreditSettleTarget({
                                          partyName: row.name,
                                          role: 'supplier',
                                        });
                                      }}
                                      className="no-print mx-auto mt-1 flex items-center justify-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                                    >
                                      <Wallet className="h-2.5 w-2.5" />
                                      <span>تصفية من الرصيد</span>
                                    </button>
                                  )}
                                </td>
                              )}

                              {Array.from({ length: supSlotsPerRow }).map((__, colIdx) => {
                                const sess = slice[colIdx];
                                return (
                                  <td
                                    key={colIdx}
                                    dir="ltr"
                                    className={`font-num whitespace-nowrap border border-slate-400 bg-slate-200/80 px-1 py-0.5 text-[9px] sm:text-[10px] font-semibold tracking-tight leading-tight text-slate-700 ${
                                      bandIdx > 0 ? 'border-t border-dashed border-t-slate-400' : ''
                                    }`}
                                  >
                                    {sess ? formatDisplayDate(sess.date) : ''}
                                  </td>
                                );
                              })}

                              {bandIdx === 0 && (
                                <td
                                  rowSpan={rowSpan}
                                  className="font-num border-r-2 border-slate-700 bg-amber-50 px-2 py-1.5 text-xs sm:text-sm font-extrabold text-red-700 whitespace-nowrap align-middle"
                                >
                                  {formatNum(row.totalRem)}
                                </td>
                              )}
                            </tr>

                            <tr>
                              {Array.from({ length: supSlotsPerRow }).map((__, colIdx) => {
                                const sess = slice[colIdx];
                                const bottomBorder = isLastBand
                                  ? 'border-b-2 border-b-slate-700'
                                  : 'border-b border-slate-400';

                                if (!sess) {
                                  return (
                                    <td
                                      key={colIdx}
                                      className={`border border-slate-400 bg-white px-1.5 py-1.5 ${bottomBorder}`}
                                    />
                                  );
                                }
                                return (
                                  <td
                                    key={colIdx}
                                    onClick={() => onOpenSession(sess)}
                                    className={`font-num cursor-pointer border border-slate-400 bg-white px-1.5 py-1.5 text-slate-900 hover:bg-blue-50 whitespace-nowrap ${bottomBorder}`}
                                  >
                                    {formatNum(getSessionRemaining(sess))}
                                  </td>
                                );
                              })}
                            </tr>
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </ZoomableStatementViewport>
        </div>
      );
    };

    const renderOtherAccountsMatrixSection = () => {
      const otherParties = state.parties
        .filter((p) => p.type === 'حسابات أخرى' && matchesSearchFilter(p.name))
        .map((p) => ({
          party: p,
          openRem: getPartyOpeningRemaining(p),
          netBal: getPartyNetBalance(state, p.name),
        }))
        .filter((x) => x.openRem > 0 || x.netBal !== 0);

      if (otherParties.length === 0) {
        return (
          <div className="rounded-2xl border-2 border-slate-300 bg-white p-5 text-center text-sm text-slate-600">
            <p className="font-semibold">لا توجد أرصدة متبقية في «حسابات أخرى» حالياً.</p>
          </div>
        );
      }

      return (
        <div className="space-y-2">
          {multiSections && (
            <h3 className="text-xs font-extrabold text-slate-800 px-1">
              الأرصدة المتبقية — حسابات أخرى
            </h3>
          )}
          <div className="overflow-hidden rounded-2xl border-2 border-slate-700 bg-white shadow-sm">
            <table className="w-full border-collapse text-center text-xs sm:text-sm font-bold">
              <thead>
                <tr className="bg-slate-800 text-white text-xs">
                  <th className="border border-slate-600 px-3 py-2 text-right">اسم الحساب</th>
                  <th className="border border-slate-600 px-3 py-2">الرصيد الافتتاحي المتبقي</th>
                  <th className="border border-slate-600 px-3 py-2">صافي الرصيد</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-slate-300">
                {otherParties.map(({ party, openRem, netBal }) => (
                  <tr
                    key={party.id}
                    onClick={() => openPartyCustom(party.name)}
                    className="cursor-pointer hover:bg-blue-50"
                  >
                    <td className="px-3 py-2.5 text-right text-slate-900">{party.name}</td>
                    <td className="font-num px-3 py-2.5 text-amber-800">
                      {openRem > 0 ? formatNum(openRem) : '-'}
                    </td>
                    <td
                      className={`font-num px-3 py-2.5 font-extrabold ${
                        netBal > 0 ? 'text-red-700' : netBal < 0 ? 'text-emerald-700' : 'text-slate-600'
                      }`}
                    >
                      {formatBalanceLabel(netBal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    };

    return (
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          <span className="text-slate-600">
            اضغط على أي مبلغ لفتح الفاتورة أو تعديلها
          </span>
          <label className="flex cursor-pointer select-none items-center gap-1.5 font-bold text-slate-800">
            <input
              type="checkbox"
              checked={hideZeroOrCreditAccounts}
              onChange={(e) => setHideZeroOrCreditAccounts(e.target.checked)}
              className="h-4 w-4 rounded border-slate-400 accent-blue-700"
            />
            <span>إخفاء حسابات رصيدها صفر أو دائن</span>
          </label>
        </div>
        {showCust && renderCustomerMatrixSection()}
        {showSupp && renderSupplierMatrixSection()}
        {showOther && renderOtherAccountsMatrixSection()}
      </div>
    );
  };

  // ==================== Tab 2: Totals ====================
  const renderTotals = () => {
    const showCust = selectedTypes.includes('عميل');
    const showSupp = selectedTypes.includes('مورد');
    const showOther = selectedTypes.includes('حسابات أخرى');
    const multiSections = selectedTypes.length > 1;

    if (selectedTypes.length === 0) {
      return (
        <div className="rounded-2xl border-2 border-slate-300 bg-white p-6 text-center text-sm text-slate-600 shadow-sm">
          <p className="font-bold text-slate-800">لم يتم تحديد أي فئة للعرض</p>
          <p className="mt-1 text-xs text-slate-500">
            ضع علامة صح (✓) على العملاء أو الموردين أو حسابات أخرى في الأعلى لعرض الإجماليات.
          </p>
        </div>
      );
    }

    const buildRowsForType = (targetType: PartyType) => {
      const nameMap = new Map<string, string>();
      for (const p of state.parties) {
        if (p.type !== targetType) continue;
        const k = normalizeArabicSearch(p.name);
        if (k && !nameMap.has(k)) nameMap.set(k, p.name);
      }
      if (targetType === 'عميل') {
        for (const i of state.invoices) {
          const k = normalizeArabicSearch(i.customerName);
          if (k && !nameMap.has(k)) nameMap.set(k, i.customerName);
        }
      } else if (targetType === 'مورد') {
        for (const s of state.supplierSessions) {
          const k = normalizeArabicSearch(s.supplierName);
          if (k && !nameMap.has(k)) nameMap.set(k, s.supplierName);
        }
      }
      const names = Array.from(nameMap.values()).filter(matchesSearchFilter);

      return names.map((name) => {
        const key = normalizeArabicSearch(name);
        const opening = round2(
          state.parties
            .filter((p) => normalizeArabicSearch(p.name) === key)
            .reduce((s, p) => s + (p.openingBalance || 0), 0)
        );
        const partyVouchers = state.vouchers.filter((v) => normalizeArabicSearch(v.partyName) === key);
        const voucherReceiptNet = round2(
          partyVouchers
            .filter((v) => v.kind === 'قبض')
            .reduce(
              (s, v) =>
                s +
                (v.amount || 0) +
                (v.discountAmount || 0) -
                (v.excessMode === 'discount' ? v.excessDiscount || 0 : 0),
              0
            )
        );
        const voucherPaymentNet = round2(
          partyVouchers
            .filter((v) => v.kind === 'صرف')
            .reduce(
              (s, v) =>
                s +
                (v.amount || 0) +
                (v.discountAmount || 0) -
                (v.excessMode === 'discount' ? v.excessDiscount || 0 : 0),
              0
            )
        );

        const journalDebit = round2(
          (state.journalEntries || [])
            .filter((j) => normalizeArabicSearch(j.fromPartyName) === key)
            .reduce((s, j) => s + (j.amount || 0), 0)
        );
        const journalCredit = round2(
          (state.journalEntries || [])
            .filter((j) => normalizeArabicSearch(j.toPartyName) === key)
            .reduce((s, j) => s + (j.amount || 0), 0)
        );

        if (targetType === 'عميل') {
          const custInvs = state.invoices.filter((i) => normalizeArabicSearch(i.customerName) === key);
          const invTotal = round2(custInvs.reduce((s, i) => s + i.total, 0));
          const settled = round2(voucherReceiptNet + journalCredit - voucherPaymentNet - journalDebit);
          const netBal = getPartyNetBalance(state, name);
          return { name, opening, total: invTotal, settled, netBal };
        }
        if (targetType === 'مورد') {
          const sessList = state.supplierSessions.filter(
            (s) => normalizeArabicSearch(s.supplierName) === key
          );
          const supTotal = round2(
            sessList.reduce((s, x) => s + (x.netSupp || 0) + (x.priorDebtApplied || 0), 0)
          );
          const settled = round2(voucherPaymentNet + journalDebit - voucherReceiptNet - journalCredit);
          const netBal = getPartyNetBalance(state, name);
          return { name, opening, total: supTotal, settled, netBal };
        }
        // حسابات أخرى
        const netBal = getPartyNetBalance(state, name);
        return {
          name,
          opening,
          total: round2(voucherPaymentNet + journalDebit),
          settled: round2(voucherReceiptNet + journalCredit),
          netBal,
        };
      });
    };

    const custRows = showCust ? buildRowsForType('عميل') : [];
    const suppRows = showSupp ? buildRowsForType('مورد') : [];
    const otherRows = showOther ? buildRowsForType('حسابات أخرى') : [];

    const totalAllSales = round2(state.invoices.reduce((s, i) => s + i.total, 0));
    const totalAllReceipts = round2(
      state.vouchers.filter((v) => v.kind === 'قبض').reduce((s, v) => s + v.amount, 0)
    );
    const totalAllPayments = round2(
      state.vouchers.filter((v) => v.kind === 'صرف').reduce((s, v) => s + v.amount, 0)
    );
    const totalCustRemaining = round2(
      custRows.reduce((s, r) => (r.netBal > 0 ? s + r.netBal : s), 0)
    );
    const totalSuppRemaining = round2(
      suppRows.reduce((s, r) => (r.netBal < 0 ? s + Math.abs(r.netBal) : s), 0)
    );

    const renderTotalsTable = (
      sectionTitle: string,
      nameHeader: string,
      totalHeader: string,
      settledHeader: string,
      rows: Array<{ name: string; opening: number; total: number; settled: number; netBal: number }>,
      keyPrefix: string
    ) => (
      <div className="space-y-2">
        {multiSections && (
          <h3 className="px-1 text-xs font-extrabold text-slate-800">{sectionTitle}</h3>
        )}
        <ZoomableStatementViewport
          autoFitWide
          resetKey={`totals_${keyPrefix}_${rows.length}_${exactParty ? searchName : 'all'}`}
        >
          <div className="overflow-hidden rounded-2xl border-2 border-slate-300 bg-white shadow-sm">
            <table className="w-full min-w-[520px] border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-blue-700 text-white">
                  <th className="px-3 py-2.5 text-right font-bold">{nameHeader}</th>
                  <th className="px-3 py-2.5 text-center font-bold">الرصيد السابق</th>
                  <th className="px-3 py-2.5 text-center font-bold">{totalHeader}</th>
                  <th className="px-3 py-2.5 text-center font-bold">{settledHeader}</th>
                  <th className="px-3 py-2.5 text-left font-bold">الرصيد الصافي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">
                      لا توجد حسابات مسجلة
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr
                      key={`${keyPrefix}_${r.name}`}
                      onClick={() => openPartyCustom(r.name)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/40"
                    >
                      <td className="px-3 py-3 font-bold text-slate-900">{r.name}</td>
                      <td className="font-num px-3 py-3 text-center text-slate-700">
                        {r.opening !== 0 ? formatBalanceLabel(r.opening) : '-'}
                      </td>
                      <td className="font-num px-3 py-3 text-center">{formatNum(r.total)}</td>
                      <td className="font-num px-3 py-3 text-center font-semibold text-emerald-700">
                        {formatNum(r.settled)}
                      </td>
                      <td
                        className={`font-num px-3 py-3 text-left font-extrabold ${
                          r.netBal > 0 ? 'text-red-700' : r.netBal < 0 ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {formatBalanceLabel(r.netBal)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </ZoomableStatementViewport>
      </div>
    );

    return (
      <div className="space-y-4">
        {showCust &&
          renderTotalsTable(
            'إجماليات العملاء',
            'اسم العميل',
            'إجمالي الفواتير',
            'المسدد والخصم',
            custRows,
            'cust'
          )}
        {showSupp &&
          renderTotalsTable(
            'إجماليات الموردين',
            'اسم المورد',
            'صافي التوريدات',
            'المسدد والخصم',
            suppRows,
            'supp'
          )}
        {showOther &&
          renderTotalsTable(
            'إجماليات حسابات أخرى',
            'اسم الحساب',
            'سندات الصرف',
            'سندات القبض',
            otherRows,
            'other'
          )}

        <div className="divide-y divide-slate-300 overflow-hidden rounded-2xl border-2 border-slate-300 bg-white text-sm font-semibold shadow-sm">
          <div className="flex justify-between px-4 py-3">
            <span>إجمالي المبيعات</span>
            <span className="font-num">{formatNum(totalAllSales)}</span>
          </div>
          <div className="flex justify-between bg-emerald-50/70 px-4 py-3 text-emerald-800">
            <span>إجمالي سندات القبض</span>
            <span className="font-num">{formatNum(totalAllReceipts)}</span>
          </div>
          <div className="flex justify-between bg-red-50/70 px-4 py-3 text-red-800">
            <span>إجمالي سندات الصرف</span>
            <span className="font-num">{formatNum(totalAllPayments)}</span>
          </div>
          {showCust && (
            <div className="flex justify-between bg-blue-50/60 px-4 py-3 font-bold text-slate-900">
              <span>إجمالي المتبقي عند العملاء</span>
              <span className="font-num text-blue-800">{formatNum(totalCustRemaining)}</span>
            </div>
          )}
          {showSupp && (
            <div className="flex justify-between bg-amber-50/60 px-4 py-3 font-bold text-slate-900">
              <span>إجمالي المستحق للموردين</span>
              <span className="font-num text-amber-800">{formatNum(totalSuppRemaining)}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ==================== Tab 3: Custom Search Ledger ====================
  const renderCustom = () => {
    const detailed = buildDetailedStatement(state, {
      nameQuery: searchName,
      exactParty,
      fromISO,
      toISO,
      hideSensitiveDetails: true,
    });
    const detailedOwner = showOwnerDetails
      ? buildDetailedStatement(state, {
          nameQuery: searchName,
          exactParty,
          fromISO,
          toISO,
          hideSensitiveDetails: false,
        })
      : detailed;

    const displayedRows = sortOrder === 'desc' ? [...detailed.rows].reverse() : detailed.rows;
    const displayedOwnerRows =
      sortOrder === 'desc' ? [...detailedOwner.rows].reverse() : detailedOwner.rows;

    const summaryParties = state.parties.filter((p) => {
      const q = normalizeArabicSearch(searchName);
      if (!q) {
        return selectedTypes.length > 0 ? selectedTypes.includes(p.type) : true;
      }
      const pn = normalizeArabicSearch(p.name);
      return exactParty ? pn === q : pn.includes(q);
    });

    const handleRowClick = (row: (typeof detailed.rows)[number]) => {
      if (row.refType === 'invoice' && row.refId) {
        const inv = state.invoices.find((i) => i.id === row.refId);
        if (inv) onOpenInvoice(inv);
      } else if (row.refType === 'session' && row.refId) {
        const sess = state.supplierSessions.find((s) => s.id === row.refId);
        if (sess) onOpenSession(sess);
      } else if (row.refType === 'voucher' && row.refId) {
        const vouch = state.vouchers.find((v) => v.id === row.refId);
        if (vouch) onOpenVoucher(vouch);
      } else if (row.refType === 'journal' && row.refId && onOpenJournal) {
        const jrn = (state.journalEntries || []).find((j) => j.id === row.refId);
        if (jrn) onOpenJournal(jrn);
      }
    };

    return (
      <div className="space-y-3">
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
            { value: 'detailed', label: 'كشف تفصيلي بالحركات والأرصدة' },
            { value: 'summary', label: 'إجمالي أرصدة الحسابات فقط' },
          ]}
          kindValue={customMode}
          onKindChange={(val) => setCustomMode(val as 'detailed' | 'summary')}
          sortOrder={sortOrder}
          onSortChange={setSortOrder}
          includeOpening={includePrevBalance}
          onIncludeOpeningChange={setIncludePrevBalance}
          openingLabel="رصيد سابق"
        />

        {customMode === 'detailed' ? (
          <>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700">
                <span>الكشف التفصيلي {searchName ? `· ${searchName}` : '· جميع الحسابات'}</span>
                <div className="flex items-center gap-2">
                  {onSendCustomer && searchName.trim() && (
                    <button
                      type="button"
                      onClick={() => onSendCustomer({ customerName: searchName.trim() })}
                      className="no-print flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                    >
                      <Send className="h-3 w-3" />
                      <span>إرسال للعميل</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowOwnerDetails((v) => !v)}
                    className={`no-print flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors ${
                      showOwnerDetails
                        ? 'border-amber-400 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                    title="إظهار أو إخفاء أسماء الموردين والنسب للمالك فقط (لا تظهر عند الطباعة)"
                  >
                    {showOwnerDetails ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showOwnerDetails ? 'نسخة الطرف الآمنة' : 'تفاصيل المالك'}</span>
                  </button>
                  <span className="font-num">عدد الحركات: {detailed.rows.length}</span>
                </div>
              </div>

              <ZoomableStatementViewport
                autoFitWide
                resetKey={`custom_${displayedRows.length}_${showOwnerDetails ? 'owner' : 'safe'}_${searchName}`}
              >
                {/* Safe Ledger Table (Default + Always Printed) */}
                <div className={`safe-print-only ${showOwnerDetails ? 'hidden' : ''}`}>
                  <table className="w-full min-w-[620px] border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-blue-600 text-white">
                        <th className="px-2.5 py-2.5 text-right font-bold">النوع</th>
                        <th className="px-2.5 py-2.5 text-center font-bold">التاريخ</th>
                        <th className="px-2.5 py-2.5 text-right font-bold">الحساب والتفاصيل</th>
                        <th className="px-2 py-2.5 text-center font-bold">عليه</th>
                        <th className="px-2 py-2.5 text-center font-bold">له</th>
                        <th className="px-2 py-2.5 text-center font-bold">الخصم</th>
                        <th className="px-2.5 py-2.5 text-left font-bold">الرصيد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {includePrevBalance && sortOrder === 'asc' && (fromISO || detailed.prevBalance !== 0) && (
                        <tr className="bg-slate-50/70 font-semibold text-slate-800">
                          <td className="px-2.5 py-2.5 font-bold">رصيد سابق</td>
                          <td className="font-num px-2.5 py-2.5 text-center text-blue-600">
                            {fromISO || '-'}
                          </td>
                          <td className="px-2.5 py-2.5 text-xs text-slate-600">
                            {searchName || 'كافة الحسابات'} · الرصيد المرحّل لما قبل الفترة
                          </td>
                          <td className="text-center">-</td>
                          <td className="text-center">-</td>
                          <td className="text-center">-</td>
                          <td className="font-num px-2.5 py-2.5 text-left font-extrabold">
                            {formatBalanceLabel(detailed.prevBalance)}
                          </td>
                        </tr>
                      )}

                      {displayedRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-slate-500">
                            لا توجد حركات مطابقة للاسم أو الفترة المحددة
                          </td>
                        </tr>
                      ) : (
                        displayedRows.map((r) => {
                          const cKey = inferMovementColorKey(r.refType, r.kindLabel);
                          const cStyle = MOVEMENT_COLORS[cKey];
                          return (
                            <tr
                              key={r.id}
                              onClick={() => handleRowClick(r)}
                              className={`cursor-pointer transition-colors ${cStyle.rowAccentClass}`}
                            >
                              <td className="whitespace-nowrap px-2.5 py-2.5">
                                <span
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${cStyle.badgeClass}`}
                                >
                                  {r.kindLabel}
                                </span>
                              </td>
                              <td className="font-num whitespace-nowrap px-2.5 py-2.5 text-center text-blue-600">
                                {r.date === '0000-01-01' ? 'افتتاحي' : r.date}
                              </td>
                              <td className="max-w-xs px-2.5 py-2.5">
                                <div className="font-bold text-slate-900">{r.partyName}</div>
                                <div className="mt-0.5 text-xs text-slate-500">{r.description}</div>
                              </td>
                              <td className="font-num px-2 py-2.5 text-center font-bold text-red-700">
                                {r.debit ? formatNum(r.debit) : '-'}
                              </td>
                              <td className="font-num px-2 py-2.5 text-center font-bold text-emerald-700">
                                {r.credit ? formatNum(r.credit) : '-'}
                              </td>
                              <td className="font-num px-2 py-2.5 text-center text-slate-600">
                                {r.discount ? formatNum(r.discount) : '-'}
                              </td>
                              <td
                                className={`font-num whitespace-nowrap px-2.5 py-2.5 text-left font-extrabold ${
                                  r.runningBalance > 0
                                    ? 'text-red-700'
                                    : r.runningBalance < 0
                                      ? 'text-emerald-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {formatBalanceLabel(r.runningBalance)}
                              </td>
                            </tr>
                          );
                        })
                      )}

                      {includePrevBalance && sortOrder === 'desc' && (fromISO || detailed.prevBalance !== 0) && (
                        <tr className="bg-slate-50/70 font-semibold text-slate-800">
                          <td className="px-2.5 py-2.5 font-bold">رصيد سابق</td>
                          <td className="font-num px-2.5 py-2.5 text-center text-blue-600">
                            {fromISO || '-'}
                          </td>
                          <td className="px-2.5 py-2.5 text-xs text-slate-600">
                            {searchName || 'كافة الحسابات'} · الرصيد المرحّل لما قبل الفترة
                          </td>
                          <td className="text-center">-</td>
                          <td className="text-center">-</td>
                          <td className="text-center">-</td>
                          <td className="font-num px-2.5 py-2.5 text-left font-extrabold">
                            {formatBalanceLabel(detailed.prevBalance)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Owner-Only Ledger Table (Screen Only, Never Printed) */}
                {showOwnerDetails && (
                  <div className="owner-only-screen">
                    <table className="w-full min-w-[620px] border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-amber-700 text-white">
                          <th className="px-2.5 py-2.5 text-right font-bold">النوع</th>
                          <th className="px-2.5 py-2.5 text-center font-bold">التاريخ</th>
                          <th className="px-2.5 py-2.5 text-right font-bold">الحساب والتفاصيل (للمالك)</th>
                          <th className="px-2 py-2.5 text-center font-bold">عليه</th>
                          <th className="px-2 py-2.5 text-center font-bold">له</th>
                          <th className="px-2 py-2.5 text-center font-bold">الخصم</th>
                          <th className="px-2.5 py-2.5 text-left font-bold">الرصيد</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {includePrevBalance && sortOrder === 'asc' && (fromISO || detailedOwner.prevBalance !== 0) && (
                          <tr className="bg-slate-50/70 font-semibold text-slate-800">
                            <td className="px-2.5 py-2.5 font-bold">رصيد سابق</td>
                            <td className="font-num px-2.5 py-2.5 text-center text-blue-600">
                              {fromISO || '-'}
                            </td>
                            <td className="px-2.5 py-2.5 text-xs text-slate-600">
                              {searchName || 'كافة الحسابات'} · الرصيد المرحّل لما قبل الفترة
                            </td>
                            <td className="text-center">-</td>
                            <td className="text-center">-</td>
                            <td className="text-center">-</td>
                            <td className="font-num px-2.5 py-2.5 text-left font-extrabold">
                              {formatBalanceLabel(detailedOwner.prevBalance)}
                            </td>
                          </tr>
                        )}

                        {displayedOwnerRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-slate-500">
                              لا توجد حركات مطابقة للاسم أو الفترة المحددة
                            </td>
                          </tr>
                        ) : (
                          displayedOwnerRows.map((r) => {
                            const cKey = inferMovementColorKey(r.refType, r.kindLabel);
                            const cStyle = MOVEMENT_COLORS[cKey];
                            return (
                              <tr
                                key={`owner_${r.id}`}
                                onClick={() => handleRowClick(r)}
                                className={`cursor-pointer transition-colors ${cStyle.rowAccentClass}`}
                              >
                                <td className="whitespace-nowrap px-2.5 py-2.5">
                                  <span
                                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${cStyle.badgeClass}`}
                                  >
                                    {r.kindLabel}
                                  </span>
                                </td>
                                <td className="font-num whitespace-nowrap px-2.5 py-2.5 text-center text-blue-600">
                                  {r.date === '0000-01-01' ? 'افتتاحي' : r.date}
                                </td>
                                <td className="max-w-xs px-2.5 py-2.5">
                                  <div className="font-bold text-slate-900">{r.partyName}</div>
                                  <div className="mt-0.5 text-xs text-slate-500">{r.description}</div>
                                </td>
                                <td className="font-num px-2 py-2.5 text-center font-bold text-red-700">
                                  {r.debit ? formatNum(r.debit) : '-'}
                                </td>
                                <td className="font-num px-2 py-2.5 text-center font-bold text-emerald-700">
                                  {r.credit ? formatNum(r.credit) : '-'}
                                </td>
                                <td className="font-num px-2 py-2.5 text-center text-slate-600">
                                  {r.discount ? formatNum(r.discount) : '-'}
                                </td>
                                <td
                                  className={`font-num whitespace-nowrap px-2.5 py-2.5 text-left font-extrabold ${
                                    r.runningBalance > 0
                                      ? 'text-red-700'
                                      : r.runningBalance < 0
                                        ? 'text-emerald-700'
                                        : 'text-slate-700'
                                  }`}
                                >
                                  {formatBalanceLabel(r.runningBalance)}
                                </td>
                              </tr>
                            );
                          })
                        )}

                        {includePrevBalance && sortOrder === 'desc' && (fromISO || detailedOwner.prevBalance !== 0) && (
                          <tr className="bg-slate-50/70 font-semibold text-slate-800">
                            <td className="px-2.5 py-2.5 font-bold">رصيد سابق</td>
                            <td className="font-num px-2.5 py-2.5 text-center text-blue-600">
                              {fromISO || '-'}
                            </td>
                            <td className="px-2.5 py-2.5 text-xs text-slate-600">
                              {searchName || 'كافة الحسابات'} · الرصيد المرحّل لما قبل الفترة
                            </td>
                            <td className="text-center">-</td>
                            <td className="text-center">-</td>
                            <td className="text-center">-</td>
                            <td className="font-num px-2.5 py-2.5 text-left font-extrabold">
                              {formatBalanceLabel(detailedOwner.prevBalance)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </ZoomableStatementViewport>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-200 text-sm font-semibold">
              <div className="flex justify-between px-4 py-2.5">
                <span>رصيد سابق (ما قبل الفترة)</span>
                <span className="font-num">{formatBalanceLabel(detailed.prevBalance)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span>إجمالي المبيعات (عليه)</span>
                <span className="font-num">{formatNum(detailed.totalDebits)}</span>
              </div>
              <div className="flex justify-between bg-emerald-50/70 px-4 py-2.5 text-emerald-800">
                <span>إجمالي سندات القبض والقيود الدائنة</span>
                <span className="font-num">{formatNum(detailed.totalReceipts)}</span>
              </div>
              <div className="flex justify-between bg-red-50/70 px-4 py-2.5 text-red-800">
                <span>إجمالي سندات الصرف والقيود المدينة</span>
                <span className="font-num">{formatNum(detailed.totalPayments)}</span>
              </div>
              <div className="flex justify-between px-4 py-2.5 text-slate-700">
                <span>إجمالي الخصومات</span>
                <span className="font-num">{formatNum(detailed.totalDiscounts)}</span>
              </div>
              <div className="flex justify-between bg-blue-50/60 px-4 py-3 font-bold text-slate-900">
                <span>الرصيد المتبقي النهائي</span>
                <span className="font-num text-blue-800">
                  {formatBalanceLabel(detailed.finalBalance)}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-blue-600 text-white">
                    <th className="px-3 py-2.5 text-right font-bold">اسم الحساب</th>
                    <th className="px-3 py-2.5 text-left font-bold">الرصيد الصافي (في الفترة)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {summaryParties.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="p-6 text-center text-slate-500">
                        لا توجد حسابات مطابقة
                      </td>
                    </tr>
                  ) : (
                    summaryParties.map((p) => {
                      const res = buildDetailedStatement(state, {
                        nameQuery: p.name,
                        exactParty: true,
                        fromISO,
                        toISO,
                      });
                      return (
                        <tr
                          key={p.id}
                          onClick={() => openPartyCustom(p.name)}
                          className="cursor-pointer transition-colors hover:bg-blue-50/40"
                        >
                          <td className="px-3 py-3 font-bold text-slate-900">{p.name}</td>
                          <td
                            className={`font-num px-3 py-3 text-left font-extrabold ${
                              res.finalBalance > 0
                                ? 'text-red-700'
                                : res.finalBalance < 0
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {formatBalanceLabel(res.finalBalance)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 pb-20">
      <ScreenToolbar
        title="كشوفات الحسابات"
        subtitle={searchName ? searchName : selectedTypesLabel}
        icon={<FileSpreadsheet className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          setTimeout(() => searchInputRef.current?.focus(), 40);
        }}
        onShare={() => void handleShare()}
        onPrint={() =>
          onPrint
            ? onPrint(searchName ? `كشف حساب: ${searchName}` : 'كشوفات الحسابات')
            : window.print()
        }
        extraActions={
          onOpenQuickVoucher ? (
            <button
              type="button"
              onClick={() =>
                onOpenQuickVoucher(searchName.trim() || undefined, inferVoucherKindForSearch())
              }
              className="flex min-h-[36px] items-center gap-1 rounded-xl bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
              title="تسجيل سند قبض أو صرف سريع"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>سند سريع</span>
            </button>
          ) : undefined
        }
      />

      {/* Unified Account Autocomplete Search Bar across ALL tabs (Remaining Invoices, Totals, Detailed) */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-3 shadow-xs space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <PartyAutocomplete
              value={searchName}
              onChange={(val) => {
                setSearchName(val);
                setExactParty(false);
              }}
              onSelectParty={handleSelectAccountInSearch}
              parties={allSearchParties}
              balancesByName={balancesByName}
              placeholder={
                tab === 'remaining'
                  ? 'ابحث عن اسم الحساب لعرض جدوله في الفواتير المتبقية...'
                  : 'ابحث عن اسم العميل أو المورد أو الحساب...'
              }
              inputRef={searchInputRef}
              inputClassName="!rounded-xl !bg-slate-50 focus:!bg-white !pr-9"
            />
            <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>
          {searchName && (
            <button
              type="button"
              onClick={clearSelectedSearch}
              className="flex min-h-[42px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
              <span>الكل</span>
            </button>
          )}
        </div>

        {exactParty && searchName.trim() && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs">
            <span className="font-bold text-blue-900">
              الحساب المحدد: {searchName}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleShareStatementImage(searchName.trim())}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
              >
                <ImageIcon className="h-3 w-3" />
                <span>صورة للواتساب</span>
              </button>
              {onOpenQuickVoucher && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenQuickVoucher(searchName.trim(), inferVoucherKindForSearch())
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                >
                  <Receipt className="h-3 w-3" />
                  <span>سند {inferVoucherKindForSearch()}</span>
                </button>
              )}
              {tab !== 'custom' && (
                <button
                  type="button"
                  onClick={() => openPartyCustom(searchName)}
                  className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                >
                  كشف تفصيلي
                </button>
              )}
              <button
                type="button"
                onClick={clearSelectedSearch}
                className="rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
              >
                عرض جميع الحسابات
              </button>
            </div>
          </div>
        )}
      </div>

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

      {/* Account Type Checkboxes (default: Customers) & Sub-Tab Controls */}
      <div className="no-print space-y-2.5 rounded-2xl border-2 border-slate-300 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-slate-300 bg-slate-50 px-3 py-2">
          <span className="text-xs font-extrabold text-slate-800">من يُعرض في الكشف:</span>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {(
              [
                { type: 'عميل' as const, label: 'العملاء' },
                { type: 'مورد' as const, label: 'الموردين' },
                { type: 'حسابات أخرى' as const, label: 'حسابات أخرى' },
              ] as const
            ).map((opt) => {
              const checked = selectedTypes.includes(opt.type);
              return (
                <label
                  key={opt.type}
                  className={`flex cursor-pointer select-none items-center gap-1.5 rounded-lg border-2 px-2.5 py-1 text-xs font-bold transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-50 text-blue-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelectedType(opt.type)}
                    className="h-4 w-4 accent-blue-700 rounded border-slate-400"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'remaining', label: '1. الفواتير المتبقية' },
              { id: 'totals', label: '2. الإجمالي لكل حساب' },
              { id: 'custom', label: '3. كشف تفصيلي' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[38px] rounded-xl border-2 px-2 py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors sm:text-xs ${
                tab === t.id
                  ? 'border-blue-800 bg-blue-700 text-white shadow-xs'
                  : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'remaining' && renderMatrix()}
      {tab === 'totals' && renderTotals()}
      {tab === 'custom' && renderCustom()}

      <FloatingPrintButton
        onClick={() =>
          onPrint
            ? onPrint(searchName ? `كشف حساب: ${searchName}` : 'كشوفات الحسابات')
            : window.print()
        }
      />

      {onUpdateState && (
        <CreditSettlementModal
          open={Boolean(creditSettleTarget)}
          state={state}
          target={creditSettleTarget}
          onClose={() => setCreditSettleTarget(null)}
          onUpdateState={(next) => {
            onUpdateState(next);
            setFeedback('تمت تسوية الفواتير المحددة من الرصيد الدائن وإزالتها من كشف المتبقي.');
          }}
        />
      )}
    </div>
  );
};
