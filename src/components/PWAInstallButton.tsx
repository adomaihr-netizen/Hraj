import React, { useState } from 'react';
import { Download, ExternalLink, Monitor, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  label?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
  label,
}) => {
  const { isInstallable, isInstalled, platform, isFileProtocol, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isFileProtocol) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const ButtonIcon = isInstallable ? Download : platform === 'desktop' ? Monitor : Smartphone;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors ${
          isInstallable
            ? 'bg-teal-700 text-white hover:bg-teal-800'
            : compact
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-blue-700 text-white hover:bg-blue-800'
        } ${
          compact
            ? 'min-h-[36px] px-2 py-1 text-[11px] sm:min-h-[38px] sm:px-3 sm:text-xs'
            : 'min-h-[42px] px-4 py-2 text-xs font-bold'
        } ${fullWidth ? 'w-full' : ''}`}
      >
        <ButtonIcon className="h-3.5 w-3.5 shrink-0" />
        {label ? (
          <span>{label}</span>
        ) : (
          <span>
            تثبيت<span className="hidden min-[400px]:inline"> كتطبيق مستقل</span>
          </span>
        )}
      </button>

      {showGuide && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  {platform === 'desktop' ? (
                    <Monitor className="h-5 w-5" />
                  ) : (
                    <Smartphone className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    فتح التطبيق بشكل مستقل (بدون متصفح)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    خطوة واحدة لمرة واحدة فقط ليعمل كتطبيق مستقل على جهازك
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInIframe && typeof window !== 'undefined' && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
                <p className="font-bold">التطبيق مفتوح الآن داخل نافذة المعاينة:</p>
                <p className="mt-1 text-[11px] text-amber-900">
                  افتح الصفحة المستقلة أولاً بالزر أدناه ثم اضغط «تثبيت كتطبيق مستقل» ليُثبَّت كبرنامج مستقل وليس اختصار متصفح.
                </p>
                <a
                  href={window.location.origin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>فتح صفحة التثبيت المستقلة</span>
                </a>
              </div>
            )}

            {platform === 'ios' ? (
              <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">على الآيفون والآيباد (Safari):</p>
                <p>
                  1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط المتصفح.
                </p>
                <p>
                  2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم <strong>إضافة</strong>.
                </p>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  بعدها افتح الأيقونة من الشاشة الرئيسية وسيعمل مباشرة كتطبيق مستقل بدون المتصفح وبشكل طبيعي في جميع الأوقات.
                </p>
              </div>
            ) : platform === 'android' ? (
              <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">على أجهزة الأندرويد:</p>
                <p>
                  1. اضغط على قائمة المتصفح <strong>(⋮ أو ≡)</strong> في الزاوية العلوية.
                </p>
                <p>
                  2. اختر <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية (Install app)</strong>.
                </p>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  سيتم تثبيت أيقونة التطبيق على شاشة هاتفك ليفتح بشكل مستقل تماماً بدون شريط المتصفح.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">على الكمبيوتر (Chrome / Edge):</p>
                <p>
                  1. اضغط على أيقونة <strong>التثبيت</strong> الموجودة في يمين شريط العنوان بالأعلى، أو افتح قائمة المتصفح <strong>(⋮)</strong>.
                </p>
                <p>
                  2. اختر <strong>تثبيت محاسب حراج القات (Install app)</strong>.
                </p>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  سيعمل التطبيق في نافذة مستقلة خاصة به كأي برنامج على جهازك.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
