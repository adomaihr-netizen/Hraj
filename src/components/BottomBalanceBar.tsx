import React from 'react';
import { Plus, Printer } from 'lucide-react';
import { formatBalanceLabel, formatNum, round2 } from '../lib/accounting';

interface BottomBalanceBarProps {
  creditTotal: number; // له
  debitTotal: number;  // عليه
  balanceTotal?: number;
  creditLabel?: string;
  debitLabel?: string;
  balanceLabel?: string;
  plainBalance?: boolean;
  fabLabel?: string;
  onFabClick?: () => void;
  printLabel?: string;
  onPrint?: () => void;
}

export const BottomBalanceBar: React.FC<BottomBalanceBarProps> = ({
  creditTotal,
  debitTotal,
  balanceTotal,
  creditLabel = 'له',
  debitLabel = 'عليه',
  balanceLabel = 'الرصيد',
  plainBalance = false,
  fabLabel = 'إضافة سريعة',
  onFabClick,
  printLabel = 'طباعة',
  onPrint,
}) => {
  const computedBalance =
    balanceTotal !== undefined ? balanceTotal : round2(debitTotal - creditTotal);

  return (
    <div className="no-print sticky bottom-16 z-20 mt-4 lg:bottom-2">
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-3 divide-x divide-x-reverse divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-sm backdrop-blur-md">
          <div className="px-2 py-2 text-center">
            <div className="text-[10px] font-semibold text-slate-500">{creditLabel}</div>
            <div className="font-num text-xs font-bold text-emerald-700 sm:text-sm">
              {formatNum(creditTotal)}
            </div>
          </div>
          <div className="px-2 py-2 text-center">
            <div className="text-[10px] font-semibold text-slate-500">{debitLabel}</div>
            <div className="font-num text-xs font-bold text-red-700 sm:text-sm">
              {formatNum(debitTotal)}
            </div>
          </div>
          <div className="bg-slate-50/90 px-2 py-2 text-center">
            <div className="text-[10px] font-semibold text-slate-500">{balanceLabel}</div>
            <div
              className={`font-num text-xs font-bold sm:text-sm ${
                plainBalance
                  ? computedBalance >= 0
                    ? 'text-blue-800'
                    : 'text-red-700'
                  : computedBalance > 0
                    ? 'text-red-800'
                    : computedBalance < 0
                      ? 'text-emerald-800'
                      : 'text-slate-900'
              }`}
            >
              {plainBalance ? formatNum(computedBalance) : formatBalanceLabel(computedBalance)}
            </div>
          </div>
        </div>

        {onPrint && (
          <button
            type="button"
            onClick={onPrint}
            aria-label={printLabel}
            title={printLabel}
            className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-slate-900 px-3.5 text-xs font-extrabold text-white shadow-md transition-transform hover:bg-slate-800 active:scale-95"
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span>{printLabel}</span>
          </button>
        )}

        {onFabClick && (
          <button
            type="button"
            onClick={onFabClick}
            aria-label={fabLabel}
            title={fabLabel}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-700 text-white shadow-md transition-transform hover:bg-blue-800 active:scale-95"
          >
            <Plus className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
};
