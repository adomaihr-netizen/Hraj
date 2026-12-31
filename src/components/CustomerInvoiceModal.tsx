import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Scissors,
  Edit3,
  Printer,
  Trash2,
  Send,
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
  Image as ImageIcon,
  Save,
} from 'lucide-react';
import type {
  AppState,
  CustomerInvoice,
  SupplierSession,
  Voucher,
} from '../types/accounting';
import {
  applyHarajRounding,
  archiveInvoiceToTrash,
  buildPartyBalancesMap,
  createId,
  dedupeById,
  ensurePartyExists,
  formatBalanceLabel,
  formatNum,
  getDefaultCustomerHarajPct,
  getHarajRoundingStep,
  getInvoiceRemaining,
  normalizeArabicSearch,
  normalizePartyName,
  parseEnFloat,
  round2,
  sanitizeDecimalInput,
  splitCustomerInvoice,
  updateCustomerInvoiceAndSync,
  updateCustomerInvoiceNote,
} from '../lib/accounting';
import { PartyAutocomplete } from './PartyAutocomplete';
import { NewPartyConfirmModal, type PendingNewParty } from './NewPartyConfirmModal';
import { DateInput } from './DateInput';
import { MOVEMENT_COLORS } from '../lib/movementColors';

interface CustomerInvoiceModalProps {
  state: AppState;
  invoice: CustomerInvoice | null;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onPrint?: (title: string) => void;
  onSendCustomer?: (target: {
    customerName: string;
    invoice?: CustomerInvoice | null;
    initialFormat?: 'text' | 'image';
  }) => void;
  onEditOriginalSession?: (sessionId: string) => void;
  onOpenQuickVoucher?: (partyName: string, kind: 'قبض' | 'صرف') => void;
  onOpenLinkedSession?: (session: SupplierSession) => void;
  onOpenLinkedVoucher?: (voucher: Voucher) => void;
  onOpenLinkedInvoice?: (invoice: CustomerInvoice) => void;
  onPrev?: () => void;
  onNext?: () => void;
  navIndex?: number;
  navTotal?: number;
  privacyActive?: boolean;
  onRequestUnlockPrivacy?: () => void;
}

interface QismRow {
  id: string;
  qty: string;
  price: string;
  targetBuyer: string;
}

interface EditLineRow {
  id: string;
  supplierName: string;
  qty: string;
  price: string;
  note?: string;
  sourceSessionId?: string;
  sourceItemId?: string;
  splitFrom?: string;
}

