import React, { useMemo, useState } from 'react';
import {
  Clock,
  FileSpreadsheet,
  History,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  JournalEntry,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import {
  buildPartyBalancesMap,
  formatBalanceLabel,
  formatNum,
  normalizeArabicSearch,
} from '../lib/accounting';
import { MOVEMENT_COLORS, type MovementKindColorKey } from '../lib/movementColors';

type SearchTab = 'all' | 'party' | 'invoice' | 'session' | 'voucher' | 'journal';

interface RecentSearchEntry {
  id: string;
  query: string;
  label: string;
  subLabel: string;
  colorKey: MovementKindColorKey | 'party';
  targetType: 'query' | 'party' | 'invoice' | 'session' | 'voucher' | 'journal';
  targetId?: string;
  partyName?: string;
}

const RECENT_SEARCHES_KEY = 'haraj_recent_searches_v1';
const MAX_RECENT_SEARCHES = 10;

function loadRecentSearches(): RecentSearchEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

function persistRecentSearches(items: RecentSearchEntry[]): void {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors
  }
}

interface QuickSearchModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSelectParty: (partyName: string) => void;
  onSelectInvoice?: (inv: CustomerInvoice, navIds?: string[]) => void;
  onSelectSession?: (sess: SupplierSession, navIds?: string[]) => void;
  onSelectVoucher?: (vouch: Voucher, navIds?: string[]) => void;
  onSelectJournal?: (entry: JournalEntry, navIds?: string[]) => void;
}

