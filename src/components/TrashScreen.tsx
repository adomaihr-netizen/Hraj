import React, { useState } from 'react';
import { RotateCcw, Trash2, Users, Receipt, FileText, ArrowLeftRight } from 'lucide-react';
import type { AppState } from '../types/accounting';
import {
  dedupeById,
  formatNum,
  getEmptyTrash,
  restoreCashTransferFromTrash,
  restoreInvoiceFromTrash,
  restoreJournalFromTrash,
  restorePartyFromTrash,
  restoreSessionFromTrash,
  restoreVoucherFromTrash,
} from '../lib/accounting';

interface TrashScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
}

export const TrashScreen: React.FC<TrashScreenProps> = ({ state, onUpdateState }) => {
  const [activeTab, setActiveTab] = useState<'parties' | 'vouchers' | 'invoices'>('invoices');
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const rawTrash = state.trash || getEmptyTrash();
  const trash = {
    parties: dedupeById(rawTrash.parties || []),
    invoices: dedupeById(rawTrash.invoices || []),
    supplierSessions: dedupeById(rawTrash.supplierSessions || []),
    vouchers: dedupeById(rawTrash.vouchers || []),
    journalEntries: dedupeById(rawTrash.journalEntries || []),
    cashTransfers: dedupeById(rawTrash.cashTransfers || []),
  };
  const deletedJournals = trash.journalEntries;
  const deletedTransfers = trash.cashTransfers;
  const totalVouchersAndJournals =
    trash.vouchers.length + deletedJournals.length + deletedTransfers.length;
  const totalInvoicesAndSessions = trash.invoices.length + trash.supplierSessions.length;
  const totalAll = trash.parties.length + totalVouchersAndJournals + totalInvoicesAndSessions;

  const handleEmptyTrash = () => {
    onUpdateState({
      ...state,
      trash: getEmptyTrash(),
    });
    setConfirmEmpty(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
        <h2 className="text-base font-bold text-slate-900">سلة المحذوفات</h2>
        <p className="mt-1 text-xs text-slate-500">
          يمكنك استعادة أي حساب أو سند أو قيد أو فاتورة محذوفة بضغطة واحدة، أو تفريغ السلة نهائياً.
        </p>

        {/* 3 Category Buttons */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab('parties')}
            className={`flex min-h-[60px] items-center justify-between rounded-xl px-4 py-3 text-right text-white transition-opacity ${
              activeTab === 'parties' ? 'bg-blue-700 ring-2 ring-blue-300' : 'bg-blue-600/90 hover:opacity-95'
            }`}
          >
            <div>
              <div className="text-sm font-bold">الحسابات المحذوفة</div>
              <div className="font-num text-xs text-blue-100">{trash.parties.length} حساب</div>
            </div>
            <Users className="h-5 w-5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('vouchers')}
            className={`flex min-h-[60px] items-center justify-between rounded-xl px-4 py-3 text-right text-white transition-opacity ${
              activeTab === 'vouchers' ? 'bg-emerald-700 ring-2 ring-emerald-300' : 'bg-emerald-600/90 hover:opacity-95'
            }`}
          >
            <div>
              <div className="text-sm font-bold">السندات والقيود والتحويلات</div>
              <div className="font-num text-xs text-emerald-100">{totalVouchersAndJournals} حركة</div>
            </div>
            <Receipt className="h-5 w-5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('invoices')}
            className={`flex min-h-[60px] items-center justify-between rounded-xl px-4 py-3 text-right text-white transition-opacity ${
              activeTab === 'invoices' ? 'bg-amber-700 ring-2 ring-amber-300' : 'bg-amber-600/90 hover:opacity-95'
            }`}
          >
            <div>
              <div className="text-sm font-bold">الفواتير المحذوفة</div>
              <div className="font-num text-xs text-amber-100">{totalInvoicesAndSessions} فاتورة</div>
            </div>
            <FileText className="h-5 w-5 shrink-0" />
          </button>
        </div>

        {totalAll > 0 && (
          <div className="mt-4">
            {!confirmEmpty ? (
              <button
                type="button"
                onClick={() => setConfirmEmpty(true)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-purple-700 px-4 py-2 text-xs font-bold text-white hover:bg-purple-800"
              >
                <Trash2 className="h-4 w-4" />
                <span>إفراغ سلة المحذوفات ({totalAll})</span>
              </button>
            ) : (
              <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-right">
                <p className="text-xs font-bold text-red-900">
                  هل تريد حذف جميع العناصر في سلة المحذوفات نهائياً؟ لا يمكن التراجع بعد ذلك.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={handleEmptyTrash}
                    className="rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-bold text-white"
                  >
                    نعم، إفراغ السلة
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    تراجع
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Deleted List */}
      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
        {activeTab === 'parties' && (
          <>
            {trash.parties.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">لا توجد حسابات محذوفة.</div>
            ) : (
              trash.parties.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.type} · رصيد سابق: <span className="font-num">{formatNum(p.openingBalance)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateState(restorePartyFromTrash(state, p.id))}
                      className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>استعادة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateState({
                          ...state,
                          trash: { ...trash, parties: trash.parties.filter((x) => x.id !== p.id) },
                        })
                      }
                      aria-label="حذف نهائي"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'vouchers' && (
          <>
            {totalVouchersAndJournals === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">لا توجد سندات أو قيود محذوفة.</div>
            ) : (
              <>
                {trash.vouchers.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-3 p-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        سند {v.kind} · {v.partyName}
                      </div>
                      <div className="font-num text-xs text-slate-500">
                        {v.date} · المبلغ: {formatNum(v.amount)}
                        {v.discountAmount > 0 ? ` · الخصم: ${formatNum(v.discountAmount)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateState(restoreVoucherFromTrash(state, v.id))}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({
                            ...state,
                            trash: { ...trash, vouchers: trash.vouchers.filter((x) => x.id !== v.id) },
                          })
                        }
                        aria-label="حذف نهائي"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {deletedJournals.map((j) => (
                  <div key={j.id} className="flex items-center justify-between gap-3 bg-violet-50/40 p-3.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-violet-950">
                        <ArrowLeftRight className="h-3.5 w-3.5 text-violet-700" />
                        <span>سند قيد · من {j.fromPartyName} إلى {j.toPartyName}</span>
                      </div>
                      <div className="font-num text-xs text-slate-500">
                        {j.date} · المبلغ: {formatNum(j.amount)}{j.note ? ` · ${j.note}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateState(restoreJournalFromTrash(state, j.id))}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({
                            ...state,
                            trash: {
                              ...trash,
                              journalEntries: deletedJournals.filter((x) => x.id !== j.id),
                            },
                          })
                        }
                        aria-label="حذف نهائي"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                {deletedTransfers.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 bg-indigo-50/40 p-3.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-indigo-950">
                        <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-700" />
                        <span>
                          تحويل / مصارفة صندوق · {formatNum(t.fromAmount)} {t.fromCurrency} ←{' '}
                          {formatNum(t.toAmount)} {t.toCurrency}
                        </span>
                      </div>
                      <div className="font-num text-xs text-slate-500">
                        {t.date}
                        {t.note ? ` · ${t.note}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateState(restoreCashTransferFromTrash(state, t.id))}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({
                            ...state,
                            trash: {
                              ...trash,
                              cashTransfers: deletedTransfers.filter((x) => x.id !== t.id),
                            },
                          })
                        }
                        aria-label="حذف نهائي"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {activeTab === 'invoices' && (
          <>
            {totalInvoicesAndSessions === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">لا توجد فواتير محذوفة.</div>
            ) : (
              <>
                {trash.invoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-3 p-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        فاتورة عميل · {inv.customerName}
                      </div>
                      <div className="font-num text-xs text-slate-500">
                        {inv.date} · الإجمالي: {formatNum(inv.total)} ({inv.lines.length} بنود)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateState(restoreInvoiceFromTrash(state, inv.id))}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({
                            ...state,
                            trash: { ...trash, invoices: trash.invoices.filter((x) => x.id !== inv.id) },
                          })
                        }
                        aria-label="حذف نهائي"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {trash.supplierSessions.map((sess) => (
                  <div key={sess.id} className="flex items-center justify-between gap-3 p-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        توريد مورد · {sess.supplierName}
                      </div>
                      <div className="font-num text-xs text-slate-500">
                        {sess.date} · الصافي: {formatNum(sess.netSupp)} ({sess.items.length} عملاء)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateState(restoreSessionFromTrash(state, sess.id))}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({
                            ...state,
                            trash: {
                              ...trash,
                              supplierSessions: trash.supplierSessions.filter((x) => x.id !== sess.id),
                            },
                          })
                        }
                        aria-label="حذف نهائي"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
