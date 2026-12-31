import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Search, X } from 'lucide-react';
import type { AppState } from '../types/accounting';
import { formatBalanceLabel, getPartyNetBalance } from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';

interface QuickStatementModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onOpenStatement: (options: { partyName?: string; tab?: 'remaining' | 'totals' | 'custom' }) => void;
}

export const QuickStatementModal: React.FC<QuickStatementModalProps> = ({
  open,
  state,
  onClose,
  onOpenStatement,
}) => {
  const [query, setQuery] = useState('');
  const [selectedParty, setSelectedParty] = useState('');

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedParty('');
    }
  }, [open]);

  if (!open) return null;

  const chosenName = (selectedParty || query).trim();

  const handleGoSearch = () => {
    onClose();
    onOpenStatement({ partyName: chosenName || undefined, tab: 'custom' });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">بحث عن حساب (كشف الحساب)</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">بحث عن حساب</label>
            <PartyAutocomplete
              value={query}
              onChange={(val) => {
                setQuery(val);
                setSelectedParty('');
              }}
              onSelectParty={(name) => {
                setQuery(name);
                setSelectedParty(name);
              }}
              parties={state.parties}
              placeholder="اكتب اسم العميل أو المورد أو اتركه فارغاً للكل..."
              onEnterKey={handleGoSearch}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">أو اختيار الحساب</label>
            <select
              value={selectedParty}
              onChange={(e) => {
                setSelectedParty(e.target.value);
                setQuery(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="">جميع الحسابات</option>
              {[...state.parties]
                .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
                .map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name} ({p.type}) · {formatBalanceLabel(getPartyNetBalance(state, p.name))}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenStatement({ tab: 'remaining' });
              }}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700" />
              <span>جدول الفواتير المتبقية</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenStatement({ tab: 'totals' });
              }}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-blue-700" />
              <span>الإجمالي لكل حساب</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 bg-slate-50 p-3">
          <button
            type="button"
            onClick={handleGoSearch}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-900 hover:bg-amber-500"
          >
            <Search className="h-3.5 w-3.5" />
            <span>بحث وعرض الكشف</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
