/**
 * MultiRestro Progressive Web App Service Worker
 * - Pre-caches app shell, core CSS, ES modules, SVG icons & brand assets.
 * - Network-First with cached fallback for HTML navigations and same-origin JS/CSS app code.
 * - Stale-While-Revalidate for static SVG icons, fonts & versioned Firebase SDK scripts.
 * - Cache-First for images & Firebase Storage media.
 * - Leaves Firebase Auth/Firestore API traffic untouched (0 extra Firestore reads/writes).
 */

const CACHE_VERSION = "restroone-pwa-v33";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const IMAGE_CACHE = `${CACHE_VERSION}-media`;

let cacheStorageUnavailable = false;

function handleCacheUnavailable(context, err) {
  if (!cacheStorageUnavailable) {
    cacheStorageUnavailable = true;
    console.warn(`[SW] CacheStorage unavailable (${context}), falling back to direct network fetches:`, err);
  }
}

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./pages/auth/portals.html",
  "./pages/auth/owner-login.html",
  "./pages/auth/staff-login.html",
  "./pages/auth/signup.html",
  "./pages/legal/pricing.html",
  "./pages/legal/support.html",
  "./pages/admin/dashboard.html",
  "./pages/admin/menu.html",
  "./pages/admin/inventory.html",
  "./pages/admin/staff.html",
  "./pages/admin/customers.html",
  "./pages/operations/pos.html",
  "./pages/operations/kds.html",
  "./pages/operations/billing.html",
  "./assets/images/app_logo.jpeg",
  "./assets/images/app_logo_side_name.jpeg",
  "./assets/images/app_logo_side_name_without_bg.png",
  "./assets/images/app_name.jpeg",
  "./assets/images/app_background_image.jpeg",
  "./css/base/variables.css",
  "./css/base/global.css",
  "./css/components/loader.css",
  "./css/components/buttons.css",
  "./css/components/cards.css",
  "./css/components/modals.css",
  "./css/components/tables.css",
  "./css/components/toasts.css",
  "./css/pages/dashboard.css",
  "./css/pages/pos.css",
  "./css/pages/kds.css",
  "./css/pages/billing.css",
  "./css/pages/auth.css",
  "./css/pages/landing.css",
  "./js/config/firebase.js",
  "./js/services/WorkspaceService.js",
  "./js/services/StorageService.js",
  "./js/services/NotificationService.js",
  "./js/services/SubscriptionGuard.js",
  "./js/services/SessionResolver.js",
  "./js/repo/OrderRepository.js",
  "./js/repo/AuthRepository.js",
  "./js/utils/Compressor.js",
  "./js/utils/CacheStore.js",
  "./js/utils/SessionCache.js",
  "./js/utils/ReportExportHelper.js",
  "./js/utils/PwaManager.js",
  "./js/utils/ThermalPrinter.js",
  "./js/utils/ErrorHandler.js",
  "./js/utils/Logger.js",
  "./js/views/UIHelper.js",
  "./js/views/UIPrimitives.js",
  "./js/views/ModalManager.js",
  "./js/views/NotificationCenterView.js",
  "./js/views/ReceiptModalView.js",
  "./js/views/AuthUIHelper.js",
  "./js/views/WorkspaceShellView.js",
  "./assets/svg/add.svg",
  "./assets/svg/analytics.svg",
  "./assets/svg/bell.svg",
  "./assets/svg/calendar.svg",
  "./assets/svg/check_circle.svg",
  "./assets/svg/chef.svg",
  "./assets/svg/close.svg",
  "./assets/svg/dashboard.svg",
  "./assets/svg/export.svg",
  "./assets/svg/gift.svg",
  "./assets/svg/inventory.svg",
  "./assets/svg/lock.svg",
  "./assets/svg/logout.svg",
  "./assets/svg/logs.svg",
  "./assets/svg/menu.svg",
  "./assets/svg/payments.svg",
  "./assets/svg/person.svg",
  "./assets/svg/refresh.svg",
  "./assets/svg/restaurant.svg",
  "./assets/svg/search.svg",
  "./assets/svg/settings.svg",
  "./assets/svg/staffs.svg",
  "./assets/svg/table.svg",
  "./assets/svg/visibility.svg",
  "./assets/svg/waiter.svg"
];

