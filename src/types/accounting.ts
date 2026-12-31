export type PartyType = 'عميل' | 'مورد' | 'حسابات أخرى';

export type ScreenId =
  | 'home'
  | 'buy'
  | 'stmt'
  | 'vouch'
  | 'journal'
  | 'cash'
  | 'reports'
  | 'parties'
  | 'settings'
  | 'movements'
  | 'salesHub'
  | 'purchasesHub'
  | 'trash'
  | 'audit';

export type ParentAccountKind = 'branch' | 'cash' | 'party' | 'custom';

export type HarajRoundingStep = 100 | 50 | 1;

export interface CreditSettlementAllocation {
  targetType: 'invoice' | 'session';
  targetId: string;
  amount: number;
}

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  phone: string;
  openingBalance: number; // + عليه (مدين لنا), - له (دائن علينا)
  openingDate: string; // YYYY-MM-DD
  openingPaid: number;
  openingDiscount: number;
  creditAllocations?: CreditSettlementAllocation[]; // تسوية فواتير من الرصيد الافتتاحي الدائن/المدين
  parentAccountId?: string;
  parentAccountName?: string;
  parentAccountKind?: ParentAccountKind;
  isOperatingExpense?: boolean;
  creditLimit?: number; // الحد الأقصى المسموح للمديونية (عليه)
  customHarajPct?: number; // نسبة حراج مخصصة لهذا الحساب (اختياري)
}

export interface InvoiceLine {
  id: string;
  supplierName: string;
  qty: number;
  price: number;
  base: number;
  haraj3: number;
  net: number;
  harajRatePct?: number; // النسبة التاريخية المطبقة على السطر (الافتراضي 3%)
  sourceSessionId?: string;
  sourceItemId?: string;
  splitFrom?: string;
  note?: string;
}

export interface CustomerInvoice {
  id: string;
  customerName: string;
  date: string; // YYYY-MM-DD
  total: number; // applyHarajRounding(sum(lines.net), roundingStep)
  paid: number;
  discount: number;
  harajRatePct?: number; // نسبة الحراج المطبقة تاريخياً على الفاتورة
  roundingStep?: HarajRoundingStep; // خطوة التقريب التاريخية (100 | 50 | 1)
  splitFrom?: string;
  note?: string;
  lines: InvoiceLine[];
}

export interface SupplierSessionItem {
  id: string;
  qty: number;
  price: number;
  buyerName: string;
  base: number;
  haraj3: number;
  net: number;
  harajRatePct?: number;
  archivedBuyerInvoice?: boolean;
  note?: string;
}

export interface SupplierSession {
  id: string;
  date: string; // YYYY-MM-DD
  supplierName: string;
  subTotal: number;
  haraj4: number;
  customHaraj4?: boolean;
  harajRatePct?: number; // نسبة الحراج المطبقة تاريخياً للمورد (الافتراضي 4%)
  roundingStep?: HarajRoundingStep; // خطوة التقريب التاريخية
  tax: number;
  priorDebtApplied: number;
  netSupp: number; // applyHarajRounding(subTotal - haraj4 - tax - priorDebtApplied, roundingStep)
  advancePaid?: number; // المبلغ المدفوع مقدماً من الصندوق في نفس يوم الفاتورة
  advanceCashAccountId?: string; // حساب الصندوق المخصوم منه المدفوع مقدماً
  advanceVoucherId?: string; // معرف سند الصرف المرتبط بالمدفوع مقدماً
  paid: number;
  discount: number;
  note?: string;
  items: SupplierSessionItem[];
}

export interface VoucherAllocation {
  targetType: 'invoice' | 'session' | 'opening' | 'unallocated';
  targetId?: string;
  amount: number;
  discount: number;
}

export interface JournalAllocation extends VoucherAllocation {
  partySide?: 'from' | 'to'; // 'to' = الحساب الدائن (يسدد فواتير عميل/افتتاحي مدين), 'from' = الحساب المدين (يسدد توريدات/افتتاحي دائن)
}

export type CashAccountKind = 'صندوق' | 'بنك' | 'صرافة';

export interface CashAccount {
  id: string;
  name: string;
  kind: CashAccountKind;
  openingBalance: number;
  currency?: string;
  accountNumber?: string;
  notes?: string;
}

export interface CashTransfer {
  id: string;
  date: string; // YYYY-MM-DD
  fromCashAccountId: string;
  toCashAccountId: string;
  fromCurrency: string;
  toCurrency: string;
  fromAmount: number;
  toAmount: number;
  exchangeRate: number;
  note: string;
}

export type VoucherExcessMode = 'credit' | 'discount';

