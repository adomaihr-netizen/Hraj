import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Party, PartyType } from '../types/accounting';
import {
  formatBalanceLabel,
  looseArabicIncludes,
  normalizeArabicSearch,
  normalizePartyName,
} from '../lib/accounting';

interface PartyAutocompleteProps {
  value: string;
  onChange: (val: string) => void;
  parties: Party[];
  filterType?: PartyType | '';
  placeholder?: string;
  inputClassName?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onSelectParty?: (partyName: string) => void;
  onEnterKey?: () => void;
  enterKeyHint?: React.InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  balancesByName?: Map<string, number>;
}

export const PartyAutocomplete: React.FC<PartyAutocompleteProps> = ({
  value,
  onChange,
  parties,
  filterType = '',
  placeholder = 'ابحث عن الاسم...',
  inputClassName = '',
  inputRef,
  onSelectParty,
  onEnterKey,
  enterKeyHint = 'next',
  balancesByName,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const query = normalizePartyName(value);
  const normQuery = normalizeArabicSearch(query);

  const matches = useMemo(() => {
    const pool = filterType ? parties.filter((p) => p.type === filterType) : parties;
    const filtered = query ? pool.filter((p) => looseArabicIncludes(p.name, query)) : pool;

    return [...filtered].sort((a, b) => {
      if (normQuery) {
        const na = normalizeArabicSearch(a.name);
        const nb = normalizeArabicSearch(b.name);
        const aExact = na === normQuery ? 0 : na.startsWith(normQuery) ? 1 : 2;
        const bExact = nb === normQuery ? 0 : nb.startsWith(normQuery) ? 1 : 2;
        if (aExact !== bExact) return aExact - bExact;
      }
      return a.name.localeCompare(b.name, 'ar');
    });
  }, [parties, filterType, query, normQuery]);

  const handleSelect = (name: string) => {
    onChange(name);
    setOpen(false);
    if (onSelectParty) onSelectParty(name);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && matches.length > 0 && query) {
        handleSelect(matches[0].name);
        if (!onSelectParty && onEnterKey) {
          setTimeout(() => onEnterKey(), 20);
        }
      } else {
        setOpen(false);
        if (onEnterKey) {
          setTimeout(() => onEnterKey(), 20);
        }
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const typeBadgeClass = (t: PartyType) => {
    if (t === 'مورد') return 'border-amber-300 bg-amber-50 text-amber-900';
    if (t === 'حسابات أخرى') return 'border-emerald-300 bg-emerald-50 text-emerald-900';
    return 'border-blue-300 bg-blue-50 text-blue-900';
  };

  return (
    <div ref={wrapRef} className="relative w-full">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={value}
          placeholder={placeholder}
          enterKeyHint={enterKeyHint}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-lg border-2 border-slate-400 bg-amber-50/70 py-2.5 pr-3 pl-7 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${inputClassName}`}
        />
        {value && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="مسح الاسم"
            onClick={() => {
              onChange('');
              setOpen(true);
              inputRef?.current?.focus();
            }}
            className="absolute left-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute right-0 left-0 top-full z-50 max-h-60 overflow-y-auto rounded-b-xl border-2 border-t-0 border-slate-500 bg-white shadow-xl">
          {matches.length > 1 && query && (
            <div className="border-b border-amber-200 bg-amber-50/90 px-3 py-1 text-[10px] font-bold text-amber-900">
              يوجد {matches.length} أسماء متشابهة — تأكد من الرصيد أو رقم الهاتف قبل الاختيار
            </div>
          )}
          {matches.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500">
              اسم جديد — سيتم طلب تأكيد إضافته واختيار فرع الحساب عند الحفظ
            </div>
          ) : (
            matches.map((p) => {
              const bal = balancesByName?.get(normalizeArabicSearch(p.name));
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelect(p.name)}
                  className="flex w-full items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 text-right transition-colors last:border-b-0 hover:bg-blue-50/70 focus:bg-blue-50 focus:outline-none"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-900">{p.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-slate-600">
                      <span
                        className={`rounded border px-1.5 py-0.2 ${typeBadgeClass(p.type)}`}
                      >
                        {p.type}
                      </span>
                      {p.phone && (
                        <span dir="ltr" className="font-num text-slate-700">
                          {p.phone}
                        </span>
                      )}
                      {p.parentAccountName && (
                        <span className="truncate text-blue-700">· {p.parentAccountName}</span>
                      )}
                    </div>
                  </div>
                  {typeof bal === 'number' && bal !== 0 && (
                    <span
                      className={`font-num shrink-0 text-[11px] font-extrabold ${
                        bal > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatBalanceLabel(bal)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
