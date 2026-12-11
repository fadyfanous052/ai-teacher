/* شارح المنهج — service worker
   بيخزّن هيكل التطبيق بس عشان يفتح بسرعة ويتثبّت على الموبايل.
   طلبات /api/ (الشرح والصوت) ما بتتخزّنش أبدًا وبتروح للشبكة على طول. */
var CACHE = "ai-teacher-v1";
var SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.indexOf("/api/") === 0) return;

  if (event.request.mode === "navigate") {
    // الصفحة نفسها: الشبكة الأول عشان التحديثات توصل، والكاش بديل لو النت قطع.
    event.respondWith(
      fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put("/index.html", copy); });
        return res;
      }).catch(function () { return caches.match("/index.html"); })
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then(function (cached) {
        return cached || fetch(event.request).then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
          return res;
        });
      })
    );
  }
});
