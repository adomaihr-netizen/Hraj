import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  FileCode2,
  LogOut,
  RefreshCw,
  Share2,
  Upload,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  AppState,
  CustomerInvoice,
  JournalEntry,
  PartyType,
  ScreenId,
  SupplierSession,
  Voucher,
} from './types/accounting';
import { createEmptyState, ensurePartyExists, getTrashCount, normalizePartyName, todayISO } from './lib/accounting';
import { runComprehensiveAudit } from './lib/audit';
import { extractActivePrintableSource, type ExtractedPrintableSource } from './lib/print';
import { detectStorageStatus, loadAppState, saveAppState } from './lib/storage';
import {
  buildCleanBackupJson,
  computeStateFingerprint,
  hasSubstantialData,
  saveAutoBackupSnapshot,
} from './lib/autoBackup';
import { downloadOfflineHtmlFile } from './lib/offlineExport';
import { applyTypographySettings } from './lib/typography';
import {
  isFirebaseEnvironmentSupported,
  subscribeFirebaseAuth,
  testFirestoreConnection,
} from './lib/firebase';
import {
  listCloudVaults,
  LIVE_VAULT_ID,
  restoreCloudVault,
  subscribeToLiveCloudVault,
  uploadCloudVault,
  type CloudVaultSummary,
} from './lib/cloudSync';
import { hasPinConfigured } from './lib/security';
import { AppShell } from './components/AppShell';
import { AppLockModal } from './components/AppLockModal';
import { HomeScreen, type HomeGroupModalId } from './components/HomeScreen';
import { SupplierBuyScreen } from './components/SupplierBuyScreen';
import { StatementScreen } from './components/StatementScreen';
import { VoucherScreen } from './components/VoucherScreen';
import { JournalScreen } from './components/JournalScreen';
import { CashScreen } from './components/CashScreen';
import { ReportsScreen } from './components/ReportsScreen';
import { AuditScreen } from './components/AuditScreen';
import { PartiesScreen } from './components/PartiesScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { MovementsScreen } from './components/MovementsScreen';
import { SalesPurchasesHubScreen } from './components/SalesPurchasesHubScreen';
import { TrashScreen } from './components/TrashScreen';
import { CustomerInvoiceModal } from './components/CustomerInvoiceModal';
import { SupplierSessionModal } from './components/SupplierSessionModal';
import { VoucherModal } from './components/VoucherModal';
import { JournalEntryModal } from './components/JournalEntryModal';
import { PrintFallbackModal } from './components/PrintFallbackModal';
import { QuickSearchModal } from './components/QuickSearchModal';
import { QuickVoucherModal } from './components/QuickVoucherModal';
import { QuickInvoiceModal } from './components/QuickInvoiceModal';
import { QuickStatementModal } from './components/QuickStatementModal';
import { QuickCashModal } from './components/QuickCashModal';
import { CustomerSendModal } from './components/CustomerSendModal';
import { OfflineIndicator } from './components/OfflineIndicator';

const SCREEN_PRINT_TITLES: Record<ScreenId, string> = {
  home: 'التقرير العام للنظام المحاسبي',
  buy: 'فاتورة بيع (مورد وتوزيع)',
  stmt: 'كشوفات الحسابات',
  vouch: 'سندات القبض والصرف',
  journal: 'سجل القيود اليومية',
  cash: 'حركة الصندوق',
  reports: 'تقارير الأرباح والحسابات',
  audit: 'تدقيق الحسابات الشامل',
  parties: 'إدارة الحسابات',
  settings: 'النسخ الاحتياطي والإعدادات',
  movements: 'مراجعة الحركات والفواتير',
  salesHub: 'سجل وتفاصيل المبيعات',
  purchasesHub: 'سجل وتفاصيل المشتريات والتوريد',
  trash: 'سلة المحذوفات',
};

interface NavSnapshot {
  screen: ScreenId;
  partyFilter: 'all' | 'overdue' | PartyType;
  statementPartyName: string | null;
  statementInitialTab?: 'remaining' | 'totals' | 'custom';
  movementsDateISO: string | null;
  editingSessionId: string | null;
  homeGroupModal: HomeGroupModalId | null;
  cashAccountId: string | null;
}

type DocModalEntry =
  | { kind: 'invoice'; id: string; navIds?: string[] }
  | { kind: 'session'; id: string; navIds?: string[] }
  | { kind: 'voucher'; id: string; navIds?: string[] }
  | { kind: 'journal'; id: string | null; navIds?: string[] };

