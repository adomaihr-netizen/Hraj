import type { AppState, CustomerInvoice, Party } from '../types/accounting';
import {
  LOCAL_CURRENCY,
  formatDisplayDate,
  formatNum,
  formatShortDate,
  getInvoiceRemaining,
  getPartyNetBalance,
  getPartyOpeningRemaining,
  normalizeArabicSearch,
  normalizePartyName,
  round2,
} from './accounting';

export function findCustomerParty(state: AppState, name: string): Party | undefined {
  const norm = normalizeArabicSearch(name);
  return state.parties.find((p) => normalizeArabicSearch(p.name) === norm);
}

export function cleanWhatsAppPhone(phone?: string): string {
  return (phone || '').replace(/[^0-9]/g, '');
}

export function buildWhatsAppUrl(text: string, phone?: string): string {
  const cleanPhone = cleanWhatsAppPhone(phone);
  const encoded = encodeURIComponent(text);
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildCustomerInvoiceText(
  state: AppState,
  invoice: CustomerInvoice,
  includeNetBalance = true
): string {
  const comp = state.settings.companyName || 'النظام المحاسبي';
  const rem = getInvoiceRemaining(invoice);
  const netBal = getPartyNetBalance(state, invoice.customerName);

  const lines: string[] = [
    `*${comp}*`,
    `فاتورة العميل: *${invoice.customerName}*`,
    `التاريخ: ${formatDisplayDate(invoice.date)}`,
    `--------------------`,
  ];

  if (invoice.lines.length > 0) {
    const totalBase = round2(invoice.lines.reduce((s, l) => s + (l.base || 0), 0));
    const totalHaraj = round2(invoice.lines.reduce((s, l) => s + (l.haraj3 || 0), 0));
    invoice.lines.forEach((l, idx) => {
      const notePrefix = l.note?.trim() ? `${l.note.trim()} — ` : '';
      lines.push(
        `${idx + 1}) ${notePrefix}${l.qty} × ${formatNum(l.price)} = *${formatNum(l.base)}*`
      );
    });
    lines.push(`--------------------`);
    if (invoice.note?.trim()) {
      lines.push(`البيان: ${invoice.note.trim()}`);
    }
    lines.push(`إجمالي الفاتورة: *${formatNum(totalBase)} ${LOCAL_CURRENCY}*`);
    lines.push(`حراج: *${formatNum(totalHaraj)} ${LOCAL_CURRENCY}*`);
    lines.push(`الصافي المستحق: *${formatNum(invoice.total)} ${LOCAL_CURRENCY}*`);
  } else {
    if (invoice.note?.trim()) {
      lines.push(`البيان: ${invoice.note.trim()}`);
    }
    lines.push(`إجمالي الفاتورة: *${formatNum(invoice.total)} ${LOCAL_CURRENCY}*`);
  }

  if (invoice.paid > 0) lines.push(`المدفوع: ${formatNum(invoice.paid)} ${LOCAL_CURRENCY}`);
  if (invoice.discount > 0) lines.push(`الخصم: ${formatNum(invoice.discount)} ${LOCAL_CURRENCY}`);
  lines.push(`*المتبقي على الفاتورة: ${formatNum(rem)} ${LOCAL_CURRENCY}*`);

  if (includeNetBalance) {
    lines.push(`--------------------`);
    if (netBal > 0) {
      lines.push(`*إجمالي الرصيد المتبقي عليكم: ${formatNum(netBal)} ${LOCAL_CURRENCY}*`);
    } else if (netBal < 0) {
      lines.push(`*رصيدكم الدائن لدينا: ${formatNum(Math.abs(netBal))} ${LOCAL_CURRENCY}*`);
    } else {
      lines.push(`الرصيد الإجمالي: *0 (الحساب مسدد)*`);
    }
  }

  return lines.join('\n');
}

export function buildCustomerBalanceText(state: AppState, customerName: string): string {
  const comp = state.settings.companyName || 'النظام المحاسبي';
  const cleanName = normalizePartyName(customerName);
  const party = findCustomerParty(state, cleanName);
  const netBal = getPartyNetBalance(state, cleanName);
  const openingRem = party ? getPartyOpeningRemaining(party) : 0;

  const openInvoices = state.invoices
    .filter(
      (inv) =>
        normalizeArabicSearch(inv.customerName) === normalizeArabicSearch(cleanName) &&
        getInvoiceRemaining(inv) > 0
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const lines: string[] = [
    `*${comp}*`,
    `كشف المبالغ المستحقة للعميل: *${cleanName}*`,
    `--------------------`,
  ];

  if (openingRem > 0) {
    lines.push(`• رصيد سابق متبقٍ: *${formatNum(openingRem)} ${LOCAL_CURRENCY}*`);
  }

  if (openInvoices.length > 0) {
    lines.push(`الفواتير المتبقية (${openInvoices.length}):`);
    openInvoices.forEach((inv, idx) => {
      const rem = getInvoiceRemaining(inv);
      lines.push(
        `${idx + 1}) فاتورة ${formatShortDate(inv.date)} (${formatDisplayDate(inv.date)}): المتبقي *${formatNum(rem)}* (من أصل ${formatNum(inv.total)})`
      );
    });
  }

  lines.push(`--------------------`);
  if (netBal > 0) {
    lines.push(`*إجمالي المبلغ المطلوب سداده: ${formatNum(netBal)} ${LOCAL_CURRENCY}*`);
  } else if (netBal < 0) {
    lines.push(`*رصيدكم الدائن لدينا: ${formatNum(Math.abs(netBal))} ${LOCAL_CURRENCY}*`);
  } else {
    lines.push(`*الرصيد المتبقي: 0 (الحساب مسدد بالكامل)*`);
  }

  return lines.join('\n');
}
