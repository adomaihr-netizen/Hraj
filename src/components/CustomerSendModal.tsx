import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  MessageCircle,
  Phone,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { AppState, CustomerInvoice } from '../types/accounting';
import {
  buildCustomerBalanceText,
  buildCustomerInvoiceText,
  buildWhatsAppUrl,
  findCustomerParty,
} from '../lib/customerSend';
import {
  downloadPngBlob,
  renderInvoiceShareImageBlob,
  renderStatementShareImageBlob,
  shareOrDownloadPng,
} from '../lib/shareImage';

type SendMode = 'invoice_balance' | 'invoice' | 'balance';
type SendFormat = 'text' | 'image';

interface CustomerSendModalProps {
  open: boolean;
  state: AppState;
  customerName: string;
  invoice?: CustomerInvoice | null;
  initialMode?: SendMode;
  initialFormat?: SendFormat;
  onClose: () => void;
  onSavePhone?: (customerName: string, phone: string) => void;
}

export const CustomerSendModal: React.FC<CustomerSendModalProps> = ({
  open,
  state,
  customerName,
  invoice = null,
  initialMode,
  initialFormat = 'text',
  onClose,
  onSavePhone,
}) => {
  const defaultMode: SendMode = initialMode || (invoice ? 'invoice_balance' : 'balance');
  const [mode, setMode] = useState<SendMode>(defaultMode);
  const [format, setFormat] = useState<SendFormat>(initialFormat);
  const [phone, setPhone] = useState('');
  const [messageText, setMessageText] = useState('');
  const [copied, setCopied] = useState(false);
  const [phoneSavedMsg, setPhoneSavedMsg] = useState(false);

  // Image generation state
  const [imgBlob, setImgBlob] = useState<Blob | null>(null);
  const [imgUrl, setImgUrl] = useState<string>('');
  const [imgLoading, setImgLoading] = useState(false);
  const [imgStatus, setImgStatus] = useState<string>('');

  const party = findCustomerParty(state, customerName);

  useEffect(() => {
    if (!open) return;
    const nextMode: SendMode = initialMode || (invoice ? 'invoice_balance' : 'balance');
    setMode(nextMode);
    setFormat(initialFormat || 'text');
    setPhone(party?.phone || '');
    setCopied(false);
    setPhoneSavedMsg(false);
    setImgStatus('');
  }, [open, customerName, invoice, initialMode, initialFormat, party?.phone]);

  useEffect(() => {
    if (!open) return;
    if (invoice && mode === 'invoice') {
      setMessageText(buildCustomerInvoiceText(state, invoice, false));
    } else if (invoice && mode === 'invoice_balance') {
      setMessageText(buildCustomerInvoiceText(state, invoice, true));
    } else {
      setMessageText(buildCustomerBalanceText(state, customerName));
    }
  }, [open, mode, state, customerName, invoice]);

  useEffect(() => {
    if (!open || format !== 'image') return;
    let cancelled = false;
    let createdUrl = '';

    setImgLoading(true);
    setImgStatus('');

    const run = async () => {
      try {
        const blob =
          invoice && (mode === 'invoice' || mode === 'invoice_balance')
            ? await renderInvoiceShareImageBlob(state, invoice, {
                includeNetBalance: mode === 'invoice_balance',
              })
            : await renderStatementShareImageBlob(state, { partyName: customerName });
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setImgBlob(blob);
        setImgUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdUrl;
        });
      } catch {
        if (!cancelled) {
          setImgStatus('تعذر توليد بطاقة الصورة، يمكنك الإرسال كنص.');
        }
      } finally {
        if (!cancelled) setImgLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, format, mode, state, customerName, invoice]);

  if (!open) return null;

  const waHref = buildWhatsAppUrl(messageText, phone);
  const phoneChanged = Boolean(onSavePhone && phone.trim() && phone.trim() !== (party?.phone || '').trim());

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleNativeShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: invoice ? `فاتورة ${customerName}` : `رصيد ${customerName}`,
          text: messageText,
        });
        return;
      }
    } catch {
      // Cancelled or unsupported
    }
    await handleCopy();
  };

  const handleShareImage = async () => {
    if (!imgBlob) return;
    if (phoneChanged) {
      onSavePhone?.(customerName, phone.trim());
    }
    const safeFile = `${invoice ? 'فاتورة' : 'كشف'}_${customerName}_${invoice?.date || new Date().toISOString().slice(0, 10)}.png`;
    const res = await shareOrDownloadPng(
      imgBlob,
      safeFile,
      invoice ? `فاتورة ${customerName}` : `كشف حساب ${customerName}`,
      `${state.settings.companyName || 'محاسب حراج القات'} — ${customerName}`
    );
    setImgStatus(
      res === 'shared'
        ? 'تم فتح قائمة المشاركة لإرسال الصورة عبر واتساب.'
        : 'تم تنزيل صورة الفاتورة بجهازك بنجاح، يمكنك إرفاقها في واتساب.'
    );
  };

  const handleDownloadImage = () => {
    if (!imgBlob) return;
    const safeFile = `${invoice ? 'فاتورة' : 'كشف'}_${customerName}_${invoice?.date || new Date().toISOString().slice(0, 10)}.png`;
    downloadPngBlob(imgBlob, safeFile);
    setImgStatus('تم حفظ صورة PNG على جهازك بنجاح.');
  };

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between bg-emerald-700 px-4 py-3 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <Send className="h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold">إرسال للعميل · {customerName}</h3>
              <p className="text-[11px] text-emerald-100">
                رسالة واتساب نصية أو بطاقة صورة احترافية عالية الدقة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {/* Format Switcher: Text vs Image Card */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-1 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => setFormat('text')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors ${
                format === 'text'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-emerald-900 hover:bg-white/80'
              }`}
            >
              <MessageCircle className="h-4 w-4" />
              <span>رسالة نصية</span>
            </button>
            <button
              type="button"
              onClick={() => setFormat('image')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors ${
                format === 'image'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-blue-900 hover:bg-white/80'
              }`}
            >
              <ImageIcon className="h-4 w-4" />
              <span>صورة للواتساب</span>
            </button>
          </div>

          {/* Mode Tabs when an invoice is attached */}
          {invoice && (
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setMode('invoice_balance')}
                className={`min-h-[34px] rounded-lg px-2 py-1 transition-colors ${
                  mode === 'invoice_balance'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                الفاتورة + الإجمالي
              </button>
              <button
                type="button"
                onClick={() => setMode('invoice')}
                className={`min-h-[34px] rounded-lg px-2 py-1 transition-colors ${
                  mode === 'invoice'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                الفاتورة فقط
              </button>
              <button
                type="button"
                onClick={() => setMode('balance')}
                className={`min-h-[34px] rounded-lg px-2 py-1 transition-colors ${
                  mode === 'balance'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                كامل المتبقي
              </button>
            </div>
          )}

          {/* Customer Phone */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Phone className="h-3.5 w-3.5 text-slate-500" />
              <span>رقم هاتف العميل / واتساب (اختياري)</span>
            </label>
            <div className="flex gap-2">
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setPhoneSavedMsg(false);
                }}
                placeholder="9677xxxxxxxx"
                className="font-num flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-left text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
              {phoneChanged && (
                <button
                  type="button"
                  onClick={() => {
                    onSavePhone?.(customerName, phone.trim());
                    setPhoneSavedMsg(true);
                  }}
                  className="shrink-0 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  حفظ الرقم
                </button>
              )}
            </div>
            {phoneSavedMsg && (
              <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                تم حفظ رقم الهاتف لحساب العميل.
              </p>
            )}
          </div>

          {format === 'text' ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">نص الرسالة</label>
                <textarea
                  rows={8}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (phoneChanged) {
                      onSavePhone?.(customerName, phone.trim());
                    }
                  }}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>إرسال واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <Share2 className="h-4 w-4" />
                  <span>مشاركة / رسالة</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-700" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>{copied ? 'تم النسخ!' : 'نسخ النص'}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-2 text-center">
                {imgLoading ? (
                  <div className="py-12 text-xs font-bold text-slate-600">
                    جارٍ تجهيز بطاقة الصورة عالية الدقة...
                  </div>
                ) : imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={`بطاقة ${customerName}`}
                    className="mx-auto max-h-[340px] w-auto rounded-lg border border-slate-200 shadow-sm"
                  />
                ) : (
                  <div className="py-8 text-xs text-slate-500">لم يتم تجهيز الصورة بعد.</div>
                )}
              </div>

              {imgStatus && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">
                  {imgStatus}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={!imgBlob || imgLoading}
                  onClick={() => void handleShareImage()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Share2 className="h-4 w-4" />
                  <span>مشاركة الصورة (واتساب)</span>
                </button>
                <button
                  type="button"
                  disabled={!imgBlob || imgLoading}
                  onClick={handleDownloadImage}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>حفظ الصورة PNG</span>
                </button>
              </div>
              <p className="text-center text-[11px] text-slate-500">
                البطاقة مخصصة للعميل ولا تعرض أسماء الموردين أو عمولات المالك.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
