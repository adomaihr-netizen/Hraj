import React from 'react';
import { ArrowRight, Printer, Search, Share2 } from 'lucide-react';

interface ScreenToolbarProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  backLabel?: string;
  onBack?: () => void;
  searchOpen?: boolean;
  onToggleSearch?: () => void;
  onShare?: () => void;
  onPrint?: () => void;
  extraActions?: React.ReactNode;
}

export const ScreenToolbar: React.FC<ScreenToolbarProps> = ({
  title,
  subtitle,
  icon,
  backLabel,
  onBack,
  searchOpen,
  onToggleSearch,
  onShare,
  onPrint,
  extraActions,
}) => {
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-xs">
      <div className="flex min-w-0 items-center gap-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
          >
            <ArrowRight className="h-4 w-4" />
            <span>{backLabel || 'رجوع'}</span>
          </button>
        ) : icon ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">{title}</h2>
          {subtitle && <p className="truncate text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {onToggleSearch && (
          <button
            type="button"
            onClick={onToggleSearch}
            aria-label="بحث"
            title="بحث"
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
              searchOpen
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
        )}
        {onShare && (
          <button
            type="button"
            onClick={onShare}
            aria-label="مشاركة"
            title="مشاركة"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <Share2 className="h-4 w-4" />
          </button>
        )}
        {onPrint && (
          <button
            type="button"
            onClick={onPrint}
            aria-label="طباعة"
            title="طباعة"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <Printer className="h-4 w-4" />
          </button>
        )}
        {extraActions}
      </div>
    </div>
  );
};
