import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  AlertCircle,
  Check,
  Columns2,
  Columns3,
  Copy,
  Download,
  FileText,
  Grid2x2,
  Printer,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type { PrintFontOption } from '../types/accounting';
import { todayISO } from '../lib/accounting';
import {
  buildConfiguredPrintContent,
  buildStandalonePrintableHtml,
  type ExtractedPrintableSource,
  type PrintLayoutOptions,
} from '../lib/print';
import { getPrintFontSizePx } from '../lib/typography';

interface PrintFallbackModalProps {
  open: boolean;
  source: ExtractedPrintableSource | null;
  companyName: string;
  logoDataUrl?: string;
  printFontFamily?: PrintFontOption;
  defaultPrintFontSize?: number;
  onClose: () => void;
}

const FONT_SIZE_CHOICES = [7, 8, 9, 10, 11, 12, 13, 15] as const;

export const PrintFallbackModal: React.FC<PrintFallbackModalProps> = ({
  open,
  source,
  companyName,
  logoDataUrl,
  printFontFamily,
  defaultPrintFontSize,
  onClose,
}) => {
  const baseFontPx = getPrintFontSizePx(defaultPrintFontSize);

  const [layout, setLayout] = useState<PrintLayoutOptions>({
    orientation: 'portrait',
    twoColumns: false,
    columnsCount: 1,
    compactMode: false,
    matrixStyle: 'excel',
    slotsPerRow: 5,
    hideHeaderDetails: false,
    fontSizePx: baseFontPx,
  });
  const [sharedMsg, setSharedMsg] = useState('');
  const [blockedMsg, setBlockedMsg] = useState('');
  const [portalPayload, setPortalPayload] = useState<{ stylesCss: string; bodyHtml: string } | null>(
    null
  );
  const previewIframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!open || !source) return;
    setSharedMsg('');
    setBlockedMsg('');
    if (source.hasMatrixBlocks) {
      // Excel-style uniform 2-row-per-customer grid filling full page height across 2+ clean pages
      setLayout({
        orientation: 'portrait',
        twoColumns: false,
        columnsCount: 1,
        compactMode: true,
        matrixStyle: 'excel',
        slotsPerRow: 5,
        hideHeaderDetails: true,
        fontSizePx: 10,
      });
    } else if (source.hasSplitReport) {
      setLayout({
        orientation: 'landscape',
        twoColumns: false,
        columnsCount: 1,
        compactMode: true,
        matrixStyle: 'excel',
        slotsPerRow: 5,
        hideHeaderDetails: false,
        fontSizePx: Math.min(10, baseFontPx),
      });
    } else if (source.hasMultiRowTable) {
      setLayout({
        orientation: 'portrait',
        twoColumns: false,
        columnsCount: 1,
        compactMode: true,
        matrixStyle: 'excel',
        slotsPerRow: 5,
        hideHeaderDetails: false,
        fontSizePx: Math.min(10, baseFontPx),
      });
    } else {
      setLayout({
        orientation: 'portrait',
        twoColumns: false,
        columnsCount: 1,
        compactMode: false,
        matrixStyle: 'excel',
        slotsPerRow: 5,
        hideHeaderDetails: false,
        fontSizePx: baseFontPx,
      });
    }
  }, [open, source, baseFontPx]);

  useEffect(() => {
    return () => {
      document.body.classList.remove('custom-portal-print');
    };
  }, []);

  const previewHtmlDoc = useMemo(() => {
    if (!source) return '';
    return buildStandalonePrintableHtml(
      source.rawBodyHtml,
      source.title,
      companyName,
      logoDataUrl,
      printFontFamily,
      layout,
      false
    );
  }, [source, companyName, logoDataUrl, printFontFamily, layout]);

  const exportableHtmlDoc = useMemo(() => {
    if (!source) return '';
    return buildStandalonePrintableHtml(
      source.rawBodyHtml,
      source.title,
      companyName,
      logoDataUrl,
      printFontFamily,
      layout,
      true
    );
  }, [source, companyName, logoDataUrl, printFontFamily, layout]);

  if (!open || !source) return null;

  const fileName = `haraj-print-${todayISO()}.html`;
  const activeCols: 1 | 2 | 3 = layout.columnsCount ?? (layout.twoColumns ? 2 : 1);
  const activeMatrixStyle = layout.matrixStyle || 'excel';
  const activeSlots = layout.slotsPerRow || 5;

  const handleDownloadHtml = () => {
    const blob = new Blob([exportableHtmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    setBlockedMsg('');
    setSharedMsg('تم تنزيل صفحة الطباعة بالتنسيق المحدد — افتح الملف في المتصفح للطباعة أو الحفظ PDF.');
  };

  const handleShareFile = async () => {
    try {
      const file = new File([exportableHtmlDoc], fileName, { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: source.title || 'طباعة مستند',
          files: [file],
        });
        return;
      }
    } catch {
      // Fall through to text share or download
    }
    try {
      const doc = previewIframeRef.current?.contentDocument;
      const plain = doc?.body?.innerText?.replace('طباعة الآن', '').trim();
      if (plain && navigator.share) {
        await navigator.share({
          title: source.title || 'طباعة مستند',
          text: plain,
        });
        return;
      }
    } catch {
      // Fall through to download
    }
    handleDownloadHtml();
  };

  const handleCopyText = async () => {
    try {
      const doc = previewIframeRef.current?.contentDocument;
      const plain = doc?.body?.innerText?.replace('طباعة الآن', '').trim() || '';
      if (!plain) return;
      await navigator.clipboard.writeText(plain);
      setBlockedMsg('');
      setSharedMsg('تم نسخ نص المستند للمشاركة أو الطباعة.');
    } catch {
      setBlockedMsg('تعذر النسخ التلقائي — يمكنك استخدام زر تنزيل صفحة الطباعة.');
    }
  };

  const handleDirectPrint = () => {
    setSharedMsg('');
    setBlockedMsg('');

    const configured = buildConfiguredPrintContent(
      source.rawBodyHtml,
      source.title,
      companyName,
      logoDataUrl,
      printFontFamily,
      layout
    );

    let triggered = false;
    const onBeforePrint = () => {
      triggered = true;
    };
    const cleanupPortal = () => {
      document.body.classList.remove('custom-portal-print');
      setPortalPayload(null);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', cleanupPortal);
    };

    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', cleanupPortal, { once: true });

    flushSync(() => {
      setPortalPayload(configured);
    });
    document.body.classList.add('custom-portal-print');

    try {
      window.focus();
      window.print();
    } catch {
      triggered = false;
    }

    setTimeout(() => {
      if (!triggered) {
        cleanupPortal();
        setBlockedMsg(
          'المعاينة أو التطبيق الحالي يمنع نافذة الطباعة المباشرة. اضغط على (تنزيل صفحة الطباعة) وافتح الملف في المتصفح للطباعة بالتنسيق المحدد أو الحفظ بصيغة PDF.'
        );
      }
    }, 450);
  };

  const isExcelPortraitPreset =
    activeMatrixStyle === 'excel' && activeCols === 1 && layout.orientation === 'portrait';
  const isExcelTwoColLandscapePreset =
    activeMatrixStyle === 'excel' && activeCols === 2 && layout.orientation === 'landscape';
  const isCompactChipsPreset = activeMatrixStyle === 'compact';

  return (
    <>
      <div
        className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-2 sm:p-3"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="flex max-h-[95dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-blue-700 px-4 py-2.5 text-white">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold">خيارات الطباعة والمعاينة · {source.title}</h3>
              <p className="text-[11px] text-blue-100">
                تنسيق جدول مرتب يملأ كامل الورقة من الأعلى للأسفل مع إظهار كافة الفواتير المتبقية
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Interactive Print Options Bar */}
          <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              {source.hasMatrixBlocks && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLayout((prev) => ({
                        ...prev,
                        orientation: 'portrait',
                        twoColumns: false,
                        columnsCount: 1,
                        compactMode: true,
                        matrixStyle: 'excel',
                        hideHeaderDetails: true,
                        fontSizePx: 10,
                      }))
                    }
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                      isExcelPortraitPreset
                        ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    <Grid2x2 className="h-3.5 w-3.5" />
                    <span>تنسيق إكسل (عمودي · كامل الصفحة)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setLayout((prev) => ({
                        ...prev,
                        orientation: 'landscape',
                        twoColumns: true,
                        columnsCount: 2,
                        compactMode: true,
                        matrixStyle: 'excel',
                        hideHeaderDetails: true,
                        fontSizePx: 8,
                      }))
                    }
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                      isExcelTwoColLandscapePreset
                        ? 'border-blue-700 bg-blue-600 text-white shadow-xs'
                        : 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span>إكسل عمودين أفقي (تقليل الأوراق)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setLayout((prev) => ({
                        ...prev,
                        orientation: 'landscape',
                        twoColumns: true,
                        columnsCount: 2,
                        compactMode: true,
                        matrixStyle: 'compact',
                        hideHeaderDetails: true,
                        fontSizePx: 8,
                      }))
                    }
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                      isCompactChipsPreset
                        ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>مختصر سطري</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() =>
                  setLayout((prev) => ({
                    ...prev,
                    hideHeaderDetails: !prev.hideHeaderDetails,
                  }))
                }
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  layout.hideHeaderDetails
                    ? 'border-blue-700 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{layout.hideHeaderDetails ? 'ترويسة مختصرة ✓' : 'ترويسة كاملة'}</span>
              </button>
            </div>

            {/* Paper Orientation, Columns, Invoice Slots & Font Size */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-bold text-slate-600">الأعمدة:</span>
                <button
                  type="button"
                  onClick={() =>
                    setLayout((prev) => ({ ...prev, twoColumns: false, columnsCount: 1 }))
                  }
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                    activeCols === 1
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="h-3 w-3" />
                  <span>1</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLayout((prev) => ({ ...prev, twoColumns: true, columnsCount: 2 }))
                  }
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                    activeCols === 2
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  <span>عمودين</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLayout((prev) => ({ ...prev, twoColumns: true, columnsCount: 3 }))
                  }
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                    activeCols === 3
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Columns3 className="h-3 w-3" />
                  <span>3 أعمدة</span>
                </button>
              </div>

              {source.hasMatrixBlocks && activeMatrixStyle === 'excel' && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="font-bold text-slate-600">خانات بالصف:</span>
                  {([5, 6, 7] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setLayout((prev) => ({ ...prev, slotsPerRow: cnt }))}
                      className={`font-num min-h-[28px] min-w-[28px] rounded-lg border px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
                        activeSlots === cnt
                          ? 'border-blue-700 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1">
                <span className="font-bold text-slate-600">الورقة:</span>
                <button
                  type="button"
                  onClick={() => setLayout((prev) => ({ ...prev, orientation: 'portrait' }))}
                  className={`min-h-[30px] rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                    layout.orientation === 'portrait'
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  عمودي
                </button>
                <button
                  type="button"
                  onClick={() => setLayout((prev) => ({ ...prev, orientation: 'landscape' }))}
                  className={`min-h-[30px] rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                    layout.orientation === 'landscape'
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  أفقي
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="ml-0.5 font-bold text-slate-600">الخط:</span>
                {FONT_SIZE_CHOICES.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setLayout((prev) => ({ ...prev, fontSizePx: sz }))}
                    className={`font-num min-h-[28px] min-w-[28px] rounded-lg border px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
                      layout.fontSizePx === sz
                        ? 'border-blue-700 bg-blue-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            {source.hasMatrixBlocks && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900">
                جدول منتظم ({source.matrixPartiesCount} حساب): التاريخ بالصف الرمادي والمبلغ تحته، وإذا زادت فواتير العميل عن {activeSlots} تلتف تلقائياً في صف إضافي تحت اسمه.
              </div>
            )}
          </div>

          {/* Live Preview */}
          <div className="flex-1 overflow-hidden bg-slate-200 p-2 sm:p-3">
            <iframe
              ref={previewIframeRef}
              title="معاينة الطباعة"
              srcDoc={previewHtmlDoc.replaceAll('window.print()', 'void 0')}
              className="h-[46vh] w-full rounded-lg border border-slate-300 bg-white shadow-xs"
            />
          </div>

          {blockedMsg && (
            <div className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{blockedMsg}</span>
            </div>
          )}

          {sharedMsg && (
            <div className="flex items-center gap-2 border-t border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              <span>{sharedMsg}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-white p-3">
            <button
              type="button"
              onClick={handleDirectPrint}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة الآن</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
            >
              <Download className="h-4 w-4" />
              <span>تنزيل صفحة الطباعة (PDF/HTML)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShareFile()}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
            >
              <Share2 className="h-4 w-4" />
              <span>مشاركة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
            >
              <Copy className="h-4 w-4" />
              <span>نسخ النص</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="mr-auto min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>

      {portalPayload &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="print-custom-portal">
            <style>{portalPayload.stylesCss}</style>
            <div dangerouslySetInnerHTML={{ __html: portalPayload.bodyHtml }} />
          </div>,
          document.body
        )}
    </>
  );
};
