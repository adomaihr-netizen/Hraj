import React from 'react';
import type { PeriodPreset } from '../lib/accounting';
import { getPeriodRangeISO, todayISO } from '../lib/accounting';
import { DateInput } from './DateInput';

export interface FilterOption {
  value: string;
  label: string;
}

interface PeriodFilterBarProps {
  preset: PeriodPreset | 'custom';
  onPresetChange: (preset: PeriodPreset, range: { fromISO: string; toISO: string }) => void;
  fromISO: string;
  toISO: string;
  onFromChange: (val: string) => void;
  onToChange: (val: string) => void;
  sortOrder: 'desc' | 'asc';
  onSortChange: (order: 'desc' | 'asc') => void;
  sortByOptions?: FilterOption[];
  sortByValue?: string;
  onSortByChange?: (val: string) => void;
  kindOptions?: FilterOption[];
  kindValue?: string;
  onKindChange?: (val: string) => void;
  secondaryOptions?: FilterOption[];
  secondaryValue?: string;
  onSecondaryChange?: (val: string) => void;
  includeOpening?: boolean;
  onIncludeOpeningChange?: (val: boolean) => void;
  openingLabel?: string;
}

const PRESETS: Array<{ id: PeriodPreset; label: string }> = [
  { id: 'daily', label: 'يومي' },
  { id: 'monthly', label: 'شهري' },
  { id: 'yearly', label: 'سنوي' },
  { id: 'all', label: 'الجميع' },
];

export const PeriodFilterBar: React.FC<PeriodFilterBarProps> = ({
  preset,
  onPresetChange,
  fromISO,
  toISO,
  onFromChange,
  onToChange,
  sortOrder,
  onSortChange,
  sortByOptions,
  sortByValue,
  onSortByChange,
  kindOptions,
  kindValue,
  onKindChange,
  secondaryOptions,
  secondaryValue,
  onSecondaryChange,
  includeOpening,
  onIncludeOpeningChange,
  openingLabel = 'رصيد سابق',
}) => {
  const effectiveSortOptions: FilterOption[] = sortByOptions || [
    { value: 'date', label: 'ترتيب بالتاريخ' },
  ];

  return (
    <div className="no-print space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
      {/* Row 1: Period Radio Presets + optional "رصيد سابق" checkbox */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          {PRESETS.map((p) => (
            <label
              key={p.id}
              className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm"
            >
              <input
                type="radio"
                checked={preset === p.id}
                onChange={() => onPresetChange(p.id, getPeriodRangeISO(p.id, todayISO()))}
                className="h-4 w-4 accent-blue-700"
              />
              <span>{p.label}</span>
            </label>
          ))}
        </div>

        {onIncludeOpeningChange && (
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-bold text-blue-900 whitespace-nowrap">
            <input
              type="checkbox"
              checked={Boolean(includeOpening)}
              onChange={(e) => onIncludeOpeningChange(e.target.checked)}
              className="h-4 w-4 accent-blue-700"
            />
            <span>{openingLabel}</span>
          </label>
        )}
      </div>

      {/* Row 2: Optional Secondary / Branch Select Pill */}
      {secondaryOptions && onSecondaryChange && (
        <div>
          <select
            value={secondaryValue}
            onChange={(e) => onSecondaryChange(e.target.value)}
            className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
          >
            {secondaryOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Row 2b: Optional Kind Select Pill */}
      {kindOptions && onKindChange && (
        <div>
          <select
            value={kindValue}
            onChange={(e) => onKindChange(e.target.value)}
            className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
          >
            {kindOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Row 3: Sort By Pill + Asc / Desc Radio Pill */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {sortByOptions && onSortByChange ? (
          <select
            value={sortByValue}
            onChange={(e) => onSortByChange(e.target.value)}
            aria-label="ترتيب حسب"
            className="w-full rounded-full border border-blue-400 bg-white px-4 py-2 text-center text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none sm:text-sm"
          >
            {effectiveSortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : (
          <div className="flex w-full items-center justify-center rounded-full border border-blue-400 bg-white px-4 py-2 text-xs font-bold text-slate-900 sm:text-sm">
            {effectiveSortOptions[0].label}
          </div>
        )}

        <div className="flex items-center justify-around rounded-full border border-blue-400 bg-white px-4 py-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm">
            <input
              type="radio"
              checked={sortOrder === 'asc'}
              onChange={() => onSortChange('asc')}
              className="h-4 w-4 accent-blue-700"
            />
            <span>تصاعدي</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-800 sm:text-sm">
            <input
              type="radio"
              checked={sortOrder === 'desc'}
              onChange={() => onSortChange('desc')}
              className="h-4 w-4 accent-blue-700"
            />
            <span>تنازلي</span>
          </label>
        </div>
      </div>

      {/* Row 4: Blue Date Range Bar */}
      <div className="grid grid-cols-1 gap-2 rounded-2xl bg-blue-600 p-2 text-white sm:grid-cols-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 px-1 text-xs font-bold">من تاريخ</span>
          <DateInput
            value={fromISO}
            onChange={onFromChange}
            allowClear
            ariaLabel="من تاريخ"
            className="min-h-[36px] min-w-0 flex-1 rounded-full bg-white px-2.5 py-1 text-center text-xs font-bold text-slate-900"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="shrink-0 px-1 text-xs font-bold">إلى تاريخ</span>
          <DateInput
            value={toISO}
            onChange={onToChange}
            allowClear
            ariaLabel="إلى تاريخ"
            className="min-h-[36px] min-w-0 flex-1 rounded-full bg-white px-2.5 py-1 text-center text-xs font-bold text-slate-900"
          />
        </div>
      </div>
    </div>
  );
};
