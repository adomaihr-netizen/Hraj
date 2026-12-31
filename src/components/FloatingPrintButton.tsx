import React from 'react';
import { Printer } from 'lucide-react';

interface FloatingPrintButtonProps {
  onClick: () => void;
  label?: string;
}

export const FloatingPrintButton: React.FC<FloatingPrintButtonProps> = ({
  onClick,
  label = 'طباعة',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-30 flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg transition-transform hover:bg-slate-800 active:scale-95 sm:left-4 lg:bottom-6 lg:left-6"
    >
      <Printer className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </button>
  );
};