export interface Voucher {
  id: string;
  date: string; // YYYY-MM-DD
  kind: 'قبض' | 'صرف';
  partyName: string;
  note: string;
  amount: number; // Always in local currency (ريال يمني) for party ledger & allocations
  discountAmount: number; // Underpayment settlement discount (قبض = مسموح به، صرف = مكتسب)
  excessMode?: VoucherExcessMode; // 'credit' = رصيد دائن بالحساب (default), 'discount' = خصم لتقفيل الزيادة
  excessDiscount?: number; // Overpayment discount variance (قبض = خصم مكتسب، صرف = خصم مسموح به)
  cashAccountId?: string;
  currency?: string; // Selected currency (defaults to 'ريال يمني')
  foreignAmount?: number; // Entered amount in foreign currency (added to Cashbox in foreign currency)
  exchangeRate?: number; // Exchange rate to local currency (ريال يمني)
  sourceSessionAdvanceId?: string; // يربط سند الصرف التلقائي بفاتورة المورد (المدفوع مقدماً)
  allocations: VoucherAllocation[];
}

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD
  fromPartyName: string; // الحساب المدين (عليه +)
  toPartyName: string; // الحساب الدائن (له -)
  amount: number;
  note: string;
  allocations?: JournalAllocation[];
}

export interface GoogleBackupConfig {
  email: string;
  lastSync?: string;
  cloudSnapshot?: string;
}

export type AppFontOption = 'cairo' | 'tajawal' | 'ibm' | 'almarai' | 'system';
export type AppFontScale = 'small' | 'normal' | 'large' | 'xlarge';
export type PrintFontOption = 'cairo' | 'tajawal' | 'ibm' | 'tahoma' | 'amiri' | 'arial';

export interface AppSettings {
  companyName: string;
  logoDataUrl: string;
  googleBackup?: GoogleBackupConfig;
  appFontFamily?: AppFontOption;
  appFontScale?: AppFontScale;
  printFontFamily?: PrintFontOption;
  printFontSize?: number;
  exchangeRates?: Record<string, number>;
  autoBackupEnabled?: boolean;
  // Custom Haraj rates & rounding
  defaultSupplierHarajPct?: number;
  defaultCustomerHarajPct?: number;
  harajRoundingStep?: HarajRoundingStep;
  allowCustomInvoiceRates?: boolean;
  // App lock & privacy
  pinHash?: string;
  pinSalt?: string;
  lockOnStartup?: boolean;
  autoLockMinutes?: number;
  privacyHideProfitsDefault?: boolean;
  // Cloud sync
  cloudAutoSyncEnabled?: boolean;
  firebaseUid?: string;
  lastCloudSyncAt?: string;
  lastCloudFingerprint?: string;
}

export interface TrashBin {
  parties: Party[];
  invoices: CustomerInvoice[];
  supplierSessions: SupplierSession[];
  vouchers: Voucher[];
  journalEntries?: JournalEntry[];
  cashTransfers?: CashTransfer[];
}

export interface AppState {
  version: number;
  settings: AppSettings;
  cashOpening: number;
  cashAccounts?: CashAccount[];
  parties: Party[];
  invoices: CustomerInvoice[];
  supplierSessions: SupplierSession[];
  vouchers: Voucher[];
  journalEntries?: JournalEntry[];
  cashTransfers?: CashTransfer[];
  trash?: TrashBin;
}

export interface StatementLedgerRow {
  id: string;
  date: string;
  kindLabel: string;
  partyName: string;
  description: string;
  debit: number; // عليه
  credit: number; // له (مقبوضات أو توريد مورد)
  discount: number;
  runningBalance: number;
  refType: 'opening' | 'invoice' | 'session' | 'voucher' | 'journal';
  refId?: string;
}

export interface ProfitBreakdown {
  suppComm4: number;
  custComm3: number;
  grossCommissions: number;
  supplierRoundingDiff: number;
  customerRoundingDiff: number;
  netRoundingDiff: number;
  customerDiscounts: number;
  supplierDiscounts: number;
  earnedFromSuppliers: number;
  earnedFromCustomers: number;
  totalEarnedDiscounts: number;
  allowedToCustomers: number;
  allowedOnSuppliers: number;
  totalAllowedDiscounts: number;
  otherExpenses: number;
  taxCollected: number;
  taxPaid: number;
  taxBalanceDue: number;
  netProfit: number;
  totalCustomerDue: number;
  totalSupplierDue: number;
}

export interface VoucherTargetRef {
  targetType: 'invoice' | 'session' | 'opening';
  targetId?: string;
}