export default function App() {
  const [state, setState] = useState<AppState>(() => createEmptyState());
  const [loaded, setLoaded] = useState(false);
  const [activeScreen, setActiveScreen] = useState<ScreenId>('home');
  const [partyFilter, setPartyFilter] = useState<'all' | 'overdue' | PartyType>('all');
  const [statementPartyName, setStatementPartyName] = useState<string | null>(null);
  const [statementInitialTab, setStatementInitialTab] = useState<'remaining' | 'totals' | 'custom' | undefined>(
    undefined
  );
  const [movementsDateISO, setMovementsDateISO] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [homeGroupModal, setHomeGroupModal] = useState<HomeGroupModalId | null>(null);
  const [cashAccountId, setCashAccountId] = useState<string | null>(null);
  const [cashOpenTransfer, setCashOpenTransfer] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [quickVoucherState, setQuickVoucherState] = useState<{
    open: boolean;
    partyName?: string;
    kind?: 'قبض' | 'صرف';
  }>({ open: false });
  const [quickInvoiceOpen, setQuickInvoiceOpen] = useState(false);
  const [quickStatementOpen, setQuickStatementOpen] = useState(false);
  const [quickCashOpen, setQuickCashOpen] = useState(false);

  const [storageEphemeral, setStorageEphemeral] = useState(false);
  const [savingEmbeddedHtml, setSavingEmbeddedHtml] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [exitBackupBusy, setExitBackupBusy] = useState(false);
  const [exitBackupNotice, setExitBackupNotice] = useState<string | null>(null);
  const [backedUpFpOnExit, setBackedUpFpOnExit] = useState<string>('');

  const [docModalStack, setDocModalStack] = useState<DocModalEntry[]>([]);
  const [printSource, setPrintSource] = useState<ExtractedPrintableSource | null>(null);
  const [sendCustomerTarget, setSendCustomerTarget] = useState<{
    customerName: string;
    invoice?: CustomerInvoice | null;
    initialFormat?: 'text' | 'image';
  } | null>(null);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cloudConflict, setCloudConflict] = useState<{
    liveVault: CloudVaultSummary;
    uid: string;
  } | null>(null);
  const [cloudConflictBusy, setCloudConflictBusy] = useState(false);
  const [cloudConflictError, setCloudConflictError] = useState<string | null>(null);
  const [cloudSyncNotice, setCloudSyncNotice] = useState<string | null>(null);
  const [auditIssueCount, setAuditIssueCount] = useState(0);

  const [isAppLocked, setIsAppLocked] = useState(false);
  const [privacyActive, setPrivacyActive] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<null | 'unlock_privacy'>(null);

  const guardArmedRef = useRef(false);
  const allowExitRef = useRef(false);
  const navSnapRef = useRef<NavSnapshot>({
    screen: 'home',
    partyFilter: 'all',
    statementPartyName: null,
    statementInitialTab: undefined,
    movementsDateISO: null,
    editingSessionId: null,
    homeGroupModal: null,
    cashAccountId: null,
  });
  navSnapRef.current = {
    screen: activeScreen,
    partyFilter,
    statementPartyName,
    statementInitialTab,
    movementsDateISO,
    editingSessionId,
    homeGroupModal,
    cashAccountId,
  };
  const navHistoryRef = useRef<NavSnapshot[]>([]);
  navHistoryRef.current = navHistory;

  const uiLayersRef = useRef({
    exitConfirmOpen: false,
    pinUnlockPrivacy: false,
    hasCloudConflict: false,
    hasPrintSource: false,
    hasSendTarget: false,
    docModalCount: 0,
    quickVoucherOpen: false,
    quickInvoiceOpen: false,
    quickStatementOpen: false,
    quickCashOpen: false,
    searchOpen: false,
    drawerOpen: false,
  });
  uiLayersRef.current = {
    exitConfirmOpen,
    pinUnlockPrivacy: pinModalMode === 'unlock_privacy',
    hasCloudConflict: Boolean(cloudConflict),
    hasPrintSource: Boolean(printSource),
    hasSendTarget: Boolean(sendCustomerTarget),
    docModalCount: docModalStack.length,
    quickVoucherOpen: quickVoucherState.open,
    quickInvoiceOpen,
    quickStatementOpen,
    quickCashOpen,
    searchOpen,
    drawerOpen,
  };

  const checkedCloudOnUidRef = useRef<string | null>(null);
  const cloudSyncInFlightRef = useRef(false);
  const cloudAutoSyncPausedRef = useRef(false);
  const pendingRemoteVaultRef = useRef<CloudVaultSummary | null>(null);
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const isActivelyEditing =
    activeScreen === 'buy' ||
    docModalStack.length > 0 ||
    quickInvoiceOpen ||
    quickVoucherState.open;
  const isActivelyEditingRef = useRef(false);
  isActivelyEditingRef.current = isActivelyEditing;

  const armBackGuard = useCallback(() => {
    if (guardArmedRef.current || allowExitRef.current) return;
    try {
      window.history.pushState({ harajGuard: true }, '');
      guardArmedRef.current = true;
    } catch {
      // Ignore history errors
    }
  }, []);

  const transitionToSnapshot = useCallback(
    (
      nextPartial: Partial<NavSnapshot>,
      options?: { pushHistory?: boolean; resetHistory?: boolean }
    ) => {
      const cur = navSnapRef.current;
      const target: NavSnapshot = {
        screen: nextPartial.screen ?? cur.screen,
        partyFilter: nextPartial.partyFilter ?? 'all',
        statementPartyName: nextPartial.statementPartyName ?? null,
        statementInitialTab: nextPartial.statementInitialTab,
        movementsDateISO: nextPartial.movementsDateISO ?? null,
        editingSessionId: nextPartial.editingSessionId ?? null,
        homeGroupModal: nextPartial.homeGroupModal ?? null,
        cashAccountId: nextPartial.cashAccountId ?? null,
      };

      if (options?.resetHistory) {
        navHistoryRef.current = [];
        setNavHistory([]);
      } else if (options?.pushHistory !== false) {
        const isSame =
          cur.screen === target.screen &&
          cur.partyFilter === target.partyFilter &&
          cur.statementPartyName === target.statementPartyName &&
          cur.statementInitialTab === target.statementInitialTab &&
          cur.movementsDateISO === target.movementsDateISO &&
          cur.editingSessionId === target.editingSessionId &&
          cur.homeGroupModal === target.homeGroupModal &&
          cur.cashAccountId === target.cashAccountId;
        if (!isSame) {
          const nextHist = [...navHistoryRef.current.slice(-29), cur];
          navHistoryRef.current = nextHist;
          setNavHistory(nextHist);
        }
      }

      armBackGuard();
      navSnapRef.current = target;
      setActiveScreen(target.screen);
      setPartyFilter(target.partyFilter);
      setStatementPartyName(target.statementPartyName);
      setStatementInitialTab(target.statementInitialTab);
      setMovementsDateISO(target.movementsDateISO);
      setEditingSessionId(target.editingSessionId);
      setHomeGroupModal(target.homeGroupModal);
      setCashAccountId(target.cashAccountId);
    },
    [armBackGuard]
  );

  const navigateScreen = useCallback(
    (next: ScreenId) => {
      if (next === 'home') {
        setDocModalStack([]);
        setQuickVoucherState({ open: false });
        setQuickInvoiceOpen(false);
        setQuickStatementOpen(false);
        setQuickCashOpen(false);
        setSearchOpen(false);
        setDrawerOpen(false);
        transitionToSnapshot(
          {
            screen: 'home',
            homeGroupModal: null,
          },
          { resetHistory: true }
        );
        return;
      }

      transitionToSnapshot({
        screen: next,
        partyFilter: next === 'parties' ? navSnapRef.current.partyFilter : 'all',
        statementPartyName: next === 'stmt' ? navSnapRef.current.statementPartyName : null,
        statementInitialTab: next === 'stmt' ? navSnapRef.current.statementInitialTab : undefined,
        movementsDateISO: next === 'movements' ? navSnapRef.current.movementsDateISO : null,
        editingSessionId: next === 'buy' ? navSnapRef.current.editingSessionId : null,
        homeGroupModal: null,
        cashAccountId: next === 'cash' ? navSnapRef.current.cashAccountId : null,
      });
    },
    [transitionToSnapshot]
  );

  const openOriginalInvoiceForEdit = useCallback(
    (sessionId: string) => {
      setDocModalStack([]);
      transitionToSnapshot({
        screen: 'buy',
        editingSessionId: sessionId,
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const openPartiesFiltered = useCallback(
    (filter: 'all' | 'overdue' | PartyType) => {
      transitionToSnapshot({
        screen: 'parties',
        partyFilter: filter,
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const openCashScreen = useCallback(
    (options?: { accountId?: string | null; openTransfer?: boolean }) => {
      setCashOpenTransfer(Boolean(options?.openTransfer));
      transitionToSnapshot({
        screen: 'cash',
        cashAccountId: options?.accountId ?? null,
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const openQuickVoucher = useCallback((partyName?: string, kind?: 'قبض' | 'صرف') => {
    armBackGuard();
    setQuickVoucherState({
      open: true,
      partyName,
      kind,
    });
  }, [armBackGuard]);

  const pushOrOpenDocModal = useCallback(
    (entry: DocModalEntry, pushOntoStack = false) => {
      armBackGuard();
      setDocModalStack((prev) => {
        if (!pushOntoStack) {
          return [entry];
        }
        const top = prev[prev.length - 1];
        if (top && top.kind === entry.kind && top.id === entry.id) {
          return prev;
        }
        return [...prev, entry];
      });
    },
    [armBackGuard]
  );

  const closeTopDocModal = useCallback(() => {
    setDocModalStack((prev) => prev.slice(0, -1));
  }, []);

  const openInvoiceModal = useCallback(
    (inv: CustomerInvoice, navIds?: string[], pushOntoStack = false) => {
      const ids =
        navIds && navIds.length > 0
          ? navIds
          : [...stateRef.current.invoices]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((i) => i.id);
      pushOrOpenDocModal({ kind: 'invoice', id: inv.id, navIds: ids }, pushOntoStack);
    },
    [pushOrOpenDocModal]
  );

  const openSessionModal = useCallback(
    (sess: SupplierSession, navIds?: string[], pushOntoStack = false) => {
      const ids =
        navIds && navIds.length > 0
          ? navIds
          : [...stateRef.current.supplierSessions]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((s) => s.id);
      pushOrOpenDocModal({ kind: 'session', id: sess.id, navIds: ids }, pushOntoStack);
    },
    [pushOrOpenDocModal]
  );

  const openVoucherModal = useCallback(
    (v: Voucher, navIds?: string[], pushOntoStack = false) => {
      const ids =
        navIds && navIds.length > 0
          ? navIds
          : [...stateRef.current.vouchers]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((item) => item.id);
      pushOrOpenDocModal({ kind: 'voucher', id: v.id, navIds: ids }, pushOntoStack);
    },
    [pushOrOpenDocModal]
  );

  const openJournalModal = useCallback(
    (entry: JournalEntry | null, navIds?: string[], pushOntoStack = false) => {
      if (entry) {
        const ids =
          navIds && navIds.length > 0
            ? navIds
            : [...(stateRef.current.journalEntries || [])]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((item) => item.id);
        pushOrOpenDocModal({ kind: 'journal', id: entry.id, navIds: ids }, pushOntoStack);
      } else {
        pushOrOpenDocModal({ kind: 'journal', id: null }, pushOntoStack);
      }
    },
    [pushOrOpenDocModal]
  );

  const openPartyStatement = useCallback(
    (partyName: string) => {
      transitionToSnapshot({
        screen: 'stmt',
        statementPartyName: partyName,
        statementInitialTab: 'custom',
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const openStatementWithOptions = useCallback(
    (options: { partyName?: string; tab?: 'remaining' | 'totals' | 'custom' }) => {
      transitionToSnapshot({
        screen: 'stmt',
        statementPartyName: options.partyName || null,
        statementInitialTab: options.tab || 'custom',
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const openMovementsForDate = useCallback(
    (dateISO: string) => {
      transitionToSnapshot({
        screen: 'movements',
        movementsDateISO: dateISO,
        homeGroupModal: null,
      });
    },
    [transitionToSnapshot]
  );

  const handleGoBack = useCallback(
    (allowExitPrompt = false): boolean => {
      const ui = uiLayersRef.current;

      if (ui.exitConfirmOpen) {
        setExitConfirmOpen(false);
        return true;
      }
      if (ui.pinUnlockPrivacy) {
        setPinModalMode(null);
        return true;
      }
      if (ui.hasCloudConflict) {
        cloudAutoSyncPausedRef.current = true;
        setCloudConflict(null);
        return true;
      }
      if (ui.hasPrintSource) {
        setPrintSource(null);
        return true;
      }
      if (ui.hasSendTarget) {
        setSendCustomerTarget(null);
        return true;
      }
      if (ui.quickVoucherOpen) {
        setQuickVoucherState({ open: false });
        return true;
      }
      if (ui.quickInvoiceOpen) {
        setQuickInvoiceOpen(false);
        return true;
      }
      if (ui.quickStatementOpen) {
        setQuickStatementOpen(false);
        return true;
      }
      if (ui.quickCashOpen) {
        setQuickCashOpen(false);
        return true;
      }
      if (ui.searchOpen) {
        setSearchOpen(false);
        return true;
      }
      if (ui.docModalCount > 0) {
        closeTopDocModal();
        return true;
      }
      if (ui.drawerOpen) {
        setDrawerOpen(false);
        return true;
      }

      const cur = navSnapRef.current;
      if (cur.screen === 'home' && cur.homeGroupModal !== null) {
        setHomeGroupModal(null);
        return true;
      }

      if (cur.screen === 'cash' && cur.cashAccountId !== null) {
        setCashAccountId(null);
        return true;
      }

      if (navHistoryRef.current.length > 0) {
        const prevSnap = navHistoryRef.current[navHistoryRef.current.length - 1];
        const nextHist = navHistoryRef.current.slice(0, -1);
        navHistoryRef.current = nextHist;
        setNavHistory(nextHist);
        navSnapRef.current = prevSnap;
        setActiveScreen(prevSnap.screen);
        setPartyFilter(prevSnap.partyFilter);
        setStatementPartyName(prevSnap.statementPartyName);
        setStatementInitialTab(prevSnap.statementInitialTab);
        setMovementsDateISO(prevSnap.movementsDateISO);
        setEditingSessionId(prevSnap.editingSessionId);
        setHomeGroupModal(prevSnap.homeGroupModal);
        setCashAccountId(prevSnap.cashAccountId);
        return true;
      }

      if (cur.screen !== 'home') {
        transitionToSnapshot({ screen: 'home', homeGroupModal: null }, { resetHistory: true });
        return true;
      }

      if (allowExitPrompt) {
        guardArmedRef.current = false;
        setExitConfirmOpen(true);
        return false;
      }
      return false;
    },
    [closeTopDocModal, transitionToSnapshot]
  );

  useEffect(() => {
    let active = true;
    Promise.all([loadAppState(), detectStorageStatus()])
      .then(([initial, status]) => {
        if (active) {
          setState(initial);
          setStorageEphemeral(!status.persistent);
          setIsAppLocked(hasPinConfigured(initial.settings) && Boolean(initial.settings.lockOnStartup));
          setPrivacyActive(Boolean(initial.settings.privacyHideProfitsDefault));
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setState(createEmptyState());
          setStorageEphemeral(true);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isFirebaseEnvironmentSupported()) {
      void testFirestoreConnection();
    }
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      if (!user) {
        checkedCloudOnUidRef.current = null;
        cloudAutoSyncPausedRef.current = false;
        setCloudConflict(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    armBackGuard();
    const onFirstGesture = () => armBackGuard();
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });

    const onPopState = () => {
      if (allowExitRef.current) return;
      guardArmedRef.current = false;
      const handled = handleGoBack(true);
      if (handled) {
        armBackGuard();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('popstate', onPopState);
    };
  }, [armBackGuard, handleGoBack]);

  const hasAnyData =
    state.invoices.length > 0 ||
    state.supplierSessions.length > 0 ||
    state.vouchers.length > 0 ||
    (state.journalEntries || []).length > 0 ||
    state.parties.length > 0;

  const currentFp = useMemo(() => computeStateFingerprint(state), [state]);
  const hasUnsavedAccountBackup = hasAnyData && backedUpFpOnExit !== currentFp;

  useEffect(() => {
    if (!hasUnsavedAccountBackup) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowExitRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedAccountBackup]);

  // Automatic backup on app exit, sleep (visibility hidden / screen off), idle (90s), and online reconnect
  useEffect(() => {
    if (!loaded) return;
    const IDLE_TIMEOUT_MS = 90_000;
    let idleTimer: number | null = null;

    const resetIdleTimer = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        void saveAutoBackupSnapshot(stateRef.current, 'idle');
      }, IDLE_TIMEOUT_MS);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void saveAppState(stateRef.current);
        void saveAutoBackupSnapshot(stateRef.current, 'sleep');
      } else {
        resetIdleTimer();
      }
    };

    const onExitSave = () => {
      void saveAppState(stateRef.current);
      void saveAutoBackupSnapshot(stateRef.current, 'exit');
    };

    const onOnlineSync = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void saveAutoBackupSnapshot(stateRef.current, 'online');
      }
    };

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    activityEvents.forEach((ev) =>
      window.addEventListener(ev, resetIdleTimer, { passive: true })
    );
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onExitSave);
    window.addEventListener('beforeunload', onExitSave);
    window.addEventListener('online', onOnlineSync);
    resetIdleTimer();
    onOnlineSync();

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      activityEvents.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onExitSave);
      window.removeEventListener('beforeunload', onExitSave);
      window.removeEventListener('online', onOnlineSync);
    };
  }, [loaded]);

  // Idle auto-lock timer
  useEffect(() => {
    if (!loaded || isAppLocked || !hasPinConfigured(state.settings)) return;
    const mins = Number(state.settings.autoLockMinutes || 0);
    if (!Number.isFinite(mins) || mins <= 0) return;
    const timeoutMs = mins * 60_000;
    let timerId: number | null = null;

    const resetLockTimer = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setIsAppLocked(true);
        setPrivacyActive(true);
      }, timeoutMs);
    };

    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetLockTimer, { passive: true }));
    resetLockTimer();

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetLockTimer));
    };
  }, [loaded, isAppLocked, state.settings.autoLockMinutes, state.settings.pinHash, state.settings.pinSalt]);

  const showCloudSyncNotice = useCallback((msg: string) => {
    setCloudSyncNotice(msg);
  }, []);

  useEffect(() => {
    if (!cloudSyncNotice) return;
    const t = window.setTimeout(() => setCloudSyncNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [cloudSyncNotice]);

  const applyRemoteCloudVault = useCallback(
    async (uid: string, liveVault: CloudVaultSummary, successMsg: string) => {
      if (cloudSyncInFlightRef.current || cloudAutoSyncPausedRef.current) return;
      const curState = stateRef.current;
      const localFp = computeStateFingerprint(curState);
      const lastCloudFp = curState.settings.lastCloudFingerprint || '';
      if (!liveVault.fingerprint || liveVault.fingerprint === localFp || liveVault.fingerprint === lastCloudFp) {
        return;
      }

      const hasLocalUnsyncedEdits =
        hasSubstantialData(curState) && lastCloudFp !== '' && localFp !== lastCloudFp;
      const hasFirstTimeLocalConflict =
        hasSubstantialData(curState) && lastCloudFp === '' && localFp !== liveVault.fingerprint;

      if (hasLocalUnsyncedEdits || hasFirstTimeLocalConflict) {
        setCloudConflictError(null);
        setCloudConflict({ liveVault, uid });
        return;
      }

      cloudSyncInFlightRef.current = true;
      try {
        const restored = await restoreCloudVault(uid, liveVault.id, stateRef.current);
        pendingRemoteVaultRef.current = null;
        setState(restored);
        void saveAppState(restored);
        showCloudSyncNotice(successMsg);
      } catch {
        // Ignore transient network errors; next snapshot/online event will retry
      } finally {
        cloudSyncInFlightRef.current = false;
      }
    },
    [showCloudSyncNotice]
  );

  // Initial check for cloud live vault difference on Google sign-in
  useEffect(() => {
    if (!loaded || !firebaseUser || !firebaseUser.emailVerified) return;
    if (!isFirebaseEnvironmentSupported()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (checkedCloudOnUidRef.current === firebaseUser.uid) return;

    checkedCloudOnUidRef.current = firebaseUser.uid;
    let cancelled = false;

    void listCloudVaults(firebaseUser.uid)
      .then((vaults) => {
        if (cancelled) return;
        const liveVault = vaults.find((v) => v.id === LIVE_VAULT_ID);
        if (!liveVault || !liveVault.fingerprint) return;
        const localFp = computeStateFingerprint(stateRef.current);
        const lastCloudFp = stateRef.current.settings.lastCloudFingerprint || '';
        if (liveVault.fingerprint === localFp || liveVault.fingerprint === lastCloudFp) return;

        if (!hasSubstantialData(stateRef.current)) {
          void applyRemoteCloudVault(
            firebaseUser.uid,
            liveVault,
            'تمت استعادة حساباتك السحابية تلقائياً'
          );
        } else {
          setCloudConflictError(null);
          setCloudConflict({ liveVault, uid: firebaseUser.uid });
        }
      })
      .catch(() => {
        // Ignore transient offline/network errors on background check
      });

    return () => {
      cancelled = true;
    };
  }, [loaded, firebaseUser, applyRemoteCloudVault]);

  // Real-time live multi-device listener (single document subscription)
  useEffect(() => {
    if (!loaded || !firebaseUser || !firebaseUser.emailVerified) return;
    if (!isFirebaseEnvironmentSupported()) return;
    if (state.settings.cloudAutoSyncEnabled === false) return;

    const uid = firebaseUser.uid;
    const unsubscribe = subscribeToLiveCloudVault(uid, (liveVault) => {
      if (!liveVault || !liveVault.fingerprint || cloudAutoSyncPausedRef.current) return;
      const curState = stateRef.current;
      const localFp = computeStateFingerprint(curState);
      const lastCloudFp = curState.settings.lastCloudFingerprint || '';
      if (liveVault.fingerprint === localFp || liveVault.fingerprint === lastCloudFp) {
        pendingRemoteVaultRef.current = null;
        return;
      }
      if (cloudSyncInFlightRef.current || isActivelyEditingRef.current) {
        pendingRemoteVaultRef.current = liveVault;
        return;
      }
      void applyRemoteCloudVault(uid, liveVault, 'تمت مزامنة التحديثات من جهاز آخر');
    });

    return () => unsubscribe();
  }, [loaded, firebaseUser, state.settings.cloudAutoSyncEnabled, applyRemoteCloudVault]);

  // Flush any queued remote multi-device update once user closes the active editor/modal
  useEffect(() => {
    if (isActivelyEditing || !firebaseUser || !firebaseUser.emailVerified) return;
    if (state.settings.cloudAutoSyncEnabled === false) return;
    const pending = pendingRemoteVaultRef.current;
    if (pending) {
      void applyRemoteCloudVault(firebaseUser.uid, pending, 'تمت مزامنة التحديثات من جهاز آخر');
    }
  }, [isActivelyEditing, firebaseUser, state.settings.cloudAutoSyncEnabled, applyRemoteCloudVault]);

  // Debounced cloud auto-sync when signed in and local changes happen
  useEffect(() => {
    if (!loaded || !firebaseUser || !firebaseUser.emailVerified) return;
    if (!isFirebaseEnvironmentSupported()) return;
    if (state.settings.cloudAutoSyncEnabled === false) return;
    if (cloudConflict || cloudAutoSyncPausedRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const targetFp = computeStateFingerprint(state);
    if (targetFp === (state.settings.lastCloudFingerprint || '')) return;

    const timer = window.setTimeout(() => {
      if (cloudSyncInFlightRef.current || cloudAutoSyncPausedRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      cloudSyncInFlightRef.current = true;
      const snapshotState = stateRef.current;
      void uploadCloudVault(snapshotState, firebaseUser, {
        vaultId: LIVE_VAULT_ID,
        vaultKind: 'live',
        title: 'المزامنة السحابية الحية',
      })
        .then((res) => {
          const latestCur = stateRef.current;
          if (computeStateFingerprint(latestCur) !== res.fingerprint) return;
          const updated: AppState = {
            ...latestCur,
            settings: {
              ...latestCur.settings,
              firebaseUid: firebaseUser.uid,
              lastCloudSyncAt: res.syncedAtISO,
              lastCloudFingerprint: res.fingerprint,
            },
          };
          setState(updated);
          void saveAppState(updated);
        })
        .catch(() => {
          // Will retry on next change or reconnect
        })
        .finally(() => {
          cloudSyncInFlightRef.current = false;
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [loaded, firebaseUser, state, cloudConflict]);

  const updateState = useCallback((next: AppState) => {
    setState(next);
    void saveAppState(next).then((ok) => {
      if (!ok) setStorageEphemeral(true);
    });
  }, []);

  const handleQuickExportHtmlWithData = async () => {
    setSavingEmbeddedHtml(true);
    try {
      await downloadOfflineHtmlFile({ embeddedState: state });
    } finally {
      setSavingEmbeddedHtml(false);
    }
  };

  const handleQuickExportJson = () => {
    const payload = buildCleanBackupJson(state);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `haraj_backup_${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setBackedUpFpOnExit(computeStateFingerprint(state));
  };

  const handleSaveBackupToAccountOnExit = async () => {
    if (exitBackupBusy) return;
    setExitBackupBusy(true);
    setExitBackupNotice(null);
    try {
      const email = (state.settings.googleBackup?.email || '').trim();
      const nowStr = new Date().toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const payload = buildCleanBackupJson(state);
      const nextState: AppState = {
        ...state,
        settings: {
          ...state.settings,
          googleBackup: {
            email: email || 'نسخة الحساب',
            lastSync: nowStr,
            cloudSnapshot: payload,
          },
        },
      };
      updateState(nextState);
      await saveAutoBackupSnapshot(nextState, 'exit', { force: true });
      setBackedUpFpOnExit(computeStateFingerprint(nextState));

      const fileName = `haraj_backup_${email ? email.split('@')[0] : 'account'}_${todayISO()}.json`;

      if (email && window.AndroidGoogleBackup?.uploadBackup) {
        try {
          window.AndroidGoogleBackup.uploadBackup(email, fileName, payload);
          setExitBackupNotice(`تم حفظ النسخة الاحتياطية على حساب (${email}) بنجاح.`);
          return;
        } catch {
          // Fall through to Share / Download
        }
      }

      try {
        const file = new File([payload], fileName, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'نسخة احتياطية - النظام المحاسبي',
            text: email ? `نسخة احتياطية لحساب ${email}` : 'نسخة احتياطية للحفظ على Google Drive',
            files: [file],
          });
          setExitBackupNotice('تم حفظ ومشاركة النسخة الاحتياطية بنجاح.');
          return;
        }
      } catch {
        // Fall back to download if user cancelled share or share not supported
      }

      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setExitBackupNotice(
        email
          ? `تم حفظ النسخة وتنزيل ملف (${fileName}) لرفعه على حساب ${email}.`
          : `تم حفظ النسخة وتنزيل الملف (${fileName}) بنجاح.`
      );
    } finally {
      setExitBackupBusy(false);
    }
  };

  const topDocModal = docModalStack.length > 0 ? docModalStack[docModalStack.length - 1] : null;
  const activeInvoice =
    topDocModal?.kind === 'invoice'
      ? state.invoices.find((i) => i.id === topDocModal.id) || null
      : null;
  const activeSession =
    topDocModal?.kind === 'session'
      ? state.supplierSessions.find((s) => s.id === topDocModal.id) || null
      : null;
  const activeVoucher =
    topDocModal?.kind === 'voucher'
      ? state.vouchers.find((v) => v.id === topDocModal.id) || null
      : null;
  const journalModalOpen = topDocModal?.kind === 'journal';
  const activeJournal =
    topDocModal?.kind === 'journal' && topDocModal.id
      ? (state.journalEntries || []).find((j) => j.id === topDocModal.id) || null
      : null;
  const editingSession = editingSessionId
    ? state.supplierSessions.find((s) => s.id === editingSessionId) || null
    : null;

  const replaceTopDocModalId = (
    kind: 'invoice' | 'session' | 'voucher' | 'journal',
    nextId: string
  ) => {
    setDocModalStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last.kind !== kind) return prev;
      return [...prev.slice(0, -1), { ...last, id: nextId }];
    });
  };

  const getNavProps = (kind: 'invoice' | 'session' | 'voucher' | 'journal', currentId: string | null | undefined) => {
    if (!currentId || !topDocModal || topDocModal.kind !== kind || !topDocModal.navIds) return {};
    const validIds = topDocModal.navIds.filter((id) => {
      if (kind === 'invoice') return state.invoices.some((x) => x.id === id);
      if (kind === 'session') return state.supplierSessions.some((x) => x.id === id);
      if (kind === 'voucher') return state.vouchers.some((x) => x.id === id);
      return (state.journalEntries || []).some((x) => x.id === id);
    });
    const idx = validIds.indexOf(currentId);
    if (idx === -1 || validIds.length <= 1) return {};
    return {
      navIndex: idx,
      navTotal: validIds.length,
      onPrev: idx > 0 ? () => replaceTopDocModalId(kind, validIds[idx - 1]) : undefined,
      onNext: idx < validIds.length - 1 ? () => replaceTopDocModalId(kind, validIds[idx + 1]) : undefined,
    };
  };

  const invoiceNavProps = getNavProps('invoice', activeInvoice?.id);
  const sessionNavProps = getNavProps('session', activeSession?.id);
  const voucherNavProps = getNavProps('voucher', activeVoucher?.id);
  const journalNavProps = getNavProps('journal', activeJournal?.id);

  const hasOpenPrintModal = Boolean(
    activeInvoice || activeSession || activeVoucher || journalModalOpen
  );

  useEffect(() => {
    document.body.classList.toggle('modal-open-print', hasOpenPrintModal);
    return () => {
      document.body.classList.remove('modal-open-print');
    };
  }, [hasOpenPrintModal]);

  useEffect(() => {
    applyTypographySettings(state.settings);
  }, [state.settings]);

  const handlePrint = (customTitle?: string) => {
    const title = customTitle || SCREEN_PRINT_TITLES[activeScreen] || 'طباعة مستند';
    const extracted = extractActivePrintableSource(title);
    setPrintSource(extracted);
  };

  // Defer comprehensive audit calculation after paint so mobile saves & taps stay instantaneous
  useEffect(() => {
    if (!loaded) {
      setAuditIssueCount(0);
      return;
    }
    const timer = window.setTimeout(() => {
      const count = runComprehensiveAudit(stateRef.current).issues.length;
      setAuditIssueCount(count);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [loaded, currentFp]);

  const pinConfigured = hasPinConfigured(state.settings);

  const handleTogglePrivacy = useCallback(() => {
    if (privacyActive && pinConfigured) {
      setPinModalMode('unlock_privacy');
      return;
    }
    setPrivacyActive((prev) => !prev);
  }, [privacyActive, pinConfigured]);

  const handleRequestUnlockPrivacy = useCallback(() => {
    if (pinConfigured) {
      setPinModalMode('unlock_privacy');
      return;
    }
    setPrivacyActive(false);
  }, [pinConfigured]);

  const handleLockAppNow = useCallback(() => {
    if (!pinConfigured) return;
    setIsAppLocked(true);
    setPrivacyActive(true);
  }, [pinConfigured]);

  const handleResolveCloudRestore = async () => {
    if (!cloudConflict || cloudConflictBusy) return;
    setCloudConflictBusy(true);
    setCloudConflictError(null);
    try {
      await saveAutoBackupSnapshot(stateRef.current, 'manual', { force: true });
      const restored = await restoreCloudVault(cloudConflict.uid, cloudConflict.liveVault.id, stateRef.current);
      cloudAutoSyncPausedRef.current = false;
      updateState(restored);
      setCloudConflict(null);
    } catch (err) {
      setCloudConflictError(err instanceof Error ? err.message : 'تعذر استعادة النسخة السحابية');
    } finally {
      setCloudConflictBusy(false);
    }
  };

  const handleResolveCloudUploadLocal = async () => {
    if (!cloudConflict || !firebaseUser || cloudConflictBusy) return;
    setCloudConflictBusy(true);
    setCloudConflictError(null);
    try {
      const res = await uploadCloudVault(stateRef.current, firebaseUser, {
        vaultId: LIVE_VAULT_ID,
        vaultKind: 'live',
        title: 'المزامنة السحابية الحية',
      });
      cloudAutoSyncPausedRef.current = false;
      updateState({
        ...stateRef.current,
        settings: {
          ...stateRef.current.settings,
          firebaseUid: firebaseUser.uid,
          lastCloudSyncAt: res.syncedAtISO,
          lastCloudFingerprint: res.fingerprint,
        },
      });
      setCloudConflict(null);
    } catch (err) {
      setCloudConflictError(err instanceof Error ? err.message : 'تعذر رفع بيانات الجهاز إلى السحابة');
    } finally {
      setCloudConflictBusy(false);
    }
  };

  if (!loaded) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 text-sm font-semibold text-slate-600">
        جاري تحميل البيانات المحاسبية...
      </div>
    );
  }

  return (
    <>
      <AppShell
        activeScreen={activeScreen}
        onNavigate={(next) => {
          if (next === 'buy') setEditingSessionId(null);
          navigateScreen(next);
        }}
        canGoBack={
          activeScreen !== 'home' ||
          homeGroupModal !== null ||
          navHistory.length > 0
        }
        onGoBack={() => void handleGoBack(false)}
        companyName={state.settings.companyName}
        logoDataUrl={state.settings.logoDataUrl}
        trashCount={getTrashCount(state)}
        auditIssueCount={auditIssueCount}
        onPrint={() => handlePrint()}
        onOpenSearch={() => {
          armBackGuard();
          setSearchOpen(true);
        }}
        onOpenQuickVoucher={() => openQuickVoucher()}
        onOpenQuickInvoice={() => {
          armBackGuard();
          setQuickInvoiceOpen(true);
        }}
        onOpenQuickJournal={() => openJournalModal(null)}
        onOpenQuickStatement={() => {
          armBackGuard();
          setQuickStatementOpen(true);
        }}
        onOpenQuickCash={() => {
          armBackGuard();
          setQuickCashOpen(true);
        }}
        quickVoucherOpen={quickVoucherState.open}
        quickInvoiceOpen={quickInvoiceOpen}
        quickJournalOpen={journalModalOpen && !activeJournal}
        quickStatementOpen={quickStatementOpen}
        quickCashOpen={quickCashOpen}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={(next) => {
          if (next) armBackGuard();
          setDrawerOpen(next);
        }}
        privacyActive={privacyActive}
        onTogglePrivacy={handleTogglePrivacy}
        isAppLockConfigured={pinConfigured}
        onLockAppNow={handleLockAppNow}
        onRequestExit={() => {
          setExitBackupNotice(null);
          setExitConfirmOpen(true);
        }}
      >
        {storageEphemeral && (
          <div className="no-print mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div className="text-xs leading-relaxed">
                  <p className="font-bold">
                    تنبيه الحفظ: المتصفح فتح الملف من مسار مؤقت لا يحتفظ بالبيانات بعد إغلاقه.
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    للاحتفاظ بعملك عند الخروج، اضغط على حفظ الصفحة مع بياناتك قبل إغلاق المتصفح، أو ثبّت التطبيق من الرابط الرئيسي للحفظ التلقائي الدائم.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingEmbeddedHtml}
                  onClick={() => void handleQuickExportHtmlWithData()}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-900 disabled:opacity-60"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>{savingEmbeddedHtml ? 'جاري الحفظ...' : 'حفظ الصفحة مع بياناتي (.html)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleQuickExportJson}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>نسخة JSON</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {activeScreen === 'home' && (
          <HomeScreen
            state={state}
            onNavigate={navigateScreen}
            onOpenParties={openPartiesFiltered}
            onOpenQuickInvoice={() => {
              armBackGuard();
              setQuickInvoiceOpen(true);
            }}
            onOpenQuickVoucher={openQuickVoucher}
            onOpenQuickJournal={() => openJournalModal(null)}
            onOpenQuickStatement={() => {
              armBackGuard();
              setQuickStatementOpen(true);
            }}
            onOpenQuickCash={() => {
              armBackGuard();
              setQuickCashOpen(true);
            }}
            onOpenSearch={() => {
              armBackGuard();
              setSearchOpen(true);
            }}
            onOpenMovementsForDate={openMovementsForDate}
            onSendCustomer={(target) => setSendCustomerTarget(target)}
            privacyActive={privacyActive}
            activeGroupModal={homeGroupModal}
            onChangeGroupModal={(next) => {
              if (next) armBackGuard();
              setHomeGroupModal(next);
            }}
          />
        )}
        {activeScreen === 'movements' && (
          <MovementsScreen
            state={state}
            initialDateISO={movementsDateISO}
            onOpenInvoice={openInvoiceModal}
            onOpenSession={openSessionModal}
            onOpenVoucher={openVoucherModal}
            onOpenJournal={(j, navIds) => openJournalModal(j, navIds)}
            onQuickAddVoucher={() => openQuickVoucher()}
            onPrint={(title) => handlePrint(title)}
          />
        )}
        {activeScreen === 'salesHub' && (
          <SalesPurchasesHubScreen
            mode="sales"
            state={state}
            onOpenInvoice={(inv) => openInvoiceModal(inv)}
            onOpenSession={(sess) => openSessionModal(sess)}
            onNavigate={navigateScreen}
            onPrint={(title) => handlePrint(title)}
            onSendCustomer={(target) => setSendCustomerTarget(target)}
          />
        )}
        {activeScreen === 'purchasesHub' && (
          <SalesPurchasesHubScreen
            mode="purchases"
            state={state}
            onOpenInvoice={(inv) => openInvoiceModal(inv)}
            onOpenSession={(sess) => openSessionModal(sess)}
            onNavigate={navigateScreen}
            onPrint={(title) => handlePrint(title)}
          />
        )}
        {activeScreen === 'buy' && (
          <SupplierBuyScreen
            state={state}
            onUpdateState={updateState}
            onBackHome={() => {
              if (navHistoryRef.current.length > 0) void handleGoBack(false);
              else navigateScreen('home');
            }}
            onOpenSession={(sess) => openSessionModal(sess)}
            onSendCustomer={(target) => setSendCustomerTarget(target)}
            editingSession={editingSession}
            onCancelEdit={() => {
              setEditingSessionId(null);
              if (navHistoryRef.current.length > 0) {
                void handleGoBack(false);
              }
            }}
            onOpenQuickVoucher={openQuickVoucher}
            onPrint={(title) => handlePrint(title)}
          />
        )}
        {activeScreen === 'stmt' && (
          <StatementScreen
            state={state}
            onUpdateState={updateState}
            onOpenInvoice={(inv) => openInvoiceModal(inv)}
            onOpenSession={(sess) => openSessionModal(sess)}
            onOpenVoucher={(v) => openVoucherModal(v)}
            onOpenJournal={(j) => openJournalModal(j)}
            initialPartyName={statementPartyName}
            initialTab={statementInitialTab}
            onPrint={(title) => handlePrint(title)}
            onSendCustomer={(target) => setSendCustomerTarget(target)}
            onOpenQuickVoucher={openQuickVoucher}
          />
        )}
        {activeScreen === 'vouch' && (
          <VoucherScreen
            state={state}
            onUpdateState={updateState}
            onBackHome={() => {
              if (navHistoryRef.current.length > 0) void handleGoBack(false);
              else navigateScreen('home');
            }}
          />
        )}
        {activeScreen === 'journal' && (
          <JournalScreen
            state={state}
            onOpenNewJournal={() => openJournalModal(null)}
            onOpenJournal={(j, navIds) => openJournalModal(j, navIds)}
            onPrint={(title) => handlePrint(title)}
          />
        )}
        {activeScreen === 'cash' && (
          <CashScreen
            state={state}
            onUpdateState={updateState}
            onOpenVoucher={(v) => openVoucherModal(v)}
            onPrint={(title) => handlePrint(title)}
            onQuickAddVoucher={() => openQuickVoucher()}
            selectedAccountId={cashAccountId}
            onSelectAccount={(id) => {
              if (id) armBackGuard();
              setCashAccountId(id);
            }}
            initialOpenTransfer={cashOpenTransfer}
            onConsumedInitialTransfer={() => setCashOpenTransfer(false)}
          />
        )}
        {activeScreen === 'reports' && (
          <ReportsScreen
            state={state}
            onOpenInvoice={(inv) => openInvoiceModal(inv)}
            onOpenSession={(sess) => openSessionModal(sess)}
            onPrint={(title) => handlePrint(title)}
            privacyActive={privacyActive}
            onRequestUnlockPrivacy={handleRequestUnlockPrivacy}
          />
        )}
        {activeScreen === 'audit' && (
          <AuditScreen
            state={state}
            onUpdateState={updateState}
            onOpenInvoice={(inv) => openInvoiceModal(inv)}
            onOpenSession={(sess) => openSessionModal(sess)}
            onOpenVoucher={(v) => openVoucherModal(v)}
            onOpenStatement={openPartyStatement}
            onBackHome={() => {
              if (navHistoryRef.current.length > 0) void handleGoBack(false);
              else navigateScreen('home');
            }}
            onPrint={(title) => handlePrint(title)}
          />
        )}
        {activeScreen === 'parties' && (
          <PartiesScreen
            state={state}
            onUpdateState={updateState}
            initialTypeFilter={partyFilter}
            onOpenStatement={openPartyStatement}
            onPrint={(title) => handlePrint(title)}
            onSendCustomer={(target) => setSendCustomerTarget(target)}
            onOpenQuickVoucher={openQuickVoucher}
          />
        )}
        {activeScreen === 'trash' && (
          <TrashScreen state={state} onUpdateState={updateState} />
        )}
        {activeScreen === 'settings' && (
          <SettingsScreen state={state} onUpdateState={updateState} firebaseUser={firebaseUser} />
        )}
      </AppShell>

      <CustomerInvoiceModal
        state={state}
        invoice={activeInvoice}
        onClose={closeTopDocModal}
        onUpdateState={updateState}
        onPrint={(title) => handlePrint(title)}
        onSendCustomer={(target) => setSendCustomerTarget(target)}
        onEditOriginalSession={openOriginalInvoiceForEdit}
        onOpenQuickVoucher={openQuickVoucher}
        onOpenLinkedSession={(sess) => openSessionModal(sess, undefined, true)}
        onOpenLinkedVoucher={(v) => openVoucherModal(v, undefined, true)}
        onOpenLinkedInvoice={(linkedInv) => openInvoiceModal(linkedInv, undefined, true)}
        privacyActive={privacyActive}
        onRequestUnlockPrivacy={handleRequestUnlockPrivacy}
        {...invoiceNavProps}
      />
      <SupplierSessionModal
        state={state}
        session={activeSession}
        onClose={closeTopDocModal}
        onUpdateState={updateState}
        onPrint={(title) => handlePrint(title)}
        onEditOriginalSession={openOriginalInvoiceForEdit}
        onOpenQuickVoucher={openQuickVoucher}
        onOpenLinkedInvoice={(inv) => openInvoiceModal(inv, undefined, true)}
        onOpenLinkedVoucher={(v) => openVoucherModal(v, undefined, true)}
        privacyActive={privacyActive}
        onRequestUnlockPrivacy={handleRequestUnlockPrivacy}
        {...sessionNavProps}
      />
      <VoucherModal
        state={state}
        voucher={activeVoucher}
        onClose={closeTopDocModal}
        onUpdateState={updateState}
        onPrint={(title) => handlePrint(title)}
        onOpenQuickVoucher={openQuickVoucher}
        onOpenLinkedInvoice={(inv) => openInvoiceModal(inv, undefined, true)}
        onOpenLinkedSession={(sess) => openSessionModal(sess, undefined, true)}
        {...voucherNavProps}
      />
      <JournalEntryModal
        open={journalModalOpen}
        state={state}
        entry={activeJournal}
        onClose={closeTopDocModal}
        onUpdateState={updateState}
        onPrint={(title) => handlePrint(title)}
        onOpenJournalList={() => navigateScreen('journal')}
        {...journalNavProps}
      />
      <PrintFallbackModal
        open={Boolean(printSource)}
        source={printSource}
        companyName={state.settings.companyName}
        logoDataUrl={state.settings.logoDataUrl}
        printFontFamily={state.settings.printFontFamily}
        defaultPrintFontSize={state.settings.printFontSize}
        onClose={() => setPrintSource(null)}
      />

      <QuickSearchModal
        open={searchOpen}
        state={state}
        onClose={() => setSearchOpen(false)}
        onSelectParty={openPartyStatement}
        onSelectInvoice={openInvoiceModal}
        onSelectSession={openSessionModal}
        onSelectVoucher={openVoucherModal}
        onSelectJournal={(j, navIds) => openJournalModal(j, navIds)}
      />

      <QuickVoucherModal
        open={quickVoucherState.open}
        state={state}
        initialKind={quickVoucherState.kind}
        initialPartyName={quickVoucherState.partyName || ''}
        onClose={() => setQuickVoucherState({ open: false })}
        onUpdateState={updateState}
        onPrintVoucher={(voucherId) => {
          const v = stateRef.current.vouchers.find((item) => item.id === voucherId);
          if (v) openVoucherModal(v);
          else pushOrOpenDocModal({ kind: 'voucher', id: voucherId });
        }}
      />

      <QuickInvoiceModal
        open={quickInvoiceOpen}
        state={state}
        onClose={() => setQuickInvoiceOpen(false)}
        onUpdateState={updateState}
        onOpenSession={(sess) => openSessionModal(sess)}
        onSendCustomer={(target) => setSendCustomerTarget(target)}
        onOpenQuickVoucher={openQuickVoucher}
        onPrint={(title) => handlePrint(title)}
      />

      <QuickStatementModal
        open={quickStatementOpen}
        state={state}
        onClose={() => setQuickStatementOpen(false)}
        onOpenStatement={openStatementWithOptions}
      />

      <QuickCashModal
        open={quickCashOpen}
        state={state}
        onClose={() => setQuickCashOpen(false)}
        onOpenCashScreen={openCashScreen}
        onOpenQuickVoucher={(kind) => openQuickVoucher(undefined, kind)}
      />

      <CustomerSendModal
        open={Boolean(sendCustomerTarget)}
        state={state}
        customerName={sendCustomerTarget?.customerName || ''}
        invoice={sendCustomerTarget?.invoice || null}
        initialFormat={sendCustomerTarget?.initialFormat || 'text'}
        onClose={() => setSendCustomerTarget(null)}
        onSavePhone={(custName, phoneVal) => {
          const clean = normalizePartyName(custName);
          const ensured = ensurePartyExists(state.parties, clean, 'عميل');
          const nextParties = ensured.parties.map((p) =>
            normalizePartyName(p.name) === clean ? { ...p, phone: phoneVal } : p
          );
          updateState({ ...state, parties: nextParties });
        }}
      />

      {cloudSyncNotice && (
        <div className="no-print pointer-events-none fixed top-[calc(4rem+env(safe-area-inset-top))] left-1/2 z-[72] -translate-x-1/2 px-3">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white shadow-lg">
            <Cloud className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap">{cloudSyncNotice}</span>
          </div>
        </div>
      )}

      {cloudConflict && (
        <div className="no-print fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/65 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="bg-gradient-to-l from-sky-700 to-blue-800 px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <Cloud className="h-5 w-5 shrink-0" />
                <div>
                  <h3 className="text-sm font-extrabold">اختلاف بين بيانات الجهاز والسحابة</h3>
                  <p className="text-[11px] text-sky-100">
                    يوجد سجل محفوظ على حسابك السحابي يختلف عن البيانات الحالية على هذا الجهاز
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="font-bold text-slate-600">بيانات هذا الجهاز</p>
                  <p className="font-num mt-1 text-slate-900">
                    الفواتير: {state.invoices.length} | المشتريات: {state.supplierSessions.length}
                  </p>
                  <p className="font-num text-slate-700">السندات: {state.vouchers.length}</p>
                </div>
                <div>
                  <p className="font-bold text-sky-800">النسخة السحابية</p>
                  <p className="font-num mt-1 text-slate-900">
                    الفواتير: {cloudConflict.liveVault.stats.invoicesCount ?? 0} | المشتريات:{' '}
                    {cloudConflict.liveVault.stats.sessionsCount ?? 0}
                  </p>
                  <p className="font-num text-slate-700">
                    السندات: {cloudConflict.liveVault.stats.vouchersCount ?? 0}
                  </p>
                </div>
              </div>

              {cloudConflictError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                  {cloudConflictError}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={cloudConflictBusy}
                  onClick={() => void handleResolveCloudRestore()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${cloudConflictBusy ? 'animate-spin' : ''}`} />
                  <span>استعادة النسخة السحابية إلى هذا الجهاز (مع حفظ نسخة أمان محلية)</span>
                </button>

                <button
                  type="button"
                  disabled={cloudConflictBusy}
                  onClick={() => void handleResolveCloudUploadLocal()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" />
                  <span>رفع بيانات هذا الجهاز واعتمادها في السحابة</span>
                </button>

                <button
                  type="button"
                  disabled={cloudConflictBusy}
                  onClick={() => {
                    cloudAutoSyncPausedRef.current = true;
                    setCloudConflict(null);
                  }}
                  className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  لاحقاً
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <AppLockModal
        open={isAppLocked}
        mode="unlock_app"
        state={state}
        onSuccess={() => setIsAppLocked(false)}
      />

      <AppLockModal
        open={!isAppLocked && pinModalMode === 'unlock_privacy'}
        mode="unlock_privacy"
        state={state}
        onSuccess={() => {
          setPrivacyActive(false);
          setPinModalMode(null);
        }}
        onCancel={() => setPinModalMode(null)}
      />

      {exitConfirmOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <LogOut className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  تنبيه قبل الخروج: حفظ نسخة احتياطية على الحساب
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {state.settings.googleBackup?.email
                    ? `يُرجى حفظ نسخة احتياطية على حساب (${state.settings.googleBackup.email}) قبل الخروج لضمان عدم ضياع أي بيانات.`
                    : 'يُفضل حفظ نسخة احتياطية من حساباتك إلى Google Drive أو هاتفك قبل الخروج.'}
                  {state.settings.googleBackup?.lastSync && (
                    <span className="mt-1 block text-[11px] font-semibold text-slate-500">
                      آخر نسخة محفوظة:{' '}
                      <span dir="ltr" className="font-num">
                        {state.settings.googleBackup.lastSync}
                      </span>
                    </span>
                  )}
                </p>
              </div>
            </div>

            {exitBackupNotice && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{exitBackupNotice}</span>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={exitBackupBusy}
                onClick={() => void handleSaveBackupToAccountOnExit()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {window.AndroidGoogleBackup?.uploadBackup ? (
                  <Cloud className="h-4 w-4" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
                <span>
                  {exitBackupBusy
                    ? 'جاري حفظ النسخة...'
                    : 'حفظ نسخة احتياطية على الحساب الآن (Drive / مشاركة / تنزيل)'}
                </span>
              </button>

              {storageEphemeral && (
                <button
                  type="button"
                  disabled={savingEmbeddedHtml}
                  onClick={() => void handleQuickExportHtmlWithData()}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <FileCode2 className="h-4 w-4" />
                  <span>
                    {savingEmbeddedHtml
                      ? 'جاري الحفظ...'
                      : 'حفظ الصفحة مع بياناتي (.html) قبل الخروج'}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExitConfirmOpen(false);
                    setExitBackupNotice(null);
                    armBackGuard();
                  }}
                  className="min-h-[42px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  البقاء في التطبيق
                </button>
                <button
                  type="button"
                  onClick={() => {
                    allowExitRef.current = true;
                    void saveAppState(stateRef.current);
                    void saveAutoBackupSnapshot(stateRef.current, 'exit');
                    setExitConfirmOpen(false);
                    window.history.back();
                  }}
                  className="min-h-[42px] rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-bold text-red-800 hover:bg-red-100"
                >
                  خروج الآن
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </>
  );
}
