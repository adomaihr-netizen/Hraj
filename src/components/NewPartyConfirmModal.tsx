import React, { useState } from 'react';
import { UserPlus, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { Party, PartyType } from '../types/accounting';
import { findSimilarPartyNames, formatBalanceLabel } from '../lib/accounting';

export interface PendingNewParty {
  name: string;
  branch: PartyType;
  phone?: string;
  openingBalance?: number;
  openingDate?: string;
}

interface NewPartyConfirmModalProps {
  open: boolean;
  items: PendingNewParty[];
  existingParties?: Party[];
  onConfirm: (confirmed: PendingNewParty[]) => void;
  onCancel: () => void;
}

const BRANCH_OPTIONS: Array<{ value: PartyType; label: string; hint: string }> = [
  { value: 'عميل', label: 'عميل', hint: 'مشتري / مدين' },
  { value: 'مورد', label: 'مورد', hint: 'توريد بضاعة' },
  { value: 'حسابات أخرى', label: 'حسابات أخرى', hint: 'مصاريف / رواتب' },
];

export const NewPartyConfirmModal: React.FC<NewPartyConfirmModalProps> = ({
  open,
  items,
  existingParties = [],
  onConfirm,
  onCancel,
}) => {
  const [drafts, setDrafts] = useState<PendingNewParty[]>(items);
  const [prevKey, setPrevKey] = useState<string>('');

  const key = open ? items.map((i) => `${i.name}:${i.branch}`).join('|') : '';
  if (key !== prevKey) {
    setPrevKey(key);
    if (open) {
      setDrafts(items.map((i) => ({ ...i })));
    }
  }

  if (!open || drafts.length === 0) return null;

  const updateBranch = (idx: number, branch: PartyType) => {
    setDrafts((prev) => prev.map((it, i) => (i === idx ? { ...it, branch } : it)));
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">تأكيد إضافة حساب جديد</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                اختر فرع الحساب لكل اسم جديد قبل اعتماده في النظام
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {drafts.map((item, idx) => {
            const similarMatches = findSimilarPartyNames(existingParties, item.name).slice(0, 3);
            return (
              <div
                key={`${item.name}_${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900">{item.name}</div>
                  {item.phone && (
                    <span className="font-num text-xs text-slate-600" dir="ltr">
                      {item.phone}
                    </span>
                  )}
                </div>
                {typeof item.openingBalance === 'number' && item.openingBalance !== 0 && (
                  <div className="mt-1 text-xs font-semibold text-slate-600">
                    الرصيد الافتتاحي:{' '}
                    <span className="font-num text-slate-900">
                      {formatBalanceLabel(item.openingBalance)}
                    </span>
                  </div>
                )}
                {similarMatches.length > 0 && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-bold text-amber-950">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <div>
                      تنبيه تشابه: توجد أسماء مسجلة قريبة (
                      {similarMatches.map((m) => `${m.name} [${m.type}]`).join('، ')}) — تأكد قبل الإضافة.
                    </div>
                  </div>
                )}

              <div className="mt-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  فرع الحساب:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {BRANCH_OPTIONS.map((opt) => {
                    const active = item.branch === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updateBranch(idx, opt.value)}
                        className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                          active
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.label}</div>
                        <div
                          className={`mt-0.5 text-[10px] ${
                            active ? 'text-teal-100' : 'text-slate-500'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onConfirm(drafts)}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>تأكيد الإضافة والمتابعة</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            تراجع وتعديل
          </button>
        </div>
      </div>
    </div>
  );
};
