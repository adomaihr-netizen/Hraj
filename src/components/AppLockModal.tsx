import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react';
import type { AppState } from '../types/accounting';
import { verifyPin } from '../lib/security';

interface AppLockModalProps {
  open: boolean;
  mode: 'unlock_app' | 'unlock_privacy' | 'verify_pin';
  state: AppState;
  title?: string;
  subtitle?: string;
  onSuccess: () => void;
  onCancel?: () => void;
}

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export const AppLockModal: React.FC<AppLockModalProps> = ({
  open,
  mode,
  state,
  title,
  subtitle,
  onSuccess,
  onCancel,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setPin('');
      setError(null);
      setChecking(false);
    }
  }, [open, mode]);

  const tryVerify = async (candidate: string, autoCheckOnly = false) => {
    if (candidate.length < 4 || checking) return;
    setChecking(true);
    try {
      const ok = await verifyPin(candidate, state.settings);
      if (ok) {
        setPin('');
        setError(null);
        onSuccess();
      } else if (!autoCheckOnly || candidate.length >= 6) {
        setError('الرمز السري غير صحيح، حاول مرة أخرى.');
        setPin('');
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        setError(null);
        setPin((prev) => {
          if (prev.length >= 6) return prev;
          const next = prev + e.key;
          if (next.length >= 4) {
            void tryVerify(next, true);
          }
          return next;
        });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setError(null);
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter' && pin.length >= 4) {
        e.preventDefault();
        void tryVerify(pin, false);
      } else if (e.key === 'Escape' && mode !== 'unlock_app' && onCancel) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pin, mode]);

  if (!open) return null;

  const isAppLock = mode === 'unlock_app';
  const heading =
    title ||
    (isAppLock
      ? state.settings.companyName || 'محاسب حراج القات'
      : mode === 'unlock_privacy'
        ? 'تأكيد الرمز لإظهار الأرباح وتفاصيل المالك'
        : 'التحقق من الرمز السري');
  const sub =
    subtitle ||
    (isAppLock
      ? 'التطبيق مقفل لحماية بياناتك المحاسبية — أدخل الرمز السري للمتابعة'
      : 'أدخل رمز الأمان المكوّن من 4 إلى 6 أرقام');

  const handleDigit = (digit: string) => {
    if (checking || pin.length >= 6) return;
    setError(null);
    const next = pin + digit;
    setPin(next);
    if (next.length >= 4) {
      void tryVerify(next, true);
    }
  };

  const handleBackspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div
      className={`no-print fixed inset-0 z-[90] flex items-center justify-center p-4 ${
        isAppLock
          ? 'bg-gradient-to-b from-slate-900 via-blue-950 to-slate-900'
          : 'bg-slate-900/70 backdrop-blur-sm'
      }`}
      onClick={(e) => {
        if (!isAppLock && e.target === e.currentTarget && onCancel) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-xs overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="relative bg-gradient-to-l from-blue-700 to-blue-800 px-5 pt-5 pb-4 text-center text-white">
          {!isAppLock && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="إغلاق"
              className="absolute top-3 left-3 flex h-8 w-8 items-center justify-center rounded-lg text-white/90 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 shadow-xs">
            {isAppLock && state.settings.logoDataUrl ? (
              <img
                src={state.settings.logoDataUrl}
                alt={state.settings.companyName}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-xl object-cover"
              />
            ) : (
              <Lock className="h-6 w-6 text-white" />
            )}
          </div>
          <h2 className="truncate text-base font-extrabold">{heading}</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-blue-100">{sub}</p>
        </div>

        {/* PIN Dots + Error */}
        <div className="px-5 pt-4 pb-5">
          <div className="mb-3 flex items-center justify-center gap-2.5" dir="ltr">
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const filled = idx < pin.length;
              const optional = idx >= 4;
              return (
                <div
                  key={idx}
                  className={`flex h-4 w-4 items-center justify-center rounded-full border-2 transition-all ${
                    filled
                      ? 'scale-110 border-blue-700 bg-blue-700'
                      : optional
                        ? 'border-dashed border-slate-300 bg-slate-50'
                        : 'border-slate-400 bg-white'
                  }`}
                />
              );
            })}
          </div>

          {error ? (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-center text-xs font-bold text-red-700">
              {error}
            </div>
          ) : (
            <div className="mb-3 text-center text-[11px] font-semibold text-slate-500">
              {pin.length === 0 ? 'أدخل الرمز السري (4-6 أرقام)' : `${pin.length} أرقام`}
            </div>
          )}

          {/* Tactile Numeric Keypad (LTR layout) */}
          <div className="space-y-2" dir="ltr">
            {KEYPAD_ROWS.map((row) => (
              <div key={row.join('')} className="grid grid-cols-3 gap-2">
                {row.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={checking}
                    onClick={() => handleDigit(digit)}
                    className="font-num flex min-h-[52px] items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 text-lg font-extrabold text-slate-900 transition-all hover:border-blue-400 hover:bg-blue-50 active:scale-95 disabled:opacity-60"
                  >
                    {digit}
                  </button>
                ))}
              </div>
            ))}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={checking || pin.length === 0}
                onClick={handleBackspace}
                aria-label="مسح رقم"
                className="flex min-h-[52px] items-center justify-center rounded-2xl border-2 border-slate-200 bg-white text-slate-700 transition-all hover:bg-slate-100 active:scale-95 disabled:opacity-40"
              >
                <Delete className="h-5 w-5" />
              </button>

              <button
                type="button"
                disabled={checking}
                onClick={() => handleDigit('0')}
                className="font-num flex min-h-[52px] items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-50 text-lg font-extrabold text-slate-900 transition-all hover:border-blue-400 hover:bg-blue-50 active:scale-95 disabled:opacity-60"
              >
                0
              </button>

              <button
                type="button"
                disabled={checking || pin.length < 4}
                onClick={() => void tryVerify(pin, false)}
                aria-label="فتح"
                className="flex min-h-[52px] items-center justify-center gap-1 rounded-2xl bg-blue-700 text-xs font-extrabold text-white transition-all hover:bg-blue-800 active:scale-95 disabled:bg-slate-200 disabled:text-slate-400"
              >
                <ShieldCheck className="h-5 w-5" />
              </button>
            </div>
          </div>

          {!isAppLock && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mt-3 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              إلغاء
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
