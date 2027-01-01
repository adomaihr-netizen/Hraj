/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "4f369ba26859a86d7322cf54c469f286"
  }, {
    "url": "pwa-512x512.png",
    "revision": "f037e29cd80a3de433922dbe899e29b0"
  }, {
    "url": "pwa-192x192.png",
    "revision": "122807b96e1af4dc220d0a1a446c1004"
  }, {
    "url": "index.html",
    "revision": "7c09353aa44418a8c1f076fec4e9877a"
  }, {
    "url": "icon.svg",
    "revision": "993b3f49a5664b08788a47c963f884fc"
  }, {
    "url": "favicon.ico",
    "revision": "f783bfb139f18243c139d37f06a31c63"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "cfef4a43eadfcd0c082c7fdaee7d1396"
  }, {
    "url": "src/assets/images/app_icon.png",
    "revision": "86fb07b714bdd84f551e34c84ede7e82"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-Dl_DZoUm.js",
    "revision": null
  }, {
    "url": "assets/index-CWmaWJo8.css",
    "revision": null
  }, {
    "url": "assets/index-BOHj1C8q.js",
    "revision": null
  }, {
    "url": "assets/icons-Cf_zlYRQ.js",
    "revision": null
  }, {
    "url": "assets/firebase-V4aNIayl.js",
    "revision": null
  }, {
    "url": "assets/app_icon-pWL3dy22.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "cfef4a43eadfcd0c082c7fdaee7d1396"
  }, {
    "url": "favicon.ico",
    "revision": "f783bfb139f18243c139d37f06a31c63"
  }, {
    "url": "icon.svg",
    "revision": "993b3f49a5664b08788a47c963f884fc"
  }, {
    "url": "pwa-192x192.png",
    "revision": "122807b96e1af4dc220d0a1a446c1004"
  }, {
    "url": "pwa-512x512.png",
    "revision": "f037e29cd80a3de433922dbe899e29b0"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "4f369ba26859a86d7322cf54c469f286"
  }, {
    "url": "manifest.webmanifest",
    "revision": "70238450122e9383c1d51594261aabc1"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/haraj-offline\.html/, /^\/__\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
