import type { PrintFontOption } from '../types/accounting';
import { formatDisplayDate, formatNum, parseEnFloat, todayISO } from './accounting';
import { getPrintFontSizePx, getPrintFontStack } from './typography';

export type PrintMatrixStyle = 'excel' | 'compact';

export interface PrintLayoutOptions {
  orientation: 'portrait' | 'landscape';
  twoColumns: boolean;
  columnsCount?: 1 | 2 | 3;
  compactMode?: boolean;
  matrixStyle?: PrintMatrixStyle;
  slotsPerRow?: 5 | 6 | 7;
  hideHeaderDetails?: boolean;
  fontSizePx: number;
}

export interface PrintableDocumentOptions {
  title: string;
  companyName: string;
  logoDataUrl?: string;
  printFontFamily?: PrintFontOption;
  printFontSize?: number;
  layout?: PrintLayoutOptions;
  onFallbackHtml?: (htmlDoc: string, title: string) => void;
}

export interface ExtractedPrintableSource {
  title: string;
  rawBodyHtml: string;
  hasMatrixBlocks: boolean;
  hasSplitReport: boolean;
  hasMultiRowTable: boolean;
  matrixPartiesCount: number;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanText(text: string | null | undefined): string {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function extractAmountWithoutSubLabel(cell: Element | undefined): string {
  if (!cell) return '';
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('span, button').forEach((el) => el.remove());
  const direct = cleanText(clone.textContent);
  return direct || cleanText(cell.textContent);
}

interface ExtractedMatrixParty {
  name: string;
  bills: Array<{ date: string; amount: string }>;
  totalText: string;
  totalValue: number;
}

function parseMatrixParties(tableEl: Element): ExtractedMatrixParty[] {
  const blocks = Array.from(tableEl.querySelectorAll(':scope > tbody[data-print-group="block"]'));
  const result: ExtractedMatrixParty[] = [];

  for (const tbody of blocks) {
    const trs = Array.from(tbody.querySelectorAll(':scope > tr'));
    if (trs.length < 2) continue;

    const firstRowCells = Array.from(trs[0].querySelectorAll(':scope > td, :scope > th'));
    const secondRowCells = Array.from(trs[1].querySelectorAll(':scope > td, :scope > th'));
    if (firstRowCells.length < 3 || secondRowCells.length < 1) continue;

    const name = cleanText(firstRowCells[0].textContent);
    const firstHasMergedTotal = firstRowCells[firstRowCells.length - 1]?.hasAttribute('rowspan');
    const totalText = firstHasMergedTotal
      ? cleanText(firstRowCells[firstRowCells.length - 1]?.textContent)
      : cleanText(secondRowCells[secondRowCells.length - 1]?.textContent);
    const totalValue = parseEnFloat(totalText);

    const bills: Array<{ date: string; amount: string }> = [];

    for (let r = 0; r + 1 < trs.length; r += 2) {
      const dateCells = Array.from(trs[r].querySelectorAll(':scope > td, :scope > th'));
      const amtCells = Array.from(trs[r + 1].querySelectorAll(':scope > td, :scope > th'));

      // Band 0 skips name cell on left/right (index 0) and trailing total cell; later bands contain only slot cells
      const startDateIdx = r === 0 ? 1 : 0;
      const endDateIdx = r === 0 ? dateCells.length - 1 : dateCells.length;
      const amtCount = r === 0 && !firstHasMergedTotal ? amtCells.length - 1 : amtCells.length;
      const count = Math.min(endDateIdx - startDateIdx, amtCount);

      for (let i = 0; i < count; i++) {
        const dateLabel = cleanText(dateCells[startDateIdx + i]?.textContent);
        const amountLabel = extractAmountWithoutSubLabel(amtCells[i]);
        if (!dateLabel && !amountLabel) continue;
        bills.push({
          date: dateLabel || '-',
          amount: amountLabel || '-',
        });
      }
    }

    if (name) {
      result.push({ name, bills, totalText, totalValue });
    }
  }

  return result;
}

export function extractActivePrintableSource(title: string): ExtractedPrintableSource {
  const modalEl = document.querySelector('.print-modal-box');
  const mainEl = document.querySelector('main');
  const sourceEl = document.body.classList.contains('modal-open-print') && modalEl ? modalEl : mainEl;

  if (!sourceEl) {
    return {
      title,
      rawBodyHtml: '<p>لا يوجد محتوى للطباعة</p>',
      hasMatrixBlocks: false,
      hasSplitReport: false,
      hasMultiRowTable: false,
      matrixPartiesCount: 0,
    };
  }

  const clone = sourceEl.cloneNode(true) as HTMLElement;

  // Copy form input/select/textarea values BEFORE stripping .no-print so indices match 1:1
  const origInputs = sourceEl.querySelectorAll('input, select, textarea');
  const cloneInputs = clone.querySelectorAll('input, select, textarea');
  origInputs.forEach((orig, idx) => {
    const target = cloneInputs[idx];
    if (!target) return;
    if (orig instanceof HTMLInputElement && orig.dataset.dateHidden === 'true') {
      target.remove();
      return;
    }
    const span = document.createElement('span');
    if (orig instanceof HTMLSelectElement) {
      span.textContent = orig.options[orig.selectedIndex]?.text || orig.value || '';
    } else if (orig instanceof HTMLInputElement && orig.type === 'checkbox') {
      span.textContent = orig.checked ? 'نعم' : 'لا';
    } else {
      span.textContent = (orig as HTMLInputElement | HTMLTextAreaElement).value || '';
    }
    span.style.fontWeight = 'bold';
    target.replaceWith(span);
  });

  clone.querySelectorAll('.no-print, .print-only, .owner-only-screen').forEach((el) => el.remove());
  clone.querySelectorAll('.safe-print-only').forEach((el) => el.classList.remove('hidden'));
  clone.querySelectorAll('.print-zoom-sizer, .print-zoom-inner').forEach((el) => {
    const htmlEl = el as HTMLElement;
    htmlEl.removeAttribute('style');
  });

  const matrixCount = clone.querySelectorAll('tbody[data-print-group="block"]').length;
  const hasMatrixBlocks = matrixCount >= 2;
  const hasSplitReport = clone.querySelector('.cashbox-split-report') !== null;
  const hasMultiRowTable =
    !hasMatrixBlocks &&
    !hasSplitReport &&
    Array.from(clone.querySelectorAll('table')).some(
      (tbl) => tbl.querySelectorAll(':scope > tbody > tr').length >= 6
    );

  return {
    title,
    rawBodyHtml: clone.innerHTML,
    hasMatrixBlocks,
    hasSplitReport,
    hasMultiRowTable,
    matrixPartiesCount: matrixCount,
  };
}

function buildExcelColgroup(slotsPerRow: number): string {
  const namePct = 21;
  const totalPct = 14;
  const slotPct = ((100 - namePct - totalPct) / slotsPerRow).toFixed(2);
  return `<colgroup><col style="width:${namePct}%">${Array.from({ length: slotsPerRow })
    .map(() => `<col style="width:${slotPct}%">`)
    .join('')}<col style="width:${totalPct}%"></colgroup>`;
}

function buildExcelPartyTbodyHtml(p: ExtractedMatrixParty, slotsPerRow: number): string {
  const totalBands = Math.max(1, Math.ceil(p.bills.length / slotsPerRow));
  const rowSpan = totalBands * 2;
  const rows: string[] = [];

  for (let band = 0; band < totalBands; band++) {
    const slice = p.bills.slice(band * slotsPerRow, (band + 1) * slotsPerRow);
    const dateCells: string[] = [];
    const amtCells: string[] = [];

    for (let c = 0; c < slotsPerRow; c++) {
      const bill = slice[c];
      dateCells.push(
        `<td class="xl-date" dir="ltr">${bill ? escapeHtml(bill.date) : ''}</td>`
      );
      amtCells.push(
        `<td class="xl-amt font-num">${bill ? escapeHtml(bill.amount) : ''}</td>`
      );
    }

    if (band === 0) {
      rows.push(
        `<tr class="xl-row-dates"><td class="xl-name" rowspan="${rowSpan}">${escapeHtml(p.name)}</td>${dateCells.join('')}<td class="xl-total font-num" rowspan="${rowSpan}">${escapeHtml(p.totalText)}</td></tr>`
      );
    } else {
      rows.push(`<tr class="xl-row-dates xl-row-cont">${dateCells.join('')}</tr>`);
    }
    rows.push(`<tr class="xl-row-amts">${amtCells.join('')}</tr>`);
  }

  return `<tbody class="xl-party-tbody">${rows.join('')}</tbody>`;
}

function buildExcelMatrixHtml(
  parties: ExtractedMatrixParty[],
  columnsCount: 1 | 2 | 3,
  slotsPerRow: number
): string {
  const colgroup = buildExcelColgroup(slotsPerRow);
  const totalBills = parties.reduce((sum, p) => sum + p.bills.length, 0);
  const grandTotal = parties.reduce(
    (sum, p) => sum + (Number.isFinite(p.totalValue) ? p.totalValue : 0),
    0
  );

  const theadHtml = `
    <thead>
      <tr class="xl-thead-row">
        <th>الحساب</th>
        <th colspan="${slotsPerRow}">الفواتير المتبقية (التاريخ والمبلغ)</th>
        <th>الإجمالي</th>
      </tr>
    </thead>
  `;

  if (columnsCount === 1) {
    const tbodies = parties.map((p) => buildExcelPartyTbodyHtml(p, slotsPerRow)).join('');
    const tfootHtml = `
      <tfoot>
        <tr class="xl-tfoot-row">
          <td colspan="${slotsPerRow + 1}">الإجمالي الكلي (${parties.length} حساب · ${totalBills} فاتورة)</td>
          <td class="font-num xl-tfoot-total">${escapeHtml(formatNum(grandTotal))}</td>
        </tr>
      </tfoot>
    `;
    return `<table class="xl-ledger-table">${colgroup}${theadHtml}${tbodies}${tfootHtml}</table>`;
  }

  // Multi-column (2 or 3 Excel grids side-by-side filling 100% of page height)
  const blockTables = parties
    .map(
      (p) =>
        `<div class="xl-flow-block"><table class="xl-ledger-table xl-ledger-block">${colgroup}${buildExcelPartyTbodyHtml(p, slotsPerRow)}</table></div>`
    )
    .join('');

  return `
    <div class="xl-flow-headers cols-${columnsCount}">
      ${Array.from({ length: columnsCount })
        .map(() => `<table class="xl-ledger-table">${colgroup}${theadHtml}</table>`)
        .join('')}
    </div>
    <div class="cp-flow cols-${columnsCount}">${blockTables}</div>
    <div class="cp-summary-bar">
      <span>عدد الحسابات: <b class="font-num">${parties.length}</b> · عدد الفواتير: <b class="font-num">${totalBills}</b></span>
      <span>الإجمالي الكلي: <b class="font-num cp-grand">${escapeHtml(formatNum(grandTotal))}</b></span>
    </div>
  `;
}

function buildCompactFlowMatrixHtml(
  parties: ExtractedMatrixParty[],
  columnsCount: 1 | 2 | 3
): string {
  const totalBills = parties.reduce((sum, p) => sum + p.bills.length, 0);
  const grandTotal = parties.reduce(
    (sum, p) => sum + (Number.isFinite(p.totalValue) ? p.totalValue : 0),
    0
  );

  const cardsHtml = parties
    .map((p, idx) => {
      const billsHtml = p.bills
        .map(
          (b) =>
            `<span class="cp-bill"><span class="cp-date">${escapeHtml(b.date)}</span><span class="cp-amt font-num">${escapeHtml(b.amount)}</span></span>`
        )
        .join('');

      return `
        <div class="cp-card ${idx % 2 === 1 ? 'cp-card-alt' : ''}">
          <div class="cp-name">${escapeHtml(p.name)}</div>
          <div class="cp-bills">${billsHtml}</div>
          <div class="cp-total font-num">${escapeHtml(p.totalText)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="cp-flow cols-${columnsCount}">
      ${cardsHtml}
    </div>
    <div class="cp-summary-bar">
      <span>عدد الحسابات: <b class="font-num">${parties.length}</b> · عدد الفواتير: <b class="font-num">${totalBills}</b></span>
      <span>إجمالي المتبقي: <b class="font-num cp-grand">${escapeHtml(formatNum(grandTotal))}</b></span>
    </div>
  `;
}

function buildColumnWidthsColgroup(colCount: number): string {
  if (colCount <= 0) return '';
  if (colCount === 2) {
    return '<colgroup><col style="width:65%"><col style="width:35%"></colgroup>';
  }
  if (colCount === 5) {
    return '<colgroup><col style="width:28%"><col style="width:17%"><col style="width:18%"><col style="width:18%"><col style="width:19%"></colgroup>';
  }
  if (colCount === 7) {
    return '<colgroup><col style="width:10%"><col style="width:12%"><col style="width:31%"><col style="width:11%"><col style="width:11%"><col style="width:10%"><col style="width:15%"></colgroup>';
  }
  const pct = (100 / colCount).toFixed(2);
  return `<colgroup>${Array.from({ length: colCount })
    .map(() => `<col style="width:${pct}%">`)
    .join('')}</colgroup>`;
}

export function transformRawHtmlForLayout(
  rawHtml: string,
  options: {
    columnsCount: 1 | 2 | 3;
    compactMode: boolean;
    matrixStyle: PrintMatrixStyle;
    slotsPerRow: 5 | 6 | 7;
  }
): string {
  const { columnsCount, compactMode, matrixStyle, slotsPerRow } = options;
  const container = document.createElement('div');
  container.innerHTML = rawHtml;

  if (compactMode) {
    container.querySelectorAll('.print-strip-compact').forEach((el) => el.remove());
  }

  // 1. Matrix blocks (Remaining invoices for customers/suppliers)
  const blockTbodies = Array.from(container.querySelectorAll('tbody[data-print-group="block"]'));
  if (blockTbodies.length >= 2) {
    const firstTable = blockTbodies[0].closest('table');
    if (firstTable) {
      const parties = parseMatrixParties(firstTable);
      if (parties.length > 0) {
        const wrapperTarget = firstTable.closest('.rounded-2xl') || firstTable;
        const wrapper = document.createElement('div');
        wrapper.className = 'compact-matrix-root';
        wrapper.innerHTML =
          matrixStyle === 'excel'
            ? buildExcelMatrixHtml(parties, columnsCount, slotsPerRow)
            : buildCompactFlowMatrixHtml(parties, columnsCount);
        wrapperTarget.replaceWith(wrapper);
        return container.innerHTML;
      }
    }
  }

  // 2. Multi-row tables split across columns using continuous CSS multi-column flow (full page height)
  if (columnsCount >= 2) {
    const candidateTable = Array.from(container.querySelectorAll('table')).find((tbl) => {
      if (tbl.closest('.cashbox-split-report')) return false;
      return tbl.querySelectorAll(':scope > tbody > tr').length >= 4;
    });

    if (candidateTable) {
      const rows = Array.from(candidateTable.querySelectorAll(':scope > tbody > tr'));
      const thead = candidateTable.querySelector(':scope > thead');
      const tfoot = candidateTable.querySelector(':scope > tfoot');
      const colCount =
        thead?.querySelector('tr')?.children.length ||
        rows[0]?.children.length ||
        0;
      const colgroup = buildColumnWidthsColgroup(colCount);
      const theadHtml = thead ? thead.outerHTML : '';

      const rowItemsHtml = rows
        .map(
          (r) =>
            `<div class="flow-row-item"><table class="compact-print-table fixed-table">${colgroup}<tbody>${r.outerHTML}</tbody></table></div>`
        )
        .join('');

      const columnHeaderHtml = theadHtml
        ? `<div class="flow-headers cols-${columnsCount}">${Array.from({ length: columnsCount })
            .map(
              () =>
                `<table class="compact-print-table fixed-table">${colgroup}${theadHtml}</table>`
            )
            .join('')}</div>`
        : '';

      const tfootHtml = tfoot
        ? `<table class="compact-print-table fixed-table" style="margin-top:3px;">${colgroup}${tfoot.outerHTML}</table>`
        : '';

      const wrapper = document.createElement('div');
      wrapper.className = 'compact-table-flow-root';
      wrapper.innerHTML = `
        ${columnHeaderHtml}
        <div class="cp-flow cols-${columnsCount}">${rowItemsHtml}</div>
        ${tfootHtml}
      `;
      candidateTable.replaceWith(wrapper);
    }
  }

  return container.innerHTML;
}

// Keep backward-compatible helper alias if referenced
export function transformRawHtmlForTwoColumns(rawHtml: string): string {
  return transformRawHtmlForLayout(rawHtml, {
    columnsCount: 2,
    compactMode: true,
    matrixStyle: 'excel',
    slotsPerRow: 5,
  });
}

export function buildConfiguredPrintContent(
  rawBodyHtml: string,
  title: string,
  companyName: string,
  logoDataUrl: string | undefined,
  printFontFamily: PrintFontOption | undefined,
  layout: PrintLayoutOptions
): { stylesCss: string; bodyHtml: string } {
  const safeTitle = escapeHtml(title);
  const safeCompany = escapeHtml(companyName);
  const fontStack = getPrintFontStack(printFontFamily);
  const fontSizePx = Math.min(20, Math.max(7, Math.round(layout.fontSizePx || 13)));
  const columnsCount: 1 | 2 | 3 = layout.columnsCount ?? (layout.twoColumns ? 2 : 1);
  const compactMode = Boolean(layout.compactMode);
  const matrixStyle: PrintMatrixStyle = layout.matrixStyle || 'excel';
  const slotsPerRow: 5 | 6 | 7 = layout.slotsPerRow || 5;
  const hideHeaderDetails = Boolean(layout.hideHeaderDetails);
  const isDense = compactMode || columnsCount >= 2 || fontSizePx <= 10;

  const headingPx = isDense ? Math.max(10, Math.round(fontSizePx * 1.25)) : Math.round(fontSizePx * 1.5);
  const subheadingPx = isDense ? Math.max(8, fontSizePx) : Math.max(10, Math.round(fontSizePx * 0.95));
  const cellPad = compactMode ? '1.5px 3px' : columnsCount >= 2 || fontSizePx <= 10 ? '2px 4px' : '5px 7px';
  const pageMargin = isDense ? '5mm' : '8mm';

  const processedHtml = transformRawHtmlForLayout(rawBodyHtml, {
    columnsCount,
    compactMode,
    matrixStyle,
    slotsPerRow,
  });

  const displayDate = formatDisplayDate(todayISO());
  const logoImg =
    logoDataUrl && !hideHeaderDetails
      ? `<img src="${logoDataUrl}" alt="${safeCompany}" style="height:${isDense ? 24 : 42}px;width:${isDense ? 24 : 42}px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;" />`
      : '';

  const headerHtml = hideHeaderDetails
    ? `
      <div class="print-doc-header print-doc-header-slim">
        <span><b>${safeCompany}</b> · ${safeTitle} · <span class="font-num">${displayDate}</span></span>
      </div>
    `
    : `
      <div class="print-doc-header">
        ${logoImg}
        <div>
          <h1>${safeCompany}</h1>
          <p>${safeTitle} · <span class="font-num">${displayDate}</span></p>
        </div>
      </div>
    `;

  const stylesCss = `
    @page { size: A4 ${layout.orientation}; margin: ${pageMargin}; }
    * { box-sizing: border-box; font-family: ${fontStack}; }
    .print-doc-root { color: #0f172a; background: #fff; direction: rtl; font-size: ${fontSizePx}px !important; line-height: ${isDense ? 1.22 : 1.5}; }
    .print-doc-header { display: flex; align-items: center; justify-content: center; gap: ${isDense ? '6px' : '12px'}; border-bottom: ${isDense ? '1px' : '2px'} solid #0f172a; padding-bottom: ${isDense ? '3px' : '10px'}; margin-bottom: ${isDense ? '4px' : '14px'}; text-align: center; }
    .print-doc-header-slim { padding: 1px 0 3px; margin-bottom: 4px; font-size: ${Math.max(9, fontSizePx + 1)}px; border-bottom: 1.5px solid #1e3a8a; color: #0f172a; }
    .print-doc-header h1 { margin: 0; font-size: ${headingPx}px; font-weight: 800; }
    .print-doc-header p { margin: 1px 0 0; font-size: ${subheadingPx}px; color: #334155; }
    .no-print, .owner-only-screen { display: none !important; }
    .print-only, .safe-print-only { display: block !important; }
    .print-zoom-sizer, .print-zoom-inner { position: static !important; width: 100% !important; height: auto !important; transform: none !important; zoom: 1 !important; }
    .overflow-x-auto, .overflow-y-auto, .overflow-hidden { overflow: visible !important; }
    table { width: 100%; border-collapse: collapse; margin: ${isDense ? '1px 0' : '8px 0'}; font-size: ${fontSizePx}px !important; min-width: 0 !important; }
    th, td { border: 1px solid #475569; padding: ${cellPad}; text-align: center; font-size: ${fontSizePx}px !important; min-width: 0 !important; line-height: ${isDense ? 1.2 : 1.4}; }
    th { background: #1d4ed8; color: #fff; font-weight: 700; }
    td button { background: none; border: none; padding: 0; color: inherit; font: inherit; font-weight: 700; }
    .fixed-table { table-layout: fixed; margin: 0 !important; }
    .compact-print-table { width: 100%; margin: 0 !important; }
    .compact-print-table th, .compact-print-table td { padding: 1.5px 3px !important; font-size: ${fontSizePx}px !important; line-height: 1.18 !important; word-break: break-word; }

    /* Excel-style 2-row-per-customer uniform ledger table */
    .xl-ledger-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      margin: 0 !important;
      border: 1.5px solid #1e293b;
    }
    .xl-ledger-table thead { display: table-header-group; }
    .xl-thead-row th {
      background: #1e3a8a !important;
      color: #ffffff !important;
      font-weight: 800;
      padding: 2.5px 3px !important;
      font-size: ${fontSizePx}px !important;
      border: 1px solid #1e293b !important;
    }
    .xl-party-tbody {
      break-inside: avoid;
      page-break-inside: avoid;
      border-top: 1.8px solid #1e293b;
      border-bottom: 1.8px solid #1e293b;
    }
    .xl-ledger-table td {
      border: 1px solid #64748b;
      padding: ${columnsCount >= 2 ? '1.5px 2px' : '2px 3px'} !important;
      font-size: ${fontSizePx}px !important;
      line-height: 1.18 !important;
      height: ${Math.max(13, fontSizePx + 5)}px;
    }
    .xl-name {
      background: #ffffff !important;
      color: #0f172a !important;
      font-weight: 800 !important;
      text-align: center !important;
      vertical-align: middle !important;
      border-left: 1.5px solid #334155 !important;
      word-break: break-word;
    }
    .xl-date {
      background: #e5e7eb !important;
      color: #1e293b !important;
      font-weight: 600 !important;
      font-size: ${Math.max(5.5, fontSizePx - 2)}px !important;
      letter-spacing: -0.2px;
      white-space: nowrap;
    }
    .xl-amt {
      background: #ffffff !important;
      color: #0f172a !important;
      font-weight: 700 !important;
      white-space: nowrap;
    }
    .xl-row-cont .xl-date {
      border-top: 1px dashed #94a3b8 !important;
    }
    .xl-total {
      background: #fffbeb !important;
      color: #b91c1c !important;
      font-weight: 800 !important;
      text-align: center !important;
      vertical-align: middle !important;
      border-right: 1.5px solid #334155 !important;
      white-space: nowrap;
    }
    .xl-tfoot-row td {
      background: #eff6ff !important;
      color: #0f172a !important;
      font-weight: 800 !important;
      padding: 3px 6px !important;
      border-top: 2px solid #1e293b !important;
    }
    .xl-tfoot-total {
      color: #b91c1c !important;
      background: #fffbeb !important;
    }
    .xl-flow-headers {
      display: grid;
      gap: 3mm;
      margin-bottom: 0;
    }
    .xl-flow-headers.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .xl-flow-headers.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .xl-flow-block {
      break-inside: avoid;
      page-break-inside: avoid;
      margin-top: -1px;
    }
    .xl-ledger-block { border-top: none !important; }

    /* Continuous full-height CSS multi-column flow */
    .cp-flow { width: 100%; direction: rtl; column-gap: 3mm; column-rule: 1.5px solid #1d4ed8; column-fill: balance; }
    .cp-flow.cols-1 { column-count: 1; column-rule: none; }
    .cp-flow.cols-2 { column-count: 2; }
    .cp-flow.cols-3 { column-count: 3; }

    .cp-card {
      display: flex;
      align-items: center;
      gap: 3px;
      padding: 1.5px 3px;
      border-bottom: 1px solid #94a3b8;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .cp-card-alt { background: #f8fafc; }
    .cp-name {
      flex: 0 0 24%;
      min-width: 52px;
      font-weight: 800;
      color: #0f172a;
      text-align: right;
      line-height: 1.15;
      font-size: ${fontSizePx}px;
      word-break: break-word;
    }
    .cp-bills {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1.5px 2.5px;
      justify-content: flex-start;
    }
    .cp-bill {
      display: inline-flex;
      align-items: baseline;
      gap: 2px;
      border: 1px solid #cbd5e1;
      border-radius: 2px;
      padding: 0 2.5px;
      background: #ffffff;
      line-height: 1.15;
      white-space: nowrap;
    }
    .cp-date {
      font-size: ${Math.max(6.5, fontSizePx - 1)}px;
      color: #475569;
      font-weight: 600;
    }
    .cp-amt {
      font-size: ${fontSizePx}px;
      font-weight: 700;
      color: #0f172a;
    }
    .cp-total {
      font-weight: 800;
      font-size: ${fontSizePx}px;
      color: #b91c1c;
      background: #fffbeb;
      border: 1px solid #fcd34d;
      border-radius: 2px;
      padding: 0.5px 4px;
      white-space: nowrap;
      text-align: left;
    }
    .cp-summary-bar {
      margin-top: 4px;
      border: 1.5px solid #1e3a8a;
      background: #eff6ff;
      color: #0f172a;
      border-radius: 4px;
      padding: 3px 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: ${Math.max(9, fontSizePx + 1)}px;
      font-weight: 700;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .cp-grand { color: #b91c1c; font-weight: 800; }

    .flow-headers {
      display: grid;
      gap: 3mm;
      margin-bottom: 1px;
    }
    .flow-headers.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .flow-headers.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .flow-row-item {
      break-inside: avoid;
      page-break-inside: avoid;
      margin-top: -1px;
    }

    .cashbox-split-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0; width: 100%; direction: rtl; }
    .cashbox-split-col { min-width: 0; border-left: 1px solid #cbd5e1; display: flex; flex-direction: column; }
    .cashbox-split-col:last-child { border-left: none; }
    .cashbox-col-header-in { background: #047857; color: #fff; padding: 4px 6px; font-weight: 800; text-align: center; }
    .cashbox-col-header-out { background: #b91c1c; color: #fff; padding: 4px 6px; font-weight: 800; text-align: center; }
    .cashbox-col-total { margin-top: auto; border-top: 2px solid #cbd5e1; padding: 4px 6px; font-weight: 800; display: flex; justify-content: space-between; }
    .cashbox-split-footer { border-top: 2px solid #0f172a; padding: 6px 8px; background: #f8fafc; }
    .font-num { font-variant-numeric: tabular-nums lining-nums; direction: ltr; unicode-bidi: isolate; }
    .flex { display: flex; }
    .flex-wrap { flex-wrap: wrap; }
    .items-center { align-items: center; }
    .justify-between { justify-content: space-between; }
    .justify-center { justify-content: center; }
    .grid { display: grid; gap: ${isDense ? '3px' : '6px'}; }
    .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .space-y-2 > * + * { margin-top: ${isDense ? '2px' : '6px'}; }
    .space-y-3 > * + * { margin-top: ${isDense ? '3px' : '10px'}; }
    .space-y-4 > * + * { margin-top: ${isDense ? '4px' : '12px'}; }
    .divide-y > * + * { border-top: 1px solid #e2e8f0; }
    .rounded-xl, .rounded-2xl, .rounded-lg { border-radius: ${isDense ? '4px' : '8px'}; }
    .border, .border-2 { border: 1px solid #cbd5e1; }
    .p-3, .p-4, .px-4 { padding: ${isDense ? '3px 5px' : '8px 10px'}; }
    .px-3 { padding-left: ${isDense ? '3px' : '8px'}; padding-right: ${isDense ? '3px' : '8px'}; }
    .py-2, .py-2\\.5, .py-3 { padding-top: ${isDense ? '2px' : '6px'}; padding-bottom: ${isDense ? '2px' : '6px'}; }
    .bg-slate-50, .bg-slate-50\\/70, .bg-slate-100, .bg-slate-100\\/80 { background: #f8fafc; }
    .bg-blue-50, .bg-blue-50\\/60, .bg-blue-50\\/50 { background: #eff6ff; }
    .bg-blue-600 { background: #2563eb; color: #fff; }
    .bg-emerald-50, .bg-emerald-50\\/70 { background: #ecfdf5; }
    .bg-emerald-700 { background: #047857; color: #fff; }
    .bg-red-50, .bg-red-50\\/70 { background: #fef2f2; }
    .bg-red-700 { background: #b91c1c; color: #fff; }
    .bg-amber-50 { background: #fffbeb; }
    .text-white { color: #fff; }
    .text-red-700, .text-red-800 { color: #b91c1c; }
    .text-emerald-700, .text-emerald-800 { color: #047857; }
    .text-blue-700, .text-blue-800 { color: #1d4ed8; }
    .text-amber-700, .text-amber-800 { color: #b45309; }
    .text-slate-500, .text-slate-600 { color: #475569; }
    .font-bold, .font-extrabold { font-weight: 700; }
    .font-semibold { font-weight: 600; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    .whitespace-nowrap { white-space: nowrap; }
    .block { display: block; }
  `;

  const bodyHtml = `
    <div class="print-doc-root">
      ${headerHtml}
      <div>${processedHtml}</div>
    </div>
  `;

  return { stylesCss, bodyHtml };
}

export function buildStandalonePrintableHtml(
  rawBodyHtml: string,
  title: string,
  companyName: string,
  logoDataUrl?: string,
  printFontFamily?: PrintFontOption,
  layout?: PrintLayoutOptions,
  autoPrint = false
): string {
  const safeTitle = escapeHtml(title);
  const safeCompany = escapeHtml(companyName);
  const effectiveLayout: PrintLayoutOptions = layout || {
    orientation: 'portrait',
    twoColumns: false,
    columnsCount: 1,
    compactMode: false,
    matrixStyle: 'excel',
    slotsPerRow: 5,
    hideHeaderDetails: false,
    fontSizePx: getPrintFontSizePx(undefined),
  };

  const { stylesCss, bodyHtml } = buildConfiguredPrintContent(
    rawBodyHtml,
    title,
    companyName,
    logoDataUrl,
    printFontFamily,
    effectiveLayout
  );

  const isDense = Boolean(effectiveLayout.compactMode || (effectiveLayout.columnsCount ?? 1) >= 2);
  const lt = String.fromCharCode(60);
  const docOpen = `${lt}!doctype html>${lt}html lang="ar" dir="rtl">${lt}head>`;
  const styleOpen = `${lt}style>`;
  const styleClose = `${lt}/style>${lt}/head>${lt}body>`;
  const scriptBlock = autoPrint
    ? `${lt}script>window.addEventListener('load',function(){setTimeout(function(){try{window.print();}catch(e){}},250);});${lt}/script>`
    : '';
  const bodyClose = `${scriptBlock}${lt}/body>${lt}/html>`;

  return `${docOpen}
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} - ${safeCompany}</title>
  ${styleOpen}
    body { margin: ${isDense ? '6px' : '12px'}; background: #fff; color: #0f172a; direction: rtl; }
    ${stylesCss}
    @media print {
      body { margin: 0; }
      .print-action-bar { display: none !important; }
    }
    .print-action-bar { margin-bottom: 8px; text-align: center; }
    .print-action-btn { background: #1d4ed8; color: #fff; border: none; padding: 7px 16px; border-radius: 8px; font-size: 13px; font-weight: bold; cursor: pointer; }
  ${styleClose}
  <div class="print-action-bar">
    <button class="print-action-btn" onclick="window.print()">طباعة الآن</button>
  </div>
  ${bodyHtml}
  ${bodyClose}`;
}

export function extractActivePrintableHtml(
  options: PrintableDocumentOptions,
  autoPrint = false
): string {
  const source = extractActivePrintableSource(options.title);
  return buildStandalonePrintableHtml(
    source.rawBodyHtml,
    options.title,
    options.companyName,
    options.logoDataUrl,
    options.printFontFamily,
    options.layout || {
      orientation: 'portrait',
      twoColumns: false,
      columnsCount: 1,
      compactMode: false,
      matrixStyle: 'excel',
      slotsPerRow: 5,
      hideHeaderDetails: false,
      fontSizePx: getPrintFontSizePx(options.printFontSize),
    },
    autoPrint
  );
}

export function triggerPrint(options: PrintableDocumentOptions): void {
  let printed = false;
  const onBeforePrint = () => {
    printed = true;
  };

  window.addEventListener('beforeprint', onBeforePrint, { once: true });

  try {
    window.focus();
    window.print();
  } catch {
    printed = false;
  }

  setTimeout(() => {
    window.removeEventListener('beforeprint', onBeforePrint);
    if (!printed && options.onFallbackHtml) {
      const htmlDoc = extractActivePrintableHtml(options, false);
      options.onFallbackHtml(htmlDoc, options.title);
    }
  }, 350);
}
