import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Edit3,
  Trash2,
  Printer,
  Plus,
  AlertCircle,
  Eye,
  EyeOff,
  FileText,
  Check,
  Receipt,
  ChevronRight,
  ChevronLeft,
  MoreVertical,
  Link2,
  Save,
} from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import {
  MAIN_CASH_ACCOUNT_ID,
  TAX_ACCOUNT_NAME,
  applyHarajRounding,
  archiveSessionToTrash,
  buildPartyBalancesMap,
  createId,
  dedupeById,
  ensurePartyExists,
  findSessionAdvanceVoucher,
  formatBalanceLabel,
  formatNum,
  getCashAccounts,
  getDefaultSupplierHarajPct,
  getHarajRoundingStep,
  getSessionRemaining,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  round2,
  sanitizeDecimalInput,
  updateSupplierSessionAdvance,
  updateSupplierSessionAndSync,
  updateSupplierSessionNote,
} from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { DateInput } from './DateInput';
import { MOVEMENT_COLORS } from '../lib/movementColors';

interface SupplierSessionModalProps {
  state: AppState;
  session: SupplierSession | null;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onPrint?: (title: string) => void;
  onEditOriginalSession?: (sessionId: string) => void;
  onOpenQuickVoucher?: (partyName: string, kind: 'قبض' | 'صرف') => void;
  onOpenLinkedInvoice?: (invoice: CustomerInvoice) => void;
  onOpenLinkedVoucher?: (voucher: Voucher) => void;
  onPrev?: () => void;
  onNext?: () => void;
  navIndex?: number;
  navTotal?: number;
  privacyActive?: boolean;
  onRequestUnlockPrivacy?: () => void;
}

interface EditSupRow {
  id: string;
  qty: string;
  price: string;
  buyerName: string;
  note?: string;
}

