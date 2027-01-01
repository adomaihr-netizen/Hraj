import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {viteSingleFile} from 'vite-plugin-singlefile';

export default defineConfig(({mode}) => {
  const isOfflineSingleFile = mode === 'offline';

  return {
    base: isOfflineSingleFile ? './' : '/',
    build: isOfflineSingleFile
      ? {
          outDir: 'dist-offline',
          emptyOutDir: true,
          copyPublicDir: false,
          assetsInlineLimit: 100000000,
          cssCodeSplit: false,
        }
        : {
            rollupOptions: {
              output: {
                manualChunks(id: string) {
                  if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
                    return 'firebase';
                  }
                  if (id.includes('node_modules/lucide-react')) {
                    return 'icons';
                  }
                  return undefined;
                },
              },
            },
          },
    plugins: [
      react(),
      tailwindcss(),
      ...(isOfflineSingleFile
        ? [
            {
              name: 'offline-pwa-register-noop',
              resolveId(id: string) {
                if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
                return null;
              },
              load(id: string) {
                if (id === '\0virtual:pwa-register') {
                  return 'export function registerSW() { return function () { return Promise.resolve(); }; }';
                }
                return null;
              },
            },
            viteSingleFile(),
            {
              name: 'offline-html-cleanup',
              apply: 'build' as const,
              transformIndexHtml(html: string) {
                return html
                  .replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\s*/gi, '')
                  .replace(/<link[^>]*fonts\.gstatic\.com[^>]*>\s*/gi, '')
                  .replace(/<link[^>]*apple-touch-icon[^>]*>\s*/gi, '')
                  .replace(/<link[^>]*favicon\.ico[^>]*>\s*/gi, '')
                  .replace(
                    '<div id="root"></div>',
                    '<div id="root"><div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Tahoma,Arial,sans-serif;color:#334155"><div><p style="font-weight:bold;font-size:16px">جاري تشغيل النظام المحاسبي...</p><p style="font-size:13px;margin-top:8px">إذا بقيت الصفحة فارغة فهذا يعني أن عارض الملفات يمنع JavaScript — افتح الملف عبر متصفح Chrome.</p></div></div></div><noscript><div style="padding:20px;text-align:center;font-family:Tahoma,Arial,sans-serif;color:#991b1b;background:#fef2f2">يرجى فتح هذا الملف بواسطة متصفح Chrome أو تفعيل JavaScript لتشغيل النظام المحاسبي.</div></noscript>'
                  )
                  .replace(/href="\.\/icon\.svg"/g, 'href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 512 512\'%3E%3Crect width=\'512\' height=\'512\' rx=\'112\' fill=\'%230A2E7A\'/%3E%3Crect x=\'148\' y=\'122\' width=\'180\' height=\'232\' rx=\'24\' fill=\'%23f8fafc\'/%3E%3Ccircle cx=\'282\' cy=\'288\' r=\'54\' fill=\'%23eab308\'/%3E%3C/svg%3E"');
              },
              closeBundle(error?: Error) {
                if (error) return;
                const outHtml = path.resolve(__dirname, 'dist-offline/index.html');
                if (!fs.existsSync(outHtml)) return;
                let src = fs.readFileSync(outHtml, 'utf8');
                src = src.replace(/<style rel="stylesheet" crossorigin>/gi, '<style>');
                const scriptStart = src.search(/<script type="module"[^>]*>/i);
                if (scriptStart !== -1) {
                  const tagEnd = src.indexOf('>', scriptStart) + 1;
                  const scriptClose = src.indexOf('</script>', tagEnd);
                  if (scriptClose !== -1) {
                    const jsBody = src
                      .slice(tagEnd, scriptClose)
                      .replace(/<(\/?(?:script|style|head|body|html)>|!doctype html>|<html lang=)/gi, '\\x3C$1');
                    src = src.slice(0, scriptStart) + src.slice(scriptClose + '</script>'.length);
                    src = src.replace('</body>', () => `<script>(function(){try{${jsBody}}catch(err){var r=document.getElementById('root');if(r){r.innerHTML='<div style="padding:24px;text-align:center;font-family:Tahoma,Arial,sans-serif;color:#991b1b;background:#fef2f2;margin:16px;border-radius:12px"><b>تعذر تشغيل الصفحة:</b> '+(err&&err.message?err.message:'خطأ في المتصفح')+'</div>';}}})();</script></body>`);
                  }
                }
                fs.writeFileSync(outHtml, src, 'utf8');
              },
            },
          ]
        : [
            VitePWA({
              registerType: 'autoUpdate',
              useCredentials: true,
              includeAssets: [
                'favicon.ico',
                'apple-touch-icon.png',
                'icon.svg',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
              ],
              manifest: {
                id: '/',
                name: 'محاسب حراج القات',
                short_name: 'حراج القات',
                description:
                  'محاسب حراج القات - نظام محاسبي متكامل يعمل بدون اتصال بالإنترنت لإدارة فواتير الموردين والتوزيع، المبيعات المباشرة، كشوف الحسابات، الصندوق، والأرباح الصافية.',
                theme_color: '#0A2E7A',
                background_color: '#0A2E7A',
                display: 'standalone',
                display_override: ['standalone', 'minimal-ui'],
                orientation: 'any',
                prefer_related_applications: false,
                categories: ['business', 'finance'],
                dir: 'rtl',
                lang: 'ar',
                start_url: '/',
                scope: '/',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                cleanupOutdatedCaches: true,
                skipWaiting: true,
                clientsClaim: true,
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                globIgnores: ['**/assets/aistudio/**', '**/haraj-offline.html'],
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/haraj-offline\.html/, /^\/__\//],
                runtimeCaching: [
                  {
                    urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                      cacheName: 'google-fonts-cache',
                      expiration: {
                        maxEntries: 10,
                        maxAgeSeconds: 60 * 60 * 24 * 365,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  {
                    urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                      cacheName: 'gstatic-fonts-cache',
                      expiration: {
                        maxEntries: 10,
                        maxAgeSeconds: 60 * 60 * 24 * 365,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                ],
              },
              devOptions: {
                enabled: true,
                type: 'module',
              },
            }),
          ]),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error || isOfflineSingleFile) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const distAiStudioAssets = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAiStudioAssets)) {
            fs.rmSync(distAiStudioAssets, {recursive: true, force: true});
          }
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      // Prevent Vite 8 forwardConsole from attempting ws.send when HMR WebSocket is disabled.
      forwardConsole: process.env.DISABLE_HMR !== 'true',
    },
  };
});
