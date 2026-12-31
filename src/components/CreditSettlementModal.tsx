import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Square,
  Wallet,
  Wand2,
  X,
} from 'lucide-react';
import type { AppState } from '../types/accounting';
import {
  LOCAL_CURRENCY,
  applyPartyCreditSettlement,
  formatBalanceLabel,
  formatDisplayDate,
  formatNum,
  getPartyCreditSettlementContext,
  parseEnFloat,
  round2,
  sanitizeDecimalInput,
} from '../lib/accounting';

interface CreditSettlementModalProps {
  open: boolean;
  state: AppState;
  target: { partyName: string; role: 'customer' | 'supplier' } | null;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
}

export const CreditSettlementModal: React.FC<CreditSettlementModalProps> = ({
  open,
  state,
  target,
  onClose,
  onUpdateState,
}) => {
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [syncKey, setSyncKey] = useState('');

  const ctx = useMemo(() => {
    if (!open || !target) return null;
    return getPartyCreditSettlementContext(state, target.partyName, target.role);
  }, [open, state, target]);

  const currentKey = open && target ? `${target.role}:${target.partyName}` : '';
  if (currentKey !== syncKey) {
    setSyncKey(currentKey);
    if (open && ctx) {
      // Pre-select oldest open items automatically up to available credit so user can review or adjust checkboxes immediately
      const initial: Record<string, string> = {};
      let budget = ctx.totalAvailableCredit;
      for (const it of ctx.openItems) {
        if (budget <= 0) break;
        const take = round2(Math.min(it.remaining, budget));
        if (take > 0) {
          initial[it.targetId] = String(take);
          budget = round2(budget - take);
        }
      }
      setAllocMap(initial);
      setErrorMsg('');
    } else {
      setAllocMap({});
      setErrorMsg('');
    }
  }

  if (!open || !target || !ctx) return null;

  const isCustomer = target.role === 'customer';
  const totalSelected = round2(
    ctx.openItems.reduce(
      (s, it) => s + round2(Math.max(0, parseEnFloat(allocMap[it.targetId] || '0'))),
      0
    )
  );
  const selectedCount = ctx.openItems.filter(
    (it) => round2(Math.max(0, parseEnFloat(allocMap[it.targetId] || '0'))) > 0
  ).length;
  const remainingCreditAfter = round2(Math.max(0, ctx.totalAvailableCredit - totalSelected));
  const exceedsAvailable = totalSelected > ctx.totalAvailableCredit + 0.01;

  const toggleItem = (targetId: string, itemRemaining: number) => {
    setErrorMsg('');
    if (allocMap[targetId] !== undefined) {
      const next = { ...allocMap };
      delete next[targetId];
      setAllocMap(next);
      return;
    }

    const otherUsed = round2(
      ctx.openItems.reduce(
        (s, it) =>
          it.targetId === targetId
            ? s
            : s + round2(Math.max(0, parseEnFloat(allocMap[it.targetId] || '0'))),
        0
      )
    );
    const leftCredit = round2(Math.max(0, ctx.totalAvailableCredit - otherUsed));
    const suggested = leftCredit > 0 ? round2(Math.min(itemRemaining, leftCredit)) : itemRemaining;
    setAllocMap({
      ...allocMap,
      [targetId]: String(suggested),
    });
  };

  const handleAutoSelectOldest = () => {
    setErrorMsg('');
    const next: Record<string, string> = {};
    let budget = ctx.totalAvailableCredit;
    for (const it of ctx.openItems) {
      if (budget <= 0) break;
      const take = round2(Math.min(it.remaining, budget));
      if (take > 0) {
        next[it.targetId] = String(take);
        budget = round2(budget - take);
      }
    }
    setAllocMap(next);
  };

  const handleSave = () => {
    setErrorMsg('');
    if (ctx.totalAvailableCredit <= 0) {
      setErrorMsg('لا يوجد رصيد دائن أو افتتاحي متاح للتسوية في هذا الحساب.');
      return;
    }
    if (selectedCount === 0 || totalSelected <= 0) {
      setErrorMsg('الرجاء وضع علامة صح على فاتورة واحدة على الأقل لتسويتها.');
      return;
    }
    if (exceedsAvailable) {
      setErrorMsg(
        `المبلغ المحدد (${formatNum(totalSelected)}) أكبر من الرصيد الدائن المتاح (${formatNum(ctx.totalAvailableCredit)}).`
      );
      return;
    }

    const selections = ctx.openItems
      .map((it) => ({
        targetType: it.targetType,
        targetId: it.targetId,
        amount: round2(Math.min(it.remaining, Math.max(0, parseEnFloat(allocMap[it.targetId] || '0')))),
      }))
      .filter((s) => s.amount > 0);

    const nextState = applyPartyCreditSettlement(state, target.partyName, target.role, selections);
    onUpdateState(nextState);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-[75] flex items-end justify-center bg-slate-900/65 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-emerald-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
        <div className="flex shrink-0 items-center justify-between bg-emerald-700 px-4 py-3 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold sm:text-base">
                تسوية الفواتير من الرصيد الدائن · {ctx.partyName}
              </h3>
              <p className="text-[11px] text-emerald-100">
                اختر الفواتير المتبقية التي تم تسديدها بالرصيد الدائن أو الافتتاحي لإزالتها من كشف المتبقي
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Credit Summary */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700">الرصيد الصافي للحساب:</span>
              <span
                className={`font-num font-extrabold ${
                  ctx.netBalance > 0
                    ? 'text-red-700'
                    : ctx.netBalance < 0
                      ? 'text-emerald-700'
                      : 'text-slate-700'
                }`}
              >
                {formatBalanceLabel(ctx.netBalance)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-emerald-200/80 pt-1.5">
              <span className="font-extrabold text-emerald-950">الرصيد الدائن المتاح لتسوية الفواتير:</span>
              <span className="font-num text-sm font-extrabold text-emerald-700">
                {formatNum(ctx.totalAvailableCredit)} {LOCAL_CURRENCY}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
              {ctx.unallocatedVoucherCredit > 0 && (
                <span>
                  سندات غير مخصصة: <strong className="font-num">{formatNum(ctx.unallocatedVoucherCredit)}</strong>
                </span>
              )}
              {ctx.unallocatedJournalCredit > 0 && (
                <span>
                  قيود غير مخصصة: <strong className="font-num">{formatNum(ctx.unallocatedJournalCredit)}</strong>
                </span>
              )}
              {ctx.openingCreditAvailable > 0 && (
                <span>
                  {isCustomer ? 'رصيد افتتاحي دائن:' : 'رصيد افتتاحي سابق:'}{' '}
                  <strong className="font-num">{formatNum(ctx.openingCreditAvailable)}</strong>
                </span>
              )}
            </div>
          </div>

          {ctx.totalAvailableCredit <= 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-semibold text-amber-900">
              هذا الحساب لا يحتوي حالياً على سندات غير مخصصة أو رصيد افتتاحي دائن متبقٍ للتسوية (قد يكون الفرق ناتجاً عن حركات مزدوجة عميل/مورد). يمكنك استخدام القيد اليومي لترحيل وتسوية الفواتير أو إخفاء الحسابات الصفرية من الخيار بالأعلى.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800">
                  {isCustomer ? 'الفواتير المتبقية' : 'التوريدات المتبقية'} ({ctx.openItems.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAutoSelectOldest}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>تحديد بالأقدم حسب المتاح</span>
                  </button>
                  {selectedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setAllocMap({})}
                      className="inline-flex min-h-[32px] items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      مسح
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
                {ctx.openItems.map((it) => {
                  const checked = allocMap[it.targetId] !== undefined;
                  return (
                    <div
                      key={it.targetId}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        checked
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleItem(it.targetId, it.remaining)}
                          className="flex min-h-[36px] flex-1 items-center gap-2 text-right"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 shrink-0 text-emerald-700" />
                          ) : (
                            <Square className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold text-slate-900">{it.label}</div>
                            <div className="font-num text-[10px] text-slate-500">
                              {formatDisplayDate(it.date)} · الإجمالي: {formatNum(it.total)}
                            </div>
                          </div>
                        </button>
                        <div className="shrink-0 text-left">
                          <div className="text-[10px] text-slate-500">المتبقي</div>
                          <div className="font-num text-xs font-extrabold text-red-700">
                            {formatNum(it.remaining)}
                          </div>
                        </div>
                      </div>

                      {checked && (
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-emerald-200/70 pt-2">
                          <span className="text-[11px] font-bold text-slate-700">
                            المسدّد من الرصيد الدائن:
                          </span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={allocMap[it.targetId] ?? ''}
                              onChange={(e) => {
                                setErrorMsg('');
                                setAllocMap((prev) => ({
                                  ...prev,
                                  [it.targetId]: sanitizeDecimalInput(e.target.value),
                                }));
                              }}
                              className="font-num w-28 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-center text-xs font-extrabold text-emerald-950 focus:border-emerald-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setAllocMap((prev) => ({
                                  ...prev,
                                  [it.targetId]: String(it.remaining),
                                }))
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              كامل
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                <span className={exceedsAvailable ? 'text-red-700' : 'text-slate-800'}>
                  المحدد للتسوية ({selectedCount}):{' '}
                  <span className="font-num">{formatNum(totalSelected)}</span> {LOCAL_CURRENCY}
                </span>
                <span className="font-num text-emerald-700">
                  المتبقي من الرصيد: {formatNum(remainingCreditAfter)}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          {ctx.totalAvailableCredit > 0 && (
            <button
              type="button"
              onClick={handleSave}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>اعتماد تسوية الفواتير المحددة</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
