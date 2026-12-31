import type { AppState } from '../types/accounting';
import { todayISO } from './accounting';

function buildEmbeddedStateTag(state: AppState): string {
  const cleanSettings = {
    ...state.settings,
    googleBackup: state.settings.googleBackup
      ? {
          email: state.settings.googleBackup.email,
          lastSync: state.settings.googleBackup.lastSync,
        }
      : undefined,
  };
  const exportId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload = JSON.stringify({ ...state, settings: cleanSettings }).replace(/</g, '\\u003c');
  return `<script id="haraj-embedded-state" data-export-id="${exportId}" type="application/json">${payload}</script>`;
}

function buildStandaloneHtmlFromCurrentDocument(embeddedState?: AppState): string | null {
  const appScript = Array.from(document.scripts).find(
    (s) => !s.src && !s.id && (s.textContent?.length || 0) > 50000
  );
  if (!appScript?.textContent) return null;

  const styles = Array.from(document.head.querySelectorAll('style'))
    .map((s) => `<style>${s.textContent || ''}</style>`)
    .join('\n    ');

  const safeTitle = (document.title || 'النظام المحاسبي للحراج والمبيعات').replace(/</g, '&lt;');
  const embeddedTag = embeddedState ? `${buildEmbeddedStateTag(embeddedState)}\n    ` : '';
  const jsBody = appScript.textContent.replace(new RegExp('<' + '/script>', 'gi'), '\\x3C/script>');

  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0f172a" />
    <title>${safeTitle}</title>
    ${styles}
  </head>
  <body class="bg-slate-50 text-slate-900 antialiased">
    <div id="root"><div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Tahoma,Arial,sans-serif;color:#334155"><div><p style="font-weight:bold;font-size:16px">جاري تشغيل النظام المحاسبي...</p><p style="font-size:13px;margin-top:8px">إذا بقيت الصفحة فارغة، افتح الملف عبر متصفح Chrome أو Samsung Internet.</p></div></div></div>
    ${embeddedTag}<script>${jsBody}</script>
  </body>
</html>`;
}

function isValidStandaloneBundle(html: string): boolean {
  return (
    html.length > 100000 &&
    html.includes('id="root"') &&
    !/<script\s+type="module"/i.test(html) &&
    html.lastIndexOf('<script>') !== -1
  );
}

export async function generateOfflineHtmlPayload(options?: {
  embeddedState?: AppState;
  fileName?: string;
}): Promise<{ htmlText: string; fileName: string }> {
  const protocol = typeof window !== 'undefined' ? window.location.protocol : '';
  const isLocalFile = protocol === 'file:' || protocol === 'content:';
  let htmlText: string | null = null;

  if (isLocalFile) {
    htmlText = buildStandaloneHtmlFromCurrentDocument(options?.embeddedState);
  } else {
    const candidates = [`/haraj-offline.html?t=${Date.now()}`, '/haraj-offline.html', './haraj-offline.html'];
    for (const url of candidates) {
      const response = await fetch(url, { cache: 'no-store' }).catch(() => null);
      if (response && response.ok) {
        const text = await response.text();
        if (isValidStandaloneBundle(text)) {
          htmlText = text;
          break;
        }
      }
    }

    if (!htmlText) {
      htmlText = buildStandaloneHtmlFromCurrentDocument(options?.embeddedState);
    } else if (options?.embeddedState) {
      const embeddedTag = buildEmbeddedStateTag(options.embeddedState);
      htmlText = htmlText.replace(/<script id="haraj-embedded-state"[^>]*>[\s\S]*?<\/script>\s*/gi, '');
      const scriptIdx = htmlText.lastIndexOf('<script>');
      if (scriptIdx !== -1) {
        htmlText = `${htmlText.slice(0, scriptIdx)}${embeddedTag}\n    ${htmlText.slice(scriptIdx)}`;
      } else {
        htmlText = htmlText.replace('</body>', () => `${embeddedTag}</body>`);
      }
    }
  }

  if (!htmlText || !isValidStandaloneBundle(htmlText)) {
    throw new Error('Could not build standalone HTML');
  }

  const fileName =
    options?.fileName ||
    (options?.embeddedState
      ? `النظام_المحاسبي_مع_البيانات_${todayISO()}.html`
      : `النظام_المحاسبي_بدون_انترنت_${todayISO()}.html`);

  return { htmlText, fileName };
}

export async function downloadOfflineHtmlFile(options?: {
  embeddedState?: AppState;
  fileName?: string;
}): Promise<void> {
  const { htmlText, fileName } = await generateOfflineHtmlPayload(options);

  const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function shareOfflineHtmlFile(options?: {
  embeddedState?: AppState;
  fileName?: string;
}): Promise<'shared' | 'downloaded'> {
  const { htmlText, fileName } = await generateOfflineHtmlPayload(options);
  try {
    const file = new File([htmlText], fileName, { type: 'text/html' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: 'النظام المحاسبي للحراج والمبيعات',
        text: 'نسخة التطبيق للعمل بدون إنترنت',
        files: [file],
      });
      return 'shared';
    }
  } catch {
    // Fall back to direct file download
  }

  const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}
