import React, { useState } from 'react';
import {
  LayoutDashboard,
  Truck,
  FileSpreadsheet,
  Receipt,
  Wallet,
  BarChart3,
  Users,
  Settings,
  ArrowRight,
  ArrowLeftRight,
  Menu,
  Search,
  X,
  ClipboardList,
  TrendingUp,
  ShoppingCart,
  Trash2,
  ShieldCheck,
  LogOut,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import type { ScreenId } from '../types/accounting';
import { PWAInstallButton } from './PWAInstallButton';
import appIconUrl from '../assets/images/app_icon.png';

interface NavItem {
  id: ScreenId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'الرئيسية', shortLabel: 'الرئيسية', icon: LayoutDashboard },
  { id: 'movements', label: 'مراجعة الحركات', shortLabel: 'الحركات', icon: ClipboardList },
  { id: 'salesHub', label: 'سجل المبيعات', shortLabel: 'المبيعات', icon: TrendingUp },
  { id: 'purchasesHub', label: 'سجل المشتريات', shortLabel: 'المشتريات', icon: ShoppingCart },
  { id: 'buy', label: 'فاتورة بيع (مورد وتوزيع)', shortLabel: 'الفواتير', icon: Truck },
  { id: 'stmt', label: 'كشف الحساب', shortLabel: 'الكشوفات', icon: FileSpreadsheet },
  { id: 'vouch', label: 'سند قبض / صرف', shortLabel: 'السندات', icon: Receipt },
  { id: 'journal', label: 'القيود اليومية', shortLabel: 'القيود', icon: ArrowLeftRight },
  { id: 'cash', label: 'الصندوق والمطابقة', shortLabel: 'الصندوق', icon: Wallet },
  { id: 'reports', label: 'التقارير والأرباح', shortLabel: 'الأرباح', icon: BarChart3 },
  { id: 'audit', label: 'تدقيق الحسابات', shortLabel: 'التدقيق', icon: ShieldCheck },
  { id: 'parties', label: 'دليل الحسابات', shortLabel: 'الحسابات', icon: Users },
  { id: 'trash', label: 'سلة المحذوفات', shortLabel: 'المحذوفات', icon: Trash2 },
  { id: 'settings', label: 'الإعدادات والنسخ', shortLabel: 'الإعدادات', icon: Settings },
];

const MOBILE_TABS: ScreenId[] = ['home', 'buy', 'vouch', 'journal', 'stmt', 'cash'];

