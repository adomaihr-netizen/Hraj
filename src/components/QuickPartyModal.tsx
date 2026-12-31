import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  FolderTree,
  Landmark,
  Plus,
  Search,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppState,
  CashAccount,
  CashAccountKind,
  ParentAccountKind,
  Party,
  PartyType,
} from '../types/accounting';
import {
  LOCAL_CURRENCY,
  createId,
  getCashAccounts,
  getDefaultCustomerHarajPct,
  getDefaultSupplierHarajPct,
  isTaxPartyName,
  looseArabicIncludes,
  normalizePartyName,
  parseEnFloat,
  recalculateAllocations,
  round2,
  sanitizeDecimalInput,
  toEnglishDigits,
  todayISO,
} from '../lib/accounting';
import { DateInput } from './DateInput';

const EXPENSE_PRESETS = ['الرواتب', 'المصاريف الأخرى', 'الإيجارات', 'الكهرباء والماء'] as const;

interface SystemMainBranchOption {
  id: string;
  label: string;
  subtitle: string;
  targetType: PartyType;
  parentKind: ParentAccountKind | 'none';
  isExpense: boolean;
}

const SYSTEM_MAIN_CATEGORIES: SystemMainBranchOption[] = [
  {
    id: 'branch_customers',
    label: 'العملاء',
    subtitle: 'نقل الحساب ليكون ضمن فرع العملاء',
    targetType: 'عميل',
    parentKind: 'none',
    isExpense: false,
  },
  {
    id: 'branch_suppliers',
    label: 'الموردين',
    subtitle: 'نقل الحساب ليكون ضمن فرع الموردين',
    targetType: 'مورد',
    parentKind: 'none',
    isExpense: false,
  },
  {
    id: 'branch_expenses',
    label: 'المصاريف التشغيلية',
    subtitle: 'مصروفات تُخصم تلقائياً من صافي الأرباح',
    targetType: 'حسابات أخرى',
    parentKind: 'branch',
    isExpense: true,
  },
  {
    id: 'branch_cashboxes',
    label: 'الصناديق والبنوك والصرافات',
    subtitle: 'حساب نقدي / صرافة / بنك (لا يُخصم كمصروف من الأرباح)',
    targetType: 'حسابات أخرى',
    parentKind: 'branch',
    isExpense: false,
  },
  {
    id: 'branch_general',
    label: 'حسابات جارية وذمم أخرى',
    subtitle: 'ذمم شخصية أو عامة (لا تُخصم كمصروف تشغيلي)',
    targetType: 'حسابات أخرى',
    parentKind: 'branch',
    isExpense: false,
  },
];

interface QuickPartyModalProps {
  open: boolean;
  state: AppState;
  editingParty?: Party | null;
  defaultType?: PartyType;
  defaultName?: string;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onCreated?: (party: Party) => void;
  onSaved?: (party: Party, mode: 'create' | 'edit') => void;
}

