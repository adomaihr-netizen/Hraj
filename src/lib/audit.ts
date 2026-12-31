import type {
  AppState,
  CreditSettlementAllocation,
  CustomerInvoice,
  InvoiceLine,
  JournalAllocation,
  Party,
  PartyType,
  ProfitBreakdown,
  SupplierSession,
  SupplierSessionItem,
  Voucher,
  VoucherAllocation,
} from '../types/accounting';
import {
  LOCAL_CURRENCY,
  MAIN_CASH_ACCOUNT_ID,
  TAX_ACCOUNT_ID,
  TAX_ACCOUNT_NAME,
  addLineToCustomerDailyInvoice,
  applyHarajRounding,
  buildDetailedStatement,
  computeProfitBreakdown,
  createId,
  ensurePartyExists,
  ensureTaxPartyExists,
  formatNum,
  getCashAccounts,
  getPartyNetBalance,
  isTaxPartyName,
  normalizeArabicSearch,
  normalizePartyName,
  recalculateAllocations,
  round2,
  todayISO,
} from './accounting';

export type AuditCategory =
  | 'invoices'
  | 'discounts_vouchers'
  | 'ledgers_parties'
  | 'tax_cash_profit';

export type AuditSeverity = 'critical' | 'warning' | 'info';

export type AuditTargetType =
  | 'invoice'
  | 'session'
  | 'voucher'
  | 'party'
  | 'cash'
  | 'global';

export interface AuditIssue {
  id: string;
  code: string;
  category: AuditCategory;
  severity: AuditSeverity;
  title: string;
  description: string;
  targetType: AuditTargetType;
  targetId?: string;
  partyName?: string;
  currentValue?: string;
  expectedValue?: string;
  autoFixable: boolean;
}

export interface AuditSummary {
  scannedInvoices: number;
  scannedSessions: number;
  scannedVouchers: number;
  scannedParties: number;
  scannedCashAccounts: number;
  totalScanned: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  autoFixableCount: number;
  isZeroError: boolean;
  profitBreakdown: ProfitBreakdown;
  issues: AuditIssue[];
}

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  invoices: 'الفواتير والتوريدات',
  discounts_vouchers: 'الخصومات والسندات',
  ledgers_parties: 'الأرصدة والكشوف',
  tax_cash_profit: 'الضريبة والصناديق والأرباح',
};

function approxEq(a: number, b: number, eps = 0.02): boolean {
  return Math.abs((a || 0) - (b || 0)) <= eps;
}