interface AppShellProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
  companyName: string;
  logoDataUrl: string;
  trashCount?: number;
  auditIssueCount?: number;
  onPrint?: () => void;
  onOpenSearch?: () => void;
  onOpenQuickVoucher?: () => void;
  onOpenQuickInvoice?: () => void;
  onOpenQuickJournal?: () => void;
  onOpenQuickStatement?: () => void;
  onOpenQuickCash?: () => void;
  quickVoucherOpen?: boolean;
  quickInvoiceOpen?: boolean;
  quickJournalOpen?: boolean;
  quickStatementOpen?: boolean;
  quickCashOpen?: boolean;
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
  onRequestExit?: () => void;
  privacyActive?: boolean;
  onTogglePrivacy?: () => void;
  isAppLockConfigured?: boolean;
  onLockAppNow?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeScreen,
  onNavigate,
  canGoBack,
  onGoBack,
  companyName,
  logoDataUrl,
  trashCount = 0,
  auditIssueCount = 0,
  onOpenSearch,
  onOpenQuickVoucher,
  onOpenQuickInvoice,
  onOpenQuickJournal,
  onOpenQuickStatement,
  onOpenQuickCash,
  quickVoucherOpen = false,
  quickInvoiceOpen = false,
  quickJournalOpen = false,
  quickStatementOpen = false,
  quickCashOpen = false,
  drawerOpen: controlledDrawerOpen,
  onDrawerOpenChange,
  onRequestExit,
  privacyActive = false,
  onTogglePrivacy,
  isAppLockConfigured = false,
  onLockAppNow,
  children,
}) => {
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);
  const drawerOpen = controlledDrawerOpen !== undefined ? controlledDrawerOpen : internalDrawerOpen;
  const setDrawerOpen = (open: boolean) => {
    if (onDrawerOpenChange) onDrawerOpenChange(open);
    else setInternalDrawerOpen(open);
  };
  const currentMeta = NAV_ITEMS.find((i) => i.id === activeScreen) || NAV_ITEMS[0];
  const showBackBtn = canGoBack !== undefined ? canGoBack : activeScreen !== 'home';

  const handleSelectNav = (id: ScreenId) => {
    setDrawerOpen(false);
    onNavigate(id);
  };

  const handleBottomTabClick = (id: ScreenId) => {
    setDrawerOpen(false);
    if (id === 'buy' && onOpenQuickInvoice) {
      onOpenQuickInvoice();
      return;
    }
    if (id === 'vouch' && onOpenQuickVoucher) {
      onOpenQuickVoucher();
      return;
    }
    if (id === 'journal' && onOpenQuickJournal) {
      onOpenQuickJournal();
      return;
    }
    if (id === 'stmt' && onOpenQuickStatement) {
      onOpenQuickStatement();
      return;
    }
    if (id === 'cash' && onOpenQuickCash) {
      onOpenQuickCash();
      return;
    }
    onNavigate(id);
  };

  return (
    <div className="app-shell-print-hide min-h-[100dvh] bg-slate-200/70 text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-l-2 border-slate-300 bg-white lg:flex">
        <div className="flex h-14 items-center gap-3 border-b border-slate-200 bg-blue-700 px-5 text-white">
          <img
            src={logoDataUrl || appIconUrl}
            alt={companyName}
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-lg border border-white/30 object-cover"
          />
          <span className="truncate text-sm font-bold">{companyName}</span>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'trash' && trashCount > 0 && (
                  <span className="font-num text-xs font-bold opacity-85">{trashCount}</span>
                )}
                {item.id === 'audit' && auditIssueCount > 0 && (
                  <span
                    className={`font-num text-xs font-bold ${
                      active ? 'text-amber-200' : 'text-red-700'
                    }`}
                  >
                    {auditIssueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        {onRequestExit && (
          <div className="border-t border-slate-200 p-3">
            <button
              type="button"
              onClick={onRequestExit}
              className="flex min-h-[40px] w-full items-center gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-right text-xs font-bold text-amber-950 hover:bg-amber-100"
            >
              <LogOut className="h-4 w-4 shrink-0 text-amber-800" />
              <span>الخروج وحفظ نسخة احتياطية</span>
            </button>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-8">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex min-h-[3.5rem] items-center justify-between gap-1.5 bg-gradient-to-l from-blue-700 to-blue-800 px-2.5 pt-[env(safe-area-inset-top)] text-white shadow-sm sm:gap-2 sm:px-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="القائمة الرئيسية"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15 sm:h-10 sm:w-10 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            {showBackBtn ? (
              <button
                type="button"
                onClick={() => (onGoBack ? onGoBack() : onNavigate('home'))}
                aria-label="رجوع خطوة للخلف"
                title="رجوع خطوة للخلف"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <img
                src={logoDataUrl || appIconUrl}
                alt={companyName}
                referrerPolicy="no-referrer"
                className="h-7 w-7 shrink-0 rounded-lg border border-white/30 object-cover sm:h-8 sm:w-8 lg:hidden"
              />
            )}
            <h1 className="truncate text-sm font-bold tracking-tight text-white sm:text-base">
              {activeScreen === 'home' ? companyName : currentMeta.label}
            </h1>
          </div>

          <div className="hidden items-center gap-2 text-xs text-blue-100 md:flex">
            <span className="whitespace-nowrap">{companyName}</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-white whitespace-nowrap">{currentMeta.label}</span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <PWAInstallButton compact />
            {onTogglePrivacy && (
              <button
                type="button"
                onClick={onTogglePrivacy}
                aria-label={privacyActive ? 'إلغاء وضع الخصوصية وإظهار الأرباح' : 'تفعيل وضع الخصوصية وإخفاء الأرباح'}
                title={privacyActive ? 'وضع الخصوصية مفعّل (اضغط لإظهار الأرباح)' : 'إخفاء الأرباح (وضع الخصوصية)'}
                className={`flex h-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold transition-colors sm:h-10 ${
                  privacyActive
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                {privacyActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                <span className="hidden sm:inline">{privacyActive ? 'مخفي' : 'الخصوصية'}</span>
              </button>
            )}
            {isAppLockConfigured && onLockAppNow && (
              <button
                type="button"
                onClick={onLockAppNow}
                aria-label="قفل التطبيق الآن"
                title="قفل التطبيق الآن"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/15 sm:h-10 sm:w-10"
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('trash')}
              aria-label="سلة المحذوفات"
              title="سلة المحذوفات"
              className="relative flex h-9 min-w-[36px] items-center justify-center gap-1 rounded-lg px-1.5 text-white hover:bg-white/15 sm:h-10 sm:min-w-[40px] sm:px-2"
            >
              <Trash2 className="h-4 w-4" />
              {trashCount > 0 && (
                <span className="font-num text-[11px] font-bold text-amber-200 sm:text-xs">{trashCount}</span>
              )}
            </button>
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="بحث شامل في التطبيق"
                title="بحث شامل في جميع البيانات"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/15 sm:h-10 sm:w-10"
              >
                <Search className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>

        {/* Print Header */}
        <div className="print-only mb-4 hidden border-b-2 border-slate-900 pb-3 text-center">
          <div className="flex items-center justify-center gap-3">
            {logoDataUrl && (
              <img
                src={logoDataUrl}
                alt={companyName}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-lg border border-slate-300 object-cover"
              />
            )}
            <div>
              <h2 className="text-xl font-bold">{companyName}</h2>
              <p className="mt-0.5 text-sm text-slate-700">{currentMeta.label}</p>
            </div>
          </div>
        </div>

        <main className="mx-auto w-full max-w-6xl flex-1 p-2.5 sm:p-4 lg:p-6">{children}</main>
      </div>

      {/* Mobile Slide-Over Menu Drawer */}
      {drawerOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-slate-900/55 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="flex h-full w-72 max-w-[82vw] flex-col bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex min-h-[3.5rem] items-center justify-between bg-blue-700 px-4 pt-[env(safe-area-inset-top)] text-white">
              <span className="truncate text-sm font-bold">{companyName}</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="إغلاق القائمة"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-right text-sm font-semibold whitespace-nowrap transition-colors ${
                      active ? 'bg-blue-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'trash' && trashCount > 0 && (
                      <span className="font-num text-xs font-bold opacity-85">{trashCount}</span>
                    )}
                    {item.id === 'audit' && auditIssueCount > 0 && (
                      <span
                        className={`font-num text-xs font-bold ${
                          active ? 'text-amber-200' : 'text-red-700'
                        }`}
                      >
                        {auditIssueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {onRequestExit && (
              <div className="border-t border-slate-200 p-3">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onRequestExit();
                  }}
                  className="flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-right text-xs font-bold text-amber-950 hover:bg-amber-100"
                >
                  <LogOut className="h-4 w-4 shrink-0 text-amber-800" />
                  <span>الخروج وحفظ نسخة احتياطية</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav className="no-print fixed bottom-0 left-0 right-0 z-30 grid min-h-[4rem] grid-cols-6 border-t-2 border-slate-400 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(15,23,42,0.08)] lg:hidden">
        {MOBILE_TABS.map((id) => {
          const item = NAV_ITEMS.find((i) => i.id === id)!;
          const Icon = item.icon;
          const anyQuickOpen =
            quickInvoiceOpen ||
            quickVoucherOpen ||
            quickJournalOpen ||
            quickStatementOpen ||
            quickCashOpen;
          const active =
            id === 'buy'
              ? quickInvoiceOpen || (!anyQuickOpen && activeScreen === 'buy')
              : id === 'vouch'
                ? quickVoucherOpen || (!anyQuickOpen && activeScreen === 'vouch')
                : id === 'journal'
                  ? quickJournalOpen || (!anyQuickOpen && activeScreen === 'journal')
                  : id === 'stmt'
                    ? quickStatementOpen || (!anyQuickOpen && activeScreen === 'stmt')
                    : id === 'cash'
                      ? quickCashOpen || (!anyQuickOpen && activeScreen === 'cash')
                      : !anyQuickOpen && activeScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleBottomTabClick(item.id)}
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[10px] font-bold leading-tight transition-colors sm:text-xs ${
                active ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 sm:h-5 sm:w-5 ${active ? 'stroke-[2.25]' : ''}`} />
              <span className="max-w-full truncate whitespace-nowrap">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