export const SupplierSessionModal: React.FC<SupplierSessionModalProps> = ({
  state,
  session,
  onClose,
  onUpdateState,
  onPrint,
  onEditOriginalSession,
  onOpenQuickVoucher,
  onOpenLinkedInvoice,
  onOpenLinkedVoucher,
  onPrev,
  onNext,
  navIndex,
  navTotal,
  privacyActive = false,
  onRequestUnlockPrivacy,
}) => {
  const [panel, setPanel] = useState<'none' | 'edit' | 'confirmDelete'>('none');
  const [moreOpen, setMoreOpen] = useState(false);
  const [showOwnerDetails, setShowOwnerDetails] = useState(true);
  const effectiveShowOwnerDetails = !privacyActive && showOwnerDetails;
  const [errorMsg, setErrorMsg] = useState('');
  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);

  const [editSupplierName, setEditSupplierName] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editTax, setEditTax] = useState('0');
  const [editPriorDebt, setEditPriorDebt] = useState('0');
  const [editAdvancePaid, setEditAdvancePaid] = useState('0');
  const [editAdvanceCashId, setEditAdvanceCashId] = useState(MAIN_CASH_ACCOUNT_ID);
  const [editHarajManual, setEditHarajManual] = useState<string | null>(null);
  const [editItems, setEditItems] = useState<EditSupRow[]>([]);
  const [pendingNewParties, setPendingNewParties] = useState<PendingNewParty[] | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [quickAdvEditing, setQuickAdvEditing] = useState(false);
  const [quickAdvAmountStr, setQuickAdvAmountStr] = useState('0');
  const [quickAdvCashId, setQuickAdvCashId] = useState(MAIN_CASH_ACCOUNT_ID);
  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);

  useEffect(() => {
    setPanel('none');
    setMoreOpen(false);
    setErrorMsg('');
    setPendingNewParties(null);
    setEditingNote(false);
    setQuickAdvEditing(false);
    setNoteDraft(session?.note || '');
  }, [session?.id]);

  // Linked Customer Invoices & Payment Vouchers
  const linkedInvoices = useMemo(() => {
    if (!session) return [];
    return dedupeById(
      state.invoices.filter((inv) =>
        inv.lines.some((l) => l.sourceSessionId === session.id)
      )
    );
  }, [session, state.invoices]);

  const linkedVouchers = useMemo(() => {
    if (!session) return [];
    return dedupeById(
      state.vouchers.filter(
        (v) =>
          v.sourceSessionAdvanceId === session.id ||
          v.id === session.advanceVoucherId ||
          v.allocations.some((a) => a.targetType === 'session' && a.targetId === session.id)
      )
    );
  }, [session, state.vouchers]);

  if (!session) return null;

  const rem = getSessionRemaining(session);
  const linkedAdvVoucher = findSessionAdvanceVoucher(state.vouchers, session);
  const sessionAdvancePaid = round2(session.advancePaid ?? linkedAdvVoucher?.amount ?? 0);
  const sessionAdvanceCashId =
    session.advanceCashAccountId ?? linkedAdvVoucher?.cashAccountId ?? MAIN_CASH_ACCOUNT_ID;
  const sessionAdvanceCashName =
    cashAccounts.find((c) => c.id === sessionAdvanceCashId)?.name || 'الصندوق الرئيسي';
  const advAllocAmt = round2(
    linkedAdvVoucher
      ? (linkedAdvVoucher.allocations || [])
          .filter((a) => a.targetType === 'session' && a.targetId === session.id)
          .reduce((s, a) => s + (a.amount || 0), 0)
      : 0
  );
  const otherCashPaid = round2(Math.max(0, (session.paid || 0) - advAllocAmt));
  const advExcessAmt = round2(Math.max(0, sessionAdvancePaid - advAllocAmt));

  const openEdit = () => {
    if (onEditOriginalSession) {
      onEditOriginalSession(session.id);
      return;
    }
    setErrorMsg('');
    setMoreOpen(false);
    setEditSupplierName(session.supplierName);
    setEditDate(session.date);
    setEditNote(session.note || '');
    setEditTax(String(session.tax || 0));
    setEditPriorDebt(String(session.priorDebtApplied || 0));
    setEditAdvancePaid(String(sessionAdvancePaid));
    setEditAdvanceCashId(sessionAdvanceCashId);
    setEditHarajManual(session.customHaraj4 ? String(session.haraj4 || 0) : null);
    setEditItems(
      session.items.length > 0
        ? session.items.map((it) => ({
            id: it.id,
            qty: String(it.qty),
            price: String(it.price),
            buyerName: it.buyerName,
            note: it.note || '',
          }))
        : [{ id: createId('sit'), qty: '1', price: String(session.subTotal), buyerName: '', note: '' }]
    );
    setPanel(panel === 'edit' ? 'none' : 'edit');
  };

  const sessRatePct = session.harajRatePct ?? getDefaultSupplierHarajPct(state);
  const sessStep = session.roundingStep ?? getHarajRoundingStep(state);

  const editSubTotal = round2(
    editItems.reduce((s, it) => s + parseEnFloat(it.qty) * parseEnFloat(it.price), 0)
  );
  const editAutoHaraj4 = round2(editSubTotal * (sessRatePct / 100));
  const editIsCustomHaraj = editHarajManual !== null;
  const editHaraj4 = editIsCustomHaraj
    ? round2(Math.max(0, parseEnFloat(editHarajManual)))
    : editAutoHaraj4;
  const editPriorDebtNum = round2(
    Math.min(Math.max(0, editSubTotal - editHaraj4 - parseEnFloat(editTax)), Math.max(0, parseEnFloat(editPriorDebt)))
  );
  const editAdvanceNum = round2(Math.max(0, parseEnFloat(editAdvancePaid)));
  const editNetPreview = applyHarajRounding(
    editSubTotal - editHaraj4 - parseEnFloat(editTax) - editPriorDebtNum,
    sessStep
  );

  // Visual balance diff preview
  const oldSuppKey = normalizeArabicSearch(session.supplierName);
  const cleanEditSupp = normalizePartyName(editSupplierName);
  const newSuppKey = normalizeArabicSearch(cleanEditSupp);
  const oldSuppBal = balancesByName.get(oldSuppKey) || 0;
  const newSuppBal = balancesByName.get(newSuppKey) || 0;
  const suppRenamed = Boolean(newSuppKey && newSuppKey !== oldSuppKey);
  const projectedSuppBal = suppRenamed
    ? round2(newSuppBal - editNetPreview + editAdvanceNum)
    : round2(oldSuppBal + session.netSupp - sessionAdvancePaid - editNetPreview + editAdvanceNum);

  const getValidEditData = ():
    | { ok: false; error: string }
    | {
        ok: true;
        cleanSupplier: string;
        valid: Array<{ id?: string; qty: number; price: number; buyerName: string; note?: string }>;
      } => {
    const cleanSupplier = normalizePartyName(editSupplierName);
    if (!cleanSupplier) {
      return { ok: false, error: 'الرجاء إدخال اسم المورد.' };
    }
    const valid: Array<{ id?: string; qty: number; price: number; buyerName: string; note?: string }> = [];
    for (const r of editItems) {
      const qty = parseEnFloat(r.qty);
      const price = parseEnFloat(r.price);
      const buyerName = normalizePartyName(r.buyerName);
      if (qty > 0 && price > 0) {
        if (!buyerName) {
          return { ok: false, error: 'الرجاء إدخال اسم المشتري (العميل) لكل سطر.' };
        }
        valid.push({ id: r.id, qty, price, buyerName, note: r.note?.trim() || undefined });
      }
    }
    if (valid.length === 0) {
      return { ok: false, error: 'أدخل سطراً واحداً صحيحاً على الأقل.' };
    }
    return { ok: true, cleanSupplier, valid };
  };

  const commitSaveEdit = (confirmedParties?: PendingNewParty[]) => {
    const parsed = getValidEditData();
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    let baseState = state;
    if (confirmedParties && confirmedParties.length > 0) {
      let nextParties = state.parties;
      for (const cp of confirmedParties) {
        nextParties = ensurePartyExists(nextParties, cp.name, cp.branch).parties;
      }
      baseState = { ...state, parties: nextParties };
    }

    const next = updateSupplierSessionAndSync(baseState, session.id, {
      supplierName: parsed.cleanSupplier,
      dateISO: editDate || session.date,
      tax: Math.max(0, parseEnFloat(editTax)),
      haraj4: editHaraj4,
      customHaraj4: editIsCustomHaraj,
      priorDebtApplied: editPriorDebtNum,
      advancePaid: editAdvanceNum,
      advanceCashAccountId: editAdvanceCashId,
      note: editNote,
      items: parsed.valid,
    });
    onUpdateState(next);
    setNoteDraft(editNote.trim());
    setPanel('none');
  };

  const handleSaveQuickNote = () => {
    const next = updateSupplierSessionNote(state, session.id, noteDraft);
    onUpdateState(next);
    setEditingNote(false);
  };

  const handleSaveEdit = () => {
    setErrorMsg('');
    const parsed = getValidEditData();
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    const existingNames = new Set(state.parties.map((p) => normalizePartyName(p.name)));
    const newParties: PendingNewParty[] = [];
    const seen = new Set<string>();

    if (!existingNames.has(parsed.cleanSupplier)) {
      seen.add(parsed.cleanSupplier);
      newParties.push({ name: parsed.cleanSupplier, branch: 'مورد' });
    }
    for (const item of parsed.valid) {
      if (!existingNames.has(item.buyerName) && !seen.has(item.buyerName)) {
        seen.add(item.buyerName);
        newParties.push({ name: item.buyerName, branch: 'عميل' });
      }
    }

    if (newParties.length > 0) {
      setPendingNewParties(newParties);
      return;
    }

    commitSaveEdit();
  };

  const handleDelete = () => {
    const next = archiveSessionToTrash(state, session.id);
    onUpdateState(next);
    setPanel('none');
    onClose();
  };

  const showNav = Boolean(onPrev || onNext);

  const sessTheme = MOVEMENT_COLORS.session;

  return (
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`print-modal-box flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl sm:pb-0 ${sessTheme.modalBorderClass}`}
      >
        {/* Bottom-Sheet Drag Handle on Mobile */}
        <div className={`no-print flex justify-center pt-2 sm:hidden ${sessTheme.headerBgClass}`}>
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        {/* Sticky Colored Header + Spaced Prev/Next Navigation */}
        <div className={`no-print shrink-0 px-4 py-3 ${sessTheme.headerBgClass}`}>
          {showNav && (
            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onPrev}
                disabled={!onPrev}
                className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
                <span>السابق</span>
              </button>
              {typeof navIndex === 'number' && typeof navTotal === 'number' && (
                <span className="font-num text-xs font-bold text-white/90">
                  {navIndex + 1} / {navTotal}
                </span>
              )}
              <button
                type="button"
                onClick={onNext}
                disabled={!onNext}
                className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-35"
              >
                <span>التالي</span>
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-[76px_1fr_76px] items-center gap-1.5">
            <div className="flex justify-start">
              <span className="inline-flex items-center rounded-md border border-white/35 bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white whitespace-nowrap">
                توريد مورد
              </span>
            </div>
            <h3 className="truncate text-center text-base font-extrabold text-white">
              {session.supplierName}
            </h3>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-amber-50">
            <span>
              التاريخ: <span className="font-num font-bold text-white">{session.date}</span>
            </span>
            <span>
              المتبقي: <span className="font-num font-bold text-white">{formatNum(rem)}</span>
            </span>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {/* Print-only company header */}
          <div className="print-only mb-4 hidden border-b-2 border-slate-900 pb-3 text-center">
            <div className="flex items-center justify-center gap-3">
              {state.settings.logoDataUrl && (
                <img
                  src={state.settings.logoDataUrl}
                  alt={state.settings.companyName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-lg border border-slate-300 object-cover"
                />
              )}
              <div>
                <h2 className="text-lg font-bold">{state.settings.companyName}</h2>
                <p className="text-xs text-slate-700">
                  فاتورة المورد: {session.supplierName} · {session.date}
                </p>
              </div>
            </div>
          </div>

          {/* Safe Supplier View (Default + Always Used For Print) */}
          <div className={`safe-print-only ${effectiveShowOwnerDetails ? 'hidden' : ''}`}>
            {session.items.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="px-2 py-2 text-center font-semibold">
                        {session.items.some((it) => it.note?.trim()) ? 'البيان' : '#'}
                      </th>
                      <th className="px-2 py-2 text-center font-semibold">العدد</th>
                      <th className="px-2 py-2 text-center font-semibold">السعر</th>
                      <th className="px-2 py-2 text-center font-semibold">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {session.items.map((it, idx) => (
                      <tr key={it.id}>
                        <td className="px-2 py-2 text-center font-medium text-slate-700">
                          {it.note?.trim() || <span className="font-num">{idx + 1}</span>}
                        </td>
                        <td className="font-num px-2 py-2 text-center">{it.qty}</td>
                        <td className="font-num px-2 py-2 text-center">{formatNum(it.price)}</td>
                        <td className="font-num px-2 py-2 text-center font-semibold">{formatNum(it.base)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 divide-y divide-slate-200 text-sm font-semibold">
              <div className="flex justify-between bg-white px-3.5 py-2.5">
                <span>إجمالي المبيعات</span>
                <span className="font-num">{formatNum(session.subTotal)}</span>
              </div>
              <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                <span>حراج</span>
                <span className="font-num">{formatNum(session.haraj4)}</span>
              </div>
              <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                <span>ضريبة</span>
                <span className="font-num">{formatNum(session.tax)}</span>
              </div>
              {session.priorDebtApplied > 0 && (
                <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                  <span>خصم مبالغ سابقة</span>
                  <span className="font-num">{formatNum(session.priorDebtApplied)}</span>
                </div>
              )}
              <div className="flex justify-between bg-emerald-50 px-3.5 py-2.5 text-emerald-900">
                <span>الصافي المستحق للمورد</span>
                <span className="font-num">{formatNum(session.netSupp)}</span>
              </div>
              {sessionAdvancePaid > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-1 bg-blue-50/70 px-3.5 py-2.5 text-blue-950">
                  <div>
                    <span>المدفوع مقدماً</span>
                    {advExcessAmt > 0 && (
                      <span className="mr-1.5 text-[11px] font-medium text-emerald-700">
                        (منها {formatNum(advExcessAmt)} على الحساب)
                      </span>
                    )}
                  </div>
                  <span className="font-num">{formatNum(sessionAdvancePaid)}</span>
                </div>
              )}
              {(otherCashPaid > 0 || sessionAdvancePaid === 0) && (
                <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                  <span>{sessionAdvancePaid > 0 ? 'المدفوع نقداً (سندات أخرى)' : 'المدفوع نقداً'}</span>
                  <span className="font-num">{formatNum(otherCashPaid)}</span>
                </div>
              )}
              <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                <span>الخصم</span>
                <span className="font-num">{formatNum(session.discount || 0)}</span>
              </div>
              <div className="flex justify-between bg-red-50 px-3.5 py-2.5 text-red-800">
                <span>المتبقي للمورد</span>
                <span className="font-num">{formatNum(rem)}</span>
              </div>
            </div>
          </div>

          {/* Owner-Only Detailed View (Screen Only, Never Printed) */}
          {effectiveShowOwnerDetails && (
            <div className="owner-only-screen">
              {session.items.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-amber-300">
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-amber-50 text-amber-950">
                        <th className="px-2.5 py-2 text-right font-semibold">المشتري (العميل)</th>
                        <th className="px-2 py-2 text-center font-semibold">العدد</th>
                        <th className="px-2 py-2 text-center font-semibold">السعر</th>
                        <th className="px-2 py-2 text-center font-semibold">الأساسي</th>
                        <th className="px-2 py-2 text-center font-semibold">
                          الصافي
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {session.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-2.5 py-2 font-medium text-slate-800">
                            <div>{it.buyerName || '-'}</div>
                            {it.note?.trim() && (
                              <div className="mt-0.5 text-[11px] font-semibold text-blue-700">
                                البيان: {it.note.trim()}
                              </div>
                            )}
                          </td>
                          <td className="font-num px-2 py-2 text-center">{it.qty}</td>
                          <td className="font-num px-2 py-2 text-center">{formatNum(it.price)}</td>
                          <td className="font-num px-2 py-2 text-center">{formatNum(it.base)}</td>
                          <td className="font-num px-2 py-2 text-center font-semibold">{formatNum(it.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 overflow-hidden rounded-xl border border-amber-200 divide-y divide-slate-200 text-sm font-semibold">
                <div className="flex justify-between bg-white px-3.5 py-2.5">
                  <span>إجمالي المشتريات</span>
                  <span className="font-num">{formatNum(session.subTotal)}</span>
                </div>
                <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                  <span>حراج</span>
                  <span className="font-num">{formatNum(session.haraj4)}</span>
                </div>
                <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                  <span>الضريبة (تُرحّل إلى {TAX_ACCOUNT_NAME})</span>
                  <span className="font-num">{formatNum(session.tax)}</span>
                </div>
                {session.priorDebtApplied > 0 && (
                  <div className="flex justify-between bg-red-50/70 px-3.5 py-2.5 text-red-800">
                    <span>خصم مبالغ سابقة على المورد</span>
                    <span className="font-num">{formatNum(session.priorDebtApplied)}</span>
                  </div>
                )}
                <div className="flex justify-between bg-emerald-50 px-3.5 py-2.5 text-emerald-900">
                  <span>
                    {sessStep > 1
                      ? `الصافي المستحق للمورد (مقرب ${sessStep})`
                      : 'الصافي المستحق للمورد'}
                  </span>
                  <span className="font-num">{formatNum(session.netSupp)}</span>
                </div>
                <div className="bg-blue-50/70 px-3.5 py-2.5 text-blue-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>المدفوع مقدماً</span>
                        {!quickAdvEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuickAdvAmountStr(String(sessionAdvancePaid));
                              setQuickAdvCashId(sessionAdvanceCashId);
                              setQuickAdvEditing(true);
                            }}
                            className="no-print rounded border border-blue-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-blue-800 hover:bg-blue-100"
                          >
                            {sessionAdvancePaid > 0 ? 'تعديل' : 'إضافة'}
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] font-medium text-blue-800">
                        {sessionAdvancePaid > 0
                          ? `مخصوم من: ${sessionAdvanceCashName} · بتاريخ ${session.date}`
                          : `يُخصم من الصندوق بنفس تاريخ الفاتورة (${session.date})`}
                        {advExcessAmt > 0 && (
                          <span className="mr-1.5 text-emerald-700 font-bold">
                            · فائض {formatNum(advExcessAmt)} على الحساب
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-num font-bold text-blue-950">
                      {formatNum(sessionAdvancePaid)}
                    </span>
                  </div>
                  {quickAdvEditing && (
                    <div className="no-print mt-2 flex flex-wrap items-center gap-2 border-t border-blue-200 pt-2">
                      {cashAccounts.length > 1 && (
                        <select
                          aria-label="الصندوق المخصوم منه"
                          value={quickAdvCashId}
                          onChange={(e) => setQuickAdvCashId(e.target.value)}
                          className="rounded-md border border-blue-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-800"
                        >
                          {cashAccounts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        lang="en"
                        aria-label="مبلغ المدفوع مقدماً"
                        value={quickAdvAmountStr}
                        onChange={(e) => setQuickAdvAmountStr(sanitizeDecimalInput(e.target.value))}
                        onFocus={(e) => e.target.select()}
                        className="font-num w-28 rounded-md border-2 border-blue-400 bg-white px-2.5 py-1 text-center text-xs font-bold text-blue-950"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nextAmt = round2(Math.max(0, parseEnFloat(quickAdvAmountStr)));
                          const next = updateSupplierSessionAdvance(
                            state,
                            session.id,
                            nextAmt,
                            quickAdvCashId
                          );
                          onUpdateState(next);
                          setQuickAdvEditing(false);
                        }}
                        className="flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>حفظ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickAdvEditing(false)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
                {(otherCashPaid > 0 || sessionAdvancePaid === 0) && (
                  <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                    <span>{sessionAdvancePaid > 0 ? 'المدفوع نقداً (سندات أخرى)' : 'المدفوع نقداً'}</span>
                    <span className="font-num">{formatNum(otherCashPaid)}</span>
                  </div>
                )}
                <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                  <span>الخصم المكتسب</span>
                  <span className="font-num">{formatNum(session.discount || 0)}</span>
                </div>
                <div className="flex justify-between bg-red-50 px-3.5 py-2.5 text-red-800">
                  <span>المتبقي للمورد</span>
                  <span className="font-num">{formatNum(rem)}</span>
                </div>
              </div>

              {linkedInvoices.length > 0 && (
                <div className="no-print mt-4 rounded-xl border border-amber-300 bg-amber-50/60 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                    <Link2 className="h-3.5 w-3.5 text-amber-700" />
                    <span>فواتير العملاء المرتبطة بهذا التوريد ({linkedInvoices.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {linkedInvoices.map((inv) => (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => onOpenLinkedInvoice?.(inv)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-right text-xs transition-colors hover:bg-blue-50"
                      >
                        <div className="min-w-0">
                          <span className="ml-1.5 inline-block rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            فاتورة بيع
                          </span>
                          <span className="font-bold text-slate-900">{inv.customerName}</span>
                          <span className="font-num mr-1.5 text-slate-500">({inv.date})</span>
                        </div>
                        <div className="font-num shrink-0 font-bold text-blue-900">
                          {formatNum(inv.total)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Other Linked Movements at Bottom: Payment Vouchers */}
          {linkedVouchers.length > 0 && (
            <div className="no-print mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                <Link2 className="h-3.5 w-3.5 text-rose-700" />
                <span>السندات المرتبطة بهذا التوريد ({linkedVouchers.length})</span>
              </div>
              <div className="space-y-1.5">
                {linkedVouchers.map((v) => {
                  const alloc = v.allocations.find(
                    (a) => a.targetType === 'session' && a.targetId === session.id
                  );
                  const isReceipt = v.kind === 'قبض';
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onOpenLinkedVoucher?.(v)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-right text-xs transition-colors ${
                        isReceipt
                          ? 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100'
                          : 'border-rose-200 bg-rose-50/70 hover:bg-rose-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <span
                          className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                            isReceipt ? 'bg-emerald-700' : 'bg-rose-700'
                          }`}
                        >
                          سند {v.kind}
                        </span>
                        <span className="font-num font-bold text-slate-800">{v.date}</span>
                        {v.note && <span className="mr-1.5 text-slate-600">· {v.note}</span>}
                      </div>
                      <div
                        className={`font-num shrink-0 font-extrabold ${
                          isReceipt ? 'text-emerald-800' : 'text-rose-800'
                        }`}
                      >
                        {formatNum(alloc?.amount || v.amount)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* البيان (Supplier Session Note / Reminder) */}
          {(session.note || editingNote) && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <FileText className="h-3.5 w-3.5 text-slate-500" />
                  <span>البيان</span>
                </span>
                {!editingNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setNoteDraft(session.note || '');
                      setEditingNote(true);
                    }}
                    className="no-print text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    تعديل البيان
                  </button>
                )}
              </div>
              {editingNote ? (
                <div className="no-print mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="اكتب بياناً، تذكيراً، أو تفاصيل الفاتورة..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    autoFocus
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleSaveQuickNote}
                      className="flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>حفظ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNoteDraft(session.note || '');
                        setEditingNote(false);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 whitespace-pre-wrap text-xs font-medium text-slate-800">
                  {session.note}
                </p>
              )}
            </div>
          )}

          {!session.note && !editingNote && (
            <div className="no-print mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setNoteDraft('');
                  setEditingNote(true);
                }}
                className="flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة بيان / تذكير للفاتورة</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="no-print mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {panel === 'edit' && (
            <div className="no-print mt-4 rounded-xl border border-amber-300 bg-amber-50/40 p-4">
              <h4 className="text-sm font-bold text-amber-900">
                تعديل فاتورة المورد وتحديث فواتير العملاء تلقائياً
              </h4>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">اسم المورد</label>
                  <input
                    type="text"
                    value={editSupplierName}
                    onChange={(e) => setEditSupplierName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">التاريخ</label>
                  <DateInput
                    value={editDate}
                    onChange={setEditDate}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-xs font-medium text-slate-900"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">حراج</label>
                    {editHarajManual !== null && (
                      <button
                        type="button"
                        onClick={() => setEditHarajManual(null)}
                        className="text-[10px] font-bold text-blue-700 hover:underline"
                      >
                        تلقائي
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={editHarajManual !== null ? editHarajManual : String(editAutoHaraj4)}
                    placeholder="0"
                    onChange={(e) => setEditHarajManual(sanitizeDecimalInput(e.target.value))}
                    onFocus={(e) => e.target.select()}
                    className="font-num w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-center text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">ضريبة</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={editTax}
                    placeholder="0"
                    onChange={(e) => setEditTax(sanitizeDecimalInput(e.target.value))}
                    onFocus={(e) => e.target.select()}
                    className="font-num w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-center text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    خصم مبالغ سابقة على المورد
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    lang="en"
                    value={editPriorDebt}
                    placeholder="0"
                    onChange={(e) => setEditPriorDebt(sanitizeDecimalInput(e.target.value))}
                    onFocus={(e) => e.target.select()}
                    className="font-num w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-center text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-blue-900">
                    المدفوع مقدماً (يخصم من الصندوق بنفس التاريخ)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {cashAccounts.length > 1 && (
                      <select
                        value={editAdvanceCashId}
                        onChange={(e) => setEditAdvanceCashId(e.target.value)}
                        className="rounded-md border border-blue-300 bg-white px-2 py-2 text-xs font-bold text-slate-800"
                      >
                        {cashAccounts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      lang="en"
                      value={editAdvancePaid}
                      placeholder="0"
                      onChange={(e) => setEditAdvancePaid(sanitizeDecimalInput(e.target.value))}
                      onFocus={(e) => e.target.select()}
                      className="font-num flex-1 rounded-md border border-blue-400 bg-white px-2.5 py-2 text-center text-xs font-bold text-blue-950"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">البيان / ملاحظات</label>
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="تفاصيل، تذكير، أو بيان الفاتورة..."
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="mt-3 space-y-2.5">
                {editItems.map((it) => {
                  const base = round2(parseEnFloat(it.qty) * parseEnFloat(it.price));
                  return (
                    <div key={it.id} className="space-y-1.5 rounded-lg border border-amber-200/80 bg-white/80 p-2">
                      <div className="grid grid-cols-12 items-center gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          lang="en"
                          value={it.qty}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id ? { ...x, qty: sanitizeDecimalInput(e.target.value) } : x
                              )
                            )
                          }
                          className="font-num col-span-2 rounded-md border border-slate-300 bg-white px-2 py-2 text-center text-xs"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          lang="en"
                          value={it.price}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((x) =>
                                x.id === it.id
                                  ? { ...x, price: sanitizeDecimalInput(e.target.value) }
                                  : x
                              )
                            )
                          }
                          className="font-num col-span-3 rounded-md border border-slate-300 bg-white px-2 py-2 text-center text-xs"
                        />
                        <div className="col-span-4">
                          <PartyAutocomplete
                            value={it.buyerName}
                            onChange={(val) =>
                              setEditItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, buyerName: val } : x))
                              )
                            }
                            parties={state.parties}
                            balancesByName={balancesByName}
                            placeholder="المشتري"
                            inputClassName="!py-2 !text-xs"
                          />
                        </div>
                        <div className="font-num col-span-2 text-center text-xs font-semibold">
                          {formatNum(base)}
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="col-span-1 text-center text-red-700"
                        >
                          <Trash2 className="mx-auto h-4 w-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={it.note || ''}
                        onChange={(e) =>
                          setEditItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, note: e.target.value } : x))
                          )
                        }
                        placeholder="تفاصيل / بيان للعميل لهذا السطر (اختياري)..."
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  setEditItems((prev) => [
                    ...prev,
                    { id: createId('sit'), qty: '', price: '', buyerName: '', note: '' },
                  ])
                }
                className="mt-2.5 flex items-center gap-1 text-xs font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة سطر عميل جديد</span>
              </button>

              {/* Visual Confirmation Diff Banner */}
              <div className="mt-3 rounded-xl border-2 border-amber-300 bg-white p-3 text-xs space-y-1.5">
                <div className="font-extrabold text-amber-950">تأكيد التعديل قبل الحفظ:</div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                  <span className="font-bold">صافي المورد:</span>
                  <span className="font-num font-bold">
                    <span className="text-slate-500">{formatNum(session.netSupp)}</span>
                    {' ← '}
                    <span className="text-emerald-700">{formatNum(editNetPreview)}</span>
                  </span>
                </div>
                {(sessionAdvancePaid > 0 || editAdvanceNum > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-1 text-blue-950">
                    <span className="font-bold">المدفوع مقدماً (من الصندوق):</span>
                    <span className="font-num font-bold">
                      <span className="text-slate-500">{formatNum(sessionAdvancePaid)}</span>
                      {' ← '}
                      <span className="text-blue-700">{formatNum(editAdvanceNum)}</span>
                    </span>
                  </div>
                )}
                {cleanEditSupp && (
                  <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                    <span className="font-bold">رصيد ({cleanEditSupp}):</span>
                    <span className="font-num font-bold">
                      <span className="text-slate-500">
                        {formatBalanceLabel(suppRenamed ? newSuppBal : oldSuppBal)}
                      </span>
                      {' ← '}
                      <span className="text-amber-800">{formatBalanceLabel(projectedSuppBal)}</span>
                    </span>
                  </div>
                )}
              </div>

            </div>
          )}

          {panel === 'confirmDelete' && (
            <div className="no-print mt-4 rounded-xl border border-red-300 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-900">
                هل تريد حذف فاتورة المورد ({session.supplierName}) بتاريخ {session.date}؟
              </p>
              <p className="mt-1 text-xs text-red-700">
                سيتم أيضاً إزالة الأسطر المرحلة منها في فواتير العملاء وإعادة احتساب الأرصدة بدقة.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
                >
                  تأكيد الحذف النهائي
                </button>
                <button
                  type="button"
                  onClick={() => setPanel('none')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  تراجع
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Simplified Sticky Footer Bar */}
        <div className="no-print shrink-0 border-t border-slate-200 bg-slate-50 px-3 py-3 sm:rounded-b-2xl">
          <div className="flex items-center gap-1.5 sm:gap-2">
            {panel === 'edit' ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-amber-800"
                >
                  <Save className="h-4 w-4 shrink-0" />
                  <span>حفظ التعديلات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanel('none')}
                  className="flex min-h-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 whitespace-nowrap hover:bg-slate-100"
                >
                  إلغاء
                </button>
              </>
            ) : (
              <>
                {onOpenQuickVoucher && (
                  <button
                    type="button"
                    onClick={() => onOpenQuickVoucher(session.supplierName, 'صرف')}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl bg-rose-700 px-2.5 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-rose-800"
                  >
                    <Receipt className="h-3.5 w-3.5 shrink-0" />
                    <span>سند صرف</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openEdit}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl bg-amber-600 px-2.5 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-amber-700"
                >
                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                  <span>تعديل</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const title = `فاتورة المورد: ${session.supplierName} (${session.date})`;
                if (onPrint) onPrint(title);
                else window.print();
              }}
              aria-label="طباعة"
              className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-900 px-3 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span>طباعة</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="المزيد من الإجراءات"
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {moreOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl z-20 divide-y divide-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      if (privacyActive) {
                        setShowOwnerDetails(true);
                        onRequestUnlockPrivacy?.();
                        return;
                      }
                      setShowOwnerDetails((v) => !v);
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    {effectiveShowOwnerDetails ? (
                      <EyeOff className="h-4 w-4 text-amber-700" />
                    ) : (
                      <Eye className="h-4 w-4 text-amber-700" />
                    )}
                    <span>
                      {effectiveShowOwnerDetails
                        ? 'عرض نسخة المورد'
                        : privacyActive
                          ? 'إلغاء الخصوصية لعرض التفاصيل'
                          : 'تفاصيل المالك'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setPanel(panel === 'confirmDelete' ? 'none' : 'confirmDelete');
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>حذف فاتورة المورد</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <NewPartyConfirmModal
        open={Boolean(pendingNewParties && pendingNewParties.length > 0)}
        items={pendingNewParties || []}
        existingParties={state.parties}
        onConfirm={(confirmed) => {
          setPendingNewParties(null);
          commitSaveEdit(confirmed);
        }}
        onCancel={() => setPendingNewParties(null)}
      />
    </div>
  );
};
