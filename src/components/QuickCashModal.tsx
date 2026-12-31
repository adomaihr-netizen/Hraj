import React, { useMemo } from 'react';
import { ArrowLeftRight, ChevronLeft, Landmark, Receipt, Wallet, X } from 'lucide-react';
import type { AppState, CashAccount } from '../types/accounting';
import {
  LOCAL_CURRENCY,
  formatNum,
  getCashAccounts,
  getCashBalancesByCurrency,
  getVoucherCashAmount,
  getVoucherCashCurrency,
  round2,
} from '../lib/accounting';

interface QuickCashModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onOpenCashScreen: (options?: { accountId?: string | null; openTransfer?: boolean }) => void;
  onOpenQuickVoucher: (kind: 'قبض' | 'صرف') => void;
}

export const QuickCashModal: React.FC<QuickCashModalProps> = ({
  open,
  state,
  onClose,
  onOpenCashScreen,
  onOpenQuickVoucher,
}) => {
  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);
  const currencySummaries = useMemo(() => getCashBalancesByCurrency(state, 'all'), [state]);

  const boxBalances = useMemo(() => {
    const accountIds = new Set(cashAccounts.map((a) => a.id));
    const mainId = cashAccounts[0]?.id;

    return cashAccounts.map((acc) => {
      const cur = acc.currency || LOCAL_CURRENCY;
      let balance = round2(acc.openingBalance || 0);

      for (const v of state.vouchers) {
        const vBoxId = v.cashAccountId && accountIds.has(v.cashAccountId) ? v.cashAccountId : mainId;
        if (vBoxId !== acc.id) continue;
        if (getVoucherCashCurrency(v) !== cur) continue;
        const amt = getVoucherCashAmount(v);
        balance = round2(balance + (v.kind === 'قبض' ? amt : -amt));
      }

      for (const t of state.cashTransfers || []) {
        const fromId = accountIds.has(t.fromCashAccountId) ? t.fromCashAccountId : mainId;
        const toId = accountIds.has(t.toCashAccountId) ? t.toCashAccountId : mainId;
        if (fromId === acc.id && t.fromCurrency === cur) {
          balance = round2(balance - (t.fromAmount || 0));
        }
        if (toId === acc.id && t.toCurrency === cur) {
          balance = round2(balance + (t.toAmount || 0));
        }
      }

      return { account: acc, currency: cur, balance };
    });
  }, [cashAccounts, state.vouchers, state.cashTransfers]);

  if (!open) return null;

  const renderIcon = (acc: CashAccount) => {
    if (acc.kind === 'بنك') return <Landmark className="h-4 w-4 text-blue-700" />;
    if (acc.kind === 'صرافة') return <ArrowLeftRight className="h-4 w-4 text-amber-700" />;
    return <Wallet className="h-4 w-4 text-emerald-700" />;
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl border-2 border-blue-500 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
        <div className="flex justify-center bg-blue-700 pt-2 sm:hidden">
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        <div className="flex items-center justify-between bg-gradient-to-l from-blue-700 to-blue-800 px-4 py-3 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold sm:text-base">
                {cashAccounts.length > 1 ? 'الصناديق والبنوك' : 'الصندوق'}
              </h3>
              <p className="text-[11px] text-blue-100">
                اختر صندوقاً لعرض كشفه أو نفّذ تحويلاً ومصارفة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[75dvh] space-y-3 overflow-y-auto p-4">
          {/* Currency Totals */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {currencySummaries.map((cur) => (
              <div
                key={cur.currency}
                className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2.5"
              >
                <span className="text-xs font-bold text-slate-700">{cur.currency}</span>
                <span
                  className={`font-num text-sm font-black ${
                    cur.balance >= 0 ? 'text-blue-800' : 'text-red-700'
                  }`}
                >
                  {formatNum(cur.balance)}
                </span>
              </div>
            ))}
          </div>

          {/* Individual Cash Accounts */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500">
              الحسابات النقدية ({boxBalances.length})
            </div>
            {boxBalances.map(({ account, currency, balance }) => (
              <button
                key={account.id}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCashScreen({ accountId: account.id });
                }}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-right transition-colors hover:border-blue-400 hover:bg-blue-50/60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white">
                    {renderIcon(account)}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-slate-900">
                      {account.name}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      {account.kind} · {currency}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`font-num text-xs font-black ${
                      balance >= 0 ? 'text-blue-800' : 'text-red-700'
                    }`}
                  >
                    {formatNum(balance)}
                  </span>
                  <ChevronLeft className="h-4 w-4 text-slate-400" />
                </div>
              </button>
            ))}
          </div>

          {/* Quick Action Squares */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCashScreen({ accountId: null });
              }}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800"
            >
              <Wallet className="h-4 w-4" />
              <span>سجل الصندوق والمطابقة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCashScreen({ accountId: null, openTransfer: true });
              }}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>تحويل / مصارفة عملة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQuickVoucher('قبض');
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              <Receipt className="h-4 w-4" />
              <span>سند قبض سريع</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQuickVoucher('صرف');
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100"
            >
              <Receipt className="h-4 w-4" />
              <span>سند صرف سريع</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
