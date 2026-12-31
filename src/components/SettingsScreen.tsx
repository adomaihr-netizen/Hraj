import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  EyeOff,
  FileJson,
  FolderOpen,
  KeyRound,
  Lock,
  LogOut,
  Percent,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Type,
  Unlock,
  Upload,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { DateInput } from './DateInput';
import { PWAInstallButton } from './PWAInstallButton';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type {
  AppFontOption,
  AppFontScale,
  AppState,
  HarajRoundingStep,
  PrintFontOption,
} from '../types/accounting';
import {
  APP_FONT_LABELS,
  APP_FONT_SCALE_OPTIONS,
  PRINT_FONT_LABELS,
  PRINT_FONT_SIZE_OPTIONS,
} from '../lib/typography';
import {
  createEmptyState,
  formatBalanceLabel,
  formatNum,
  getDefaultCustomerHarajPct,
  getDefaultSupplierHarajPct,
  getHarajRoundingStep,
  getPartyNetBalance,
  looseArabicIncludes,
  parseEnFloat,
  sanitizeDecimalInput,
  toEnglishDigits,
  todayISO,
} from '../lib/accounting';
import {
  executeAccountMigration,
  previewAccountMigration,
  type AccountMigrationMode,
} from '../lib/migration';
import { normalizeOrMigrateState } from '../lib/storage';
import {
  getLinkedBackupDirectoryName,
  isDirectoryPickerSupported,
  listAutoBackups,
  pickAutoBackupDirectory,
  saveAutoBackupSnapshot,
  type AutoBackupEntry,
} from '../lib/autoBackup';
import { generatePinSalt, hashPin, hasPinConfigured, verifyPin } from '../lib/security';
import {
  isFirebaseEnvironmentSupported,
  signInWithGooglePopup,
  signOutFirebase,
} from '../lib/firebase';
import {
  deleteCloudVault,
  ensureCloudUserAccount,
  listCloudVaults,
  LIVE_VAULT_ID,
  restoreCloudVault,
  uploadCloudVault,
  type CloudVaultSummary,
} from '../lib/cloudSync';

interface SettingsScreenProps {
  state: AppState;
  onUpdateState: (next: AppState) => void;
  firebaseUser?: FirebaseUser | null;
}

interface AndroidBackupBridge {
  signIn?: (email: string) => void;
  uploadBackup?: (email: string, fileName: string, dataStr: string) => void;
  restoreBackup?: (email: string, fileName?: string) => string;
  listBackups?: (email: string) => string;
}