export function runComprehensiveAudit(state: AppState): AuditSummary {
  const issues: AuditIssue[] = [];
  const recalc = recalculateAllocations(state);
  const profit = computeProfitBreakdown(state);
  const cashAccounts = getCashAccounts(state);

  // ── 1. Invoices & Lines ────────────────────────────────────────────────────
  const invoiceMap = new Map<string, CustomerInvoice>();
  for (const inv of state.invoices) {
    invoiceMap.set(inv.id, inv);

    if (inv.lines.length === 0 && (inv.total || 0) === 0 && (inv.paid || 0) === 0 && (inv.discount || 0) === 0) {
      issues.push({
        id: `inv_empty_${inv.id}`,
        code: 'inv_empty',
        category: 'invoices',
        severity: 'warning',
        title: `فاتورة فارغة بدون أصناف للعميل ${inv.customerName}`,
        description: 'فاتورة مبيعات قيمتها 0 ولا تحتوي على أي بنود أو سداد.',
        targetType: 'invoice',
        targetId: inv.id,
        partyName: inv.customerName,
        currentValue: '0 (فارغة)',
        expectedValue: 'إزالة الفاتورة الفارغة',
        autoFixable: true,
      });
    }

    if ((inv.total || 0) < 0) {
      issues.push({
        id: `inv_neg_${inv.id}`,
        code: 'inv_negative',
        category: 'invoices',
        severity: 'critical',
        title: `إجمالي سالب في فاتورة العميل ${inv.customerName}`,
        description: `الفاتورة بتاريخ ${inv.date} تحتوي على إجمالي سالب غير منطقي.`,
        targetType: 'invoice',
        targetId: inv.id,
        partyName: inv.customerName,
        currentValue: formatNum(inv.total),
        expectedValue: '>= 0',
        autoFixable: true,
      });
    }

    const invRateFallback = inv.harajRatePct ?? 3;
    const invStep = inv.roundingStep ?? 100;
    let lineMathBroken = false;
    for (const l of inv.lines) {
      const ratePct = l.harajRatePct ?? invRateFallback;
      const expBase = round2((l.qty || 0) * (l.price || 0));
      const expHaraj3 = round2(expBase * (ratePct / 100));
      const expNet = round2(expBase + expHaraj3);
      if (
        !approxEq(l.base || 0, expBase) ||
        !approxEq(l.haraj3 || 0, expHaraj3) ||
        !approxEq(l.net || 0, expNet)
      ) {
        lineMathBroken = true;
        break;
      }
    }
    if (lineMathBroken) {
      issues.push({
        id: `inv_line_math_${inv.id}`,
        code: 'inv_line_math',
        category: 'invoices',
        severity: 'critical',
        title: `خلل في حساب بنود فاتورة ${inv.customerName}`,
        description: `أحد بنود الفاتورة بتاريخ ${inv.date} لا يطابق معادلة (العدد × السعر + ${invRateFallback}% حراج).`,
        targetType: 'invoice',
        targetId: inv.id,
        partyName: inv.customerName,
        currentValue: 'قيم غير متطابقة',
        expectedValue: 'إعادة حساب البنود بدقة',
        autoFixable: true,
      });
    }

    if (inv.lines.length > 0) {
      const expTotal = Math.max(
        0,
        applyHarajRounding(
          inv.lines.reduce((s, l) => {
            const ratePct = l.harajRatePct ?? invRateFallback;
            const b = round2((l.qty || 0) * (l.price || 0));
            return s + round2(b + round2(b * (ratePct / 100)));
          }, 0),
          invStep
        )
      );
      if (!approxEq(inv.total || 0, expTotal)) {
        issues.push({
          id: `inv_total_${inv.id}`,
          code: 'inv_total_mismatch',
          category: 'invoices',
          severity: 'critical',
          title: `عدم تطابق إجمالي فاتورة ${inv.customerName}`,
          description: `إجمالي الفاتورة بتاريخ ${inv.date} لا يساوي مجموع صافي البنود مقرباً لفئة ${invStep}.`,
          targetType: 'invoice',
          targetId: inv.id,
          partyName: inv.customerName,
          currentValue: formatNum(inv.total),
          expectedValue: formatNum(expTotal),
          autoFixable: true,
        });
      }
    }

    if ((inv.paid || 0) + (inv.discount || 0) > (inv.total || 0) + 0.02) {
      issues.push({
        id: `over_inv_${inv.id}`,
        code: 'over_allocated_invoice',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `تجاوز تحصيل/خصم على فاتورة ${inv.customerName}`,
        description: `مجموع المسدد والخصم على الفاتورة بتاريخ ${inv.date} أكبر من إجمالي الفاتورة.`,
        targetType: 'invoice',
        targetId: inv.id,
        partyName: inv.customerName,
        currentValue: `${formatNum((inv.paid || 0) + (inv.discount || 0))} / ${formatNum(inv.total)}`,
        expectedValue: `<= ${formatNum(inv.total)}`,
        autoFixable: true,
      });
    }
  }

  // ── 2. Supplier Sessions & Cross-Sync ──────────────────────────────────────
  const sessionMap = new Map<string, SupplierSession>();
  for (const sess of state.supplierSessions) {
    sessionMap.set(sess.id, sess);

    const sessRatePct = sess.harajRatePct ?? 4;
    const sessStep = sess.roundingStep ?? 100;
    let itemMathBroken = false;
    for (const it of sess.items) {
      const itemRatePct = it.harajRatePct ?? 3;
      const expBase = round2((it.qty || 0) * (it.price || 0));
      const expHaraj3 = round2(expBase * (itemRatePct / 100));
      const expNet = round2(expBase + expHaraj3);
      if (
        !approxEq(it.base || 0, expBase) ||
        !approxEq(it.haraj3 || 0, expHaraj3) ||
        !approxEq(it.net || 0, expNet)
      ) {
        itemMathBroken = true;
        break;
      }
    }
    if (itemMathBroken) {
      issues.push({
        id: `sess_item_math_${sess.id}`,
        code: 'sess_item_math',
        category: 'invoices',
        severity: 'critical',
        title: `خلل حسابي في بنود توريد ${sess.supplierName}`,
        description: `أحد بنود التوريد بتاريخ ${sess.date} لا يطابق معادلة القيمة + نسبة الحراج.`,
        targetType: 'session',
        targetId: sess.id,
        partyName: sess.supplierName,
        currentValue: 'بيانات بنود غير متطابقة',
        expectedValue: 'إعادة حساب البنود',
        autoFixable: true,
      });
    }

    const expSubTotal =
      sess.items.length > 0
        ? round2(sess.items.reduce((s, it) => s + round2((it.qty || 0) * (it.price || 0)), 0))
        : round2(sess.subTotal || 0);
    const expHaraj4 = sess.customHaraj4
      ? round2(Math.max(0, sess.haraj4 || 0))
      : round2(expSubTotal * (sessRatePct / 100));
    const rawBeforePrior = round2(expSubTotal - expHaraj4 - (sess.tax || 0));

    if ((sess.priorDebtApplied || 0) > Math.max(0, rawBeforePrior) + 0.02) {
      issues.push({
        id: `sess_prior_${sess.id}`,
        code: 'sess_prior_overflow',
        category: 'invoices',
        severity: 'critical',
        title: `تجاوز خصم الدين السابق للمورد ${sess.supplierName}`,
        description: `المخصوم من الدين السابق (${formatNum(sess.priorDebtApplied)}) يتجاوز صافي الفاتورة مما يجعل الصافي سالباً.`,
        targetType: 'session',
        targetId: sess.id,
        partyName: sess.supplierName,
        currentValue: formatNum(sess.priorDebtApplied),
        expectedValue: formatNum(Math.max(0, rawBeforePrior)),
        autoFixable: true,
      });
    }

    const cappedPrior = round2(
      Math.min(Math.max(0, rawBeforePrior), Math.max(0, sess.priorDebtApplied || 0))
    );
    const expNetSupp = applyHarajRounding(rawBeforePrior - cappedPrior, sessStep);
    if (
      !approxEq(sess.subTotal || 0, expSubTotal) ||
      !approxEq(sess.haraj4 || 0, expHaraj4) ||
      !approxEq(sess.netSupp || 0, expNetSupp)
    ) {
      issues.push({
        id: `sess_totals_${sess.id}`,
        code: 'sess_totals_mismatch',
        category: 'invoices',
        severity: 'critical',
        title: `عدم تطابق مجاميع فاتورة المورد ${sess.supplierName}`,
        description: `الإجمالي أو الحراج 4% أو صافي المورد بتاريخ ${sess.date} لا يطابق المعادلة الصحيحة.`,
        targetType: 'session',
        targetId: sess.id,
        partyName: sess.supplierName,
        currentValue: `صافي ${formatNum(sess.netSupp)}`,
        expectedValue: `صافي ${formatNum(expNetSupp)}`,
        autoFixable: true,
      });
    }

    if ((sess.netSupp || 0) < 0) {
      issues.push({
        id: `sess_neg_${sess.id}`,
        code: 'sess_negative',
        category: 'invoices',
        severity: 'warning',
        title: `صافي سالب في فاتورة المورد ${sess.supplierName}`,
        description: `مجموع الضريبة أو العمولة أكبر من إجمالي المبيعات في توريد ${sess.date}.`,
        targetType: 'session',
        targetId: sess.id,
        partyName: sess.supplierName,
        currentValue: formatNum(sess.netSupp),
        expectedValue: '>= 0',
        autoFixable: rawBeforePrior >= 0,
      });
    }

    if ((sess.paid || 0) + (sess.discount || 0) > (sess.netSupp || 0) + 0.02) {
      issues.push({
        id: `over_sess_${sess.id}`,
        code: 'over_allocated_session',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `تجاوز صرف/خصم على توريد ${sess.supplierName}`,
        description: `مجموع المصروف والخصم المكتسب يتجاوز صافي المورد بتاريخ ${sess.date}.`,
        targetType: 'session',
        targetId: sess.id,
        partyName: sess.supplierName,
        currentValue: `${formatNum((sess.paid || 0) + (sess.discount || 0))} / ${formatNum(sess.netSupp)}`,
        expectedValue: `<= ${formatNum(sess.netSupp)}`,
        autoFixable: true,
      });
    }

    // Cross-link check: session item -> customer invoice line (detect missing, drift, AND duplicates)
    for (const it of sess.items) {
      if (!normalizePartyName(it.buyerName) || (it.qty || 0) === 0 || it.archivedBuyerInvoice) continue;
      const matches: Array<{ inv: CustomerInvoice; line: InvoiceLine }> = [];
      for (const inv of state.invoices) {
        for (const l of inv.lines) {
          if (l.sourceSessionId === sess.id && l.sourceItemId === it.id) {
            matches.push({ inv, line: l });
          }
        }
      }
      if (matches.length === 0) {
        issues.push({
          id: `sync_missing_${sess.id}_${it.id}`,
          code: 'sync_missing_invoice_line',
          category: 'invoices',
          severity: 'critical',
          title: `بند توريد غير مرحّل لفاتورة العميل ${it.buyerName}`,
          description: `بند (${it.qty} × ${formatNum(it.price)}) من توريد ${sess.supplierName} بتاريخ ${sess.date} غير موجود في فواتير العميل.`,
          targetType: 'session',
          targetId: sess.id,
          partyName: it.buyerName,
          currentValue: 'مفقود من فواتير العميل',
          expectedValue: `${formatNum(it.net)} في فاتورة ${it.buyerName}`,
          autoFixable: true,
        });
      } else {
        if (matches.length > 1) {
          issues.push({
            id: `dup_link_${sess.id}_${it.id}`,
            code: 'duplicate_session_item_link',
            category: 'invoices',
            severity: 'critical',
            title: `تكرار ترحيل نفس بند التوريد (${it.buyerName})`,
            description: `البند (${it.qty} × ${formatNum(it.price)}) من توريد ${sess.supplierName} بتاريخ ${sess.date} مكرر ${matches.length} مرات في فواتير العملاء.`,
            targetType: 'invoice',
            targetId: matches[0].inv.id,
            partyName: matches[0].inv.customerName,
            currentValue: `مكرر ${matches.length} مرات`,
            expectedValue: 'نسخة واحدة متطابقة',
            autoFixable: true,
          });
        }
        const matchedInv = matches[0].inv;
        const matchedLine = matches[0].line;
        const buyerDrift =
          normalizeArabicSearch(matchedInv.customerName) !==
          normalizeArabicSearch(it.buyerName);
        const qtyPriceDrift =
          !approxEq(matchedLine.qty, it.qty) || !approxEq(matchedLine.price, it.price);
        const dateDrift = matchedInv.date !== sess.date;
        if (buyerDrift || qtyPriceDrift || dateDrift) {
          issues.push({
            id: `sync_drift_${sess.id}_${it.id}`,
            code: 'sync_line_drift',
            category: 'invoices',
            severity: 'critical',
            title: `عدم تطابق بين توريد ${sess.supplierName} وفاتورة ${matchedInv.customerName}`,
            description: dateDrift
              ? `تاريخ فاتورة العميل (${matchedInv.date}) لا يطابق تاريخ التوريد (${sess.date}).`
              : `الكمية أو السعر أو اسم العميل مختلف بين كشف المورد وفاتورة العميل بتاريخ ${sess.date}.`,
            targetType: 'invoice',
            targetId: matchedInv.id,
            partyName: matchedInv.customerName,
            currentValue: `${matchedLine.qty} × ${formatNum(matchedLine.price)} (${matchedInv.date})`,
            expectedValue: `${it.qty} × ${formatNum(it.price)} (${sess.date})`,
            autoFixable: true,
          });
        }
      }
    }
  }

  // Orphan session & item links on customer invoice lines
  for (const inv of state.invoices) {
    for (const l of inv.lines) {
      if (l.sourceSessionId && !sessionMap.has(l.sourceSessionId)) {
        issues.push({
          id: `sync_orphan_${inv.id}_${l.id}`,
          code: 'sync_orphan_source',
          category: 'invoices',
          severity: 'warning',
          title: `مرجع توريد محذوف في فاتورة ${inv.customerName}`,
          description: `بند "${l.supplierName}" يشير إلى فاتورة مورد غير موجودة حالياً.`,
          targetType: 'invoice',
          targetId: inv.id,
          partyName: inv.customerName,
          currentValue: l.sourceSessionId,
          expectedValue: 'فك الارتباط المكسور',
          autoFixable: true,
        });
        break;
      }
      if (l.sourceSessionId) {
        const linkedSess = sessionMap.get(l.sourceSessionId)!;
        const linkedItem = l.sourceItemId
          ? linkedSess.items.find((it) => it.id === l.sourceItemId && !it.archivedBuyerInvoice)
          : undefined;
        if (!linkedItem) {
          issues.push({
            id: `sync_orphan_item_${inv.id}_${l.id}`,
            code: 'sync_orphan_item',
            category: 'invoices',
            severity: 'critical',
            title: `بند غير موجود في توريد المورد بفاتورة ${inv.customerName}`,
            description: `بند "${l.supplierName}" (${l.qty} × ${formatNum(l.price)}) بتاريخ ${inv.date} يشير إلى بند غير موجود أو مؤرشف في توريد ${linkedSess.supplierName}.`,
            targetType: 'invoice',
            targetId: inv.id,
            partyName: inv.customerName,
            currentValue: `${l.qty} × ${formatNum(l.price)}`,
            expectedValue: 'مراجعة الفاتورة والتوريد المرتبط',
            autoFixable: false,
          });
          break;
        }
      }
    }
  }

  // Duplicate daily customer invoices check (same customer + same date)
  const dailyInvoiceGroups = new Map<string, CustomerInvoice[]>();
  for (const inv of state.invoices) {
    const k = `${inv.date}::${normalizeArabicSearch(inv.customerName)}`;
    const arr = dailyInvoiceGroups.get(k) || [];
    arr.push(inv);
    dailyInvoiceGroups.set(k, arr);
  }
  for (const [, group] of dailyInvoiceGroups.entries()) {
    if (group.length > 1) {
      issues.push({
        id: `dup_daily_inv_${group[0].id}`,
        code: 'inv_duplicate_daily',
        category: 'invoices',
        severity: 'critical',
        title: `تكرار فاتورتين في نفس اليوم للعميل ${group[0].customerName}`,
        description: `توجد ${group.length} فواتير منفصلة للعميل ${group[0].customerName} بتاريخ ${group[0].date}.`,
        targetType: 'invoice',
        targetId: group[0].id,
        partyName: group[0].customerName,
        currentValue: `${group.length} فواتير`,
        expectedValue: 'دمج في فاتورة يومية واحدة',
        autoFixable: true,
      });
    }
  }

  // Cross-parity between supplier sessions on a date and customer invoice lines attributed to that supplier on the same date
  const extractBaseSupplierKey = (rawName: string): string => {
    let clean = normalizePartyName(rawName);
    if (!clean) return '';
    const qIdx = clean.indexOf(' (ق/');
    if (qIdx !== -1) clean = clean.slice(0, qIdx).trim();
    if (
      clean === 'بيع مباشر' ||
      clean === 'تعديل رصيد' ||
      clean.startsWith('قسمة من ') ||
      clean.startsWith('قسمة محولة إلى ')
    ) {
      return '';
    }
    return normalizeArabicSearch(clean);
  };

  const sessByDateSupplier = new Map<
    string,
    {
      date: string;
      supplierName: string;
      firstSessionId: string;
      totalActiveBase: number;
      byBuyerBase: Map<string, number>;
    }
  >();
  for (const sess of state.supplierSessions) {
    const sKey = normalizeArabicSearch(sess.supplierName);
    if (!sKey) continue;
    const dsKey = `${sess.date}::${sKey}`;
    let bucket = sessByDateSupplier.get(dsKey);
    if (!bucket) {
      bucket = {
        date: sess.date,
        supplierName: sess.supplierName,
        firstSessionId: sess.id,
        totalActiveBase: 0,
        byBuyerBase: new Map(),
      };
      sessByDateSupplier.set(dsKey, bucket);
    }
    for (const it of sess.items) {
      if (!normalizePartyName(it.buyerName) || (it.qty || 0) === 0 || it.archivedBuyerInvoice) continue;
      const bKey = normalizeArabicSearch(it.buyerName);
      const itemBase = round2(it.base ?? (it.qty || 0) * (it.price || 0));
      bucket.totalActiveBase = round2(bucket.totalActiveBase + itemBase);
      bucket.byBuyerBase.set(bKey, round2((bucket.byBuyerBase.get(bKey) || 0) + itemBase));
    }
  }

  const invLinesByDateSupplier = new Map<
    string,
    {
      totalBase: number;
      byBuyer: Map<
        string,
        { inv: CustomerInvoice; totalBase: number; lines: InvoiceLine[] }
      >;
    }
  >();
  for (const inv of state.invoices) {
    const bKey = normalizeArabicSearch(inv.customerName);
    for (const l of inv.lines) {
      if ((l.qty || 0) <= 0) continue;
      const sKey = l.sourceSessionId && sessionMap.has(l.sourceSessionId)
        ? normalizeArabicSearch(sessionMap.get(l.sourceSessionId)!.supplierName)
        : extractBaseSupplierKey(l.supplierName);
      if (!sKey) continue;
      const dsKey = `${inv.date}::${sKey}`;
      if (!sessByDateSupplier.has(dsKey)) continue;
      let invBucket = invLinesByDateSupplier.get(dsKey);
      if (!invBucket) {
        invBucket = { totalBase: 0, byBuyer: new Map() };
        invLinesByDateSupplier.set(dsKey, invBucket);
      }
      const lineBase = round2(l.base ?? (l.qty || 0) * (l.price || 0));
      invBucket.totalBase = round2(invBucket.totalBase + lineBase);
      const existingBuyer = invBucket.byBuyer.get(bKey);
      if (existingBuyer) {
        existingBuyer.totalBase = round2(existingBuyer.totalBase + lineBase);
        existingBuyer.lines.push(l);
      } else {
        invBucket.byBuyer.set(bKey, { inv, totalBase: lineBase, lines: [l] });
      }
    }
  }

  for (const [dsKey, sessBucket] of sessByDateSupplier.entries()) {
    const invBucket = invLinesByDateSupplier.get(dsKey);
    const totalCustBase = invBucket ? invBucket.totalBase : 0;
    let flaggedBuyerMismatch = false;

    if (invBucket) {
      for (const [bKey, custData] of invBucket.byBuyer.entries()) {
        const expectedBuyerBase = sessBucket.byBuyerBase.get(bKey) || 0;
        if (!approxEq(custData.totalBase, expectedBuyerBase)) {
          flaggedBuyerMismatch = true;
          // Check if the discrepancy is cleanly caused by unlinked or broken-item exact-duplicate line(s)
          const isValidLinkedLine = (l: InvoiceLine): boolean => {
            if (!l.sourceSessionId || !l.sourceItemId) return false;
            const s = sessionMap.get(l.sourceSessionId);
            return Boolean(s && s.items.some((it) => it.id === l.sourceItemId && !it.archivedBuyerInvoice));
          };
          const linkedSignatures = new Set(
            custData.lines.filter(isValidLinkedLine).map((l) => `${l.qty}::${l.price}`)
          );
          const extraExactDupes = custData.lines.filter(
            (l) => !isValidLinkedLine(l) && linkedSignatures.has(`${l.qty}::${l.price}`)
          );
          const dupSum = round2(
            extraExactDupes.reduce((s, l) => s + round2(l.base ?? (l.qty || 0) * (l.price || 0)), 0)
          );
          const canSafeDedupe =
            extraExactDupes.length > 0 &&
            approxEq(round2(custData.totalBase - dupSum), expectedBuyerBase);

          issues.push({
            id: `inv_supp_dup_${custData.inv.id}_${sessBucket.firstSessionId}`,
            code: 'inv_duplicate_supplier_line',
            category: 'invoices',
            severity: 'critical',
            title: `تضارب في بنود المورد (${sessBucket.supplierName}) بفاتورة ${custData.inv.customerName}`,
            description: `المحمّل على ${custData.inv.customerName} بتاريخ ${sessBucket.date} للمورد ${sessBucket.supplierName} هو ${formatNum(custData.totalBase)}، بينما المثبت في كشف المورد هو ${formatNum(expectedBuyerBase)} فقط.`,
            targetType: 'invoice',
            targetId: custData.inv.id,
            partyName: custData.inv.customerName,
            currentValue: formatNum(custData.totalBase),
            expectedValue: formatNum(expectedBuyerBase),
            autoFixable: canSafeDedupe,
          });
        }
      }
    }

    if (!flaggedBuyerMismatch && !approxEq(totalCustBase, sessBucket.totalActiveBase)) {
      issues.push({
        id: `daily_supp_mismatch_${sessBucket.firstSessionId}`,
        code: 'daily_supplier_customer_mismatch',
        category: 'invoices',
        severity: 'critical',
        title: `تباين إجمالي التوزيع مع فواتير العملاء للمورد ${sessBucket.supplierName}`,
        description: `إجمالي الموزع في توريدات ${sessBucket.supplierName} بتاريخ ${sessBucket.date} (${formatNum(sessBucket.totalActiveBase)}) لا يطابق مجموع فواتير العملاء (${formatNum(totalCustBase)}).`,
        targetType: 'session',
        targetId: sessBucket.firstSessionId,
        partyName: sessBucket.supplierName,
        currentValue: `فواتير العملاء ${formatNum(totalCustBase)}`,
        expectedValue: `توريد المورد ${formatNum(sessBucket.totalActiveBase)}`,
        autoFixable: false,
      });
    }
  }

  // ── 3. Vouchers, Earned/Allowed Discounts & FX ─────────────────────────────
  const partyBySearch = new Map<string, Party>();
  for (const p of state.parties) {
    const k = normalizeArabicSearch(p.name);
    if (!partyBySearch.has(k)) partyBySearch.set(k, p);
  }

  for (const v of state.vouchers) {
    if ((v.amount || 0) < 0 || (v.discountAmount || 0) < 0 || (v.excessDiscount || 0) < 0) {
      issues.push({
        id: `vch_neg_${v.id}`,
        code: 'vch_negative_values',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `قيم سالبة في سند ${v.kind} (${v.partyName})`,
        description: `السند بتاريخ ${v.date} يحتوي على مبلغ أو خصم سالب.`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: `${formatNum(v.amount)} / خصم ${formatNum(v.discountAmount)}`,
        expectedValue: 'قيم موجبة >= 0',
        autoFixable: true,
      });
    }

    const allocs = v.allocations || [];
    const allocDiscSum = round2(allocs.reduce((s, a) => s + (a.discount || 0), 0));
    if (!approxEq(allocDiscSum, v.discountAmount || 0)) {
      issues.push({
        id: `vch_disc_sum_${v.id}`,
        code: 'vch_discount_sum_mismatch',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `عدم تطابق خصم السند مع توزيع الفواتير (${v.partyName})`,
        description: `سند ${v.kind} بتاريخ ${v.date}: خصم السند (${formatNum(v.discountAmount)}) لا يطابق مجموع خصومات التوزيع (${formatNum(allocDiscSum)}).`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: formatNum(v.discountAmount),
        expectedValue: formatNum(allocDiscSum),
        autoFixable: true,
      });
    }

    const hasExcessDisc = (v.excessDiscount || 0) > 0;
    const isExcessDiscMode = v.excessMode === 'discount';
    if ((hasExcessDisc && !isExcessDiscMode) || (!hasExcessDisc && isExcessDiscMode)) {
      issues.push({
        id: `vch_excess_flag_${v.id}`,
        code: 'vch_excess_invalid',
        category: 'discounts_vouchers',
        severity: 'warning',
        title: `تعارض في وضع خصم الزيادة لسند ${v.partyName}`,
        description: `حقل وضع الزيادة (excessMode) ومبلغ خصم الزيادة في السند بتاريخ ${v.date} غير متسقين.`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: `${v.excessMode || 'credit'} / ${formatNum(v.excessDiscount || 0)}`,
        expectedValue: 'توحيد وضع الزيادة ومبلغها',
        autoFixable: true,
      });
    }

    const allocCashSum = round2(allocs.reduce((s, a) => s + (a.amount || 0), 0));
    const appliedExcess = isExcessDiscMode ? round2(v.excessDiscount || 0) : 0;
    const totalAccounted = round2(allocCashSum + appliedExcess);
    if (!approxEq(totalAccounted, v.amount || 0)) {
      issues.push({
        id: `vch_alloc_sum_${v.id}`,
        code: 'vch_allocation_sum_mismatch',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `توزيع مبلغ سند ${v.partyName} لا يساوي إجمالي السند`,
        description: `السند بتاريخ ${v.date}: مجموع المبالغ الموزعة + خصم الزيادة (${formatNum(totalAccounted)}) يختلف عن مبلغ السند (${formatNum(v.amount)}).`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: formatNum(totalAccounted),
        expectedValue: formatNum(v.amount),
        autoFixable: true,
      });
    }

    // Dangling allocation check
    const vSearch = normalizeArabicSearch(v.partyName);
    const vParty = partyBySearch.get(vSearch);
    let hasDangling = false;
    for (const a of allocs) {
      if (a.targetType === 'invoice') {
        const targetInv = a.targetId ? invoiceMap.get(a.targetId) : undefined;
        if (
          !targetInv ||
          normalizeArabicSearch(targetInv.customerName) !== vSearch ||
          v.kind !== 'قبض'
        ) {
          hasDangling = true;
          break;
        }
      } else if (a.targetType === 'session') {
        const targetSess = a.targetId ? sessionMap.get(a.targetId) : undefined;
        if (
          !targetSess ||
          normalizeArabicSearch(targetSess.supplierName) !== vSearch ||
          v.kind !== 'صرف'
        ) {
          hasDangling = true;
          break;
        }
      } else if (a.targetType === 'opening') {
        if (
          !vParty ||
          (v.kind === 'قبض' && (vParty.openingBalance || 0) <= 0) ||
          (v.kind === 'صرف' && (vParty.openingBalance || 0) >= 0)
        ) {
          hasDangling = true;
          break;
        }
      }
    }
    if (hasDangling) {
      issues.push({
        id: `vch_dangling_${v.id}`,
        code: 'vch_dangling_allocation',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `توزيع سند مرتبط بمرجع غير صالح (${v.partyName})`,
        description: `السند بتاريخ ${v.date} يرتبط بفاتورة أو رصيد افتتاحي محذوف أو لا يطابق نوع السند.`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: 'توزيع مكسور',
        expectedValue: 'تحويله إلى رصيد غير مخصص',
        autoFixable: true,
      });
    }

    // FX integrity check
    if (v.currency && v.currency !== LOCAL_CURRENCY) {
      const rate = v.exchangeRate || 0;
      const fAmt = v.foreignAmount || 0;
      const expectedLocal = round2(fAmt * rate);
      if (rate <= 0 || fAmt <= 0 || Math.abs((v.amount || 0) - expectedLocal) > 1) {
        issues.push({
          id: `vch_fx_${v.id}`,
          code: 'vch_fx_mismatch',
          category: 'discounts_vouchers',
          severity: 'critical',
          title: `فرق تحويل عملة في سند ${v.partyName}`,
          description: `سند بعملة ${v.currency} بتاريخ ${v.date}: المقابل المحلي (${formatNum(v.amount)}) لا يطابق (${formatNum(fAmt)} × ${formatNum(rate)}).`,
          targetType: 'voucher',
          targetId: v.id,
          partyName: v.partyName,
          currentValue: formatNum(v.amount),
          expectedValue: rate > 0 && fAmt > 0 ? formatNum(expectedLocal) : 'سعر صرف صحيح',
          autoFixable: rate > 0 && fAmt > 0,
        });
      }
    }

    // Missing cash account ref check
    const cashId = v.cashAccountId || MAIN_CASH_ACCOUNT_ID;
    if (!cashAccounts.some((c) => c.id === cashId)) {
      issues.push({
        id: `vch_cash_ref_${v.id}`,
        code: 'cash_missing_ref',
        category: 'tax_cash_profit',
        severity: 'warning',
        title: `صندوق غير موجود في سند ${v.partyName}`,
        description: `السند بتاريخ ${v.date} مرتبط بمعرف صندوق محذوف أو غير معرف.`,
        targetType: 'voucher',
        targetId: v.id,
        partyName: v.partyName,
        currentValue: cashId,
        expectedValue: 'الصندوق الرئيسي',
        autoFixable: true,
      });
    }
  }

  // Check Journal allocations integrity
  for (const j of state.journalEntries || []) {
    const allocs = j.allocations || [];
    if (allocs.length === 0) continue;
    const fromKey = normalizeArabicSearch(j.fromPartyName);
    const toKey = normalizeArabicSearch(j.toPartyName);
    let toSideSum = 0;
    let fromSideSum = 0;
    let hasBadAlloc = false;
    for (const a of allocs) {
      if (a.targetType === 'invoice') {
        const inv = a.targetId ? invoiceMap.get(a.targetId) : undefined;
        if (!inv || normalizeArabicSearch(inv.customerName) !== toKey) {
          hasBadAlloc = true;
          break;
        }
        toSideSum = round2(toSideSum + (a.amount || 0));
      } else if (a.targetType === 'session') {
        const sess = a.targetId ? sessionMap.get(a.targetId) : undefined;
        if (!sess || normalizeArabicSearch(sess.supplierName) !== fromKey) {
          hasBadAlloc = true;
          break;
        }
        fromSideSum = round2(fromSideSum + (a.amount || 0));
      } else if (a.targetType === 'opening') {
        if (a.partySide === 'from') {
          const p = partyBySearch.get(fromKey);
          if (!p || (p.openingBalance || 0) >= 0) {
            hasBadAlloc = true;
            break;
          }
          fromSideSum = round2(fromSideSum + (a.amount || 0));
        } else {
          const p = partyBySearch.get(toKey);
          if (!p || (p.openingBalance || 0) <= 0) {
            hasBadAlloc = true;
            break;
          }
          toSideSum = round2(toSideSum + (a.amount || 0));
        }
      }
    }
    if (hasBadAlloc || toSideSum > (j.amount || 0) + 0.02 || fromSideSum > (j.amount || 0) + 0.02) {
      issues.push({
        id: `jrn_alloc_${j.id}`,
        code: 'jrn_allocation_mismatch',
        category: 'discounts_vouchers',
        severity: 'warning',
        title: `توزيع فواتير سند قيد غير متطابق (${j.toPartyName})`,
        description: `القيد بتاريخ ${j.date} يحتوي على توزيع لفاتورة محذوفة أو بمبلغ يتجاوز قيمة القيد.`,
        targetType: 'global',
        targetId: j.id,
        partyName: j.toPartyName,
        currentValue: formatNum(Math.max(toSideSum, fromSideSum)),
        expectedValue: `<= ${formatNum(j.amount)}`,
        autoFixable: true,
      });
    }
  }

  // ── 4. Recalculation Counter Drift ─────────────────────────────────────────
  let counterDriftCount = 0;
  for (let i = 0; i < state.invoices.length; i++) {
    const a = state.invoices[i];
    const b = recalc.invoices[i];
    if (!b || !approxEq(a.paid, b.paid) || !approxEq(a.discount, b.discount)) {
      counterDriftCount++;
    }
  }
  for (let i = 0; i < state.supplierSessions.length; i++) {
    const a = state.supplierSessions[i];
    const b = recalc.supplierSessions[i];
    if (!b || !approxEq(a.paid, b.paid) || !approxEq(a.discount, b.discount)) {
      counterDriftCount++;
    }
  }
  for (let i = 0; i < state.parties.length; i++) {
    const a = state.parties[i];
    const b = recalc.parties[i];
    if (!b || !approxEq(a.openingPaid, b.openingPaid) || !approxEq(a.openingDiscount, b.openingDiscount)) {
      counterDriftCount++;
    }
  }
  if (counterDriftCount > 0) {
    issues.push({
      id: 'global_counter_drift',
      code: 'counter_drift',
      category: 'discounts_vouchers',
      severity: 'critical',
      title: `انحراف في عدادات السداد والخصم (${counterDriftCount} سجل)`,
      description: 'يوجد اختلاف بين المسدد/المخصوم المسجل على الفواتير أو التوريدات ومجموع توزيعات السندات الفعلية.',
      targetType: 'global',
      currentValue: `${counterDriftCount} سجل غير متزامن`,
      expectedValue: 'مزامنة كاملة مع السندات',
      autoFixable: true,
    });
  }

  // ── 5. Parties, Arabic Duplicates & Ledger Parity ──────────────────────────
  const partyGroups = new Map<string, Party[]>();
  for (const p of state.parties) {
    const key = normalizeArabicSearch(p.name);
    if (!key) continue;
    const arr = partyGroups.get(key) || [];
    arr.push(p);
    partyGroups.set(key, arr);

    if (
      p.openingBalance !== 0 &&
      (p.openingPaid || 0) + (p.openingDiscount || 0) > Math.abs(p.openingBalance) + 0.02
    ) {
      issues.push({
        id: `over_open_${p.id}`,
        code: 'over_allocated_opening',
        category: 'discounts_vouchers',
        severity: 'critical',
        title: `تجاوز سداد الرصيد الافتتاحي لحساب ${p.name}`,
        description: 'مجموع السداد والخصم الموزع على الرصيد الافتتاحي أكبر من قيمة الرصيد الافتتاحي.',
        targetType: 'party',
        targetId: p.id,
        partyName: p.name,
        currentValue: `${formatNum((p.openingPaid || 0) + (p.openingDiscount || 0))} / ${formatNum(Math.abs(p.openingBalance))}`,
        expectedValue: `<= ${formatNum(Math.abs(p.openingBalance))}`,
        autoFixable: true,
      });
    }
  }

  for (const [, group] of partyGroups.entries()) {
    if (group.length > 1) {
      issues.push({
        id: `dup_party_${group[0].id}`,
        code: 'party_duplicate_arabic',
        category: 'ledgers_parties',
        severity: 'critical',
        title: `تكرار بطاقة الحساب: ${group.map((g) => g.name).join(' / ')}`,
        description: 'توجد بطاقات متشابهة إملائياً لنفس الاسم (مثل أ/ا أو ة/ه)، مما قد يشتت الأرصدة.',
        targetType: 'party',
        targetId: group[0].id,
        partyName: group[0].name,
        currentValue: `${group.length} بطاقات`,
        expectedValue: 'دمج في بطاقة واحدة',
        autoFixable: true,
      });
    }
  }

  // Check missing party cards
  const missingCards = new Map<string, { name: string; preferredType: PartyType }>();
  const registerCheck = (rawName: string, preferredType: PartyType) => {
    const clean = normalizePartyName(rawName);
    if (!clean) return;
    const key = normalizeArabicSearch(clean);
    if (!partyGroups.has(key) && !missingCards.has(key)) {
      missingCards.set(key, { name: clean, preferredType });
    }
  };
  for (const inv of state.invoices) registerCheck(inv.customerName, 'عميل');
  for (const sess of state.supplierSessions) registerCheck(sess.supplierName, 'مورد');
  for (const v of state.vouchers) registerCheck(v.partyName, v.kind === 'قبض' ? 'عميل' : 'مورد');
  for (const j of state.journalEntries || []) {
    registerCheck(j.fromPartyName, 'عميل');
    registerCheck(j.toPartyName, 'مورد');
  }

  for (const [key, info] of missingCards.entries()) {
    issues.push({
      id: `missing_party_${key}`,
      code: 'party_missing_card',
      category: 'ledgers_parties',
      severity: 'warning',
      title: `حساب بدون بطاقة مسجلة: ${info.name}`,
      description: 'يوجد تعامل مالي لهذا الاسم بدون بطاقة طرف مسجلة في قائمة الحسابات.',
      targetType: 'party',
      partyName: info.name,
      currentValue: 'غير مسجل بالبطاقات',
      expectedValue: `إنشاء بطاقة (${info.preferredType})`,
      autoFixable: true,
    });
  }

  // Ledger vs Net Balance Parity check for every unique party
  for (const [, group] of partyGroups.entries()) {
    const rep = group[0];
    const netBal = getPartyNetBalance(state, rep.name);
    const stmtBal = buildDetailedStatement(state, {
      nameQuery: rep.name,
      exactParty: true,
      fromISO: '',
      toISO: '',
    }).finalBalance;
    if (!approxEq(netBal, stmtBal)) {
      issues.push({
        id: `parity_${rep.id}`,
        code: 'ledger_parity_mismatch',
        category: 'ledgers_parties',
        severity: 'critical',
        title: `تباين رصيد الكشف للحساب ${rep.name}`,
        description: 'الرصيد الإجمالي المحسوب لا يطابق الرصيد الختامي في كشف الحساب التفصيلي.',
        targetType: 'party',
        targetId: rep.id,
        partyName: rep.name,
        currentValue: formatNum(netBal),
        expectedValue: formatNum(stmtBal),
        autoFixable: false,
      });
    }
  }

  // ── 6. Tax, Cashbox & Profit Equation ──────────────────────────────────────
  const hasTaxParty = state.parties.some((p) => p.id === TAX_ACCOUNT_ID || isTaxPartyName(p.name));
  if (!hasTaxParty) {
    issues.push({
      id: 'missing_tax_card',
      code: 'tax_missing_card',
      category: 'tax_cash_profit',
      severity: 'warning',
      title: 'بطاقة حساب الضريبة غير موجودة',
      description: 'يجب وجود بطاقة حساب الضريبة لضبط الاستقطاعات والسداد الضريبي.',
      targetType: 'global',
      partyName: TAX_ACCOUNT_NAME,
      currentValue: 'مفقودة',
      expectedValue: TAX_ACCOUNT_NAME,
      autoFixable: true,
    });
  }

  if (profit.taxPaid > profit.taxCollected + 0.02) {
    issues.push({
      id: 'tax_overpaid',
      code: 'tax_overpaid',
      category: 'tax_cash_profit',
      severity: 'warning',
      title: 'مدفوعات الضريبة أكبر من الضريبة المستقطعة',
      description: 'مجموع سندات الصرف المسددة لحساب الضريبة يتجاوز الضريبة المستقطعة من الموردين.',
      targetType: 'global',
      partyName: TAX_ACCOUNT_NAME,
      currentValue: `مدفوع ${formatNum(profit.taxPaid)}`,
      expectedValue: `مستقطع ${formatNum(profit.taxCollected)}`,
      autoFixable: false,
    });
  }

  const mainCash = (state.cashAccounts || []).find((c) => c.id === MAIN_CASH_ACCOUNT_ID);
  if (!mainCash || !approxEq(mainCash.openingBalance || 0, state.cashOpening || 0)) {
    issues.push({
      id: 'cash_main_sync',
      code: 'cash_main_sync',
      category: 'tax_cash_profit',
      severity: 'warning',
      title: 'عدم تزامن الرصيد الافتتاحي للصندوق الرئيسي',
      description: 'الرصيد الافتتاحي للصندوق الرئيسي في قائمة الصناديق يختلف عن إعداد الرصيد الافتتاحي.',
      targetType: 'cash',
      currentValue: formatNum(mainCash?.openingBalance || 0),
      expectedValue: formatNum(state.cashOpening || 0),
      autoFixable: true,
    });
  }

  const recomputedNetProfit = round2(
    profit.grossCommissions +
      profit.netRoundingDiff +
      profit.totalEarnedDiscounts -
      profit.totalAllowedDiscounts -
      profit.otherExpenses
  );
  if (!approxEq(recomputedNetProfit, profit.netProfit)) {
    issues.push({
      id: 'profit_eq_mismatch',
      code: 'profit_equation_mismatch',
      category: 'tax_cash_profit',
      severity: 'critical',
      title: 'خلل في معادلة صافي الربح',
      description: 'معادلة (العمولات + فوارق الجبر + الخصم المكتسب - الخصم المسموح به - المصروفات) غير متطابقة.',
      targetType: 'global',
      currentValue: formatNum(profit.netProfit),
      expectedValue: formatNum(recomputedNetProfit),
      autoFixable: false,
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;
  const autoFixableCount = issues.filter((i) => i.autoFixable).length;
  const totalScanned =
    state.invoices.length +
    state.supplierSessions.length +
    state.vouchers.length +
    (state.journalEntries?.length || 0) +
    state.parties.length +
    cashAccounts.length;

  return {
    scannedInvoices: state.invoices.length,
    scannedSessions: state.supplierSessions.length,
    scannedVouchers: state.vouchers.length,
    scannedParties: state.parties.length,
    scannedCashAccounts: cashAccounts.length,
    totalScanned,
    criticalCount,
    warningCount,
    infoCount,
    autoFixableCount,
    isZeroError: criticalCount === 0 && warningCount === 0,
    profitBreakdown: profit,
    issues,
  };
}

/**
 * Repairs all (or a targeted subset of) auto-fixable accounting discrepancies deterministically.
 */
export function repairAuditState(state: AppState, onlyIssueId?: string): AppState {
  const auditBefore = runComprehensiveAudit(state);
  const targetIssue = onlyIssueId
    ? auditBefore.issues.find((i) => i.id === onlyIssueId)
    : undefined;
  const shouldFix = (code: string, targetId?: string): boolean => {
    if (!onlyIssueId) return true;
    if (!targetIssue) return false;
    if (targetIssue.code !== code) return false;
    if (targetId && targetIssue.targetId && targetIssue.targetId !== targetId) return false;
    return true;
  };

  let nextParties: Party[] = state.parties.map((p) => ({ ...p }));
  let nextInvoices: CustomerInvoice[] = state.invoices.map((inv) => ({
    ...inv,
    lines: inv.lines.map((l) => ({ ...l })),
  }));
  let nextSessions: SupplierSession[] = state.supplierSessions.map((s) => ({
    ...s,
    items: s.items.map((it) => ({ ...it })),
  }));
  let nextVouchers: Voucher[] = state.vouchers.map((v) => ({
    ...v,
    allocations: (v.allocations || []).map((a) => ({ ...a })),
  }));
  let nextJournals = (state.journalEntries || []).map((j) => ({ ...j }));
  let nextCashAccounts = getCashAccounts(state).map((c) => ({ ...c }));

  // 1. Ensure Tax card & main cash sync
  if (shouldFix('tax_missing_card')) {
    nextParties = ensureTaxPartyExists(nextParties);
  }
  if (shouldFix('cash_main_sync')) {
    const mainIdx = nextCashAccounts.findIndex((c) => c.id === MAIN_CASH_ACCOUNT_ID);
    if (mainIdx !== -1) {
      nextCashAccounts[mainIdx] = {
        ...nextCashAccounts[mainIdx],
        openingBalance: round2(state.cashOpening || 0),
      };
    }
  }

  // 2. Merge duplicate Arabic parties
  if (shouldFix('party_duplicate_arabic')) {
    const grouped = new Map<string, Party[]>();
    for (const p of nextParties) {
      const k = normalizeArabicSearch(p.name);
      if (!k) continue;
      const arr = grouped.get(k) || [];
      arr.push(p);
      grouped.set(k, arr);
    }
    const canonicalNameBySearch = new Map<string, string>();
    const dedupedParties: Party[] = [];
    for (const [key, group] of grouped.entries()) {
      if (group.length === 1 || (onlyIssueId && targetIssue?.targetId !== group[0].id)) {
        dedupedParties.push(...group);
        canonicalNameBySearch.set(key, group[0].name);
        continue;
      }
      const primary =
        group.find((g) => g.id === TAX_ACCOUNT_ID) ||
        group.find((g) => g.phone.trim().length > 0) ||
        group[0];
      const mergedOpening = round2(group.reduce((s, g) => s + (g.openingBalance || 0), 0));
      const bestPhone = group.find((g) => g.phone.trim())?.phone || primary.phone;
      dedupedParties.push({
        ...primary,
        openingBalance: mergedOpening,
        phone: bestPhone,
      });
      canonicalNameBySearch.set(key, primary.name);
    }
    nextParties = dedupedParties;
    nextInvoices = nextInvoices.map((inv) => ({
      ...inv,
      customerName:
        canonicalNameBySearch.get(normalizeArabicSearch(inv.customerName)) || inv.customerName,
    }));
    nextSessions = nextSessions.map((sess) => ({
      ...sess,
      supplierName:
        canonicalNameBySearch.get(normalizeArabicSearch(sess.supplierName)) || sess.supplierName,
      items: sess.items.map((it) => ({
        ...it,
        buyerName:
          canonicalNameBySearch.get(normalizeArabicSearch(it.buyerName)) || it.buyerName,
      })),
    }));
    nextVouchers = nextVouchers.map((v) => ({
      ...v,
      partyName: canonicalNameBySearch.get(normalizeArabicSearch(v.partyName)) || v.partyName,
    }));
    nextJournals = nextJournals.map((j) => ({
      ...j,
      fromPartyName:
        canonicalNameBySearch.get(normalizeArabicSearch(j.fromPartyName)) || j.fromPartyName,
      toPartyName:
        canonicalNameBySearch.get(normalizeArabicSearch(j.toPartyName)) || j.toPartyName,
    }));
  }

  // 3. Create missing party cards
  if (shouldFix('party_missing_card')) {
    for (const inv of nextInvoices) {
      if (
        !onlyIssueId ||
        normalizeArabicSearch(inv.customerName) === normalizeArabicSearch(targetIssue?.partyName || '')
      ) {
        nextParties = ensurePartyExists(nextParties, inv.customerName, 'عميل').parties;
      }
    }
    for (const sess of nextSessions) {
      if (
        !onlyIssueId ||
        normalizeArabicSearch(sess.supplierName) === normalizeArabicSearch(targetIssue?.partyName || '')
      ) {
        nextParties = ensurePartyExists(nextParties, sess.supplierName, 'مورد').parties;
      }
    }
    for (const v of nextVouchers) {
      if (
        !onlyIssueId ||
        normalizeArabicSearch(v.partyName) === normalizeArabicSearch(targetIssue?.partyName || '')
      ) {
        nextParties = ensurePartyExists(
          nextParties,
          v.partyName,
          v.kind === 'قبض' ? 'عميل' : 'مورد'
        ).parties;
      }
    }
    for (const j of nextJournals) {
      if (
        !onlyIssueId ||
        normalizeArabicSearch(j.fromPartyName) === normalizeArabicSearch(targetIssue?.partyName || '')
      ) {
        nextParties = ensurePartyExists(nextParties, j.fromPartyName, 'عميل').parties;
      }
      if (
        !onlyIssueId ||
        normalizeArabicSearch(j.toPartyName) === normalizeArabicSearch(targetIssue?.partyName || '')
      ) {
        nextParties = ensurePartyExists(nextParties, j.toPartyName, 'مورد').parties;
      }
    }
  }

  // 4. Repair supplier sessions math, priorDebt cap, and sync with customer invoice lines
  const sessionIdSet = new Set(nextSessions.map((s) => s.id));
  nextSessions = nextSessions.map((sess) => {
    const fixItems = shouldFix('sess_item_math', sess.id);
    const fixTotals =
      shouldFix('sess_totals_mismatch', sess.id) ||
      shouldFix('sess_prior_overflow', sess.id) ||
      shouldFix('sess_negative', sess.id) ||
      fixItems;
    if (!fixTotals) return sess;

    const sessRatePct = sess.harajRatePct ?? 4;
    const sessStep = sess.roundingStep ?? 100;
    const fixedItems: SupplierSessionItem[] = sess.items.map((it) => {
      const ratePct = it.harajRatePct ?? 3;
      const base = round2((it.qty || 0) * (it.price || 0));
      const haraj3 = round2(base * (ratePct / 100));
      const net = round2(base + haraj3);
      return {
        ...it,
        buyerName: normalizePartyName(it.buyerName),
        base,
        haraj3,
        net,
      };
    });
    const subTotal =
      fixedItems.length > 0
        ? round2(fixedItems.reduce((s, it) => s + it.base, 0))
        : round2(sess.subTotal || 0);
    const haraj4 = sess.customHaraj4
      ? round2(Math.max(0, sess.haraj4 || 0))
      : round2(subTotal * (sessRatePct / 100));
    const rawBeforePrior = round2(subTotal - haraj4 - (sess.tax || 0));
    const cappedPrior = round2(
      Math.min(Math.max(0, rawBeforePrior), Math.max(0, sess.priorDebtApplied || 0))
    );
    const netSupp = applyHarajRounding(rawBeforePrior - cappedPrior, sessStep);
    return {
      ...sess,
      items: fixedItems,
      subTotal,
      haraj4,
      priorDebtApplied: cappedPrior,
      netSupp,
    };
  });

  // 5. Merge duplicate daily invoices, remove duplicate session-item links & excess unlinked dupes, and fix orphan/drifted links
  if (shouldFix('inv_duplicate_daily')) {
    const mergedDaily: CustomerInvoice[] = [];
    const byDayCust = new Map<string, number>();
    const idRedirect = new Map<string, string>();
    for (const inv of nextInvoices) {
      const dk = `${inv.date}::${normalizeArabicSearch(inv.customerName)}`;
      const existIdx = byDayCust.get(dk);
      if (existIdx === undefined) {
        byDayCust.set(dk, mergedDaily.length);
        mergedDaily.push(inv);
      } else {
        const primary = mergedDaily[existIdx];
        const step = primary.roundingStep ?? inv.roundingStep ?? 100;
        const lines = [...primary.lines, ...inv.lines];
        mergedDaily[existIdx] = {
          ...primary,
          note: [primary.note, inv.note].filter(Boolean).join(' · ') || undefined,
          lines,
          total: applyHarajRounding(lines.reduce((s, l) => s + l.net, 0), step),
        };
        idRedirect.set(inv.id, primary.id);
      }
    }
    nextInvoices = mergedDaily;
    if (idRedirect.size > 0) {
      nextVouchers = nextVouchers.map((v) => ({
        ...v,
        allocations: (v.allocations || []).map((a) =>
          a.targetType === 'invoice' && a.targetId && idRedirect.has(a.targetId)
            ? { ...a, targetId: idRedirect.get(a.targetId) }
            : a
        ),
      }));
    }
  }

  if (shouldFix('duplicate_session_item_link')) {
    const seenPairs = new Set<string>();
    const sessionItemBuyer = new Map<string, string>();
    for (const sess of nextSessions) {
      for (const it of sess.items) {
        sessionItemBuyer.set(`${sess.id}::${it.id}`, normalizeArabicSearch(it.buyerName));
      }
    }
    // First pass: keep exact buyer match if present
    const preferredKeepLineId = new Map<string, string>();
    for (const inv of nextInvoices) {
      const invBuyer = normalizeArabicSearch(inv.customerName);
      for (const l of inv.lines) {
        if (!l.sourceSessionId || !l.sourceItemId) continue;
        const pairKey = `${l.sourceSessionId}::${l.sourceItemId}`;
        if (!preferredKeepLineId.has(pairKey) && sessionItemBuyer.get(pairKey) === invBuyer) {
          preferredKeepLineId.set(pairKey, l.id);
        }
      }
    }
    nextInvoices = nextInvoices.map((inv) => {
      const filtered = inv.lines.filter((l) => {
        if (!l.sourceSessionId || !l.sourceItemId) return true;
        const pairKey = `${l.sourceSessionId}::${l.sourceItemId}`;
        const preferred = preferredKeepLineId.get(pairKey);
        if (preferred && preferred !== l.id) return false;
        if (seenPairs.has(pairKey)) return false;
        seenPairs.add(pairKey);
        return true;
      });
      if (filtered.length === inv.lines.length) return inv;
      const step = inv.roundingStep ?? 100;
      return {
        ...inv,
        lines: filtered,
        total: Math.max(0, applyHarajRounding(filtered.reduce((s, l) => s + l.net, 0), step)),
      };
    });
  }

  if (shouldFix('inv_duplicate_supplier_line')) {
    const activeSessionMap = new Map(nextSessions.map((s) => [s.id, s]));
    const extractSupKey = (raw: string) => {
      let c = normalizePartyName(raw);
      const qIdx = c.indexOf(' (ق/');
      if (qIdx !== -1) c = c.slice(0, qIdx).trim();
      return normalizeArabicSearch(c);
    };
    const isValidLinked = (l: InvoiceLine): boolean => {
      if (!l.sourceSessionId || !l.sourceItemId) return false;
      const s = activeSessionMap.get(l.sourceSessionId);
      return Boolean(s && s.items.some((it) => it.id === l.sourceItemId && !it.archivedBuyerInvoice));
    };
    nextInvoices = nextInvoices.map((inv) => {
      if (!shouldFix('inv_duplicate_supplier_line', inv.id)) return inv;
      const linkedSig = new Set<string>();
      for (const l of inv.lines) {
        if (isValidLinked(l)) {
          const sKey = normalizeArabicSearch(activeSessionMap.get(l.sourceSessionId!)!.supplierName);
          linkedSig.add(`${sKey}::${l.qty}::${l.price}`);
        }
      }
      if (linkedSig.size === 0) return inv;
      const filtered = inv.lines.filter((l) => {
        if (isValidLinked(l)) return true;
        const sKey = l.sourceSessionId && activeSessionMap.has(l.sourceSessionId)
          ? normalizeArabicSearch(activeSessionMap.get(l.sourceSessionId)!.supplierName)
          : extractSupKey(l.supplierName);
        return !linkedSig.has(`${sKey}::${l.qty}::${l.price}`);
      });
      if (filtered.length === inv.lines.length) return inv;
      const step = inv.roundingStep ?? 100;
      return {
        ...inv,
        lines: filtered,
        total: Math.max(0, applyHarajRounding(filtered.reduce((s, l) => s + l.net, 0), step)),
      };
    });
  }

  nextInvoices = nextInvoices.map((inv) => {
    const fixOrphan = shouldFix('sync_orphan_source', inv.id);
    const fixLines = shouldFix('inv_line_math', inv.id) || shouldFix('inv_total_mismatch', inv.id) || shouldFix('inv_negative', inv.id);
    if (!fixOrphan && !fixLines) return inv;

    const invRateFallback = inv.harajRatePct ?? 3;
    const invStep = inv.roundingStep ?? 100;
    const updatedLines: InvoiceLine[] = inv.lines.map((l) => {
      const cleared =
        fixOrphan && l.sourceSessionId && !sessionIdSet.has(l.sourceSessionId)
          ? { ...l, sourceSessionId: undefined, sourceItemId: undefined }
          : l;
      if (!fixLines) return cleared;
      const ratePct = cleared.harajRatePct ?? invRateFallback;
      const base = round2((cleared.qty || 0) * (cleared.price || 0));
      const haraj3 = round2(base * (ratePct / 100));
      const net = round2(base + haraj3);
      return { ...cleared, base, haraj3, net };
    });

    const total =
      updatedLines.length > 0
        ? Math.max(0, applyHarajRounding(updatedLines.reduce((s, l) => s + l.net, 0), invStep))
        : Math.max(0, round2(inv.total || 0));
    return { ...inv, lines: updatedLines, total };
  });

  // Sync missing / drifted items from supplier sessions -> customer invoices (re-linking matching unlinked lines first!)
  for (const sess of nextSessions) {
    const sessSupKey = normalizeArabicSearch(sess.supplierName);
    for (const it of sess.items) {
      if (!normalizePartyName(it.buyerName) || (it.qty || 0) === 0 || it.archivedBuyerInvoice) continue;
      let existingInvIdx = -1;
      let existingLineIdx = -1;
      for (let i = 0; i < nextInvoices.length; i++) {
        const li = nextInvoices[i].lines.findIndex(
          (l) => l.sourceSessionId === sess.id && l.sourceItemId === it.id
        );
        if (li !== -1) {
          existingInvIdx = i;
          existingLineIdx = li;
          break;
        }
      }
      if (existingInvIdx === -1) {
        if (shouldFix('sync_missing_invoice_line', sess.id)) {
          // Before adding a brand-new line, check if customer's same-day invoice already has an unlinked line matching supplier+qty+price
          const buyerKey = normalizeArabicSearch(it.buyerName);
          const sameDayIdx = nextInvoices.findIndex(
            (inv) => inv.date === sess.date && normalizeArabicSearch(inv.customerName) === buyerKey
          );
          let relinked = false;
          if (sameDayIdx !== -1) {
            const targetInv = nextInvoices[sameDayIdx];
            const unlinkedIdx = targetInv.lines.findIndex((l) => {
              if (l.sourceSessionId) return false;
              let lSup = normalizePartyName(l.supplierName);
              const qIdx = lSup.indexOf(' (ق/');
              if (qIdx !== -1) lSup = lSup.slice(0, qIdx).trim();
              return (
                normalizeArabicSearch(lSup) === sessSupKey &&
                approxEq(l.qty, it.qty) &&
                approxEq(l.price, it.price)
              );
            });
            if (unlinkedIdx !== -1) {
              nextInvoices[sameDayIdx] = {
                ...targetInv,
                lines: targetInv.lines.map((l, idx) =>
                  idx === unlinkedIdx
                    ? { ...l, sourceSessionId: sess.id, sourceItemId: it.id }
                    : l
                ),
              };
              relinked = true;
            }
          }
          if (!relinked) {
            nextParties = ensurePartyExists(nextParties, it.buyerName, 'عميل').parties;
            nextInvoices = addLineToCustomerDailyInvoice(
              nextInvoices,
              it.buyerName,
              sess.date,
              {
                id: createId('lin'),
                supplierName: sess.supplierName,
                qty: it.qty,
                price: it.price,
                base: it.base,
                haraj3: it.haraj3,
                net: it.net,
                harajRatePct: it.harajRatePct,
                sourceSessionId: sess.id,
                sourceItemId: it.id,
                note: it.note,
              },
              '',
              sess.roundingStep ?? 100,
              it.harajRatePct
            );
          }
        }
      } else {
        const inv = nextInvoices[existingInvIdx];
        if (shouldFix('sync_line_drift', inv.id)) {
          const line = inv.lines[existingLineIdx];
          if (
            normalizeArabicSearch(inv.customerName) !== normalizeArabicSearch(it.buyerName) ||
            inv.date !== sess.date
          ) {
            // Move line to the right customer & date daily invoice
            const remainingLines = inv.lines.filter((_, idx) => idx !== existingLineIdx);
            const invStep = inv.roundingStep ?? 100;
            nextInvoices[existingInvIdx] = {
              ...inv,
              lines: remainingLines,
              total: Math.max(0, applyHarajRounding(remainingLines.reduce((s, l) => s + l.net, 0), invStep)),
            };
            nextParties = ensurePartyExists(nextParties, it.buyerName, 'عميل').parties;
            nextInvoices = addLineToCustomerDailyInvoice(
              nextInvoices,
              it.buyerName,
              sess.date,
              {
                ...line,
                supplierName: sess.supplierName,
                qty: it.qty,
                price: it.price,
                base: it.base,
                haraj3: it.haraj3,
                net: it.net,
                harajRatePct: it.harajRatePct,
              },
              '',
              sess.roundingStep ?? 100,
              it.harajRatePct
            );
          } else if (!approxEq(line.qty, it.qty) || !approxEq(line.price, it.price)) {
            const invStep = inv.roundingStep ?? 100;
            const updatedLines = inv.lines.map((l, idx) =>
              idx === existingLineIdx
                ? {
                    ...l,
                    qty: it.qty,
                    price: it.price,
                    base: it.base,
                    haraj3: it.haraj3,
                    net: it.net,
                    harajRatePct: it.harajRatePct ?? l.harajRatePct,
                  }
                : l
            );
            nextInvoices[existingInvIdx] = {
              ...inv,
              lines: updatedLines,
              total: Math.max(0, applyHarajRounding(updatedLines.reduce((s, l) => s + l.net, 0), invStep)),
            };
          }
        }
      }
    }
  }

  // Remove truly empty zero invoices
  if (shouldFix('inv_empty')) {
    nextInvoices = nextInvoices.filter(
      (inv) =>
        !(
          inv.lines.length === 0 &&
          (inv.total || 0) === 0 &&
          (inv.paid || 0) === 0 &&
          (inv.discount || 0) === 0 &&
          (!onlyIssueId || targetIssue?.targetId === inv.id)
        )
    );
  }

  // 6. Repair Vouchers: FX, negative values, cashAccountId, dangling refs, over-allocations, discount sums
  const validInvById = new Map(nextInvoices.map((i) => [i.id, i]));
  const validSessById = new Map(nextSessions.map((s) => [s.id, s]));
  const validPartyBySearch = new Map<string, Party>();
  for (const p of nextParties) {
    const k = normalizeArabicSearch(p.name);
    if (!validPartyBySearch.has(k)) validPartyBySearch.set(k, p);
  }
  const validCashIds = new Set(nextCashAccounts.map((c) => c.id));

  // Track cumulative allocations on targets so we can trim over-allocations safely!
  const invTargetCap = new Map<string, { paid: number; discount: number }>();
  const sessTargetCap = new Map<string, { paid: number; discount: number }>();
  const openTargetCap = new Map<string, { paid: number; discount: number }>();

  const fixVouchersGlobally =
    !onlyIssueId ||
    targetIssue?.category === 'discounts_vouchers' ||
    targetIssue?.code === 'cash_missing_ref';

  nextVouchers = nextVouchers.map((v) => {
    let amount = Math.max(0, round2(v.amount || 0));
    let excessMode = v.excessMode === 'discount' ? ('discount' as const) : ('credit' as const);
    let excessDiscount = excessMode === 'discount' ? Math.max(0, round2(v.excessDiscount || 0)) : 0;
    let cashAccountId = v.cashAccountId;

    if (
      shouldFix('cash_missing_ref', v.id) &&
      (!cashAccountId || !validCashIds.has(cashAccountId))
    ) {
      cashAccountId = MAIN_CASH_ACCOUNT_ID;
    }

    if (
      shouldFix('vch_fx_mismatch', v.id) &&
      v.currency &&
      v.currency !== LOCAL_CURRENCY &&
      (v.exchangeRate || 0) > 0 &&
      (v.foreignAmount || 0) > 0
    ) {
      amount = round2((v.foreignAmount || 0) * (v.exchangeRate || 0));
    }

    if (!fixVouchersGlobally && targetIssue?.targetId !== v.id) {
      return {
        ...v,
        amount,
        cashAccountId,
        excessMode,
        excessDiscount,
      };
    }

    const vSearch = normalizeArabicSearch(v.partyName);
    const vParty = validPartyBySearch.get(vSearch);
    const fixedAllocs: VoucherAllocation[] = [];
    let unallocCash = 0;

    for (const a of v.allocations || []) {
      const aAmt = Math.max(0, round2(a.amount || 0));
      const aDisc = Math.max(0, round2(a.discount || 0));

      if (a.targetType === 'unallocated') {
        unallocCash = round2(unallocCash + aAmt);
        continue;
      }

      if (a.targetType === 'invoice') {
        const inv = a.targetId ? validInvById.get(a.targetId) : undefined;
        if (!inv || normalizeArabicSearch(inv.customerName) !== vSearch || v.kind !== 'قبض') {
          unallocCash = round2(unallocCash + aAmt);
          continue;
        }
        const used = invTargetCap.get(inv.id) || { paid: 0, discount: 0 };
        const remCap = round2(Math.max(0, inv.total - used.paid - used.discount));
        const keepPay = round2(Math.min(remCap, aAmt));
        const leftAfterPay = round2(Math.max(0, remCap - keepPay));
        const keepDisc = round2(Math.min(leftAfterPay, aDisc));
        invTargetCap.set(inv.id, {
          paid: round2(used.paid + keepPay),
          discount: round2(used.discount + keepDisc),
        });
        unallocCash = round2(unallocCash + (aAmt - keepPay));
        if (keepPay > 0 || keepDisc > 0) {
          fixedAllocs.push({
            targetType: 'invoice',
            targetId: inv.id,
            amount: keepPay,
            discount: keepDisc,
          });
        }
        continue;
      }

      if (a.targetType === 'session') {
        const sess = a.targetId ? validSessById.get(a.targetId) : undefined;
        if (!sess || normalizeArabicSearch(sess.supplierName) !== vSearch || v.kind !== 'صرف') {
          unallocCash = round2(unallocCash + aAmt);
          continue;
        }
        const used = sessTargetCap.get(sess.id) || { paid: 0, discount: 0 };
        const remCap = round2(Math.max(0, Math.max(0, sess.netSupp) - used.paid - used.discount));
        const keepPay = round2(Math.min(remCap, aAmt));
        const leftAfterPay = round2(Math.max(0, remCap - keepPay));
        const keepDisc = round2(Math.min(leftAfterPay, aDisc));
        sessTargetCap.set(sess.id, {
          paid: round2(used.paid + keepPay),
          discount: round2(used.discount + keepDisc),
        });
        unallocCash = round2(unallocCash + (aAmt - keepPay));
        if (keepPay > 0 || keepDisc > 0) {
          fixedAllocs.push({
            targetType: 'session',
            targetId: sess.id,
            amount: keepPay,
            discount: keepDisc,
          });
        }
        continue;
      }

      if (a.targetType === 'opening') {
        const validOpening =
          Boolean(vParty) &&
          ((v.kind === 'قبض' && (vParty!.openingBalance || 0) > 0) ||
            (v.kind === 'صرف' && (vParty!.openingBalance || 0) < 0));
        if (!validOpening) {
          unallocCash = round2(unallocCash + aAmt);
          continue;
        }
        const used = openTargetCap.get(vSearch) || { paid: 0, discount: 0 };
        const openAbs = Math.abs(vParty!.openingBalance || 0);
        const remCap = round2(Math.max(0, openAbs - used.paid - used.discount));
        const keepPay = round2(Math.min(remCap, aAmt));
        const leftAfterPay = round2(Math.max(0, remCap - keepPay));
        const keepDisc = round2(Math.min(leftAfterPay, aDisc));
        openTargetCap.set(vSearch, {
          paid: round2(used.paid + keepPay),
          discount: round2(used.discount + keepDisc),
        });
        unallocCash = round2(unallocCash + (aAmt - keepPay));
        if (keepPay > 0 || keepDisc > 0) {
          fixedAllocs.push({
            targetType: 'opening',
            amount: keepPay,
            discount: keepDisc,
          });
        }
      }
    }

    const allocatedTargetCash = round2(fixedAllocs.reduce((s, a) => s + a.amount, 0));
    if (excessMode === 'discount') {
      if (fixedAllocs.length === 0) {
        excessMode = 'credit';
        excessDiscount = 0;
      } else {
        const maxExcessAllowed = round2(Math.max(0, amount - allocatedTargetCash));
        excessDiscount = round2(Math.min(maxExcessAllowed, excessDiscount > 0 ? excessDiscount : unallocCash));
        if (excessDiscount <= 0) {
          excessMode = 'credit';
          excessDiscount = 0;
        }
      }
    } else {
      excessDiscount = 0;
    }

    const finalUnallocated = round2(Math.max(0, amount - allocatedTargetCash - excessDiscount));
    if (finalUnallocated > 0) {
      fixedAllocs.push({
        targetType: 'unallocated',
        amount: finalUnallocated,
        discount: 0,
      });
    }

    const fixedDiscountAmount = round2(fixedAllocs.reduce((s, a) => s + a.discount, 0));

    return {
      ...v,
      amount,
      discountAmount: fixedDiscountAmount,
      excessMode,
      excessDiscount,
      cashAccountId,
      allocations: fixedAllocs,
    };
  });

  // 7. Repair JournalEntry allocations & Party creditAllocations using remaining target caps
  if (fixVouchersGlobally || shouldFix('jrn_allocation_mismatch') || shouldFix('over_allocated_opening')) {
    nextJournals = nextJournals.map((j) => {
      if (!j.allocations || j.allocations.length === 0) return j;
      const fromKey = normalizeArabicSearch(j.fromPartyName);
      const toKey = normalizeArabicSearch(j.toPartyName);
      let toBudget = Math.max(0, round2(j.amount || 0));
      let fromBudget = Math.max(0, round2(j.amount || 0));
      const fixedJAllocs: JournalAllocation[] = [];

      for (const a of j.allocations) {
        const aAmt = Math.max(0, round2(a.amount || 0));
        if (aAmt <= 0) continue;
        if (a.targetType === 'invoice') {
          const inv = a.targetId ? validInvById.get(a.targetId) : undefined;
          if (!inv || normalizeArabicSearch(inv.customerName) !== toKey) continue;
          const used = invTargetCap.get(inv.id) || { paid: 0, discount: 0 };
          const remCap = round2(Math.max(0, inv.total - used.paid - used.discount));
          const keep = round2(Math.min(remCap, aAmt, toBudget));
          if (keep <= 0) continue;
          toBudget = round2(toBudget - keep);
          invTargetCap.set(inv.id, { paid: round2(used.paid + keep), discount: used.discount });
          fixedJAllocs.push({ targetType: 'invoice', targetId: inv.id, amount: keep, discount: 0, partySide: 'to' });
        } else if (a.targetType === 'session') {
          const sess = a.targetId ? validSessById.get(a.targetId) : undefined;
          if (!sess || normalizeArabicSearch(sess.supplierName) !== fromKey) continue;
          const used = sessTargetCap.get(sess.id) || { paid: 0, discount: 0 };
          const remCap = round2(Math.max(0, Math.max(0, sess.netSupp) - used.paid - used.discount));
          const keep = round2(Math.min(remCap, aAmt, fromBudget));
          if (keep <= 0) continue;
          fromBudget = round2(fromBudget - keep);
          sessTargetCap.set(sess.id, { paid: round2(used.paid + keep), discount: used.discount });
          fixedJAllocs.push({ targetType: 'session', targetId: sess.id, amount: keep, discount: 0, partySide: 'from' });
        } else if (a.targetType === 'opening') {
          const side = a.partySide === 'from' ? 'from' : 'to';
          const pKey = side === 'from' ? fromKey : toKey;
          const p = validPartyBySearch.get(pKey);
          const validOpen = Boolean(p) && (side === 'from' ? (p!.openingBalance || 0) < 0 : (p!.openingBalance || 0) > 0);
          if (!validOpen) continue;
          const used = openTargetCap.get(pKey) || { paid: 0, discount: 0 };
          const remCap = round2(Math.max(0, Math.abs(p!.openingBalance || 0) - used.paid - used.discount));
          const sideBudget = side === 'from' ? fromBudget : toBudget;
          const keep = round2(Math.min(remCap, aAmt, sideBudget));
          if (keep <= 0) continue;
          if (side === 'from') fromBudget = round2(fromBudget - keep);
          else toBudget = round2(toBudget - keep);
          openTargetCap.set(pKey, { paid: round2(used.paid + keep), discount: used.discount });
          fixedJAllocs.push({ targetType: 'opening', amount: keep, discount: 0, partySide: side });
        }
      }

      return {
        ...j,
        allocations: fixedJAllocs.length > 0 ? fixedJAllocs : undefined,
      };
    });

    nextParties = nextParties.map((p) => {
      if (!p.creditAllocations || p.creditAllocations.length === 0) return p;
      const pKey = normalizeArabicSearch(p.name);
      if ((p.openingBalance || 0) === 0) {
        return { ...p, creditAllocations: undefined };
      }
      const openUsed = openTargetCap.get(pKey) || { paid: 0, discount: 0 };
      let openCapLeft = round2(Math.max(0, Math.abs(p.openingBalance || 0) - openUsed.paid - openUsed.discount));
      const fixedCreditAllocs: CreditSettlementAllocation[] = [];

      for (const ca of p.creditAllocations) {
        if (openCapLeft <= 0) break;
        const aAmt = Math.max(0, round2(ca.amount || 0));
        if (aAmt <= 0 || !ca.targetId) continue;
        if (ca.targetType === 'invoice' && p.openingBalance < 0) {
          const inv = validInvById.get(ca.targetId);
          if (!inv || normalizeArabicSearch(inv.customerName) !== pKey) continue;
          const used = invTargetCap.get(inv.id) || { paid: 0, discount: 0 };
          const remCap = round2(Math.max(0, inv.total - used.paid - used.discount));
          const keep = round2(Math.min(remCap, aAmt, openCapLeft));
          if (keep <= 0) continue;
          openCapLeft = round2(openCapLeft - keep);
          invTargetCap.set(inv.id, { paid: round2(used.paid + keep), discount: used.discount });
          fixedCreditAllocs.push({ targetType: 'invoice', targetId: inv.id, amount: keep });
        } else if (ca.targetType === 'session' && p.openingBalance > 0) {
          const sess = validSessById.get(ca.targetId);
          if (!sess || normalizeArabicSearch(sess.supplierName) !== pKey) continue;
          const used = sessTargetCap.get(sess.id) || { paid: 0, discount: 0 };
          const remCap = round2(Math.max(0, Math.max(0, sess.netSupp) - used.paid - used.discount));
          const keep = round2(Math.min(remCap, aAmt, openCapLeft));
          if (keep <= 0) continue;
          openCapLeft = round2(openCapLeft - keep);
          sessTargetCap.set(sess.id, { paid: round2(used.paid + keep), discount: used.discount });
          fixedCreditAllocs.push({ targetType: 'session', targetId: sess.id, amount: keep });
        }
      }

      const totalFixedCredit = round2(fixedCreditAllocs.reduce((s, a) => s + a.amount, 0));
      if (totalFixedCredit > 0) {
        const curOpen = openTargetCap.get(pKey) || { paid: 0, discount: 0 };
        openTargetCap.set(pKey, { paid: round2(curOpen.paid + totalFixedCredit), discount: curOpen.discount });
      }

      return {
        ...p,
        creditAllocations: fixedCreditAllocs.length > 0 ? fixedCreditAllocs : undefined,
      };
    });
  }

  return recalculateAllocations({
    ...state,
    cashAccounts: nextCashAccounts,
    parties: nextParties,
    invoices: nextInvoices,
    supplierSessions: nextSessions,
    vouchers: nextVouchers,
    journalEntries: nextJournals,
  });
}
