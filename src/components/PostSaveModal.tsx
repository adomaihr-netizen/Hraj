import React from 'react';
import { CheckCircle2, ArrowRight, Plus, Send } from 'lucide-react';
import type { CustomerInvoice } from '../types/accounting';
import { formatNum } from '../lib/accounting';

interface PostSaveModalProps {
  open: boolean;
  title: string;
  message: string;
  onBackHome: () => void;
  onAddAnother: () => void;
  savedInvoices?: CustomerInvoice[];
  onSendInvoice?: (inv: CustomerInvoice) => void;
}

export const PostSaveModal: React.FC<PostSaveModalProps> = ({
  open,
  title,
  message,
  onBackHome,
  onAddAnother,
  savedInvoices,
  onSendInvoice,
}) => {
  if (!open) return null;

  return (
    <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{message}</p>

        {savedInvoices && savedInvoices.length > 0 && onSendInvoice && (
          <div className="mt-4 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-right">
            <div className="text-[11px] font-bold text-emerald-900">
              إرسال الفاتورة أو المبلغ للعملاء:
            </div>
            {savedInvoices.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-bold text-slate-900">{inv.customerName}</div>
                  <div className="font-num text-[11px] text-slate-600">
                    {formatNum(inv.total)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSendInvoice(inv)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                >
                  <Send className="h-3 w-3" />
                  <span>إرسال</span>
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onAddAnother}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>حفظ وإضافة عملية أخرى</span>
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة إلى الواجهة الرئيسية</span>
          </button>
        </div>
      </div>
    </div>
  );
};
