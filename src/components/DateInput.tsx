import React, { useRef } from 'react';
import { Calendar, X } from 'lucide-react';
import { formatDisplayDate } from '../lib/accounting';

interface DateInputProps {
  value: string;
  onChange: (nextIso: string) => void;
  className?: string;
  placeholder?: string;
  allowClear?: boolean;
  ariaLabel?: string;
}

export const DateInput: React.FC<DateInputProps> = ({
  value,
  onChange,
  className = '',
  placeholder = '--/--/----',
  allowClear = false,
  ariaLabel = 'التاريخ',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const formatted = value ? formatDisplayDate(value) : '';

  const openPicker = () => {
    const el = inputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      } else {
        el.focus();
        el.click();
      }
    } catch {
      el.focus();
    }
  };

  return (
    <div
      onClick={openPicker}
      className={`relative flex items-center justify-between gap-1.5 overflow-hidden select-none cursor-pointer ${className}`}
    >
      <Calendar className="no-print h-3.5 w-3.5 shrink-0 text-slate-400 pointer-events-none" />
      <span
        dir="ltr"
        style={{ unicodeBidi: 'isolate' }}
        className={`flex-1 truncate text-center tabular-nums pointer-events-none ${
          formatted ? 'text-inherit' : 'text-slate-400'
        }`}
      >
        {formatted || placeholder}
      </span>
      {allowClear && value && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange('');
          }}
          aria-label="مسح التاريخ"
          className="no-print relative z-20 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200/80 text-slate-700 hover:bg-slate-300"
        >
          <X className="h-3 w-3" />
        </button>
      )}
      <input
        ref={inputRef}
        type="date"
        data-date-hidden="true"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
};