export const CustomerInvoiceModal: React.FC<CustomerInvoiceModalProps> = ({
  state,
  invoice,
  onClose,
  onUpdateState,
  onPrint,
  onSendCustomer,
  onEditOriginalSession,
  onOpenQuickVoucher,
  onOpenLinkedSession,
  onOpenLinkedVoucher,
  onOpenLinkedInvoice,
  onPrev,
  onNext,
  navIndex,
  navTotal,
  privacyActive = false,
  onRequestUnlockPrivacy,
}) => {
  const [panel, setPanel] = useState<'none' | 'qism' | 'edit' | 'confirmDelete'>('none');
  const [moreOpen, setMoreOpen] = useState(false);
  const balancesByName = useMemo(() => buildPartyBalancesMap(state), [state]);
  const [showOwnerDetails, setShowOwnerDetails] = useState(true);
  const effectiveShowOwnerDetails = !privacyActive && showOwnerDetails;
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingQismSplits, setPendingQismSplits] = useState<
    Array<{ qty: number; price: number; targetBuyer: string }> | null
  >(null);
  const [pendingNewParties, setPendingNewParties] = useState<PendingNewParty[] | null>(null);

  // Qism state
  const [qismRows, setQismRows] = useState<QismRow[]>([]);

  // Edit state
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editRows, setEditRows] = useState<EditLineRow[]>([]);

  // Quick note state
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    setPanel('none');
    setMoreOpen(false);
    setErrorMsg('');
    setPendingQismSplits(null);
    setPendingNewParties(null);
    setEditingNote(false);
    setNoteDraft(invoice?.note || '');
  }, [invoice?.id]);

  // Linked Supplier Sessions & Vouchers
  const linkedSessions = useMemo(() => {
    if (!invoice) return [];
    const ids = new Set(invoice.lines.map((l) => l.sourceSessionId).filter(Boolean));
    return dedupeById(state.supplierSessions.filter((s) => ids.has(s.id)));
  }, [invoice, state.supplierSessions]);

  const linkedVouchers = useMemo(() => {
    if (!invoice) return [];
    return dedupeById(
      state.vouchers.filter((v) =>
        v.allocations.some((a) => a.targetType === 'invoice' && a.targetId === invoice.id)
      )
    );
  }, [invoice, state.vouchers]);

  // Linked Splits (القسمة الصادرة إلى عملاء آخرين أو الواردة من عميل آخر)
  const linkedSplits = useMemo(() => {
    if (!invoice) return [];
    const currentKey = normalizeArabicSearch(invoice.customerName);
    const items: Array<{
      key: string;
      direction: 'outgoing' | 'incoming';
      partyName: string;
      date: string;
      amount: number;
      invoice?: CustomerInvoice;
    }> = [];
    const seenInvoiceIds = new Set<string>();

    // Outgoing splits: other invoices created/updated from this invoice on the same date
    for (const other of state.invoices) {
      if (other.id === invoice.id || other.date !== invoice.date) continue;
      const matchingLines = other.lines.filter(
        (l) => l.splitFrom && normalizeArabicSearch(l.splitFrom) === currentKey
      );
      const headerMatch =
        other.splitFrom && normalizeArabicSearch(other.splitFrom) === currentKey;
      if (matchingLines.length > 0 || headerMatch) {
        seenInvoiceIds.add(other.id);
        const splitAmt =
          matchingLines.length > 0
            ? applyHarajRounding(
                matchingLines.reduce((s, l) => s + (l.net || 0), 0),
                invoice.roundingStep ?? 100
              )
            : other.total;
        items.push({
          key: `split-out-${other.id}`,
          direction: 'outgoing',
          partyName: other.customerName,
          date: other.date,
          amount: splitAmt,
          invoice: other,
        });
      }
    }

    // Fallback: negative split lines on this invoice whose target customer invoice might be on another or same date
    for (const l of invoice.lines) {
      const prefix = 'قسمة محولة إلى ';
      if (l.qty < 0 && l.supplierName?.startsWith(prefix)) {
        const targetName = normalizePartyName(l.supplierName.slice(prefix.length));
        const targetKey = normalizeArabicSearch(targetName);
        const alreadyCovered = items.some(
          (it) => it.direction === 'outgoing' && normalizeArabicSearch(it.partyName) === targetKey
        );
        if (!alreadyCovered) {
          const targetInv = state.invoices.find(
            (i) =>
              i.id !== invoice.id &&
              i.date === invoice.date &&
              normalizeArabicSearch(i.customerName) === targetKey
          );
          items.push({
            key: `split-line-${l.id}`,
            direction: 'outgoing',
            partyName: targetName,
            date: invoice.date,
            amount: Math.abs(l.net || 0),
            invoice: targetInv,
          });
        }
      }
    }

    // Incoming splits: this invoice received items split from another customer
    const sourceNames = new Set<string>();
    if (invoice.splitFrom) {
      sourceNames.add(normalizePartyName(invoice.splitFrom));
    }
    for (const l of invoice.lines) {
      if (l.splitFrom) sourceNames.add(normalizePartyName(l.splitFrom));
    }
    for (const srcName of sourceNames) {
      const srcKey = normalizeArabicSearch(srcName);
      if (!srcKey || srcKey === currentKey) continue;
      const srcLines = invoice.lines.filter(
        (l) => l.splitFrom && normalizeArabicSearch(l.splitFrom) === srcKey
      );
      const srcAmt =
        srcLines.length > 0
          ? applyHarajRounding(
              srcLines.reduce((s, l) => s + (l.net || 0), 0),
              invoice.roundingStep ?? 100
            )
          : invoice.total;
      const srcInv = state.invoices.find(
        (i) =>
          i.id !== invoice.id &&
          i.date === invoice.date &&
          normalizeArabicSearch(i.customerName) === srcKey &&
          !seenInvoiceIds.has(i.id)
      );
      items.push({
        key: `split-in-${srcKey}`,
        direction: 'incoming',
        partyName: srcName,
        date: invoice.date,
        amount: srcAmt,
        invoice: srcInv,
      });
    }

    return items;
  }, [invoice, state.invoices]);

  if (!invoice) return null;

  const rem = getInvoiceRemaining(invoice);
  const hasLines = invoice.lines.length > 0;
  const invRatePct = invoice.harajRatePct ?? getDefaultCustomerHarajPct(state);
  const invStep = invoice.roundingStep ?? getHarajRoundingStep(state);
  const totalBase = round2(invoice.lines.reduce((s, l) => s + (l.base || 0), 0));
  const totalHaraj = round2(invoice.lines.reduce((s, l) => s + (l.haraj3 || 0), 0));
  const qismNote = invoice.splitFrom ? ` (ق/${invoice.splitFrom})` : '';
  const supplierNamesSet = new Set([
    ...state.parties.filter((p) => p.type === 'مورد').map((p) => normalizePartyName(p.name)),
    ...state.supplierSessions.map((s) => normalizePartyName(s.supplierName)),
  ]);
  const getSafeLineLabel = (l: CustomerInvoice['lines'][number], idx: number) => {
    if (l.note?.trim()) return l.note.trim();
    const isSupplierSrc = Boolean(
      l.sourceSessionId || l.splitFrom || supplierNamesSet.has(normalizePartyName(l.supplierName))
    );
    if (isSupplierSrc || !l.supplierName || l.supplierName === 'بيع مباشر') {
      return String(idx + 1);
    }
    return l.supplierName;
  };

  const linkedSessionIds = linkedSessions.map((s) => s.id);

  const openQism = () => {
    setErrorMsg('');
    setMoreOpen(false);
    setQismRows([{ id: createId('qr'), qty: '1', price: '', targetBuyer: '' }]);
    setPanel(panel === 'qism' ? 'none' : 'qism');
  };

  const openEdit = () => {
    if (linkedSessionIds.length === 1 && onEditOriginalSession) {
      onEditOriginalSession(linkedSessionIds[0]);
      return;
    }
    setErrorMsg('');
    setMoreOpen(false);
    setEditCustomerName(invoice.customerName);
    setEditDate(invoice.date);
    setEditNote(invoice.note || '');
    const sourceLines =
      invoice.lines.length > 0
        ? invoice.lines.map((l) => ({
            id: l.id,
            supplierName: l.supplierName,
            qty: String(l.qty),
            price: String(l.price),
            note: l.note || '',
            sourceSessionId: l.sourceSessionId,
            sourceItemId: l.sourceItemId,
            splitFrom: l.splitFrom,
          }))
        : [
            {
              id: createId('el'),
              supplierName: 'تعديل رصيد',
              qty: '1',
              price: String(round2(invoice.total / 1.03)),
              note: '',
            },
          ];
    setEditRows(sourceLines);
    setPanel(panel === 'edit' ? 'none' : 'edit');
  };

  // Visual diff calculations for Edit Panel
  const editTotalPreview = applyHarajRounding(
    editRows.reduce((s, er) => {
      const b = round2(parseEnFloat(er.qty) * parseEnFloat(er.price));
      return s + round2(b + round2(b * (invRatePct / 100)));
    }, 0),
    invStep
  );
  const oldCustKey = normalizeArabicSearch(invoice.customerName);
  const cleanEditCust = normalizePartyName(editCustomerName);
  const newCustKey = normalizeArabicSearch(cleanEditCust);
  const oldCustCurrentBal = balancesByName.get(oldCustKey) || 0;
  const newCustCurrentBal = balancesByName.get(newCustKey) || 0;
  const customerRenamed = Boolean(newCustKey && newCustKey !== oldCustKey);
  const editCustProjectedBal = customerRenamed
    ? round2(newCustCurrentBal + editTotalPreview)
    : round2(oldCustCurrentBal - invoice.total + editTotalPreview);

  const handleSaveQism = () => {
    setErrorMsg('');
    const splits: Array<{ qty: number; price: number; targetBuyer: string }> = [];
    for (const r of qismRows) {
      const qty = parseEnFloat(r.qty);
      const price = parseEnFloat(r.price);
      const targetBuyer = normalizePartyName(r.targetBuyer);
      if (qty > 0 && price > 0) {
        if (!targetBuyer) {
          setErrorMsg('الرجاء اختيار اسم العميل المستلم لكل سطر.');
          return;
        }
        if (targetBuyer === normalizePartyName(invoice.customerName)) {
          setErrorMsg('لا يمكن قسمة الفاتورة لنفس العميل الأول.');
          return;
        }
        splits.push({ qty, price, targetBuyer });
      }
    }

    if (splits.length === 0) {
      setErrorMsg('الرجاء إدخال العدد والسعر والعميل المستلم.');
      return;
    }

    const totalSplitApprox = applyHarajRounding(
      splits.reduce((s, sp) => s + round2(sp.qty * sp.price * (1 + invRatePct / 100)), 0),
      invStep
    );
    if (totalSplitApprox > rem + 100) {
      setErrorMsg(
        `إجمالي المبلغ المقسوم (${formatNum(totalSplitApprox)}) أكبر من المتبقي في الفاتورة (${formatNum(rem)}).`
      );
      return;
    }

    const commitQism = (
      splitsToSave: Array<{ qty: number; price: number; targetBuyer: string }>,
      confirmedParties?: PendingNewParty[]
    ) => {
      let baseState = state;
      if (confirmedParties && confirmedParties.length > 0) {
        let nextParties = state.parties;
        for (const cp of confirmedParties) {
          nextParties = ensurePartyExists(nextParties, cp.name, cp.branch).parties;
        }
        baseState = { ...state, parties: nextParties };
      }
      const next = splitCustomerInvoice(baseState, invoice.id, splitsToSave);
      onUpdateState(next);
      setPendingQismSplits(null);
      setPanel('none');
      onClose();
    };

    const existingNames = new Set(state.parties.map((p) => normalizePartyName(p.name)));
    const newBuyerNames: string[] = [];
    const seenNew = new Set<string>();
    for (const sp of splits) {
      if (!existingNames.has(sp.targetBuyer) && !seenNew.has(sp.targetBuyer)) {
        seenNew.add(sp.targetBuyer);
        newBuyerNames.push(sp.targetBuyer);
      }
    }

    if (newBuyerNames.length > 0) {
      setPendingQismSplits(splits);
      setPendingNewParties(
        newBuyerNames.map((name) => ({
          name,
          branch: 'عميل' as const,
        }))
      );
      return;
    }

    commitQism(splits);
  };

  const handleSaveEdit = () => {
    setErrorMsg('');
    if (!cleanEditCust) {
      setErrorMsg('الرجاء إدخال اسم الحساب (العميل).');
      return;
    }

    const mapped = editRows
      .map((r) => ({
        id: r.id,
        supplierName: r.supplierName,
        qty: parseEnFloat(r.qty),
        price: parseEnFloat(r.price),
        note: r.note,
        sourceSessionId: r.sourceSessionId,
        sourceItemId: r.sourceItemId,
        splitFrom: r.splitFrom,
      }))
      .filter((r) => r.qty !== 0 && r.price > 0);

    if (mapped.length === 0) {
      setErrorMsg('أدخل سطراً واحداً صحيحاً على الأقل.');
      return;
    }

    const next = updateCustomerInvoiceAndSync(
      state,
      invoice.id,
      editDate || invoice.date,
      mapped,
      editNote,
      cleanEditCust
    );
    onUpdateState(next);
    setNoteDraft(editNote.trim());
    setPanel('none');
  };

  const handleSaveQuickNote = () => {
    const next = updateCustomerInvoiceNote(state, invoice.id, noteDraft);
    onUpdateState(next);
    setEditingNote(false);
  };

  const handleDelete = () => {
    const next = archiveInvoiceToTrash(state, invoice.id);
    onUpdateState(next);
    setPanel('none');
    onClose();
  };

  const showNav = Boolean(onPrev || onNext);

  const invTheme = MOVEMENT_COLORS.invoice;

  return (
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`print-modal-box flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl sm:pb-0 ${invTheme.modalBorderClass}`}
      >
        {/* Bottom-Sheet Drag Handle on Mobile */}
        <div className={`no-print flex justify-center pt-2 sm:hidden ${invTheme.headerBgClass}`}>
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        {/* Sticky Colored Header + Spaced Prev/Next Navigation */}
        <div className={`no-print shrink-0 px-4 py-3 ${invTheme.headerBgClass}`}>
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
                فاتورة بيع
              </span>
            </div>
            <h3 className="truncate text-center text-base font-extrabold text-white">
              {invoice.customerName}
              {effectiveShowOwnerDetails && qismNote && (
                <span className="owner-only-screen text-sm font-semibold text-blue-100">{qismNote}</span>
              )}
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
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-blue-100">
            <span>
              التاريخ: <span className="font-num font-bold text-white">{invoice.date}</span>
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
                  فاتورة العميل: {invoice.customerName} · {invoice.date}
                </p>
              </div>
            </div>
          </div>

          {/* Safe Customer View (Default + Always Used For Print) */}
          <div className={`safe-print-only ${effectiveShowOwnerDetails ? 'hidden' : ''}`}>
            {hasLines ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="px-2.5 py-2 text-right font-semibold">البيان</th>
                      <th className="px-2 py-2 text-center font-semibold">العدد</th>
                      <th className="px-2 py-2 text-center font-semibold">السعر</th>
                      <th className="px-2 py-2 text-center font-semibold">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {invoice.lines.map((l, idx) => (
                      <tr key={l.id}>
                        <td className="px-2.5 py-2 text-right font-medium text-slate-800">
                          {getSafeLineLabel(l, idx)}
                        </td>
                        <td className="font-num px-2 py-2 text-center">{l.qty}</td>
                        <td className="font-num px-2 py-2 text-center">{formatNum(l.price)}</td>
                        <td className="font-num px-2 py-2 text-center font-semibold">{formatNum(l.base)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                رصيد فاتورة مسجل بقيمة إجمالية: <strong className="font-num">{formatNum(invoice.total)}</strong>
              </div>
            )}

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 divide-y divide-slate-200 text-sm font-semibold">
              {hasLines ? (
                <>
                  <div className="flex justify-between bg-white px-3.5 py-2.5">
                    <span>إجمالي الفاتورة</span>
                    <span className="font-num">{formatNum(totalBase)}</span>
                  </div>
                  <div className="flex justify-between bg-amber-50/60 px-3.5 py-2.5 text-amber-900">
                    <span>حراج</span>
                    <span className="font-num">{formatNum(totalHaraj)}</span>
                  </div>
                  <div className="flex justify-between bg-slate-50 px-3.5 py-2.5 font-bold text-slate-900">
                    <span>الصافي المستحق</span>
                    <span className="font-num">{formatNum(invoice.total)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between bg-white px-3.5 py-2.5">
                  <span>إجمالي الفاتورة</span>
                  <span className="font-num">{formatNum(invoice.total)}</span>
                </div>
              )}
              <div className="flex justify-between bg-emerald-50/70 px-3.5 py-2.5 text-emerald-800">
                <span>المدفوع</span>
                <span className="font-num">{formatNum(invoice.paid)}</span>
              </div>
              <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                <span>الخصم</span>
                <span className="font-num">{formatNum(invoice.discount)}</span>
              </div>
              <div className="flex justify-between bg-red-50 px-3.5 py-2.5 text-red-800">
                <span>المتبقي</span>
                <span className="font-num">{formatNum(rem)}</span>
              </div>
            </div>
          </div>

          {/* Owner-Only Detailed View (Screen Only, Never Printed) */}
          {effectiveShowOwnerDetails && (
            <div className="owner-only-screen">
              {hasLines ? (
                <div className="overflow-x-auto rounded-lg border border-amber-300">
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-amber-50 text-amber-950">
                        <th className="px-2.5 py-2 text-right font-semibold">المورد / البيان</th>
                        <th className="px-2 py-2 text-center font-semibold">العدد</th>
                        <th className="px-2 py-2 text-center font-semibold">السعر</th>
                        <th className="px-2 py-2 text-center font-semibold">الأساسي</th>
                        <th className="px-2 py-2 text-center font-semibold">حراج</th>
                        <th className="px-2 py-2 text-center font-semibold">الصافي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {invoice.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="px-2.5 py-2 font-medium text-slate-800">
                            <div>{l.supplierName || '-'}</div>
                            {l.note?.trim() && (
                              <div className="mt-0.5 text-[11px] font-semibold text-blue-700">
                                البيان: {l.note.trim()}
                              </div>
                            )}
                          </td>
                          <td className="font-num px-2 py-2 text-center">{l.qty}</td>
                          <td className="font-num px-2 py-2 text-center">{formatNum(l.price)}</td>
                          <td className="font-num px-2 py-2 text-center">{formatNum(l.base)}</td>
                          <td className="font-num px-2 py-2 text-center">{formatNum(l.haraj3)}</td>
                          <td className="font-num px-2 py-2 text-center font-semibold">{formatNum(l.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  رصيد فاتورة مسجل بقيمة إجمالية: <strong className="font-num">{formatNum(invoice.total)}</strong>
                </div>
              )}

              <div className="mt-4 overflow-hidden rounded-xl border border-amber-200 divide-y divide-slate-200 text-sm font-semibold">
                {hasLines && (
                  <>
                    <div className="flex justify-between bg-white px-3.5 py-2.5">
                      <span>إجمالي المبيعات (الأساسي)</span>
                      <span className="font-num">{formatNum(totalBase)}</span>
                    </div>
                    <div className="flex justify-between bg-amber-50/60 px-3.5 py-2.5 text-amber-900">
                      <span>حراج</span>
                      <span className="font-num">{formatNum(totalHaraj)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between bg-white px-3.5 py-2.5">
                  <span>
                    الصافي المستحق ({invStep === 1 ? 'بدون تقريب' : `مقرب لفئة ${invStep}`})
                  </span>
                  <span className="font-num">{formatNum(invoice.total)}</span>
                </div>
                <div className="flex justify-between bg-emerald-50/70 px-3.5 py-2.5 text-emerald-800">
                  <span>المدفوع</span>
                  <span className="font-num">{formatNum(invoice.paid)}</span>
                </div>
                <div className="flex justify-between bg-white px-3.5 py-2.5 text-slate-700">
                  <span>الخصم الممنوح</span>
                  <span className="font-num">{formatNum(invoice.discount)}</span>
                </div>
                <div className="flex justify-between bg-red-50 px-3.5 py-2.5 text-red-800">
                  <span>المتبقي غير المسدد</span>
                  <span className="font-num">{formatNum(rem)}</span>
                </div>
              </div>

              {linkedSessions.length > 0 && (
                <div className="no-print mt-4 rounded-xl border border-amber-300 bg-amber-50/60 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                    <Link2 className="h-3.5 w-3.5 text-amber-700" />
                    <span>فواتير الموردين المرتبطة بهذه الفاتورة ({linkedSessions.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {linkedSessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onOpenLinkedSession?.(s)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-right text-xs transition-colors hover:bg-amber-100/70"
                      >
                        <div className="min-w-0">
                          <span className="ml-1.5 inline-block rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            توريد مورد
                          </span>
                          <span className="font-bold text-slate-900">{s.supplierName}</span>
                          <span className="font-num mr-1.5 text-slate-500">({s.date})</span>
                        </div>
                        <div className="font-num shrink-0 font-bold text-amber-900">
                          {formatNum(s.netSupp)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Other Linked Movements at Bottom: Vouchers & Invoice Splits */}
          {(linkedVouchers.length > 0 || linkedSplits.length > 0) && (
            <div className="no-print mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                <Link2 className="h-3.5 w-3.5 text-blue-700" />
                <span>
                  الحركات المرتبطة (السندات والقسمة) ({linkedVouchers.length + linkedSplits.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {linkedVouchers.map((v) => {
                  const alloc = v.allocations.find(
                    (a) => a.targetType === 'invoice' && a.targetId === invoice.id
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
                        {(alloc?.discount || 0) > 0 && (
                          <span className="mr-1 text-[10px] text-amber-800">
                            (خصم {formatNum(alloc!.discount)})
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
                {linkedSplits.map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    disabled={!sp.invoice || !onOpenLinkedInvoice}
                    onClick={() => {
                      if (sp.invoice && onOpenLinkedInvoice) onOpenLinkedInvoice(sp.invoice);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-right text-xs transition-colors hover:bg-blue-100 disabled:cursor-default disabled:hover:bg-blue-50/70"
                  >
                    <div className="min-w-0">
                      <span className="ml-1.5 inline-block rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {sp.direction === 'outgoing' ? 'قسمة إلى' : 'قسمة من'}
                      </span>
                      <span className="font-bold text-slate-900">{sp.partyName}</span>
                      <span className="font-num mr-1.5 text-slate-500">({sp.date})</span>
                    </div>
                    <div className="font-num shrink-0 font-extrabold text-blue-900">
                      {formatNum(sp.amount)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* البيان (Invoice Note / Reminder) */}
          {(invoice.note || editingNote) && (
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
                      setNoteDraft(invoice.note || '');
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
                        setNoteDraft(invoice.note || '');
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
                  {invoice.note}
                </p>
              )}
            </div>
          )}

          <div className="no-print mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={openQism}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-extrabold transition-colors ${
                panel === 'qism'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>قسمة</span>
            </button>
            {!invoice.note && !editingNote && (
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
            )}
          </div>

          {errorMsg && (
            <div className="no-print mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Qism Panel */}
          {panel === 'qism' && (
            <div className="no-print mt-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-900">
                قسمة / توزيع من فاتورة: {invoice.customerName}
              </h4>
              <p className="mt-1 text-xs text-slate-600">
                يُخصم من هذه الفاتورة ويُرحل للعميل المستلم بعلامة (ق/{invoice.customerName}) مع تحديث توزيع المورد تلقائياً.
              </p>
              <div className="mt-3 space-y-2">
                {qismRows.map((qr) => {
                  const q = parseEnFloat(qr.qty);
                  const p = parseEnFloat(qr.price);
                  const previewNet = applyHarajRounding(q * p * (1 + invRatePct / 100), invStep);
                  return (
                    <div key={qr.id} className="grid grid-cols-12 items-center gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        lang="en"
                        value={qr.qty}
                        onChange={(e) =>
                          setQismRows((prev) =>
                            prev.map((x) =>
                              x.id === qr.id ? { ...x, qty: sanitizeDecimalInput(e.target.value) } : x
                            )
                          )
                        }
                        placeholder="العدد"
                        className="font-num col-span-2 rounded-md border border-slate-300 bg-white px-2 py-2 text-center text-xs"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        lang="en"
                        value={qr.price}
                        onChange={(e) =>
                          setQismRows((prev) =>
                            prev.map((x) =>
                              x.id === qr.id
                                ? { ...x, price: sanitizeDecimalInput(e.target.value) }
                                : x
                            )
                          )
                        }
                        placeholder="السعر"
                        className="font-num col-span-3 rounded-md border border-slate-300 bg-white px-2 py-2 text-center text-xs"
                      />
                      <div className="col-span-4">
                        <PartyAutocomplete
                          value={qr.targetBuyer}
                          onChange={(val) =>
                            setQismRows((prev) =>
                              prev.map((x) => (x.id === qr.id ? { ...x, targetBuyer: val } : x))
                            )
                          }
                          parties={state.parties}
                          balancesByName={balancesByName}
                          placeholder="العميل المستلم"
                          inputClassName="!py-2 !text-xs"
                        />
                      </div>
                      <div className="font-num col-span-2 text-center text-xs font-bold text-slate-800">
                        {formatNum(previewNet)}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setQismRows((prev) => (prev.length > 1 ? prev.filter((x) => x.id !== qr.id) : prev))
                        }
                        className="col-span-1 text-center text-red-700"
                      >
                        <Trash2 className="mx-auto h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  setQismRows((prev) => [...prev, { id: createId('qr'), qty: '1', price: '', targetBuyer: '' }])
                }
                className="mt-2.5 flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة عميل مستلم آخر</span>
              </button>
            </div>
          )}

          {/* Edit Panel with Visual Confirmation Diff */}
          {panel === 'edit' && (
            <div className="no-print mt-4 rounded-xl border-2 border-amber-400 bg-amber-50/40 p-4">
              <h4 className="text-sm font-bold text-amber-900">تعديل الفاتورة وتحديث الحسابات تلقائياً</h4>
              {linkedSessionIds.length > 1 && onEditOriginalSession && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-300 bg-white p-2.5 text-xs">
                  <span className="font-bold text-amber-950">فتح الفاتورة الأصلية لتوريد محدد:</span>
                  {linkedSessionIds.map((sid) => {
                    const sess = state.supplierSessions.find((s) => s.id === sid);
                    if (!sess) return null;
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => onEditOriginalSession(sid)}
                        className="rounded-lg border border-amber-400 bg-amber-100 px-2.5 py-1 font-bold text-amber-950 hover:bg-amber-200"
                      >
                        مورد: {sess.supplierName}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">اسم الحساب (العميل)</label>
                  <PartyAutocomplete
                    value={editCustomerName}
                    onChange={setEditCustomerName}
                    parties={state.parties}
                    balancesByName={balancesByName}
                    filterType="عميل"
                    placeholder="اسم العميل..."
                    inputClassName="!py-2 !text-xs !bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">التاريخ</label>
                  <DateInput
                    value={editDate}
                    onChange={setEditDate}
                    className="w-full rounded-md border-2 border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">البيان / ملاحظات</label>
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="تفاصيل، تذكير، أو بيان الفاتورة..."
                    className="w-full rounded-md border-2 border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>
              <div className="mt-3 space-y-2.5">
                {editRows.map((er) => {
                  const q = parseEnFloat(er.qty);
                  const p = parseEnFloat(er.price);
                  const lineBase = round2(q * p);
                  return (
                    <div key={er.id} className="space-y-1.5 rounded-lg border-2 border-amber-300 bg-white p-2">
                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <input
                          type="text"
                          value={er.supplierName}
                          onChange={(e) =>
                            setEditRows((prev) =>
                              prev.map((x) => (x.id === er.id ? { ...x, supplierName: e.target.value } : x))
                            )
                          }
                          placeholder="المورد"
                          className="col-span-4 rounded-md border-2 border-slate-300 bg-white px-2 py-2 text-xs"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          lang="en"
                          value={er.qty}
                          onChange={(e) =>
                            setEditRows((prev) =>
                              prev.map((x) =>
                                x.id === er.id
                                  ? { ...x, qty: sanitizeDecimalInput(e.target.value, true) }
                                  : x
                              )
                            )
                          }
                          className="font-num col-span-2 rounded-md border-2 border-slate-300 bg-white px-1 py-2 text-center text-xs"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          lang="en"
                          value={er.price}
                          onChange={(e) =>
                            setEditRows((prev) =>
                              prev.map((x) =>
                                x.id === er.id
                                  ? { ...x, price: sanitizeDecimalInput(e.target.value) }
                                  : x
                              )
                            )
                          }
                          className="font-num col-span-3 rounded-md border-2 border-slate-300 bg-white px-1 py-2 text-center text-xs"
                        />
                        <div className="font-num col-span-2 text-center text-xs font-bold text-slate-900">
                          {formatNum(lineBase)}
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditRows((prev) => prev.filter((x) => x.id !== er.id))}
                          className="col-span-1 text-center text-red-700"
                        >
                          <Trash2 className="mx-auto h-4 w-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={er.note || ''}
                        onChange={(e) =>
                          setEditRows((prev) =>
                            prev.map((x) => (x.id === er.id ? { ...x, note: e.target.value } : x))
                          )
                        }
                        placeholder="تفاصيل / بيان هذا السطر للعميل (اختياري)..."
                        className="w-full rounded-md border-2 border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditRows((prev) => [
                    ...prev,
                    { id: createId('el'), supplierName: '', qty: '1', price: '0', note: '' },
                  ])
                }
                className="mt-2.5 flex items-center gap-1 text-xs font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة سطر</span>
              </button>

              {/* Visual Confirmation Diff Banner */}
              <div className="mt-3 rounded-xl border-2 border-blue-300 bg-blue-50/80 p-3 text-xs space-y-1.5">
                <div className="font-extrabold text-blue-950">تأكيد التعديل قبل الحفظ:</div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                  <span className="font-bold">صافي الفاتورة:</span>
                  <span className="font-num font-bold">
                    <span className="text-slate-500">{formatNum(invoice.total)}</span>
                    {' ← '}
                    <span className="text-blue-800">{formatNum(editTotalPreview)}</span>
                  </span>
                </div>
                {cleanEditCust && (
                  <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                    <span className="font-bold">رصيد ({cleanEditCust}):</span>
                    <span className="font-num font-bold">
                      <span className="text-slate-500">
                        {formatBalanceLabel(customerRenamed ? newCustCurrentBal : oldCustCurrentBal)}
                      </span>
                      {' ← '}
                      <span className="text-red-700">{formatBalanceLabel(editCustProjectedBal)}</span>
                    </span>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* Confirm Delete */}
          {panel === 'confirmDelete' && (
            <div className="no-print mt-4 rounded-xl border border-red-300 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-900">
                هل تريد حذف فاتورة {invoice.customerName} بتاريخ {invoice.date}؟
              </p>
              <p className="mt-1 text-xs text-red-700">
                سيتم تحديث حساب الموردين المرتبطين وإعادة حساب السندات تلقائياً.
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
            ) : panel === 'qism' ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveQism}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-slate-800"
                >
                  <Save className="h-4 w-4 shrink-0" />
                  <span>اعتماد القسمة</span>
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
                    onClick={() => onOpenQuickVoucher(invoice.customerName, 'قبض')}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-700 px-2.5 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-emerald-800"
                  >
                    <Receipt className="h-3.5 w-3.5 shrink-0" />
                    <span>سند قبض</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openEdit}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl bg-blue-700 px-2.5 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-blue-800"
                >
                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                  <span>تعديل</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendCustomer?.({ customerName: invoice.customerName, invoice })
                  }
                  className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white whitespace-nowrap hover:bg-emerald-800"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">إرسال</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const title = `فاتورة العميل: ${invoice.customerName} (${invoice.date})`;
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
                <div className="absolute bottom-full left-0 mb-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl z-20 divide-y divide-slate-100">
                  {onSendCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onSendCustomer({
                          customerName: invoice.customerName,
                          invoice,
                          initialFormat: 'image',
                        });
                      }}
                      className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-blue-800 hover:bg-blue-50"
                    >
                      <ImageIcon className="h-4 w-4 text-blue-700" />
                      <span>مشاركة صورة الفاتورة للواتساب</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (privacyActive && onRequestUnlockPrivacy) {
                        onRequestUnlockPrivacy();
                        setMoreOpen(false);
                        return;
                      }
                      setShowOwnerDetails((v) => !v);
                      setMoreOpen(false);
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
                        ? 'عرض نسخة العميل'
                        : privacyActive
                          ? 'إظهار تفاصيل المالك (مقفل)'
                          : 'تفاصيل المالك'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={openQism}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3 py-2 text-right text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Scissors className="h-4 w-4 text-slate-700" />
                    <span>قسمة الفاتورة لعميل آخر</span>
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
                    <span>حذف الفاتورة</span>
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
          if (!pendingQismSplits) return;
          let nextParties = state.parties;
          for (const cp of confirmed) {
            nextParties = ensurePartyExists(nextParties, cp.name, cp.branch).parties;
          }
          const next = splitCustomerInvoice({ ...state, parties: nextParties }, invoice.id, pendingQismSplits);
          onUpdateState(next);
          setPendingQismSplits(null);
          setPanel('none');
          onClose();
        }}
        onCancel={() => {
          setPendingNewParties(null);
          setPendingQismSplits(null);
        }}
      />
    </div>
  );
};
