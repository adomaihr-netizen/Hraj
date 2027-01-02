export type MovementKindColorKey =
  | 'invoice'
  | 'session'
  | 'receipt'
  | 'payment'
  | 'journal'
  | 'opening';

export interface MovementColorStyle {
  label: string;
  badgeClass: string;
  textClass: string;
  headerBgClass: string;
  modalBorderClass: string;
  saveBtnClass: string;
  rowAccentClass: string;
}

export const MOVEMENT_COLORS: Record<MovementKindColorKey, MovementColorStyle> = {
  invoice: {
    label: 'فاتورة بيع',
    badgeClass: 'border border-blue-300 bg-blue-50 text-blue-800',
    textClass: 'text-blue-800',
    headerBgClass: 'bg-blue-700 text-white',
    modalBorderClass: 'border-2 border-blue-500',
    saveBtnClass: 'bg-blue-700 hover:bg-blue-800',
    rowAccentClass: 'hover:bg-blue-50/50',
  },
  session: {
    label: 'توريد مورد',
    badgeClass: 'border border-amber-300 bg-amber-50 text-amber-900',
    textClass: 'text-amber-800',
    headerBgClass: 'bg-amber-600 text-white',
    modalBorderClass: 'border-2 border-amber-500',
    saveBtnClass: 'bg-amber-600 hover:bg-amber-700',
    rowAccentClass: 'hover:bg-amber-50/50',
  },
  receipt: {
    label: 'سند قبض',
    badgeClass: 'border border-emerald-300 bg-emerald-50 text-emerald-800',
    textClass: 'text-emerald-700',
    headerBgClass: 'bg-emerald-700 text-white',
    modalBorderClass: 'border-2 border-emerald-500',
    saveBtnClass: 'bg-emerald-700 hover:bg-emerald-800',
    rowAccentClass: 'hover:bg-emerald-50/50',
  },
  payment: {
    label: 'سند صرف',
    badgeClass: 'border border-rose-300 bg-rose-50 text-rose-800',
    textClass: 'text-rose-700',
    headerBgClass: 'bg-rose-700 text-white',
    modalBorderClass: 'border-2 border-rose-500',
    saveBtnClass: 'bg-rose-700 hover:bg-rose-800',
    rowAccentClass: 'hover:bg-rose-50/50',
  },
  journal: {
    label: 'سند قيد',
    badgeClass: 'border border-violet-300 bg-violet-50 text-violet-800',
    textClass: 'text-violet-700',
    headerBgClass: 'bg-violet-700 text-white',
    modalBorderClass: 'border-2 border-violet-500',
    saveBtnClass: 'bg-violet-700 hover:bg-violet-800',
    rowAccentClass: 'hover:bg-violet-50/50',
  },
  opening: {
    label: 'رصيد سابق',
    badgeClass: 'border border-slate-300 bg-slate-100 text-slate-700',
    textClass: 'text-slate-700',
    headerBgClass: 'bg-slate-700 text-white',
    modalBorderClass: 'border-2 border-slate-400',
    saveBtnClass: 'bg-slate-700 hover:bg-slate-800',
    rowAccentClass: 'hover:bg-slate-50',
  },
};

export function inferMovementColorKey(refType: string, kindLabel = ''): MovementKindColorKey {
  if (refType === 'invoice') return 'invoice';
  if (refType === 'session') return 'session';
  if (refType === 'journal') {
    if (kindLabel.includes('مدين') || kindLabel.includes('صرف')) return 'payment';
    if (kindLabel.includes('دائن') || kindLabel.includes('قبض')) return 'receipt';
    return 'journal';
  }
  if (refType === 'opening') return 'opening';
  if (kindLabel.includes('صرف')) return 'payment';
  return 'receipt';
}