declare global {
  interface Window {
    AndroidGoogleBackup?: AndroidBackupBridge;
  }
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  state,
  onUpdateState,
  firebaseUser = null,
}) => {

  // Branding
  const [companyName, setCompanyName] = useState(state.settings.companyName);
  const [logoDataUrl, setLogoDataUrl] = useState(state.settings.logoDataUrl);

  // Google / Cloud Backup
  const [googleEmail, setGoogleEmail] = useState(state.settings.googleBackup?.email || '');
  const [showDatedRestoreList, setShowDatedRestoreList] = useState(false);
  const [backupDateFilter, setBackupDateFilter] = useState('');
  const { isInstalled: isStandaloneApp, isFileProtocol } = usePWAInstall();

  // Paste JSON restore
  const [showPasteRestore, setShowPasteRestore] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');

  // Account Migration (Individual / All Accounts)
  const [migrationMode, setMigrationMode] = useState<AccountMigrationMode>('single');
  const [migrationPartySearch, setMigrationPartySearch] = useState('');
  const [migrationPartyName, setMigrationPartyName] = useState('');
  const [migrationCutoffDate, setMigrationCutoffDate] = useState(() => todayISO());
  const [confirmMigration, setConfirmMigration] = useState(false);
  const [migratingBusy, setMigratingBusy] = useState(false);

  // Reset confirmation (at bottom with 0000 PIN)
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetPinInput, setResetPinInput] = useState('');
  const [resetPinError, setResetPinError] = useState<string | null>(null);

  // Feedback banner
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Automatic backups on exit / sleep / idle / online
  const [autoBackups, setAutoBackups] = useState<AutoBackupEntry[]>([]);
  const [linkedDirName, setLinkedDirName] = useState<string | null>(null);
  const [confirmAutoRestoreId, setConfirmAutoRestoreId] = useState<string | null>(null);
  const [confirmCloudRestoreId, setConfirmCloudRestoreId] = useState<string | null>(null);

  // Custom Haraj rates & rounding
  const [suppRateStr, setSuppRateStr] = useState(() => String(getDefaultSupplierHarajPct(state)));
  const [custRateStr, setCustRateStr] = useState(() => String(getDefaultCustomerHarajPct(state)));
  const [roundingStep, setRoundingStep] = useState<HarajRoundingStep>(() => getHarajRoundingStep(state));

  useEffect(() => {
    setSuppRateStr(String(getDefaultSupplierHarajPct(state)));
    setCustRateStr(String(getDefaultCustomerHarajPct(state)));
    setRoundingStep(getHarajRoundingStep(state));
  }, [
    state.settings.defaultSupplierHarajPct,
    state.settings.defaultCustomerHarajPct,
    state.settings.harajRoundingStep,
  ]);

  // App PIN & Owner Privacy
  const pinConfigured = hasPinConfigured(state.settings);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmNewPinInput, setConfirmNewPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMode, setPinMode] = useState<'none' | 'set' | 'change' | 'remove'>('none');

  // Firebase Cloud Vaults
  const firebaseSupported = isFirebaseEnvironmentSupported();
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudVaults, setCloudVaults] = useState<CloudVaultSummary[]>([]);
  const [cloudVaultActionId, setCloudVaultActionId] = useState<string | null>(null);
  const [confirmVaultDeleteId, setConfirmVaultDeleteId] = useState<string | null>(null);

  const refreshCloudVaults = useCallback(async () => {
    if (!firebaseUser || !firebaseSupported) {
      setCloudVaults([]);
      return;
    }
    try {
      const list = await listCloudVaults(firebaseUser.uid);
      setCloudVaults(list);
    } catch {
      // Keep UI responsive offline
    }
  }, [firebaseUser, firebaseSupported]);

  useEffect(() => {
    void refreshCloudVaults();
  }, [refreshCloudVaults]);

  const refreshAutoBackups = async () => {
    const [items, dir] = await Promise.all([
      listAutoBackups(),
      getLinkedBackupDirectoryName(),
    ]);
    setAutoBackups(items);
    setLinkedDirName(dir);
  };

  useEffect(() => {
    void refreshAutoBackups();
    const handleOnline = () => {
      void saveAutoBackupSnapshot(state, 'online').then(() => refreshAutoBackups());
      void refreshCloudVaults();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [state, refreshCloudVaults]);

  const buildCleanBackupPayload = (targetState: AppState): string => {
    const cleanSettings = {
      ...targetState.settings,
      googleBackup: targetState.settings.googleBackup
        ? {
            email: targetState.settings.googleBackup.email,
            lastSync: targetState.settings.googleBackup.lastSync,
          }
        : undefined,
    };
    return JSON.stringify({ ...targetState, settings: cleanSettings }, null, 2);
  };

  const triggerJsonDownload = (payload: string, fileName: string) => {
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleLinkGoogleAccount = () => {
    setFeedback(null);
    const email = googleEmail.trim();
    if (!email || !email.includes('@')) {
      setFeedback({
        kind: 'error',
        text: 'الرجاء إدخال بريد إلكتروني صحيح (مثل name@gmail.com).',
      });
      return;
    }
    try {
      window.AndroidGoogleBackup?.signIn?.(email);
    } catch {
      // Ignore bridge error outside Android APK
    }
    const nextState: AppState = {
      ...state,
      settings: {
        ...state.settings,
        googleBackup: {
          ...state.settings.googleBackup,
          email,
        },
      },
    };
    onUpdateState(nextState);
    void saveAutoBackupSnapshot(nextState, 'manual', { force: true }).then(() =>
      refreshAutoBackups()
    );
    setFeedback({ kind: 'success', text: `تم ربط حساب (${email}) للنسخ الاحتياطي بنجاح.` });
  };

  const handleCloudBackup = async () => {
    setFeedback(null);
    const email = (googleEmail.trim() || state.settings.googleBackup?.email || '').trim();
    const nowStr = new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const cleanPayload = buildCleanBackupPayload(state);

    const updatedState: AppState = {
      ...state,
      settings: {
        ...state.settings,
        googleBackup: {
          email: email || 'نسخة محلية سريعة',
          lastSync: nowStr,
          cloudSnapshot: cleanPayload,
        },
      },
    };
    onUpdateState(updatedState);
    await saveAutoBackupSnapshot(updatedState, 'manual', { force: true });
    await refreshAutoBackups();

    const fileName = `haraj_backup_${(email ? email.split('@')[0] : 'cloud')}_${todayISO()}.json`;

    if (email && window.AndroidGoogleBackup?.uploadBackup) {
      try {
        window.AndroidGoogleBackup.uploadBackup(email, fileName, cleanPayload);
        setFeedback({ kind: 'success', text: `تم رفع النسخة الاحتياطية لحساب (${email}) بنجاح.` });
        return;
      } catch {
        // Continue to Web Share / download fallback
      }
    }

    try {
      const file = new File([cleanPayload], fileName, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: 'نسخة احتياطية - النظام المحاسبي',
          text: email ? `نسخة احتياطية لحساب ${email}` : 'نسخة احتياطية للنظام المحاسبي',
          files: [file],
        });
        setFeedback({ kind: 'success', text: 'تم حفظ ومشاركة النسخة الاحتياطية بنجاح.' });
        return;
      }
    } catch {
      // User cancelled share or share unsupported -> fallback to download
    }

    triggerJsonDownload(cleanPayload, fileName);
    setFeedback({
      kind: 'success',
      text: `تم حفظ النسخة الاحتياطية بتاريخ (${nowStr}) وإضافتها لقائمة الاستعادة حسب التاريخ.`,
    });
  };

  const handleRestoreDatedEntry = (entry: AutoBackupEntry) => {
    importJsonString(entry.payloadJson);
    setConfirmCloudRestoreId(null);
    setConfirmAutoRestoreId(null);
    setShowDatedRestoreList(false);
  };

  const handleRestoreLatestCloud = () => {
    setFeedback(null);
    const email = (googleEmail.trim() || state.settings.googleBackup?.email || '').trim();

    if (email && window.AndroidGoogleBackup?.restoreBackup) {
      try {
        const jsonStr = window.AndroidGoogleBackup.restoreBackup(email);
        if (jsonStr) {
          importJsonString(jsonStr);
          return;
        }
      } catch {
        // Fall back to snapshot
      }
    }

    const snap = state.settings.googleBackup?.cloudSnapshot;
    if (!snap) {
      if (autoBackups.length > 0) {
        handleRestoreDatedEntry(autoBackups[0]);
        return;
      }
      setFeedback({
        kind: 'error',
        text: 'لا توجد نسخة محفوظة بعد. اضغط أولاً على "نسخ احتياطي الآن" أو استورد ملف JSON.',
      });
      return;
    }

    try {
      const parsed = JSON.parse(snap);
      const migrated = normalizeOrMigrateState(parsed);
      onUpdateState({
        ...migrated,
        settings: {
          ...migrated.settings,
          googleBackup: state.settings.googleBackup,
        },
      });
      setCompanyName(migrated.settings.companyName);
      setLogoDataUrl(migrated.settings.logoDataUrl);
      setFeedback({
        kind: 'success',
        text: `تمت استعادة آخر نسخة محفوظة بنجاح (${migrated.parties.length} حساب، ${migrated.invoices.length} فاتورة).`,
      });
    } catch {
      setFeedback({ kind: 'error', text: 'تعذر استعادة النسخة المحفوظة.' });
    }
  };

  const handleExportJson = () => {
    const payload = buildCleanBackupPayload(state);
    triggerJsonDownload(payload, `haraj_backup_${todayISO()}.json`);
    setFeedback({ kind: 'success', text: 'تم تصدير وتنزيل ملف النسخة الاحتياطية (JSON) بنجاح.' });
  };

  const handleCopyJson = async () => {
    try {
      const payload = buildCleanBackupPayload(state);
      await navigator.clipboard.writeText(payload);
      setFeedback({ kind: 'success', text: 'تم نسخ بيانات النسخة الاحتياطية إلى الحافظة.' });
    } catch {
      setFeedback({ kind: 'error', text: 'تعذر النسخ التلقائي للحافظة، يمكنك استخدام زر التحميل.' });
    }
  };

  const importJsonString = (rawText: string) => {
    try {
      const parsed = JSON.parse(rawText);
      const migrated = normalizeOrMigrateState(parsed);
      onUpdateState(migrated);
      setCompanyName(migrated.settings.companyName);
      setLogoDataUrl(migrated.settings.logoDataUrl);
      if (migrated.settings.googleBackup?.email) {
        setGoogleEmail(migrated.settings.googleBackup.email);
      }
      setShowPasteRestore(false);
      setPasteJsonText('');
      setFeedback({
        kind: 'success',
        text: `تم استيراد النسخة الاحتياطية بنجاح (${migrated.parties.length} حساب، ${migrated.invoices.length} فاتورة عميل، ${migrated.supplierSessions.length} فاتورة مورد، ${migrated.vouchers.length} سند).`,
      });
    } catch {
      setFeedback({ kind: 'error', text: 'تعذر قراءة البيانات. تأكد من أن نص أو ملف JSON صالح.' });
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importJsonString(String(reader.result || ''));
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleSaveBranding = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateState({
      ...state,
      settings: {
        ...state.settings,
        companyName: companyName.trim() || 'النظام المحاسبي للحراج والمبيعات',
        logoDataUrl,
      },
    });
    setFeedback({ kind: 'success', text: 'تم حفظ اسم المؤسسة والشعار بنجاح.' });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setFeedback({ kind: 'error', text: 'حجم الشعار كبير جداً، الرجاء اختيار صورة أقل من 1.5 ميجابايت.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Account Migration logic
  const filteredMigrationParties = useMemo(() => {
    return state.parties
      .filter((p) =>
        migrationPartySearch.trim() ? looseArabicIncludes(p.name, migrationPartySearch) : true
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [state.parties, migrationPartySearch]);

  const migrationPreview = useMemo(
    () =>
      previewAccountMigration(state, {
        mode: migrationMode,
        cutoffDate: migrationCutoffDate || todayISO(),
        partyName: migrationMode === 'single' ? migrationPartyName : undefined,
      }),
    [state, migrationMode, migrationCutoffDate, migrationPartyName]
  );

  const handleExecuteMigration = async (downloadArchiveFirst: boolean) => {
    if (migratingBusy) return;
    if (migrationMode === 'single' && !migrationPartyName.trim()) {
      setFeedback({ kind: 'error', text: 'الرجاء اختيار الحساب المراد ترحيله أولاً.' });
      return;
    }
    if (migrationPreview.totalRecordsToArchive === 0) {
      setFeedback({
        kind: 'error',
        text: 'لا توجد فواتير أو توريدات أو سندات قبل هذا التاريخ للترحيل.',
      });
      setConfirmMigration(false);
      return;
    }

    setMigratingBusy(true);
    try {
      await saveAutoBackupSnapshot(state, 'pre_migration', { force: true });
      if (downloadArchiveFirst) {
        const archivePayload = buildCleanBackupPayload(state);
        const suffix =
          migrationMode === 'single' ? migrationPartyName.trim() : 'all_accounts';
        triggerJsonDownload(
          archivePayload,
          `haraj_archive_${suffix}_${migrationCutoffDate}.json`
        );
      }

      const migratedState = executeAccountMigration(state, {
        mode: migrationMode,
        cutoffDate: migrationCutoffDate || todayISO(),
        partyName: migrationMode === 'single' ? migrationPartyName : undefined,
      });

      onUpdateState(migratedState);
      await saveAutoBackupSnapshot(migratedState, 'manual', { force: true });
      await refreshAutoBackups();
      setConfirmMigration(false);

      setFeedback({
        kind: 'success',
        text:
          migrationMode === 'single'
            ? `تم ترحيل حساب (${migrationPartyName}) حتى تاريخ ${migrationCutoffDate} بنجاح (${migrationPreview.totalRecordsToArchive} حركة أُغلقت في الرصيد الافتتاحي مع ثبات الصندوق).`
            : `تم الترحيل الشامل لجميع الحسابات حتى تاريخ ${migrationCutoffDate} بنجاح (تمت أرشفة ${migrationPreview.totalRecordsToArchive} مستند وتثبيت الأرصدة بدقة 100%).`,
      });
    } finally {
      setMigratingBusy(false);
    }
  };

  // Reset all accounts guarded by PIN 0000
  const handleResetAll = async () => {
    const cleanPin = toEnglishDigits(resetPinInput).trim();
    if (cleanPin !== '0000') {
      setResetPinError('رمز التأكيد غير صحيح. أدخل 0000 للمتابعة.');
      return;
    }
    setResetPinError(null);
    await saveAutoBackupSnapshot(state, 'pre_repair', { force: true });
    const fresh = createEmptyState();
    fresh.settings = {
      ...state.settings,
      companyName: companyName.trim() || fresh.settings.companyName,
      logoDataUrl,
      googleBackup: state.settings.googleBackup,
    };
    onUpdateState(fresh);
    await refreshAutoBackups();
    setConfirmReset(false);
    setResetPinInput('');
    setFeedback({ kind: 'success', text: 'تم تصفير جميع الفواتير والسندات والحسابات بنجاح.' });
  };

  // Dated backups filtered by selected date (for both Cloud & Auto backup lists)
  const datedBackups = useMemo(() => {
    if (!backupDateFilter) return autoBackups;
    return autoBackups.filter((entry) => entry.createdAtISO.startsWith(backupDateFilter));
  }, [autoBackups, backupDateFilter]);

  const googleInfo = state.settings.googleBackup;
  const currentAppFont = state.settings.appFontFamily || 'cairo';
  const currentAppScale = state.settings.appFontScale || 'normal';
  const currentPrintFont = state.settings.printFontFamily || 'cairo';
  const currentPrintSize = Number(state.settings.printFontSize) || 13;

  const updateTypography = (patch: Partial<AppState['settings']>, msg: string) => {
    onUpdateState({
      ...state,
      settings: {
        ...state.settings,
        ...patch,
      },
    });
    setFeedback({ kind: 'success', text: msg });
  };

  const formatEntryTimestamp = (iso: string) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  };

  const handleSaveRates = (e: React.FormEvent) => {
    e.preventDefault();
    const suppPct = Math.min(50, Math.max(0, parseEnFloat(suppRateStr)));
    const custPct = Math.min(50, Math.max(0, parseEnFloat(custRateStr)));
    onUpdateState({
      ...state,
      settings: {
        ...state.settings,
        defaultSupplierHarajPct: suppPct,
        defaultCustomerHarajPct: custPct,
        harajRoundingStep: roundingStep,
        allowCustomInvoiceRates: false,
      },
    });
    setFeedback({
      kind: 'success',
      text: `تم حفظ إعدادات الحراج (المورد ${suppPct}% · العميل ${custPct}% · ${
        roundingStep === 1 ? 'بدون تقريب' : `تقريب ${roundingStep}`
      }) بنجاح.`,
    });
  };

  const handleSavePinAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinBusy) return;
    setFeedback(null);
    setPinBusy(true);
    try {
      if (pinConfigured) {
        const validCurrent = await verifyPin(toEnglishDigits(currentPinInput).trim(), state.settings);
        if (!validCurrent) {
          setFeedback({ kind: 'error', text: 'الرمز السري الحالي غير صحيح.' });
          return;
        }
      }

      if (pinMode === 'remove') {
        onUpdateState({
          ...state,
          settings: {
            ...state.settings,
            pinHash: undefined,
            pinSalt: undefined,
            lockOnStartup: false,
            autoLockMinutes: 0,
          },
        });
        setCurrentPinInput('');
        setNewPinInput('');
        setConfirmNewPinInput('');
        setPinMode('none');
        setFeedback({ kind: 'success', text: 'تم إزالة قفل الرمز السري من التطبيق بنجاح.' });
        return;
      }

      const cleanNew = toEnglishDigits(newPinInput).trim();
      const cleanConfirm = toEnglishDigits(confirmNewPinInput).trim();
      if (!/^\d{4,6}$/.test(cleanNew)) {
        setFeedback({ kind: 'error', text: 'يجب أن يتكون الرمز السري من 4 إلى 6 أرقام فقط.' });
        return;
      }
      if (cleanNew !== cleanConfirm) {
        setFeedback({ kind: 'error', text: 'الرمز السري الجديد وتأكيده غير متطابقين.' });
        return;
      }
      const salt = generatePinSalt();
      const hash = await hashPin(cleanNew, salt);
      onUpdateState({
        ...state,
        settings: {
          ...state.settings,
          pinSalt: salt,
          pinHash: hash,
          lockOnStartup: true,
        },
      });
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmNewPinInput('');
      setPinMode('none');
      setFeedback({
        kind: 'success',
        text: pinConfigured ? 'تم تحديث الرمز السري للتطبيق بنجاح.' : 'تم تفعيل قفل التطبيق بالرمز السري بنجاح.',
      });
    } finally {
      setPinBusy(false);
    }
  };

  const formatCloudErrorMessage = (err: unknown, fallback: string): string => {
    const rawMsg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
    let detail = rawMsg;
    if (rawMsg.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawMsg) as { error?: string; operationType?: string };
        if (parsed?.error) detail = parsed.error;
      } catch {
        // Keep rawMsg when not valid JSON
      }
    }
    const lower = detail.toLowerCase();
    if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
      return 'تعذر إتمام المزامنة بسبب صلاحيات الوصول السحابي. تأكد من تسجيل الدخول بحساب Google الموثق وأعد المحاولة.';
    }
    if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
      return 'تعذر الوصول إلى الخدمة السحابية حالياً، ويعمل التطبيق على جهازك بشكل طبيعي.';
    }
    if (lower.includes('popup-closed-by-user')) {
      return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
    }
    if (lower.includes('unauthenticated') || lower.includes('auth')) {
      return 'يرجى تسجيل الدخول بحساب Google مرة أخرى للمتابعة.';
    }
    if (detail && !detail.trim().startsWith('{') && detail.length <= 180) {
      return detail;
    }
    return fallback;
  };

  const handleGoogleFirebaseSignIn = async () => {
    if (cloudBusy) return;
    setFeedback(null);
    setCloudBusy(true);
    try {
      const user = await signInWithGooglePopup();
      await ensureCloudUserAccount(user);
      const userEmail = user.email || state.settings.googleBackup?.email || '';
      onUpdateState({
        ...state,
        settings: {
          ...state.settings,
          firebaseUid: user.uid,
          cloudAutoSyncEnabled: state.settings.cloudAutoSyncEnabled !== false,
          googleBackup: {
            ...state.settings.googleBackup,
            email: userEmail,
          },
        },
      });
      setGoogleEmail(userEmail);
      const list = await listCloudVaults(user.uid);
      setCloudVaults(list);
      setFeedback({
        kind: 'success',
        text: `تم تسجيل الدخول السحابي بحساب (${userEmail}) بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatCloudErrorMessage(err, 'تعذر تسجيل الدخول عبر Google.'),
      });
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudUpload = async (vaultKind: 'live' | 'snapshot') => {
    if (!firebaseUser || cloudBusy) return;
    setFeedback(null);
    setCloudBusy(true);
    try {
      const res = await uploadCloudVault(state, firebaseUser, {
        vaultId: vaultKind === 'live' ? LIVE_VAULT_ID : undefined,
        vaultKind,
        title: vaultKind === 'live' ? 'المزامنة السحابية الحية' : `لقطة سحابية ${todayISO()}`,
      });
      onUpdateState({
        ...state,
        settings: {
          ...state.settings,
          firebaseUid: firebaseUser.uid,
          lastCloudSyncAt: res.syncedAtISO,
          lastCloudFingerprint: res.fingerprint,
          googleBackup: {
            ...state.settings.googleBackup,
            email: firebaseUser.email || state.settings.googleBackup?.email || '',
            lastSync: formatEntryTimestamp(res.syncedAtISO),
          },
        },
      });
      await refreshCloudVaults();
      setFeedback({
        kind: 'success',
        text:
          vaultKind === 'live'
            ? 'تمت مزامنة ورفع نسخة التطبيق إلى السحابة بنجاح.'
            : 'تم حفظ لقطة سحابية مؤرخة جديدة في حسابك بنجاح.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatCloudErrorMessage(err, 'تعذر الرفع إلى السحابة.'),
      });
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudVaultRestore = async (vault: CloudVaultSummary) => {
    if (!firebaseUser || cloudBusy) return;
    setFeedback(null);
    setCloudBusy(true);
    try {
      await saveAutoBackupSnapshot(state, 'pre_repair', { force: true });
      const restored = await restoreCloudVault(firebaseUser.uid, vault.id, state);
      onUpdateState(restored);
      setCompanyName(restored.settings.companyName);
      setLogoDataUrl(restored.settings.logoDataUrl);
      setCloudVaultActionId(null);
      setFeedback({
        kind: 'success',
        text: `تمت استعادة النسخة السحابية (${vault.title}) بنجاح (${restored.invoices.length} فاتورة، ${restored.vouchers.length} سند).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatCloudErrorMessage(err, 'تعذر استعادة النسخة السحابية.'),
      });
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudVaultDelete = async (vaultId: string) => {
    if (!firebaseUser || cloudBusy) return;
    setCloudBusy(true);
    try {
      await deleteCloudVault(firebaseUser.uid, vaultId);
      setConfirmVaultDeleteId(null);
      await refreshCloudVaults();
      setFeedback({ kind: 'success', text: 'تم حذف اللقطة السحابية بنجاح.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatCloudErrorMessage(err, 'تعذر حذف اللقطة السحابية.'),
      });
    } finally {
      setCloudBusy(false);
    }
  };

  const lastYearEndISO = `${new Date().getFullYear() - 1}-12-31`;

  return (
    <div className="space-y-5 pb-6">
      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
            {feedback.text}
          </span>
        </div>
      )}

      {/* Standalone Independent App Mode */}
      {!isFileProtocol && (
        <div className="rounded-xl border border-blue-200 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  التشغيل كتطبيق مستقل (بدون متصفح)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {isStandaloneApp
                    ? 'التطبيق يعمل الآن بشكل مستقل بالكامل على جهازك بدون فتح المتصفح.'
                    : 'ثبّت التطبيق على الشاشة الرئيسية ليفتح مباشرة كتطبيق مستقل بدون شريط المتصفح وعلى أي جهاز.'}
                </p>
              </div>
            </div>
            {isStandaloneApp ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                <span>يعمل كتطبيق مستقل</span>
              </span>
            ) : (
              <div className="shrink-0 sm:min-w-[230px]">
                <PWAInstallButton
                  fullWidth
                  label="تثبيت وفتح كتطبيق مستقل"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Custom Haraj Rates & Rounding */}
      <form onSubmit={handleSaveRates} className="rounded-xl border border-blue-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Percent className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="text-base font-bold text-slate-900">تخصيص نسب الحراج والعمولات والتقريب</h2>
            <p className="text-xs text-slate-500">
              حدّد النسب الافتراضية للموردين والعملاء وطريقة تقريب المبالغ (تُطبَّق على العمليات الجديدة مع الحفاظ على دقة الفواتير السابقة).
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              نسبة عمولة المورد الافتراضية (%)
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={suppRateStr}
              onChange={(e) => setSuppRateStr(sanitizeDecimalInput(e.target.value))}
              className="font-num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              نسبة عمولة العميل الافتراضية (%)
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={custRateStr}
              onChange={(e) => setCustRateStr(sanitizeDecimalInput(e.target.value))}
              className="font-num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              درجة التقريب (الجبر)
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {([
                { v: 100 as const, label: 'فئة 100' },
                { v: 50 as const, label: 'فئة 50' },
                { v: 1 as const, label: 'بدون' },
              ]).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setRoundingStep(opt.v)}
                  className={`min-h-[36px] rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                    roundingStep === opt.v
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-3">
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800"
          >
            حفظ النسب والتقريب
          </button>
        </div>
      </form>

      {/* App Lock PIN & Owner Privacy */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">قفل التطبيق ووضع الخصوصية (PIN)</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                احمِ التطبيق برمز سري وأخفِ صافي الأرباح وتفاصيل المالك عن الشاشة عند العمل أمام العملاء.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
              pinConfigured
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {pinConfigured ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            <span>{pinConfigured ? 'مفعّل برمز سري' : 'غير مفعّل'}</span>
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {!pinConfigured ? (
            <button
              type="button"
              onClick={() => setPinMode(pinMode === 'set' ? 'none' : 'set')}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>تعيين رمز سري للتطبيق (4–6 أرقام)</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setPinMode(pinMode === 'change' ? 'none' : 'change')}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>تغيير الرمز السري</span>
              </button>
              <button
                type="button"
                onClick={() => setPinMode(pinMode === 'remove' ? 'none' : 'remove')}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-800 hover:bg-red-100"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>إلغاء القفل</span>
              </button>
            </>
          )}
        </div>

        {pinMode !== 'none' && (
          <form
            onSubmit={(e) => void handleSavePinAction(e)}
            className="mt-3 space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3.5"
          >
            {pinConfigured && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  الرمز السري الحالي
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  value={currentPinInput}
                  onChange={(e) => setCurrentPinInput(toEnglishDigits(e.target.value).replace(/\D/g, ''))}
                  placeholder="****"
                  className="font-num w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-sm font-bold tracking-widest"
                />
              </div>
            )}
            {pinMode !== 'remove' && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    الرمز السري الجديد (4 إلى 6 أرقام)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(toEnglishDigits(e.target.value).replace(/\D/g, ''))}
                    placeholder="****"
                    className="font-num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-sm font-bold tracking-widest"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    تأكيد الرمز السري
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={confirmNewPinInput}
                    onChange={(e) =>
                      setConfirmNewPinInput(toEnglishDigits(e.target.value).replace(/\D/g, ''))
                    }
                    placeholder="****"
                    className="font-num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-sm font-bold tracking-widest"
                  />
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={pinBusy}
                className="min-h-[40px] rounded-lg bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {pinMode === 'remove' ? 'تأكيد إلغاء القفل' : 'حفظ الرمز السري'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinMode('none');
                  setCurrentPinInput('');
                  setNewPinInput('');
                  setConfirmNewPinInput('');
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800">
            <span className="flex items-center gap-1.5">
              <EyeOff className="h-4 w-4 text-amber-700" />
              <span>إخفاء الأرباح وتفاصيل المالك افتراضياً عند الفتح</span>
            </span>
            <input
              type="checkbox"
              checked={Boolean(state.settings.privacyHideProfitsDefault)}
              onChange={(e) =>
                onUpdateState({
                  ...state,
                  settings: {
                    ...state.settings,
                    privacyHideProfitsDefault: e.target.checked,
                  },
                })
              }
              className="h-4 w-4 accent-amber-700"
            />
          </label>

          {pinConfigured && (
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800">
              <span className="flex items-center gap-1.5">
                <Lock className="h-4 w-4 text-slate-700" />
                <span>طلب الرمز السري عند تشغيل التطبيق</span>
              </span>
              <input
                type="checkbox"
                checked={Boolean(state.settings.lockOnStartup)}
                onChange={(e) =>
                  onUpdateState({
                    ...state,
                    settings: {
                      ...state.settings,
                      lockOnStartup: e.target.checked,
                    },
                  })
                }
                className="h-4 w-4 accent-slate-900"
              />
            </label>
          )}
        </div>

        {pinConfigured && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-bold text-slate-700">القفل التلقائي عند عدم الاستخدام:</span>
            <div className="flex flex-wrap gap-1">
              {[
                { m: 0, label: 'إيقاف' },
                { m: 1, label: 'دقيقة' },
                { m: 5, label: '5 دقائق' },
                { m: 15, label: '15 دقيقة' },
                { m: 30, label: '30 دقيقة' },
              ].map((opt) => (
                <button
                  key={opt.m}
                  type="button"
                  onClick={() =>
                    onUpdateState({
                      ...state,
                      settings: { ...state.settings, autoLockMinutes: opt.m },
                    })
                  }
                  className={`rounded-lg px-2.5 py-1 font-bold transition-colors ${
                    (state.settings.autoLockMinutes || 0) === opt.m
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Local & Paste JSON Backup + Restore */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <FileJson className="h-5 w-5 text-teal-700" />
          <div>
            <h2 className="text-base font-bold text-slate-900">النسخ الاحتياطي والاستعادة (JSON)</h2>
            <p className="text-xs text-slate-500">
              احفظ نسخة كاملة من جميع الفواتير والسندات والحسابات أو استعدها في أي وقت.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Download className="h-4 w-4" />
            <span>تحميل نسخة احتياطية JSON</span>
          </button>

          <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-teal-700 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100">
            <Upload className="h-4 w-4" />
            <span>استيراد ملف نسخة احتياطية</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleCopyJson}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Copy className="h-4 w-4" />
            <span>نسخ نص النسخة الاحتياطية</span>
          </button>
        </div>

        <div className="mt-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setShowPasteRestore(!showPasteRestore)}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            {showPasteRestore ? 'إخفاء خانة لصق النسخة' : 'أو استعادة بلصق نص النسخة الاحتياطية (JSON)'}
          </button>
        </div>

        {showPasteRestore && (
          <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <textarea
              rows={4}
              dir="ltr"
              value={pasteJsonText}
              onChange={(e) => setPasteJsonText(e.target.value)}
              placeholder='الصق محتوى ملف النسخة الاحتياطية {"version": 2, ...} هنا'
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs font-mono"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => importJsonString(pasteJsonText)}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
              >
                اعتماد واستعادة البيانات
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPasteRestore(false);
                  setPasteJsonText('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Account Migration (Individual / All Accounts) */}
      <div className="rounded-xl border border-blue-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <Archive className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                ترحيل الحسابات (أرشفة الفترات السابقة)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                رحّل الفواتير والسندات القديمة إلى أرصدة افتتاحية صافية لحساب واحد أو لكل الحسابات، ليظل التطبيق خفيفاً وسريعاً عبر السنوات مع ثبات أرصدة العملاء والموردين والصناديق بنسبة 100%.
              </p>
            </div>
          </div>
        </div>

        {/* Mode Toggle: Single vs All */}
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMigrationMode('single');
              setConfirmMigration(false);
            }}
            className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
              migrationMode === 'single'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white/70'
            }`}
          >
            ترحيل حساب فردي
          </button>
          <button
            type="button"
            onClick={() => {
              setMigrationMode('all');
              setConfirmMigration(false);
            }}
            className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
              migrationMode === 'all'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white/70'
            }`}
          >
            ترحيل شامل لكل الحسابات
          </button>
        </div>

        {/* Account Selector (for Single Mode) & Cutoff Date */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {migrationMode === 'single' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                اختر الحساب المراد ترحيله
              </label>
              <input
                type="text"
                value={migrationPartySearch}
                onChange={(e) => setMigrationPartySearch(e.target.value)}
                placeholder="ابحث عن اسم عميل أو مورد..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              <select
                value={migrationPartyName}
                onChange={(e) => {
                  setMigrationPartyName(e.target.value);
                  setConfirmMigration(false);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">-- اختر حساباً --</option>
                {filteredMigrationParties.map((p) => {
                  const bal = getPartyNetBalance(state, p.name);
                  return (
                    <option key={p.id} value={p.name}>
                      {p.name} ({p.type}) — {formatBalanceLabel(bal)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className={migrationMode === 'all' ? 'sm:col-span-2' : ''}>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              ترحيل كل السجلات حتى تاريخ (شامل هذا التاريخ)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <DateInput
                value={migrationCutoffDate}
                onChange={(val) => {
                  setMigrationCutoffDate(val || todayISO());
                  setConfirmMigration(false);
                }}
                ariaLabel="تاريخ ترحيل الحسابات"
                className="font-num min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900"
              />
              <button
                type="button"
                onClick={() => {
                  setMigrationCutoffDate(lastYearEndISO);
                  setConfirmMigration(false);
                }}
                className="font-num min-h-[40px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                نهاية {new Date().getFullYear() - 1}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMigrationCutoffDate(todayISO());
                  setConfirmMigration(false);
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                حتى اليوم
              </button>
            </div>
          </div>
        </div>

        {/* Live Migration Impact Preview */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div className="font-bold text-slate-900">
            معاينة عملية الترحيل{' '}
            {migrationMode === 'single'
              ? migrationPartyName
                ? `لحساب: ${migrationPartyName}`
                : '(اختر حساباً للمعاينة)'
              : 'الشاملة لكل الحسابات'}
          </div>
          <div className="font-num mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <div className="text-[11px] text-slate-500">فواتير العملاء</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatNum(migrationPreview.invoicesToArchive)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <div className="text-[11px] text-slate-500">فواتير الموردين</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatNum(migrationPreview.sessionsToArchive)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <div className="text-[11px] text-slate-500">السندات</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatNum(migrationPreview.vouchersToArchive)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <div className="text-[11px] text-slate-500">
                {migrationMode === 'single' ? 'الرصيد الصافي المرحلة إليه' : 'الحسابات المتأثرة'}
              </div>
              <div className="mt-0.5 text-sm font-bold text-blue-800">
                {migrationMode === 'single' && migrationPreview.partyCurrentBalance !== undefined
                  ? formatBalanceLabel(migrationPreview.partyCurrentBalance)
                  : formatNum(migrationPreview.affectedPartiesCount)}
              </div>
            </div>
          </div>
          {migrationPreview.cashRolloverByCurrency.length > 0 && (
            <div className="font-num mt-2 text-[11px] text-slate-600">
              صافي أثر الصناديق المرحل للأرصدة الافتتاحية:{' '}
              {migrationPreview.cashRolloverByCurrency
                .map((c) => `${formatNum(c.netDelta)} ${c.currency}`)
                .join(' · ')}
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={
              migrationPreview.totalRecordsToArchive === 0 ||
              (migrationMode === 'single' && !migrationPartyName)
            }
            onClick={() => setConfirmMigration((v) => !v)}
            className="flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Archive className="h-4 w-4" />
            <span>
              {migrationMode === 'single' ? 'ترحيل الحساب المحدد' : 'ترحيل جميع الحسابات'}
            </span>
          </button>
        </div>

        {confirmMigration && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5">
            <p className="text-xs font-bold text-amber-950">
              تأكيد ترحيل {formatNum(migrationPreview.totalRecordsToArchive)} مستند حتى تاريخ{' '}
              <span dir="ltr" className="font-num">
                {migrationCutoffDate}
              </span>
              ؟
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
              سيقوم التطبيق بحفظ نسخة احتياطية كاملة تلقائياً قبل الترحيل، ثم نقل صافي الأرصدة إلى الرصيد الافتتاحي للحسابات والصناديق وحذف التفاصيل الأقدم لتسريع التطبيق.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={migratingBusy}
                onClick={() => void handleExecuteMigration(true)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تنزيل أرشيف JSON ثم الترحيل</span>
              </button>
              <button
                type="button"
                disabled={migratingBusy}
                onClick={() => void handleExecuteMigration(false)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{migratingBusy ? 'جاري الترحيل...' : 'حفظ نسخة أمان وتنفيذ الترحيل'}</span>
              </button>
              <button
                type="button"
                disabled={migratingBusy}
                onClick={() => setConfirmMigration(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Automatic Backup on Exit, Sleep & Online */}
      <div className="rounded-xl border border-emerald-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                النسخ الاحتياطي التلقائي عند العمل والخروج والسكون
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                يحفظ التطبيق نسخة احتياطية مؤرخة تلقائياً أثناء العمل، وعند الإغلاق والسكون والخمول.
              </p>
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900">
            <input
              type="checkbox"
              checked={state.settings.autoBackupEnabled !== false}
              onChange={(e) => {
                const enabled = e.target.checked;
                onUpdateState({
                  ...state,
                  settings: {
                    ...state.settings,
                    autoBackupEnabled: enabled,
                  },
                });
                setFeedback({
                  kind: 'success',
                  text: enabled
                    ? 'تم تفعيل النسخ الاحتياطي التلقائي عند العمل والخروج والسكون.'
                    : 'تم إيقاف النسخ الاحتياطي التلقائي مؤقتاً.',
                });
              }}
              className="h-4 w-4 accent-emerald-700"
            />
            <span>{state.settings.autoBackupEnabled !== false ? 'مفعّل تلقائياً' : 'متوقف'}</span>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              void saveAutoBackupSnapshot(state, 'manual', { force: true }).then(() => {
                void refreshAutoBackups();
                setFeedback({ kind: 'success', text: 'تم حفظ نسخة احتياطية مؤرخة في السجل بنجاح.' });
              });
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>حفظ لقطة الآن</span>
          </button>

          {isDirectoryPickerSupported() && (
            <button
              type="button"
              onClick={() => {
                void pickAutoBackupDirectory()
                  .then((name) => {
                    if (name) {
                      setLinkedDirName(name);
                      void saveAutoBackupSnapshot(state, 'manual', { force: true });
                      setFeedback({
                        kind: 'success',
                        text: `تم ربط مجلد (${name}) للحفظ التلقائي المباشر عند الخروج أو الحفظ.`,
                      });
                    }
                  })
                  .catch(() => {
                    // User cancelled directory picker
                  });
              }}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-700" />
              <span>
                {linkedDirName
                  ? `المجلد المربوط: ${linkedDirName}`
                  : 'اختيار مجلد حفظ تلقائي بالجهاز (اختياري)'}
              </span>
            </button>
          )}
        </div>

        {/* Date filter for automatic snapshots */}
        {autoBackups.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 font-bold text-slate-700">
              <Calendar className="h-3.5 w-3.5 text-blue-700" />
              <span>تصفية النسخ حسب التاريخ ({datedBackups.length} ملف):</span>
            </span>
            <div className="flex items-center gap-1.5">
              <DateInput
                value={backupDateFilter}
                onChange={setBackupDateFilter}
                allowClear
                ariaLabel="تصفية النسخ حسب التاريخ"
                className="font-num min-h-[36px] min-w-[140px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              />
              {backupDateFilter && (
                <button
                  type="button"
                  onClick={() => setBackupDateFilter('')}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  عرض الكل
                </button>
              )}
            </div>
          </div>
        )}

        {datedBackups.length === 0 ? (
          <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
            {backupDateFilter
              ? 'لا توجد نسخ احتياطية محفوظة في هذا التاريخ.'
              : 'لا توجد لقطات نسخ تلقائي محفوظة بعد — سيتم حفظ أول نسخة تلقائياً أثناء العمل أو التصغير والخروج.'}
          </p>
        ) : (
          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pl-0.5">
            {datedBackups.map((entry) => {
              const dateLabel = formatEntryTimestamp(entry.createdAtISO);
              const isConfirming = confirmAutoRestoreId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                        <span>{entry.label}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span dir="ltr" className="font-num text-[11px] text-blue-700">
                          {dateLabel}
                        </span>
                      </div>
                      <div className="font-num mt-0.5 text-[11px] text-slate-600">
                        {entry.partiesCount} حساب · {entry.invoicesCount} فاتورة ·{' '}
                        {entry.sessionsCount} توريد · {entry.vouchersCount} سند
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAutoRestoreId(isConfirming ? null : entry.id)
                        }
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                      >
                        استعادة
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerJsonDownload(
                            entry.payloadJson,
                            `haraj_backup_${entry.createdAtISO.slice(0, 10)}.json`
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        تنزيل
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const file = new File(
                            [entry.payloadJson],
                            `haraj_backup_${entry.createdAtISO.slice(0, 10)}.json`,
                            { type: 'application/json' }
                          );
                          if (navigator.canShare && navigator.canShare({ files: [file] })) {
                            void navigator.share({ title: 'نسخة احتياطية', files: [file] }).catch(() => {});
                          } else {
                            triggerJsonDownload(
                              entry.payloadJson,
                              `haraj_backup_${entry.createdAtISO.slice(0, 10)}.json`
                            );
                          }
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        مشاركة
                      </button>
                    </div>
                  </div>

                  {isConfirming && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
                      <span className="font-bold text-amber-900">
                        استعادة نسخة ({dateLabel}) واستبدال البيانات الحالية؟
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRestoreDatedEntry(entry)}
                          className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                        >
                          تأكيد الاستعادة
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAutoRestoreId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Cloud / Google Account Firebase Sync & Dated File Restore */}
      <div className="rounded-xl border border-teal-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                حساب Google والمزامنة السحابية الآمنة
              </h2>
              <p className="text-xs text-slate-500">
                تعمل جميع بياناتك محلياً بسرعة عالية، ويمكنك مزامنة خزينتك السحابية بحساب Google للوصول إليها واستعادتها من أي جهاز.
              </p>
            </div>
          </div>
        </div>

        {/* Firebase Google Auth & Vaults */}
        <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
          {!firebaseSupported ? (
            <p className="text-xs font-semibold text-amber-900">
              تعمل النسخ الاحتياطية المحلية وملفات JSON بكامل طاقتها. المزامنة السحابية المباشرة عبر Google متاحة عند فتح التطبيق عبر الرابط السحابي أو التطبيق المثبت.
            </p>
          ) : !firebaseUser ? (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-700">
                <strong className="block text-sm text-slate-900">الربط المباشر بحساب Google (السحابة الآمنة)</strong>
                <span>سجّل الدخول بحساب Google لمزامنة الفواتير والأرصدة تلقائياً وحفظ لقطات سحابية محمية.</span>
              </div>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={() => void handleGoogleFirebaseSignIn()}
                className="flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Cloud className="h-4 w-4" />
                <span>{cloudBusy ? 'جاري الاتصال...' : 'تسجيل الدخول بحساب Google'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  {firebaseUser.photoURL && (
                    <img
                      src={firebaseUser.photoURL}
                      alt={firebaseUser.displayName || 'حساب Google'}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded-full border border-teal-300 object-cover"
                    />
                  )}
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      {firebaseUser.displayName || 'حساب Google متصل'}
                    </div>
                    <div dir="ltr" className="font-num text-[11px] font-semibold text-teal-800">
                      {firebaseUser.email}
                    </div>
                    {state.settings.lastCloudSyncAt && (
                      <div className="text-[10px] text-slate-600">
                        آخر مزامنة سحابية:{' '}
                        <span dir="ltr" className="font-num font-bold">
                          {formatEntryTimestamp(state.settings.lastCloudSyncAt)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-teal-900">
                    <input
                      type="checkbox"
                      checked={state.settings.cloudAutoSyncEnabled !== false}
                      onChange={(e) =>
                        onUpdateState({
                          ...state,
                          settings: {
                            ...state.settings,
                            cloudAutoSyncEnabled: e.target.checked,
                          },
                        })
                      }
                      className="h-3.5 w-3.5 accent-teal-700"
                    />
                    <span>مزامنة تلقائية</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void signOutFirebase()}
                    className="flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>تسجيل خروج</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudUpload('live')}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Cloud className="h-4 w-4" />
                  <span>{cloudBusy ? 'جاري الرفع...' : 'نسخ سحابي الآن'}</span>
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudUpload('snapshot')}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-teal-900 hover:bg-teal-50 disabled:opacity-50"
                >
                  <Calendar className="h-4 w-4" />
                  <span>حفظ لقطة سحابية بتاريخ اليوم</span>
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void refreshCloudVaults()}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>تحديث قائمة السحابة</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950">
                <span>
                  <strong>العمل على أكثر من جهاز:</strong> افتح التطبيق على أي هاتف آخر وسجّل الدخول بنفس حساب Google (<span dir="ltr" className="font-num font-bold">{firebaseUser.email}</span>) وستتم مزامنة كل الفواتير والحسابات تلقائياً وفورياً.
                </span>
                {typeof window !== 'undefined' &&
                  window.location.protocol.startsWith('http') && (
                    <button
                      type="button"
                      onClick={() => {
                        const url = window.location.origin;
                        if (navigator.share) {
                          void navigator.share({
                            title: state.settings.companyName || 'محاسب حراج القات',
                            text: 'افتح رابط التطبيق وسجّل الدخول بنفس حساب Google لمزامنة الحسابات على جهازك الآخر:',
                            url,
                          }).catch(() => {});
                        } else if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(url).then(() => {
                            setFeedback({
                              kind: 'success',
                              text: 'تم نسخ رابط التطبيق — افتحه على الجهاز الآخر وسجّل الدخول بنفس الحساب.',
                            });
                          });
                        }
                      }}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>إرسال رابط التطبيق لجهاز آخر</span>
                    </button>
                  )}
              </div>

              {cloudVaults.length > 0 && (
                <div className="space-y-2 rounded-xl border border-teal-200 bg-white p-3">
                  <div className="text-xs font-bold text-slate-900">
                    النسخ المحفوظة في خزينتك السحابية ({cloudVaults.length}):
                  </div>
                  <div className="max-h-60 space-y-2 overflow-y-auto">
                    {cloudVaults.map((v) => {
                      const confirmingRestore = cloudVaultActionId === v.id;
                      const confirmingDel = confirmVaultDeleteId === v.id;
                      return (
                        <div
                          key={v.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                                    v.vaultKind === 'live' ? 'bg-teal-700' : 'bg-blue-700'
                                  }`}
                                >
                                  {v.vaultKind === 'live' ? 'مزامنة حية' : 'لقطة مؤرخة'}
                                </span>
                                <span>{v.title}</span>
                                {v.deviceLabel && (
                                  <span className="text-[11px] font-normal text-slate-500">
                                    · {v.deviceLabel}
                                  </span>
                                )}
                              </div>
                              <div className="font-num mt-0.5 text-[11px] text-slate-600">
                                {v.updatedAtMs
                                  ? formatEntryTimestamp(new Date(v.updatedAtMs).toISOString())
                                  : ''}{' '}
                                · {v.stats.partiesCount || 0} حساب · {v.stats.invoicesCount || 0} فاتورة ·{' '}
                                {v.stats.sessionsCount || 0} توريد · {v.stats.vouchersCount || 0} سند
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() =>
                                  setCloudVaultActionId(confirmingRestore ? null : v.id)
                                }
                                className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                              >
                                استعادة
                              </button>
                              {v.vaultKind === 'snapshot' && (
                                <button
                                  type="button"
                                  disabled={cloudBusy}
                                  onClick={() =>
                                    setConfirmVaultDeleteId(confirmingDel ? null : v.id)
                                  }
                                  aria-label="حذف اللقطة السحابية"
                                  className="rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {confirmingRestore && (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
                              <span className="font-bold text-amber-950">
                                استعادة "{v.title}" واستبدال البيانات الحالية (مع حفظ نسخة محلية قبل الاستعادة)؟
                              </span>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={cloudBusy}
                                  onClick={() => void handleCloudVaultRestore(v)}
                                  className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                                >
                                  تأكيد الاستعادة
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCloudVaultActionId(null)}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          )}

                          {confirmingDel && (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2">
                              <span className="font-bold text-red-900">حذف هذه اللقطة السحابية نهائياً؟</span>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={cloudBusy}
                                  onClick={() => void handleCloudVaultDelete(v.id)}
                                  className="rounded-lg bg-red-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-red-800"
                                >
                                  نعم، حذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmVaultDeleteId(null)}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                  تراجع
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            dir="ltr"
            value={googleEmail}
            onChange={(e) => setGoogleEmail(e.target.value)}
            placeholder="example@gmail.com"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left text-sm focus:border-teal-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleLinkGoogleAccount}
            className="min-h-[42px] rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            ربط البريد الاحتياطي
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          حالة البريد المسجل:{' '}
          {googleInfo?.email ? (
            <strong className="text-emerald-800">
              {googleInfo.email}
              {googleInfo.lastSync ? (
                <span dir="ltr" className="font-num mr-1">
                  (آخر نسخة: {googleInfo.lastSync})
                </span>
              ) : null}
            </strong>
          ) : (
            <span className="text-slate-500">غير مرتبط بعد</span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleCloudBackup()}
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <Share2 className="h-4 w-4" />
            <span>نسخ ومشاركة ملف احتياطي الآن</span>
          </button>
          <button
            type="button"
            onClick={() => setShowDatedRestoreList((v) => !v)}
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" />
            <span>استعادة نسخة محلية (اختيار الملف حسب التاريخ)</span>
          </button>
        </div>

        {showDatedRestoreList && (
          <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 pb-2">
              <div className="text-xs font-bold text-slate-900">
                اختر ملف النسخة الاحتياطية المطلوب استعادته حسب التاريخ:
              </div>
              <button
                type="button"
                onClick={handleRestoreLatestCloud}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
              >
                استعادة آخر نسخة سريعة
              </button>
            </div>

            {autoBackups.length === 0 ? (
              <div className="mt-2.5 text-xs text-slate-600">
                لا توجد ملفات نسخ محفوظة بالتاريخ بعد — اضغط "نسخ ومشاركة ملف احتياطي الآن" أو استورد ملف JSON من جهازك أو Google Drive.
              </div>
            ) : (
              <div className="mt-2.5 max-h-64 space-y-2 overflow-y-auto">
                {autoBackups.map((entry) => {
                  const dateLabel = formatEntryTimestamp(entry.createdAtISO);
                  const isConfirming = confirmCloudRestoreId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                            <span dir="ltr" className="font-num text-blue-800">
                              {dateLabel}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-600">{entry.label}</span>
                          </div>
                          <div className="font-num mt-0.5 text-[11px] text-slate-500">
                            haraj_backup_{entry.createdAtISO.slice(0, 10)}.json · {entry.partiesCount} حساب · {entry.invoicesCount} فاتورة · {entry.vouchersCount} سند
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setConfirmCloudRestoreId(isConfirming ? null : entry.id)
                          }
                          className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800"
                        >
                          اختيار واستعادة
                        </button>
                      </div>

                      {isConfirming && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
                          <span className="font-bold text-amber-950">
                            هل تريد استعادة ملف ({dateLabel})؟
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRestoreDatedEntry(entry)}
                              className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                            >
                              تأكيد الاستعادة
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCloudRestoreId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Company Branding */}
      <form onSubmit={handleSaveBranding} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Building2 className="h-4 w-4 text-slate-700" />
          <h2 className="text-base font-bold text-slate-900">هوية المؤسسة والطباعة</h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">اسم المؤسسة / الحراج</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">شعار المؤسسة (اختياري)</label>
            <div className="flex items-center gap-3">
              {logoDataUrl && (
                <img
                  src={logoDataUrl}
                  alt="شعار المؤسسة"
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-lg border border-slate-200 object-cover"
                />
              )}
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="block w-full text-xs text-slate-600 file:ml-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-100"
              />
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl('')}
                  className="shrink-0 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  إزالة
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            حفظ الهوية
          </button>
        </div>
      </form>

      {/* Typography & Font Sizes (Screen + Print) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Type className="h-4 w-4 text-blue-700" />
          <div>
            <h2 className="text-base font-bold text-slate-900">مقاسات الخطوط والطباعة</h2>
            <p className="text-xs text-slate-500">
              تحكم بنوع ومقاس الخط على شاشة التطبيق وفي أوراق الطباعة وكشوفات الحساب.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              خط عرض التطبيق (الشاشة)
            </label>
            <select
              value={currentAppFont}
              onChange={(e) =>
                updateTypography(
                  { appFontFamily: e.target.value as AppFontOption },
                  'تم تحديث نوع خط التطبيق بنجاح.'
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium focus:border-blue-600 focus:outline-none"
            >
              {APP_FONT_LABELS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              مقاس خط التطبيق (الشاشة)
            </label>
            <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
              {APP_FONT_SCALE_OPTIONS.map((opt) => {
                const active = currentAppScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateTypography(
                        { appFontScale: opt.id as AppFontScale },
                        `تم تغيير مقاس خط التطبيق إلى (${opt.label}).`
                      )
                    }
                    className={`min-h-[38px] rounded-lg px-1.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              خط الطباعة (الفواتير والكشوفات)
            </label>
            <select
              value={currentPrintFont}
              onChange={(e) =>
                updateTypography(
                  { printFontFamily: e.target.value as PrintFontOption },
                  'تم تحديث خط الطباعة بنجاح.'
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium focus:border-blue-600 focus:outline-none"
            >
              {PRINT_FONT_LABELS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              مقاس خط الطباعة (px)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRINT_FONT_SIZE_OPTIONS.map((sz) => {
                const active = currentPrintSize === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() =>
                      updateTypography(
                        { printFontSize: sz },
                        `تم ضبط مقاس خط الطباعة إلى ${sz}px.`
                      )
                    }
                    className={`font-num min-h-[38px] min-w-[42px] flex-1 rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Danger Zone at VERY BOTTOM: Reset All Accounts guarded by PIN 0000 */}
      <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <div>
              <h2 className="text-base font-bold text-red-950">تصفير جميع الحسابات</h2>
              <p className="text-xs text-red-800">
                يمسح جميع الفواتير والسندات والتوريدات والأرصدة لبدء نظام جديد بالكامل (محمي برمز التأكيد 0000).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setConfirmReset((v) => !v);
              setResetPinInput('');
              setResetPinError(null);
            }}
            className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-800 hover:bg-red-100"
          >
            <RotateCcw className="h-4 w-4" />
            <span>تصفير جميع الحسابات</span>
          </button>
        </div>

        {confirmReset && (
          <div className="mt-4 rounded-xl border border-red-300 bg-white p-4">
            <p className="text-sm font-bold text-red-900">
              تحذير: هل أنت متأكد من مسح جميع الفواتير والسندات والأرصدة؟
            </p>
            <p className="mt-1 text-xs text-red-700">
              لتأكيد التصفير النهائي، أدخل رمز الأمان{' '}
              <strong dir="ltr" className="font-num">
                0000
              </strong>{' '}
              في الخانة أدناه:
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                dir="ltr"
                maxLength={8}
                value={resetPinInput}
                onChange={(e) => {
                  setResetPinInput(toEnglishDigits(e.target.value));
                  setResetPinError(null);
                }}
                placeholder="0000"
                className="font-num min-h-[42px] w-40 rounded-lg border border-red-300 bg-red-50/40 px-3 py-2 text-center text-base font-bold tracking-widest text-slate-900 focus:border-red-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleResetAll()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
              >
                <Trash2 className="h-4 w-4" />
                <span>تأكيد وتصفير كل البيانات</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  setResetPinInput('');
                  setResetPinError(null);
                }}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                تراجع
              </button>
            </div>

            {resetPinError && (
              <p className="mt-2 text-xs font-bold text-red-700">{resetPinError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