interface UnifiedSearchItem {
  key: string;
  kind: 'party' | 'invoice' | 'session' | 'voucher' | 'journal';
  colorKey: MovementKindColorKey | 'party';
  badgeLabel: string;
  title: string;
  subtitle: string;
  amountText: string;
  amountTone?: string;
  dateSort: string;
  partyName?: string;
  invoice?: CustomerInvoice;
  session?: SupplierSession;
  voucher?: Voucher;
  journal?: JournalEntry;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  state,
  onClose,
  onSelectParty,
  onSelectInvoice,
  onSelectSession,
  onSelectVoucher,
  onSelectJournal,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<SearchTab>('all');
  const [recentList, setRecentList] = useState<RecentSearchEntry[]>(() => loadRecentSearches());

  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);

  const recordRecent = (entry: Omit<RecentSearchEntry, 'id'>) => {
    const id = `${entry.targetType}:${entry.targetId || entry.partyName || entry.query}`;
    const next: RecentSearchEntry[] = [
      { ...entry, id },
      ...recentList.filter((item) => item.id !== id),
    ].slice(0, MAX_RECENT_SEARCHES);
    setRecentList(next);
    persistRecentSearches(next);
  };

  const clearRecent = () => {
    setRecentList([]);
    persistRecentSearches([]);
  };

  const removeRecentItem = (id: string) => {
    const next = recentList.filter((item) => item.id !== id);
    setRecentList(next);
    persistRecentSearches(next);
  };

  const { items, counts } = useMemo(() => {
    const rawQ = query.trim();
    const normQ = normalizeArabicSearch(rawQ);
    const out: UnifiedSearchItem[] = [];
    const c = { all: 0, party: 0, invoice: 0, session: 0, voucher: 0, journal: 0 };

    const matches = (...fields: Array<string | number | undefined>) => {
      if (!rawQ) return true;
      for (const f of fields) {
        if (f === undefined || f === null) continue;
        const str = String(f);
        if (str.includes(rawQ)) return true;
        if (normQ && normalizeArabicSearch(str).includes(normQ)) return true;
      }
      return false;
    };

    // 1. Parties
    const partyHits: UnifiedSearchItem[] = [];
    for (const p of state.parties) {
      if (matches(p.name, p.phone, p.type, p.parentAccountName)) {
        const bal = balancesByName.get(normalizeArabicSearch(p.name)) || 0;
        partyHits.push({
          key: `p-${p.id}`,
          kind: 'party',
          colorKey: 'party',
          badgeLabel: p.type,
          title: p.name,
          subtitle: [p.phone, p.parentAccountName ? `فرعي لـ ${p.parentAccountName}` : '']
            .filter(Boolean)
            .join(' · ') || 'كشف حساب',
          amountText: formatBalanceLabel(bal),
          amountTone: bal > 0 ? 'text-red-700' : bal < 0 ? 'text-emerald-700' : 'text-slate-500',
          dateSort: `9999-${String(Math.round(Math.abs(bal))).padStart(12, '0')}`,
          partyName: p.name,
        });
      }
    }
    partyHits.sort((a, b) => b.dateSort.localeCompare(a.dateSort));
    c.party = partyHits.length;

    // 2. Customer Invoices
    const invHits: UnifiedSearchItem[] = [];
    if (rawQ || tab === 'invoice') {
      for (const inv of state.invoices) {
        const lineHit = inv.lines.some((l) =>
          matches(l.supplierName, l.note, l.qty, l.price, l.base, l.net)
        );
        if (lineHit || matches(inv.customerName, inv.date, inv.note, inv.total, inv.paid)) {
          invHits.push({
            key: `inv-${inv.id}`,
            kind: 'invoice',
            colorKey: 'invoice',
            badgeLabel: 'فاتورة بيع',
            title: inv.customerName,
            subtitle: `${inv.date}${inv.note ? ` · ${inv.note}` : ` · ${inv.lines.length} سطر`}`,
            amountText: formatNum(inv.total),
            amountTone: 'text-blue-800',
            dateSort: inv.date,
            invoice: inv,
          });
        }
      }
      invHits.sort((a, b) => b.dateSort.localeCompare(a.dateSort));
    }
    c.invoice = invHits.length;

    // 3. Supplier Sessions
    const sessHits: UnifiedSearchItem[] = [];
    if (rawQ || tab === 'session') {
      for (const s of state.supplierSessions) {
        const itemHit = s.items.some((it) =>
          matches(it.buyerName, it.note, it.qty, it.price, it.base, it.net)
        );
        if (itemHit || matches(s.supplierName, s.date, s.note, s.netSupp, s.subTotal)) {
          sessHits.push({
            key: `sess-${s.id}`,
            kind: 'session',
            colorKey: 'session',
            badgeLabel: 'توريد مورد',
            title: s.supplierName,
            subtitle: `${s.date}${s.note ? ` · ${s.note}` : ` · ${s.items.length} بند`}`,
            amountText: formatNum(s.netSupp),
            amountTone: 'text-amber-800',
            dateSort: s.date,
            session: s,
          });
        }
      }
      sessHits.sort((a, b) => b.dateSort.localeCompare(a.dateSort));
    }
    c.session = sessHits.length;

    // 4. Vouchers
    const vouchHits: UnifiedSearchItem[] = [];
    if (rawQ || tab === 'voucher') {
      for (const v of state.vouchers) {
        if (matches(v.partyName, v.note, v.kind, v.date, v.amount, v.currency)) {
          const ck: MovementKindColorKey = v.kind === 'قبض' ? 'receipt' : 'payment';
          vouchHits.push({
            key: `v-${v.id}`,
            kind: 'voucher',
            colorKey: ck,
            badgeLabel: `سند ${v.kind}`,
            title: v.partyName,
            subtitle: `${v.date}${v.note ? ` · ${v.note}` : ''}`,
            amountText: `${formatNum(v.amount)}${v.currency && v.currency !== 'ريال يمني' ? ` (${v.currency})` : ''}`,
            amountTone: v.kind === 'قبض' ? 'text-emerald-800' : 'text-rose-800',
            dateSort: v.date,
            voucher: v,
          });
        }
      }
      vouchHits.sort((a, b) => b.dateSort.localeCompare(a.dateSort));
    }
    c.voucher = vouchHits.length;

    // 5. Journal Entries
    const jHits: UnifiedSearchItem[] = [];
    if (rawQ || tab === 'journal') {
      for (const j of state.journalEntries || []) {
        if (matches(j.fromPartyName, j.toPartyName, j.note, j.date, j.amount)) {
          jHits.push({
            key: `j-${j.id}`,
            kind: 'journal',
            colorKey: 'journal',
            badgeLabel: 'سند قيد',
            title: `${j.fromPartyName} ← ${j.toPartyName}`,
            subtitle: `${j.date}${j.note ? ` · ${j.note}` : ''}`,
            amountText: formatNum(j.amount),
            amountTone: 'text-violet-800',
            dateSort: j.date,
            journal: j,
          });
        }
      }
      jHits.sort((a, b) => b.dateSort.localeCompare(a.dateSort));
    }
    c.journal = jHits.length;

    if (tab === 'all') {
      out.push(...partyHits, ...invHits, ...sessHits, ...vouchHits, ...jHits);
    } else if (tab === 'party') {
      out.push(...partyHits);
    } else if (tab === 'invoice') {
      out.push(...invHits);
    } else if (tab === 'session') {
      out.push(...sessHits);
    } else if (tab === 'voucher') {
      out.push(...vouchHits);
    } else if (tab === 'journal') {
      out.push(...jHits);
    }

    c.all = c.party + c.invoice + c.session + c.voucher + c.journal;
    return { items: out.slice(0, 40), counts: c };
  }, [query, tab, state, balancesByName]);

  if (!open) return null;

  const invNavIds = items.filter((i) => i.invoice).map((i) => i.invoice!.id);
  const sessNavIds = items.filter((i) => i.session).map((i) => i.session!.id);
  const vouchNavIds = items.filter((i) => i.voucher).map((i) => i.voucher!.id);
  const jNavIds = items.filter((i) => i.journal).map((i) => i.journal!.id);

  const handleSelectItem = (item: UnifiedSearchItem) => {
    const cleanQ = query.trim();
    recordRecent({
      query: cleanQ || item.title,
      label: item.title,
      subLabel: `${item.badgeLabel} · ${item.amountText}`,
      colorKey: item.colorKey,
      targetType: item.kind,
      targetId: item.invoice?.id || item.session?.id || item.voucher?.id || item.journal?.id,
      partyName: item.partyName,
    });

    if (item.kind === 'party' && item.partyName) {
      onSelectParty(item.partyName);
    } else if (item.kind === 'invoice' && item.invoice && onSelectInvoice) {
      onSelectInvoice(item.invoice, invNavIds);
    } else if (item.kind === 'session' && item.session && onSelectSession) {
      onSelectSession(item.session, sessNavIds);
    } else if (item.kind === 'voucher' && item.voucher && onSelectVoucher) {
      onSelectVoucher(item.voucher, vouchNavIds);
    } else if (item.kind === 'journal' && item.journal && onSelectJournal) {
      onSelectJournal(item.journal, jNavIds);
    }
    setQuery('');
    onClose();
  };

  const handleSelectRecent = (rec: RecentSearchEntry) => {
    if (rec.targetType === 'party' && rec.partyName) {
      onSelectParty(rec.partyName);
      setQuery('');
      onClose();
      return;
    }
    if (rec.targetType === 'invoice' && rec.targetId && onSelectInvoice) {
      const inv = state.invoices.find((i) => i.id === rec.targetId);
      if (inv) {
        onSelectInvoice(inv);
        setQuery('');
        onClose();
        return;
      }
    }
    if (rec.targetType === 'session' && rec.targetId && onSelectSession) {
      const sess = state.supplierSessions.find((s) => s.id === rec.targetId);
      if (sess) {
        onSelectSession(sess);
        setQuery('');
        onClose();
        return;
      }
    }
    if (rec.targetType === 'voucher' && rec.targetId && onSelectVoucher) {
      const v = state.vouchers.find((item) => item.id === rec.targetId);
      if (v) {
        onSelectVoucher(v);
        setQuery('');
        onClose();
        return;
      }
    }
    if (rec.targetType === 'journal' && rec.targetId && onSelectJournal) {
      const j = (state.journalEntries || []).find((item) => item.id === rec.targetId);
      if (j) {
        onSelectJournal(j);
        setQuery('');
        onClose();
        return;
      }
    }
    // Fallback to re-running the saved search query text
    setQuery(rec.query);
  };

  const getBadgeStyle = (colorKey: MovementKindColorKey | 'party') => {
    if (colorKey === 'party') {
      return 'border-slate-300 bg-slate-100 text-slate-800';
    }
    return MOVEMENT_COLORS[colorKey].badgeClass;
  };

  const TABS: Array<{ id: SearchTab; label: string; count?: number }> = [
    { id: 'all', label: 'الكل', count: query.trim() ? counts.all : undefined },
    { id: 'party', label: 'حسابات', count: counts.party },
    { id: 'invoice', label: 'فواتير', count: query.trim() || tab === 'invoice' ? counts.invoice : undefined },
    { id: 'session', label: 'توريدات', count: query.trim() || tab === 'session' ? counts.session : undefined },
    { id: 'voucher', label: 'سندات', count: query.trim() || tab === 'voucher' ? counts.voucher : undefined },
    { id: 'journal', label: 'قيود', count: query.trim() || tab === 'journal' ? counts.journal : undefined },
  ];

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 sm:items-start sm:p-4 sm:pt-12"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[82dvh] sm:rounded-2xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2 sm:hidden">
          <div className="h-1.5 w-12 rounded-full bg-slate-300" />
        </div>

        {/* Search Input Header */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = query.trim();
            if (q) {
              recordRecent({
                query: q,
                label: q,
                subLabel: 'نص بحث محفوظ',
                colorKey: 'party',
                targetType: 'query',
              });
            }
          }}
          className="flex items-center gap-2 border-b border-slate-200 px-4 py-3"
        >
          <Search className="h-4 w-4 shrink-0 text-teal-700" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث شامل: عميل، مورد، مبلغ، تاريخ، بيان، فاتورة، سند أو قيد..."
            className="flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="مسح النص"
              className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
            >
              مسح
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </form>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3 py-2">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span
                    className={`font-num text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}
                  >
                    ({t.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {/* Recent Searches (shown when query is empty) */}
          {!query.trim() && recentList.length > 0 && (
            <div className="border-b border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
                  <History className="h-3.5 w-3.5 text-teal-700" />
                  <span>آخر الأشياء التي بحثت عنها</span>
                </div>
                <button
                  type="button"
                  onClick={clearRecent}
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-200/70 hover:text-red-700"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>مسح السجل</span>
                </button>
              </div>
              <div className="space-y-1.5">
                {recentList.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 hover:border-slate-300"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectRecent(rec)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-right"
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900">{rec.label}</div>
                        <div className="truncate text-[11px] text-slate-500">{rec.subLabel}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRecentItem(rec.id)}
                      aria-label="حذف من السجل"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Results List */}
          <div className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs font-semibold text-slate-500">
                لا توجد بيانات مطابقة لعبارة البحث.
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectItem(item)}
                  className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-2.5 text-right transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getBadgeStyle(
                          item.colorKey
                        )}`}
                      >
                        {item.badgeLabel}
                      </span>
                      <span className="truncate text-sm font-bold text-slate-900">{item.title}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">{item.subtitle}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`font-num text-xs font-bold ${item.amountTone || 'text-slate-800'}`}>
                      {item.amountText}
                    </span>
                    <FileSpreadsheet className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
