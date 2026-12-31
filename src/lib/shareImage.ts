import type { AppState, CustomerInvoice, StatementLedgerRow } from '../types/accounting';
import {
  formatDisplayDate,
  formatNum,
  getInvoiceRemaining,
  getPartyNetBalance,
  getPartyOpeningRemaining,
  LOCAL_CURRENCY,
  normalizeArabicSearch,
  normalizePartyName,
  round2,
} from './accounting';

const FONT_STACK = `'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif`;
const MONO_STACK = `'IBM Plex Mono', 'Cairo', monospace`;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImageOptional(src?: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('تعذر توليد صورة الفاتورة'));
      },
      'image/png',
      0.95
    );
  });
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 2 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

/**
 * Generates a high-DPI customer-safe PNG invoice card for WhatsApp sharing.
 * Strictly excludes supplier names and owner/supplier commission details.
 */
export async function renderInvoiceShareImageBlob(
  state: AppState,
  invoice: CustomerInvoice,
  options?: { includeNetBalance?: boolean }
): Promise<Blob> {
  const includeNetBalance = options?.includeNetBalance !== false;
  const width = 920;
  const pad = 40;
  const lines = invoice.lines || [];
  const visibleLines = lines.slice(0, 18);
  const hasMoreLines = lines.length > visibleLines.length;
  const rowH = 54;
  const tableHeaderH = visibleLines.length > 0 ? 52 : 0;
  const tableBodyH = visibleLines.length * rowH + (hasMoreLines ? 38 : 0);
  const summaryRowsCount =
    4 +
    (invoice.paid > 0 ? 1 : 0) +
    (invoice.discount > 0 ? 1 : 0) +
    (includeNetBalance ? 1 : 0);
  const summaryBoxH = summaryRowsCount * 52 + 24;
  const noteBoxH = invoice.note?.trim() ? 66 : 0;
  const height = 250 + tableHeaderH + tableBodyH + (visibleLines.length > 0 ? 28 : 0) + noteBoxH + summaryBoxH + 86;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D غير متاح');

  ctx.scale(scale, scale);
  ctx.direction = 'rtl';

  // Background
  ctx.fillStyle = '#edf2f7';
  ctx.fillRect(0, 0, width, height);

  // Outer card
  const cardX = 24;
  const cardY = 24;
  const cardW = width - 48;
  const cardH = height - 48;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();

  // Blue Header Banner
  const headerH = 148;
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, headerH, 24);
  ctx.clip();
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + headerH);
  grad.addColorStop(0, '#1d4ed8');
  grad.addColorStop(1, '#1e40af');
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, cardY, cardW, headerH);
  ctx.fillRect(cardX, cardY + 110, cardW, 40);
  ctx.restore();

  const logo = await loadImageOptional(state.settings.logoDataUrl);
  const compName = state.settings.companyName || 'محاسب حراج القات';

  // Right side: company + logo
  let textRightX = cardX + cardW - 32;
  if (logo) {
    const logoSize = 64;
    const lx = cardX + cardW - 32 - logoSize;
    const ly = cardY + 26;
    ctx.save();
    drawRoundedRect(ctx, lx, ly, logoSize, logoSize, 14);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(lx, ly, logoSize, logoSize);
    ctx.drawImage(logo, lx, ly, logoSize, logoSize);
    ctx.restore();
    textRightX = lx - 16;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#bfdbfe';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(fitText(ctx, compName, 440), textRightX, cardY + 50);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 30px ${FONT_STACK}`;
  ctx.fillText(fitText(ctx, invoice.customerName, 460), textRightX, cardY + 96);

  ctx.fillStyle = '#dbeafe';
  ctx.font = `600 18px ${FONT_STACK}`;
  ctx.fillText(`التاريخ: ${formatDisplayDate(invoice.date)}`, textRightX, cardY + 128);

  // Left side of header: Invoice badge & Remaining
  const rem = getInvoiceRemaining(invoice);
  ctx.textAlign = 'left';
  const badgeW = 164;
  const badgeH = 38;
  drawRoundedRect(ctx, cardX + 32, cardY + 26, badgeW, badgeH, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('فاتورة مبيعات', cardX + 32 + badgeW / 2, cardY + 51);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#bfdbfe';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText('المتبقي على الفاتورة', cardX + 32, cardY + 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 28px ${MONO_STACK}`;
  ctx.fillText(`${formatNum(rem)} ${LOCAL_CURRENCY}`, cardX + 32, cardY + 128);

  let y = cardY + headerH + 28;
  const innerX = cardX + 28;
  const innerW = cardW - 56;

  // Table of customer-safe items (NEVER supplier name or owner rate)
  if (visibleLines.length > 0) {
    drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH, 12);
    ctx.fillStyle = '#eff6ff';
    ctx.fill();
    ctx.strokeStyle = '#bfdbfe';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const cols = {
      idx: innerX + innerW - 24,
      desc: innerX + innerW - 70,
      qty: innerX + 410,
      price: innerX + 300,
      base: innerX + 185,
      haraj: innerX + 95,
      net: innerX + 16,
    };

    ctx.fillStyle = '#1e3a8a';
    ctx.font = `800 17px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText('#', cols.idx, y + 32);
    ctx.fillText('البيان / الصنف', cols.desc, y + 32);
    ctx.textAlign = 'center';
    ctx.fillText('العدد', cols.qty, y + 32);
    ctx.fillText('السعر', cols.price, y + 32);
    ctx.fillText('الأساسي', cols.base, y + 32);
    ctx.fillText('الحراج', cols.haraj, y + 32);
    ctx.textAlign = 'left';
    ctx.fillText('الصافي', cols.net, y + 32);

    y += tableHeaderH;

    visibleLines.forEach((l, i) => {
      const ry = y + i * rowH;
      if (i % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(innerX, ry, innerW, rowH);
      }
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(innerX, ry + rowH);
      ctx.lineTo(innerX + innerW, ry + rowH);
      ctx.stroke();

      const itemLabel = l.note?.trim() ? l.note.trim() : 'بضاعة';

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748b';
      ctx.font = `700 16px ${MONO_STACK}`;
      ctx.fillText(String(i + 1), cols.idx, ry + 33);

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText(fitText(ctx, itemLabel, 250), cols.desc, ry + 33);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = `700 17px ${MONO_STACK}`;
      ctx.fillText(formatNum(l.qty), cols.qty, ry + 33);
      ctx.fillText(formatNum(l.price), cols.price, ry + 33);
      ctx.fillText(formatNum(l.base), cols.base, ry + 33);
      ctx.fillStyle = '#b45309';
      ctx.fillText(formatNum(l.haraj3), cols.haraj, ry + 33);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 18px ${MONO_STACK}`;
      ctx.fillText(formatNum(l.net), cols.net, ry + 33);
    });

    y += visibleLines.length * rowH;

    if (hasMoreLines) {
      ctx.fillStyle = '#64748b';
      ctx.font = `700 15px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `+ ${lines.length - visibleLines.length} أصناف أخرى في نفس الفاتورة`,
        innerX + innerW / 2,
        y + 26
      );
      y += 38;
    }

    y += 28;
  }

  if (invoice.note?.trim()) {
    drawRoundedRect(ctx, innerX, y, innerW, 50, 12);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `700 17px ${FONT_STACK}`;
    ctx.fillText(`ملاحظة: ${fitText(ctx, invoice.note.trim(), innerW - 110)}`, innerX + innerW - 18, y + 32);
    y += noteBoxH;
  }

  // Summary Block
  const totalBase =
    lines.length > 0 ? round2(lines.reduce((s, l) => s + (l.base || 0), 0)) : invoice.total;
  const totalHaraj =
    lines.length > 0 ? round2(lines.reduce((s, l) => s + (l.haraj3 || 0), 0)) : 0;
  const netBal = getPartyNetBalance(state, invoice.customerName);

  const summaryRows: Array<{ label: string; val: string; bg?: string; color?: string; bold?: boolean }> = [
    { label: 'إجمالي الفاتورة (الأساسي)', val: `${formatNum(totalBase)} ${LOCAL_CURRENCY}` },
    {
      label: `عمولة الحراج`,
      val: `${formatNum(totalHaraj)} ${LOCAL_CURRENCY}`,
      color: '#b45309',
    },
    {
      label: 'الصافي المستحق للفاتورة',
      val: `${formatNum(invoice.total)} ${LOCAL_CURRENCY}`,
      bg: '#eff6ff',
      color: '#1d4ed8',
      bold: true,
    },
  ];
  if (invoice.paid > 0) {
    summaryRows.push({
      label: 'المدفوع من الفاتورة',
      val: `${formatNum(invoice.paid)} ${LOCAL_CURRENCY}`,
      bg: '#ecfdf5',
      color: '#047857',
    });
  }
  if (invoice.discount > 0) {
    summaryRows.push({
      label: 'الخصم الممنوح',
      val: `${formatNum(invoice.discount)} ${LOCAL_CURRENCY}`,
      color: '#6d28d9',
    });
  }
  summaryRows.push({
    label: 'المتبقي على هذه الفاتورة',
    val: `${formatNum(rem)} ${LOCAL_CURRENCY}`,
    bg: rem > 0 ? '#fff1f2' : '#ecfdf5',
    color: rem > 0 ? '#be123c' : '#047857',
    bold: true,
  });
  if (includeNetBalance) {
    summaryRows.push({
      label: netBal > 0 ? 'إجمالي الرصيد المتبقي عليكم' : netBal < 0 ? 'رصيدكم الدائن لدينا' : 'حالة الحساب الإجمالي',
      val: netBal === 0 ? 'مسدد بالكامل (0)' : `${formatNum(Math.abs(netBal))} ${LOCAL_CURRENCY}`,
      bg: '#f1f5f9',
      color: netBal > 0 ? '#be123c' : '#047857',
      bold: true,
    });
  }

  drawRoundedRect(ctx, innerX, y, innerW, summaryRows.length * 52 + 16, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  summaryRows.forEach((row, idx) => {
    const ry = y + 8 + idx * 52;
    if (row.bg) {
      drawRoundedRect(ctx, innerX + 8, ry + 2, innerW - 16, 46, 10);
      ctx.fillStyle = row.bg;
      ctx.fill();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = row.color || '#334155';
    ctx.font = `${row.bold ? '800' : '700'} 18px ${FONT_STACK}`;
    ctx.fillText(row.label, innerX + innerW - 22, ry + 31);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.color || '#0f172a';
    ctx.font = `${row.bold ? '800' : '700'} 20px ${MONO_STACK}`;
    ctx.fillText(row.val, innerX + 22, ry + 31);
  });

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillText(
    `${compName} • تم الإنشاء بتاريخ ${formatDisplayDate(invoice.date)}`,
    cardX + cardW / 2,
    cardY + cardH - 18
  );

  void pad;
  return canvasToPngBlob(canvas);
}

/**
 * Generates a high-DPI PNG account statement / open balance summary card for WhatsApp sharing.
 */
export async function renderStatementShareImageBlob(
  state: AppState,
  params: {
    partyName: string;
    rows?: StatementLedgerRow[];
    dateRangeLabel?: string;
  }
): Promise<Blob> {
  const cleanName = normalizePartyName(params.partyName);
  const party = state.parties.find(
    (p) => normalizeArabicSearch(p.name) === normalizeArabicSearch(cleanName)
  );
  const netBal = getPartyNetBalance(state, cleanName);
  const openingRem = party ? getPartyOpeningRemaining(party) : 0;

  // Prefer recent ledger rows if passed, otherwise open unpaid invoices
  const ledgerRows = (params.rows || []).slice(-12);
  const openInvoices =
    ledgerRows.length === 0
      ? state.invoices
          .filter(
            (inv) =>
              normalizeArabicSearch(inv.customerName) === normalizeArabicSearch(cleanName) &&
              getInvoiceRemaining(inv) > 0
          )
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(0, 12)
      : [];

  const rowCount =
    ledgerRows.length > 0
      ? ledgerRows.length
      : openInvoices.length + (openingRem > 0 ? 1 : 0);

  const width = 920;
  const rowH = 52;
  const headerH = 152;
  const balCardH = 110;
  const tableBlockH = rowCount > 0 ? 52 + rowCount * rowH + 24 : 90;
  const height = 24 + headerH + 24 + balCardH + 24 + tableBlockH + 72;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D غير متاح');

  ctx.scale(scale, scale);
  ctx.direction = 'rtl';

  ctx.fillStyle = '#edf2f7';
  ctx.fillRect(0, 0, width, height);

  const cardX = 24;
  const cardY = 24;
  const cardW = width - 48;
  const cardH = height - 48;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();

  // Header
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, headerH, 24);
  ctx.clip();
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + headerH);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, cardY, cardW, headerH);
  ctx.restore();

  const logo = await loadImageOptional(state.settings.logoDataUrl);
  const compName = state.settings.companyName || 'محاسب حراج القات';

  let textRightX = cardX + cardW - 32;
  if (logo) {
    const logoSize = 64;
    const lx = cardX + cardW - 32 - logoSize;
    const ly = cardY + 26;
    ctx.save();
    drawRoundedRect(ctx, lx, ly, logoSize, logoSize, 14);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(lx, ly, logoSize, logoSize);
    ctx.drawImage(logo, lx, ly, logoSize, logoSize);
    ctx.restore();
    textRightX = lx - 16;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(fitText(ctx, compName, 440), textRightX, cardY + 50);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 30px ${FONT_STACK}`;
  ctx.fillText(fitText(ctx, cleanName, 460), textRightX, cardY + 96);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `600 17px ${FONT_STACK}`;
  ctx.fillText(
    params.dateRangeLabel || `كشف الحساب حتى ${formatDisplayDate(new Date().toISOString().slice(0, 10))}`,
    textRightX,
    cardY + 130
  );

  ctx.textAlign = 'center';
  drawRoundedRect(ctx, cardX + 32, cardY + 28, 160, 38, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('كشف حساب', cardX + 112, cardY + 53);

  const innerX = cardX + 28;
  const innerW = cardW - 56;
  let y = cardY + headerH + 24;

  // Balance Banner
  const isDebit = netBal > 0;
  const isCredit = netBal < 0;
  drawRoundedRect(ctx, innerX, y, innerW, balCardH, 18);
  ctx.fillStyle = isDebit ? '#fff1f2' : isCredit ? '#ecfdf5' : '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = isDebit ? '#fecdd3' : isCredit ? '#a7f3d0' : '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = isDebit ? '#9f1239' : isCredit ? '#065f46' : '#334155';
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText(
    isDebit
      ? 'إجمالي الرصيد المتبقي عليكم (عليه)'
      : isCredit
        ? 'إجمالي رصيدكم الدائن لدينا (له)'
        : 'حالة الرصيد الإجمالي',
    innerX + innerW - 24,
    y + 44
  );
  ctx.font = `600 16px ${FONT_STACK}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    party?.type ? `نوع الحساب: ${party.type}` : 'حساب متعامل',
    innerX + innerW - 24,
    y + 82
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = isDebit ? '#be123c' : isCredit ? '#047857' : '#0f172a';
  ctx.font = `800 32px ${MONO_STACK}`;
  ctx.fillText(
    netBal === 0 ? `0 ${LOCAL_CURRENCY}` : `${formatNum(Math.abs(netBal))} ${LOCAL_CURRENCY}`,
    innerX + 24,
    y + 68
  );

  y += balCardH + 24;

  if (rowCount === 0) {
    drawRoundedRect(ctx, innerX, y, innerW, 74, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = `700 18px ${FONT_STACK}`;
    ctx.fillText('لا توجد فواتير أو حركات مفتوحة في هذا الكشف', innerX + innerW / 2, y + 44);
  } else if (ledgerRows.length > 0) {
    // Ledger table
    drawRoundedRect(ctx, innerX, y, innerW, 50, 12);
    ctx.fillStyle = '#f1f5f9';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = `800 16px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText('التاريخ', innerX + innerW - 18, y + 31);
    ctx.fillText('الحركة / البيان', innerX + innerW - 135, y + 31);
    ctx.textAlign = 'center';
    ctx.fillText('عليه', innerX + 295, y + 31);
    ctx.fillText('له', innerX + 185, y + 31);
    ctx.textAlign = 'left';
    ctx.fillText('الرصيد', innerX + 18, y + 31);
    y += 50;

    ledgerRows.forEach((r, idx) => {
      const ry = y + idx * rowH;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(innerX, ry, innerW, rowH);
      }
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(innerX, ry + rowH);
      ctx.lineTo(innerX + innerW, ry + rowH);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = `700 15px ${MONO_STACK}`;
      ctx.fillText(formatDisplayDate(r.date), innerX + innerW - 18, ry + 32);

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.fillText(fitText(ctx, `${r.kindLabel} — ${r.description}`, 330), innerX + innerW - 135, ry + 32);

      ctx.textAlign = 'center';
      ctx.fillStyle = r.debit > 0 ? '#be123c' : '#94a3b8';
      ctx.font = `700 16px ${MONO_STACK}`;
      ctx.fillText(r.debit > 0 ? formatNum(r.debit) : '-', innerX + 295, ry + 32);

      ctx.fillStyle = r.credit > 0 ? '#047857' : '#94a3b8';
      ctx.fillText(r.credit > 0 ? formatNum(r.credit) : '-', innerX + 185, ry + 32);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 17px ${MONO_STACK}`;
      ctx.fillText(formatNum(r.runningBalance), innerX + 18, ry + 32);
    });
  } else {
    // Open invoices list
    drawRoundedRect(ctx, innerX, y, innerW, 50, 12);
    ctx.fillStyle = '#eff6ff';
    ctx.fill();
    ctx.strokeStyle = '#bfdbfe';
    ctx.stroke();

    ctx.fillStyle = '#1e3a8a';
    ctx.font = `800 16px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText('التاريخ', innerX + innerW - 20, y + 31);
    ctx.fillText('البند / الفاتورة', innerX + innerW - 150, y + 31);
    ctx.textAlign = 'center';
    ctx.fillText('الإجمالي', innerX + 225, y + 31);
    ctx.textAlign = 'left';
    ctx.fillText('المتبقي', innerX + 20, y + 31);
    y += 50;

    let rowIdx = 0;
    if (openingRem > 0) {
      const ry = y;
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(innerX, ry + rowH);
      ctx.lineTo(innerX + innerW, ry + rowH);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = `700 15px ${MONO_STACK}`;
      ctx.fillText(party?.openingDate ? formatDisplayDate(party.openingDate) : '-', innerX + innerW - 20, ry + 32);
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 17px ${FONT_STACK}`;
      ctx.fillText('رصيد افتتاحي متبقٍ', innerX + innerW - 150, ry + 32);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.font = `700 16px ${MONO_STACK}`;
      ctx.fillText(formatNum(party?.openingBalance || openingRem), innerX + 225, ry + 32);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#be123c';
      ctx.font = `800 17px ${MONO_STACK}`;
      ctx.fillText(formatNum(openingRem), innerX + 20, ry + 32);
      rowIdx++;
    }

    openInvoices.forEach((inv) => {
      const ry = y + rowIdx * rowH;
      if (rowIdx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(innerX, ry, innerW, rowH);
      }
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(innerX, ry + rowH);
      ctx.lineTo(innerX + innerW, ry + rowH);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = `700 15px ${MONO_STACK}`;
      ctx.fillText(formatDisplayDate(inv.date), innerX + innerW - 20, ry + 32);

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 17px ${FONT_STACK}`;
      ctx.fillText(
        fitText(ctx, inv.note?.trim() || `فاتورة مبيعات (${inv.lines.length} أصناف)`, 320),
        innerX + innerW - 150,
        ry + 32
      );

      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.font = `700 16px ${MONO_STACK}`;
      ctx.fillText(formatNum(inv.total), innerX + 225, ry + 32);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#be123c';
      ctx.font = `800 17px ${MONO_STACK}`;
      ctx.fillText(formatNum(getInvoiceRemaining(inv)), innerX + 20, ry + 32);
      rowIdx++;
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillText(`${compName} • كشف حساب عميل`, cardX + cardW / 2, cardY + cardH - 18);

  return canvasToPngBlob(canvas);
}

export function downloadPngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function shareOrDownloadPng(
  blob: Blob,
  filename: string,
  title: string,
  text?: string
): Promise<'shared' | 'downloaded'> {
  const safeName = filename.endsWith('.png') ? filename : `${filename}.png`;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([blob], safeName, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title,
          text,
        });
        return 'shared';
      }
    }
  } catch (err) {
    // User cancelled share or browser blocked Web Share -> fall back only if not AbortError
    if (err instanceof Error && err.name === 'AbortError') {
      return 'shared';
    }
  }
  downloadPngBlob(blob, safeName);
  return 'downloaded';
}
