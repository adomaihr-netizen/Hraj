import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Plus, Search, X } from 'lucide-react';
import type { AppState, JournalEntry } from '../types/accounting';
import {
  formatNum,
  isDateInRange,
  looseArabicIncludes,
  round2,
  todayISO,
  type PeriodPreset,
} from '../lib/accounting';
import { ScreenToolbar } from './ScreenToolbar';
import { PeriodFilterBar } from './PeriodFilterBar';
import { FloatingPrintButton } from './FloatingPrintButton';

interface JournalScreenProps {
  state: AppState;
  onOpenNewJournal: () => void;
  onOpenJournal: (entry: JournalEntry, navIds?: string[]) => void;
  onPrint?: (title?: string) => void;
}

export const JournalScreen: React.FC<JournalScreenProps> = ({
  state,
  onOpenNewJournal,
  onOpenJournal,
  onPrint,
}) => {
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('all');
  const [fromISO, setFromISO] = useState('');
  const [toISO, setToISO] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredEntries = useMemo(() => {
    const list = (state.journalEntries || []).filter((j) => {
      if ((fromISO || toISO) && !isDateInRange(j.date, fromISO || '0000-01-01', toISO || todayISO())) {
        return false;
      }
      if (searchQuery.trim()) {
        const match =
          looseArabicIncludes(j.fromPartyName, searchQuery) ||
          looseArabicIncludes(j.toPartyName, searchQuery) ||
          looseArabicIncludes(j.note, searchQuery);
        if (!match) return false;
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    if (sortOrder === 'desc') sorted.reverse();
    return sorted;
  }, [state.journalEntries, fromISO, toISO, searchQuery, sortOrder]);

  const totalAmount = useMemo(
    () => round2(filteredEntries.reduce((s, j) => s + (j.amount || 0), 0)),
    [filteredEntries]
  );

  const navIds = useMemo(() => filteredEntries.map((j) => j.id), [filteredEntries]);

  return (
    <div className="space-y-3 pb-20">
      <ScreenToolbar
        title="القيود اليومية (تحويل بين الحسابات)"
        subtitle={`${filteredEntries.length} قيد مسجل`}
        icon={<ArrowLeftRight className="h-5 w-5" />}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onPrint={() => (onPrint ? onPrint('القيود اليومية') : window.print())}
        extraActions={
          <button
            type="button"
            onClick={onOpenNewJournal}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-violet-700 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap hover:bg-violet-800"
          >
            <Plus className="h-4 w-4" />
            <span>سند قيد</span>
          </button>
        }
      />

      {searchOpen && (
        <div className="no-print relative">
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم الحساب أو البيان..."
            className="w-full rounded-xl border border-violet-300 bg-white py-2.5 pr-9 pl-9 text-sm font-semibold text-slate-900 focus:border-violet-600 focus:outline-none"
          />
          <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح"
              className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      <PeriodFilterBar
        preset={preset}
        onPresetChange={(nextPreset, range) => {
          setPreset(nextPreset);
          setFromISO(nextPreset === 'all' ? '' : range.fromISO);
          setToISO(nextPreset === 'all' ? '' : range.toISO);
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
        sortOrder={sortOrder}
        onSortChange={setSortOrder}
      />

      {/* Summary Banner */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3">
          <div className="text-[11px] font-bold text-violet-800">عدد القيود المعروضة</div>
          <div className="font-num mt-0.5 text-lg font-extrabold text-violet-950">
            {filteredEntries.length}
          </div>
        </div>
        <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3">
          <div className="text-[11px] font-bold text-violet-800">إجمالي مبالغ القيود</div>
          <div className="font-num mt-0.5 text-lg font-extrabold text-violet-950">
            {formatNum(totalAmount)}
          </div>
        </div>
      </div>

      {/* Entries List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200 shadow-xs">
        {filteredEntries.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-xs font-semibold text-slate-500">
              لا توجد قيود يومية مسجلة في هذه الفترة.
            </p>
            <button
              type="button"
              onClick={onOpenNewJournal}
              className="no-print inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-violet-700 px-4 py-2 text-xs font-bold text-white hover:bg-violet-800"
            >
              <Plus className="h-4 w-4" />
              <span>إنشاء سند قيد جديد</span>
            </button>
          </div>
        ) : (
          filteredEntries.map((j) => (
            <button
              key={j.id}
              type="button"
              onClick={() => onOpenJournal(j, navIds)}
              className="flex w-full items-center justify-between gap-3 p-3.5 text-right transition-colors hover:bg-violet-50/50"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-md border border-violet-300 bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                    سند قيد
                  </span>
                  <span className="font-num text-[11px] font-semibold text-blue-600">{j.date}</span>
                </div>
                <div className="text-sm font-bold text-slate-900">
                  <span className="text-red-800">من: {j.fromPartyName}</span>
                  <span className="mx-1.5 text-slate-400">←</span>
                  <span className="text-emerald-800">إلى: {j.toPartyName}</span>
                </div>
                {j.note && <div className="truncate text-xs text-slate-500">{j.note}</div>}
              </div>
              <div className="font-num shrink-0 text-base font-extrabold text-violet-900">
                {formatNum(j.amount)}
              </div>
            </button>
          ))
        )}
      </div>

      <FloatingPrintButton
        onClick={() => (onPrint ? onPrint('القيود اليومية') : window.print())}
      />
    </div>
  );
};