export const QuickPartyModal: React.FC<QuickPartyModalProps> = ({
  open,
  state,
  editingParty = null,
  defaultType = 'عميل',
  defaultName = '',
  onClose,
  onUpdateState,
  onCreated,
  onSaved,
}) => {
  const isEditing = Boolean(editingParty);

  const [name, setName] = useState(defaultName);
  const [type, setType] = useState<PartyType>(defaultType);
  const [phone, setPhone] = useState('');
  const [openingAbsStr, setOpeningAbsStr] = useState('');
  const [openingSide, setOpeningSide] = useState<'عليه' | 'له'>('عليه');
  const [openingDate, setOpeningDate] = useState(todayISO());

  // Parent / Main Account Hierarchy
  const [parentAccountId, setParentAccountId] = useState<string | undefined>(undefined);
  const [parentAccountName, setParentAccountName] = useState<string | undefined>(undefined);
  const [parentAccountKind, setParentAccountKind] = useState<ParentAccountKind | undefined>(
    undefined
  );
  const [isOperatingExpense, setIsOperatingExpense] = useState<boolean>(true);
  const [showParentPicker, setShowParentPicker] = useState<boolean>(false);
  const [parentSearch, setParentSearch] = useState('');
  const [alsoAddAsCashbox, setAlsoAddAsCashbox] = useState(false);
  const [creditLimitStr, setCreditLimitStr] = useState('');
  const [customHarajPctStr, setCustomHarajPctStr] = useState('');

  const [errorMsg, setErrorMsg] = useState('');

  const cashAccounts = useMemo(() => getCashAccounts(state), [state]);

  useEffect(() => {
    if (!open) return;
    if (editingParty) {
      const op = editingParty.openingBalance || 0;
      setName(editingParty.name);
      setType(editingParty.type);
      setPhone(editingParty.phone || '');
      setOpeningAbsStr(op !== 0 ? String(Math.abs(op)) : '');
      setOpeningSide(
        op < 0 ? 'له' : op > 0 ? 'عليه' : editingParty.type === 'مورد' ? 'له' : 'عليه'
      );
      setOpeningDate(editingParty.openingDate || todayISO());
      setParentAccountId(editingParty.parentAccountId);
      setParentAccountName(editingParty.parentAccountName);
      setParentAccountKind(editingParty.parentAccountKind);
      setIsOperatingExpense(
        editingParty.type === 'حسابات أخرى'
          ? editingParty.isOperatingExpense !== false
          : false
      );
      setShowParentPicker(true);
      setParentSearch('');
      setAlsoAddAsCashbox(false);
      setCreditLimitStr(
        editingParty.creditLimit && editingParty.creditLimit > 0
          ? String(editingParty.creditLimit)
          : ''
      );
      setCustomHarajPctStr(
        editingParty.customHarajPct !== undefined && editingParty.customHarajPct !== null
          ? String(editingParty.customHarajPct)
          : ''
      );
      setErrorMsg('');
    } else {
      setName(defaultName);
      setType(defaultType);
      setPhone('');
      setOpeningAbsStr('');
      setOpeningSide(defaultType === 'مورد' ? 'له' : 'عليه');
      setOpeningDate(todayISO());
      setParentAccountId(undefined);
      setParentAccountName(undefined);
      setParentAccountKind(undefined);
      setIsOperatingExpense(defaultType === 'حسابات أخرى');
      setShowParentPicker(defaultType === 'حسابات أخرى');
      setParentSearch('');
      setAlsoAddAsCashbox(false);
      setCreditLimitStr('');
      setCustomHarajPctStr('');
      setErrorMsg('');
    }
  }, [open, editingParty, defaultName, defaultType]);

  // All main party accounts that can act as a parent (exclude self & direct/indirect children)
  const mainPartyCandidates = useMemo(() => {
    const excludedIds = new Set<string>();
    if (editingParty) {
      excludedIds.add(editingParty.id);
      // Prevent circular parent chains
      let added = true;
      while (added) {
        added = false;
        for (const p of state.parties) {
          if (p.parentAccountId && excludedIds.has(p.parentAccountId) && !excludedIds.has(p.id)) {
            excludedIds.add(p.id);
            added = true;
          }
        }
      }
    }

    const q = parentSearch.trim();
    const list = state.parties.filter((p) => {
      if (excludedIds.has(p.id)) return false;
      if (q) {
        return (
          looseArabicIncludes(p.name, q) ||
          looseArabicIncludes(p.type, q) ||
          looseArabicIncludes(p.parentAccountName || '', q)
        );
      }
      return true;
    });

    // Put top-level main accounts first, then sub-accounts
    return [...list].sort((a, b) => {
      const aTop = !a.parentAccountName || a.parentAccountKind === 'branch' ? 0 : 1;
      const bTop = !b.parentAccountName || b.parentAccountKind === 'branch' ? 0 : 1;
      if (aTop !== bTop) return aTop - bTop;
      return a.name.localeCompare(b.name, 'ar');
    });
  }, [state.parties, editingParty, parentSearch]);

  const filteredSystemCategories = useMemo(() => {
    const q = parentSearch.trim();
    if (!q) return SYSTEM_MAIN_CATEGORIES;
    return SYSTEM_MAIN_CATEGORIES.filter(
      (c) => looseArabicIncludes(c.label, q) || looseArabicIncludes(c.subtitle, q)
    );
  }, [parentSearch]);

  const filteredCashAccounts = useMemo(() => {
    const q = parentSearch.trim();
    if (!q) return cashAccounts;
    return cashAccounts.filter(
      (c) => looseArabicIncludes(c.name, q) || looseArabicIncludes(c.kind, q)
    );
  }, [cashAccounts, parentSearch]);

  if (!open) return null;

  const cleanCurrentName = normalizePartyName(name);
  const alreadyHasCashbox =
    Boolean(cleanCurrentName) &&
    cashAccounts.some((c) => normalizePartyName(c.name) === cleanCurrentName);
  const isCashLinkedSelection =
    parentAccountId === 'branch_cashboxes' ||
    parentAccountName === 'الصناديق والبنوك والصرافات' ||
    parentAccountKind === 'cash';

  const selectSystemCategory = (opt: SystemMainBranchOption) => {
    setType(opt.targetType);
    if (!isEditing && !openingAbsStr) {
      setOpeningSide(opt.targetType === 'مورد' ? 'له' : 'عليه');
    }
    if (opt.parentKind === 'none') {
      setParentAccountId(undefined);
      setParentAccountName(undefined);
      setParentAccountKind(undefined);
      setIsOperatingExpense(false);
    } else {
      setParentAccountId(opt.id);
      setParentAccountName(opt.label);
      setParentAccountKind('branch');
      setIsOperatingExpense(opt.isExpense);
    }
  };

  const selectCashAccountParent = (box: CashAccount) => {
    setType('حسابات أخرى');
    setParentAccountId(box.id);
    setParentAccountName(box.name);
    setParentAccountKind('cash');
    setIsOperatingExpense(false);
  };

  const selectPartyParent = (p: Party) => {
    setParentAccountId(p.id);
    setParentAccountName(p.name);
    setParentAccountKind('party');
    if (isTaxPartyName(p.name)) {
      setType('حسابات أخرى');
      setIsOperatingExpense(false);
    } else if (p.type === 'عميل' || p.type === 'مورد') {
      setType(p.type);
      setIsOperatingExpense(false);
    } else {
      setType('حسابات أخرى');
      setIsOperatingExpense(p.isOperatingExpense !== false);
    }
  };

  const clearParentSelection = () => {
    setParentAccountId(undefined);
    setParentAccountName(undefined);
    setParentAccountKind(undefined);
  };

  const detectCashKindFromName = (accountName: string): CashAccountKind => {
    if (accountName.includes('صراف')) return 'صرافة';
    if (accountName.includes('بنك') || accountName.includes('مصرف')) return 'بنك';
    return 'صندوق';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const clean = normalizePartyName(name);
    if (!clean) {
      setErrorMsg('الرجاء إدخال اسم الحساب.');
      return;
    }

    const absVal = Math.abs(parseEnFloat(openingAbsStr));
    const signedOpening =
      absVal === 0 ? 0 : openingSide === 'عليه' ? round2(absVal) : round2(-absVal);
    const parsedLimit = round2(Math.max(0, parseEnFloat(creditLimitStr)));
    const nextCreditLimit = type === 'عميل' && parsedLimit > 0 ? parsedLimit : undefined;
    const trimmedPct = customHarajPctStr.trim();
    const parsedPct = trimmedPct !== '' ? round2(Math.min(50, Math.max(0, parseEnFloat(trimmedPct)))) : undefined;
    const nextCustomHarajPct =
      (type === 'عميل' || type === 'مورد') && trimmedPct !== '' ? parsedPct : undefined;

    const nextParentFields: Pick<
      Party,
      'parentAccountId' | 'parentAccountName' | 'parentAccountKind' | 'isOperatingExpense'
    > = {
      parentAccountId: parentAccountName ? parentAccountId : undefined,
      parentAccountName: parentAccountName ? normalizePartyName(parentAccountName) : undefined,
      parentAccountKind: parentAccountName ? parentAccountKind : undefined,
      isOperatingExpense: type === 'حسابات أخرى' ? isOperatingExpense : false,
    };

    const maybeAppendCashbox = (currentAccounts: CashAccount[]): CashAccount[] => {
      if (
        !alsoAddAsCashbox ||
        !isCashLinkedSelection ||
        currentAccounts.some((c) => normalizePartyName(c.name) === clean)
      ) {
        return currentAccounts;
      }
      return [
        ...currentAccounts,
        {
          id: createId('cash'),
          name: clean,
          kind: detectCashKindFromName(clean),
          openingBalance: 0,
          currency: LOCAL_CURRENCY,
          notes: `مرتبط مع دليل الحسابات (${parentAccountName || 'الصناديق والبنوك'})`,
        },
      ];
    };

    if (editingParty) {
      const duplicate = state.parties.find(
        (p) => p.id !== editingParty.id && normalizePartyName(p.name) === clean
      );
      if (duplicate) {
        setErrorMsg(`يوجد حساب آخر بنفس الاسم (${clean}) ضمن فرع (${duplicate.type}).`);
        return;
      }

      const oldCleanName = normalizePartyName(editingParty.name);
      const renamed = oldCleanName !== clean;

      const updatedParty: Party = {
        ...editingParty,
        name: clean,
        type,
        phone: phone.trim(),
        openingBalance: signedOpening,
        openingDate: openingDate || editingParty.openingDate || todayISO(),
        creditLimit: nextCreditLimit,
        customHarajPct: nextCustomHarajPct,
        ...nextParentFields,
      };

      let nextState: AppState = {
        ...state,
        cashAccounts: maybeAppendCashbox(cashAccounts),
        parties: state.parties.map((p) => {
          if (p.id === editingParty.id) return updatedParty;
          if (
            renamed &&
            (p.parentAccountId === editingParty.id ||
              (p.parentAccountName && normalizePartyName(p.parentAccountName) === oldCleanName))
          ) {
            return { ...p, parentAccountName: clean };
          }
          return p;
        }),
      };

      if (renamed) {
        nextState = {
          ...nextState,
          invoices: nextState.invoices.map((inv) => ({
            ...inv,
            customerName:
              normalizePartyName(inv.customerName) === oldCleanName ? clean : inv.customerName,
            lines: inv.lines.map((l) => ({
              ...l,
              supplierName:
                normalizePartyName(l.supplierName) === oldCleanName ? clean : l.supplierName,
            })),
          })),
          supplierSessions: nextState.supplierSessions.map((sess) => ({
            ...sess,
            supplierName:
              normalizePartyName(sess.supplierName) === oldCleanName ? clean : sess.supplierName,
            items: sess.items.map((it) => ({
              ...it,
              buyerName:
                normalizePartyName(it.buyerName) === oldCleanName ? clean : it.buyerName,
            })),
          })),
          vouchers: nextState.vouchers.map((v) => ({
            ...v,
            partyName: normalizePartyName(v.partyName) === oldCleanName ? clean : v.partyName,
          })),
        };
      }

      onUpdateState(recalculateAllocations(nextState));
      onSaved?.(updatedParty, 'edit');
      onClose();
      return;
    }

    const exists = state.parties.find((p) => normalizePartyName(p.name) === clean);
    if (exists) {
      setErrorMsg(`الحساب (${clean}) مسجل مسبقاً ضمن فرع (${exists.type}).`);
      return;
    }

    const created: Party = {
      id: createId('pty'),
      name: clean,
      type,
      phone: phone.trim(),
      openingBalance: signedOpening,
      openingDate: openingDate || todayISO(),
      openingPaid: 0,
      openingDiscount: 0,
      creditLimit: nextCreditLimit,
      customHarajPct: nextCustomHarajPct,
      ...nextParentFields,
    };

    const next = recalculateAllocations({
      ...state,
      cashAccounts: maybeAppendCashbox(cashAccounts),
      parties: [...state.parties, created],
    });
    onUpdateState(next);
    onCreated?.(created);
    onSaved?.(created, 'create');
    onClose();
  };

  const renderBranchIcon = (t: PartyType) => {
    if (t === 'مورد') return <Truck className="h-3.5 w-3.5 text-amber-700" />;
    if (t === 'حسابات أخرى') return <Wallet className="h-3.5 w-3.5 text-emerald-700" />;
    return <Users className="h-3.5 w-3.5 text-blue-700" />;
  };

  const trimmedCustomParent = normalizePartyName(parentSearch);
  const exactParentMatchExists =
    trimmedCustomParent &&
    (SYSTEM_MAIN_CATEGORIES.some((c) => normalizePartyName(c.label) === trimmedCustomParent) ||
      cashAccounts.some((c) => normalizePartyName(c.name) === trimmedCustomParent) ||
      state.parties.some((p) => normalizePartyName(p.name) === trimmedCustomParent));

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between bg-blue-700 px-4 py-3 text-white">
          <h3 className="text-sm font-bold">{isEditing ? 'تعديل حساب' : 'إضافة حساب جديد'}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">فرع الحساب</label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(['عميل', 'مورد', 'حسابات أخرى'] as const).map((branch) => (
                <button
                  key={branch}
                  type="button"
                  onClick={() => {
                    setType(branch);
                    if (branch === 'حسابات أخرى') {
                      setShowParentPicker(true);
                      if (!parentAccountName) {
                        setIsOperatingExpense(true);
                      }
                    } else {
                      setIsOperatingExpense(false);
                    }
                    if (!isEditing && !openingAbsStr) {
                      setOpeningSide(branch === 'مورد' ? 'له' : 'عليه');
                    }
                  }}
                  className={`min-h-[40px] rounded-lg px-2 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    type === branch
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  {branch}
                </button>
              ))}
            </div>
          </div>

          {/* All Main Accounts Selector (Shown automatically on Edit & on حسابات أخرى) */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowParentPicker((v) => !v)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-right"
              >
                <span className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
                  <FolderTree className="h-4 w-4 shrink-0 text-blue-700" />
                  <span>الحساب الرئيسي التابع له</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-blue-800 shadow-xs">
                  <span className="max-w-[140px] truncate">
                    {parentAccountName || 'حساب رئيسي مستقل'}
                  </span>
                  {showParentPicker ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {parentAccountName && (
                <button
                  type="button"
                  onClick={clearParentSelection}
                  title="إلغاء التبعية وجعله حساباً مستقلاً"
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
              )}
            </div>

            {showParentPicker && (
              <div className="mt-2.5 space-y-2 border-t border-blue-200/70 pt-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={parentSearch}
                    onChange={(e) => setParentSearch(e.target.value)}
                    placeholder="ابحث في جميع الحسابات الرئيسية أو اكتب اسماً..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {trimmedCustomParent && !exactParentMatchExists && (
                  <button
                    type="button"
                    onClick={() => {
                      setParentAccountId(undefined);
                      setParentAccountName(trimmedCustomParent);
                      setParentAccountKind('custom');
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-300 bg-blue-100/70 px-2.5 py-2 text-right text-xs font-bold text-blue-900 hover:bg-blue-100"
                  >
                    <span className="flex items-center gap-1.5">
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>ربط كفرع تحت: &quot;{trimmedCustomParent}&quot;</span>
                    </span>
                    <span className="text-[10px] font-semibold text-blue-700">تعيين</span>
                  </button>
                )}

                <div className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
                  {/* Independent Top-Level option */}
                  {!parentSearch.trim() && (
                    <button
                      type="button"
                      onClick={clearParentSelection}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-right text-xs transition-colors ${
                        !parentAccountName
                          ? 'border-blue-600 bg-blue-700 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-bold">حساب رئيسي مستقل (لا يتبع حساباً)</span>
                      {!parentAccountName && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  )}

                  {/* Group 1: Main Accounting Categories / Sections */}
                  {filteredSystemCategories.length > 0 && (
                    <div>
                      <div className="mb-1 px-1 text-[10px] font-bold text-slate-500">
                        الأقسام والتصنيفات الرئيسية
                      </div>
                      <div className="space-y-1">
                        {filteredSystemCategories.map((opt) => {
                          const isSelected =
                            opt.parentKind === 'none'
                              ? !parentAccountName && type === opt.targetType
                              : parentAccountId === opt.id ||
                                parentAccountName === opt.label;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => selectSystemCategory(opt)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-right transition-colors ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-700 text-white'
                                  : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold">{opt.label}</div>
                                <div
                                  className={`truncate text-[10px] ${
                                    isSelected ? 'text-blue-100' : 'text-slate-500'
                                  }`}
                                >
                                  {opt.subtitle}
                                </div>
                              </div>
                              {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Group 2: Registered Cashboxes, Banks & Exchanges */}
                  {filteredCashAccounts.length > 0 && (
                    <div>
                      <div className="mb-1 px-1 text-[10px] font-bold text-slate-500">
                        الصناديق والبنوك والصرافات ({filteredCashAccounts.length})
                      </div>
                      <div className="space-y-1">
                        {filteredCashAccounts.map((box) => {
                          const isSelected =
                            parentAccountKind === 'cash' &&
                            (parentAccountId === box.id || parentAccountName === box.name);
                          return (
                            <button
                              key={box.id}
                              type="button"
                              onClick={() => selectCashAccountParent(box)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-right transition-colors ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-700 text-white'
                                  : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/50'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <Landmark
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isSelected ? 'text-white' : 'text-blue-700'
                                  }`}
                                />
                                <span className="truncate text-xs font-bold">{box.name}</span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-semibold ${
                                    isSelected ? 'text-blue-100' : 'text-slate-500'
                                  }`}
                                >
                                  {box.kind}
                                </span>
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Group 3: All Existing Main Accounts in Directory */}
                  {mainPartyCandidates.length > 0 && (
                    <div>
                      <div className="mb-1 px-1 text-[10px] font-bold text-slate-500">
                        جميع الحسابات المسجلة ({mainPartyCandidates.length})
                      </div>
                      <div className="space-y-1">
                        {mainPartyCandidates.map((p) => {
                          const isSelected =
                            parentAccountKind === 'party' &&
                            (parentAccountId === p.id ||
                              normalizePartyName(parentAccountName || '') ===
                                normalizePartyName(p.name));
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => selectPartyParent(p)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-right transition-colors ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-700 text-white'
                                  : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/50'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {isSelected ? (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                                ) : (
                                  renderBranchIcon(p.type)
                                )}
                                <span className="truncate text-xs font-bold">{p.name}</span>
                              </div>
                              <span
                                className={`shrink-0 text-[10px] font-semibold ${
                                  isSelected ? 'text-blue-100' : 'text-slate-500'
                                }`}
                              >
                                {p.parentAccountName ? `${p.type} · ${p.parentAccountName}` : p.type}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {type === 'حسابات أخرى' && (
                  <div className="space-y-1.5 border-t border-blue-200/70 pt-2">
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={isOperatingExpense}
                        onChange={(e) => setIsOperatingExpense(e.target.checked)}
                        className="h-4 w-4 accent-blue-700"
                      />
                      <span>خصم سندات صرف هذا الحساب كمصروف من صافي الأرباح</span>
                    </label>

                    {isCashLinkedSelection && !alreadyHasCashbox && (
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-blue-900">
                        <input
                          type="checkbox"
                          checked={alsoAddAsCashbox}
                          onChange={(e) => setAlsoAddAsCashbox(e.target.checked)}
                          className="h-4 w-4 accent-blue-700"
                        />
                        <span>
                          إضافة ({cleanCurrentName || 'هذا الحساب'}) أيضاً ضمن الصناديق والبنوك
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">الاسم</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم العميل / المورد / المصروف"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            {!isEditing && type === 'حسابات أخرى' && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EXPENSE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setName(preset);
                      setParentAccountId('branch_expenses');
                      setParentAccountName('المصاريف التشغيلية');
                      setParentAccountKind('branch');
                      setIsOperatingExpense(true);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{preset}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              رقم التلفون / واتساب
            </label>
            <input
              type="tel"
              dir="ltr"
              lang="en"
              value={phone}
              onChange={(e) => setPhone(toEnglishDigits(e.target.value))}
              placeholder="96777xxxxxxx"
              className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-left text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {(type === 'عميل' || type === 'مورد') && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-bold text-blue-950">
                  نسبة الحراج المخصصة % (اختياري)
                </label>
                <span className="font-num text-[10px] font-bold text-blue-700">
                  الافتراضي:{' '}
                  {type === 'عميل'
                    ? getDefaultCustomerHarajPct(state)
                    : getDefaultSupplierHarajPct(state)}
                  %
                </span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={customHarajPctStr}
                onChange={(e) => setCustomHarajPctStr(sanitizeDecimalInput(e.target.value))}
                placeholder={`افتراضي (${
                  type === 'عميل'
                    ? getDefaultCustomerHarajPct(state)
                    : getDefaultSupplierHarajPct(state)
                }%)`}
                className="font-num w-full rounded-lg border border-blue-300 bg-white px-3 py-2 text-center text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <p className="mt-1 text-[10px] font-semibold text-blue-900">
                اتركه فارغاً لاستخدام النسبة العامة، أو حدد نسبة خاصة لهذا {type} (0 إلى 50%).
              </p>
            </div>
          )}

          {type === 'عميل' && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-2.5">
              <label className="mb-1 block text-xs font-bold text-amber-950">
                سقف المديونية (حد الدين الأقصى - اختياري)
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={creditLimitStr}
                onChange={(e) => setCreditLimitStr(sanitizeDecimalInput(e.target.value))}
                placeholder="بدون سقف (مثال: 500000)"
                className="font-num w-full rounded-lg border border-amber-400 bg-white px-3 py-2 text-center text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <p className="mt-1 text-[10px] font-semibold text-amber-900">
                سيظهر تنبيه تلقائي عند كتابة فاتورة تتجاوز هذا السقف لهذا العميل.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                الرصيد الافتتاحي
              </label>
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                lang="en"
                value={openingAbsStr}
                onChange={(e) => setOpeningAbsStr(sanitizeDecimalInput(e.target.value))}
                placeholder="0"
                className="font-num w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center text-sm font-bold focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">تاريخ الرصيد</label>
              <DateInput
                value={openingDate}
                onChange={setOpeningDate}
                className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2.5 text-xs font-medium text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setOpeningSide('عليه')}
              className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                openingSide === 'عليه'
                  ? 'border-red-600 bg-red-50 text-red-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              عليه (مدين لنا)
            </button>
            <button
              type="button"
              onClick={() => setOpeningSide('له')}
              className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                openingSide === 'له'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              له (دائن علينا)
            </button>
          </div>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-slate-100 bg-slate-50 p-3">
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
          >
            {isEditing ? 'حفظ التعديلات' : 'حفظ'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            إغلاق
          </button>
        </div>
      </form>
    </div>
  );
};