const BYPASS_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "cloudfunctions.net",
  "www.google.com",
  "www.gstatic.com/recaptcha"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      if (!cacheStorageUnavailable) {
        try {
          const cache = await caches.open(SHELL_CACHE);
          await Promise.allSettled(
            PRECACHE_URLS.map((url) =>
              cache.add(new Request(url, { cache: "reload" })).catch(() => null),
            ),
          );
        } catch (err) {
          handleCacheUnavailable("install", err);
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (!cacheStorageUnavailable) {
        try {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((k) => !k.startsWith(CACHE_VERSION))
              .map((k) => caches.delete(k).catch(() => false)),
          );
        } catch (err) {
          handleCacheUnavailable("activate", err);
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function shouldBypass(url) {
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  if (BYPASS_HOSTS.some((h) => url.hostname.includes(h) || url.href.includes(h))) return true;
  return false;
}

async function networkFirstAppCode(request, cacheName = RUNTIME_CACHE) {
  try {
    const net = await fetch(request);
    if (!cacheStorageUnavailable && net && (net.ok || net.type === "opaque")) {
      try {
        const cache = await caches.open(cacheName);
        cache.put(request, net.clone()).catch(() => {});
      } catch (err) {
        handleCacheUnavailable("cache write", err);
      }
    }
    return net;
  } catch (netErr) {
    if (!cacheStorageUnavailable) {
      try {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(request, { ignoreSearch: request.mode === "navigate" });
        if (cached) return cached;
        if (request.mode === "navigate") {
          const fallback = (await cache.match("./index.html")) || (await cache.match("./pages/auth/portals.html"));
          if (fallback) return fallback;
        }
      } catch (err) {
        handleCacheUnavailable("offline fallback", err);
      }
    }
    if (request.mode === "navigate") throw netErr;
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

async function staleWhileRevalidateStaticAssets(request, cacheName) {
  if (cacheStorageUnavailable) return fetch(request);
  let cache = null;
  let cached = null;
  try {
    cache = await caches.open(cacheName);
    cached = await cache.match(request);
  } catch (err) {
    handleCacheUnavailable("static assets", err);
    return fetch(request);
  }

  const fetchPromise = fetch(request)
    .then((res) => {
      if (cache && res && (res.ok || res.type === "opaque")) {
        cache.put(request, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(() => null);

  if (cached) return cached;
  const fresh = await fetchPromise;
  return fresh || new Response("", { status: 504, statusText: "Offline" });
}

async function cacheFirstMediaAssets(request) {
  if (cacheStorageUnavailable) return fetch(request);
  let cache = null;
  try {
    cache = await caches.open(IMAGE_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
  } catch (err) {
    handleCacheUnavailable("media assets", err);
    return fetch(request);
  }

  try {
    const net = await fetch(request);
    if (cache && net && (net.ok || net.type === "opaque")) {
      cache.put(request, net.clone()).catch(() => {});
    }
    return net;
  } catch {
    return new Response("", { status: 504, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (shouldBypass(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstAppCode(request, SHELL_CACHE));
    return;
  }

  const isFirebaseMedia = url.hostname.includes("firebasestorage.googleapis.com");
  const isImage = request.destination === "image" || isFirebaseMedia;
  if (isImage) {
    event.respondWith(cacheFirstMediaAssets(request));
    return;
  }

  const isSameOriginAsset = url.origin === self.location.origin;
  const isAppCode =
    isSameOriginAsset &&
    (request.destination === "script" ||
      request.destination === "style" ||
      url.pathname.endsWith(".js") ||
      url.pathname.endsWith(".css"));
  if (isAppCode) {
    event.respondWith(networkFirstAppCode(request, RUNTIME_CACHE));
    return;
  }

  const isFontAsset = url.hostname.includes("fonts.googleapis.com") || url.hostname.includes("fonts.gstatic.com");
  const isFirebaseSdk = url.hostname === "www.gstatic.com" && url.pathname.includes("/firebasejs/");

  if (isSameOriginAsset || isFontAsset || isFirebaseSdk) {
    event.respondWith(staleWhileRevalidateStaticAssets(request, RUNTIME_CACHE));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "New KOT received" };
  }
  const notif = data.notification || data;
  const title = notif.title || "MultiRestro — New KOT";
  const options = {
    body: notif.body || "A new kitchen order has arrived.",
    icon: "./assets/images/app_logo.jpeg",
    badge: "./assets/images/app_logo.jpeg",
    tag: notif.tag || "restroone-fcm-kot",
    renotify: true,
    data: { url: notif.url || data.url || "./pages/operations/kds.html" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || "./pages/operations/kds.html";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.focus();
          if (targetUrl && "navigate" in client && !client.url.includes("kds.html")) {
            return client.navigate(targetUrl).catch(() => client);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return null;
    }),
  );
});
