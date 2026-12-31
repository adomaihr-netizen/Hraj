import type {
  AppFontOption,
  AppFontScale,
  AppSettings,
  PrintFontOption,
} from '../types/accounting';

export const APP_FONT_STACKS: Record<AppFontOption, string> = {
  cairo: "'Cairo', 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif",
  tajawal: "'Tajawal', 'Cairo', Tahoma, Arial, sans-serif",
  ibm: "'IBM Plex Sans Arabic', 'Cairo', Tahoma, Arial, sans-serif",
  almarai: "'Almarai', 'Cairo', Tahoma, Arial, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Tahoma, Arial, sans-serif",
};

export const APP_FONT_LABELS: Array<{ id: AppFontOption; label: string }> = [
  { id: 'cairo', label: 'Cairo (كايرو — الافتراضي)' },
  { id: 'tajawal', label: 'Tajawal (تجوّل — ناعم)' },
  { id: 'ibm', label: 'IBM Plex Arabic (احترافي)' },
  { id: 'almarai', label: 'Almarai (المراعي — واضح)' },
  { id: 'system', label: 'خط الجهاز الافتراضي' },
];

export const APP_FONT_SCALE_PX: Record<AppFontScale, number> = {
  small: 14,
  normal: 16,
  large: 18,
  xlarge: 20,
};

export const APP_FONT_SCALE_OPTIONS: Array<{
  id: AppFontScale;
  label: string;
  px: number;
}> = [
  { id: 'small', label: 'صغير', px: 14 },
  { id: 'normal', label: 'عادي', px: 16 },
  { id: 'large', label: 'كبير', px: 18 },
  { id: 'xlarge', label: 'كبير جداً', px: 20 },
];

export const PRINT_FONT_STACKS: Record<PrintFontOption, string> = {
  cairo: "'Cairo', Tahoma, Arial, sans-serif",
  tajawal: "'Tajawal', Tahoma, Arial, sans-serif",
  ibm: "'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif",
  tahoma: "Tahoma, 'Segoe UI', Arial, sans-serif",
  amiri: "'Amiri', Georgia, serif",
  arial: "Arial, Tahoma, sans-serif",
};

export const PRINT_FONT_LABELS: Array<{ id: PrintFontOption; label: string }> = [
  { id: 'cairo', label: 'Cairo (كايرو)' },
  { id: 'tajawal', label: 'Tajawal (تجوّل)' },
  { id: 'ibm', label: 'IBM Plex Arabic' },
  { id: 'tahoma', label: 'Tahoma (رسمي كلاسيكي)' },
  { id: 'amiri', label: 'Amiri (أميري مطبعي)' },
  { id: 'arial', label: 'Arial (قياسي)' },
];

export const PRINT_FONT_SIZE_OPTIONS = [11, 12, 13, 14, 15, 16, 18] as const;

export function getPrintFontStack(opt?: PrintFontOption): string {
  return PRINT_FONT_STACKS[opt || 'cairo'] || PRINT_FONT_STACKS.cairo;
}

export function getPrintFontSizePx(size?: number): number {
  const num = Number(size) || 13;
  return Math.min(20, Math.max(10, num));
}

export function getTypographyCssVars(settings?: Partial<AppSettings>): {
  appFontFamily: string;
  appFontSizePx: number;
  printFontFamily: string;
  printFontSizePx: number;
} {
  const appOpt = settings?.appFontFamily || 'cairo';
  const scaleOpt = settings?.appFontScale || 'normal';

  return {
    appFontFamily: APP_FONT_STACKS[appOpt] || APP_FONT_STACKS.cairo,
    appFontSizePx: APP_FONT_SCALE_PX[scaleOpt] || APP_FONT_SCALE_PX.normal,
    printFontFamily: getPrintFontStack(settings?.printFontFamily),
    printFontSizePx: getPrintFontSizePx(settings?.printFontSize),
  };
}

export function applyTypographySettings(settings?: Partial<AppSettings>): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = getTypographyCssVars(settings);
  root.style.setProperty('--app-font-family', vars.appFontFamily);
  root.style.setProperty('--app-font-size', `${vars.appFontSizePx}px`);
  root.style.setProperty('--print-font-family', vars.printFontFamily);
  root.style.setProperty('--print-font-size', `${vars.printFontSizePx}px`);
}
