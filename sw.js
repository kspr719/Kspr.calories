/* Venom Fit — service worker
   Stratégie prudente : réseau d'abord pour les navigations, afin de ne
   jamais servir une ancienne version de index.html. Le cache ne sert que
   de secours hors ligne et pour quelques ressources statiques. */
var CACHE = "venomfit-v1";
var STATIC = ["./icon.png", "./manifest.webmanifest"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(STATIC); })
      .catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, CDN, cartes : réseau direct

  if (req.mode === "navigate") {
    // Network-first : toujours la dernière version en ligne.
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put("./index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("./index.html").then(function (cached) {
          return cached || caches.match("./");
        });
      })
    );
    return;
  }

  // Ressources statiques du même domaine : cache d'abord, réseau en secours,
  // avec mise à jour du cache en arrière-plan.
  event.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});

self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  var title = data.title || "Venom Fit";
  var options = {
    body: data.body || "C'est l'heure de ton rappel.",
    icon: data.icon || "icon.png",
    badge: data.badge || "icon.png",
    tag: data.tag || "venomfit-rappel",
    renotify: true,
    data: { url: data.url || "./" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || "./";
  var absolute = new URL(target, self.registration.scope).href;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if (client.url.indexOf(self.registration.scope) === 0 && "focus" in client) {
          if ("navigate" in client) client.navigate(absolute).catch(function () {});
          return client.focus();
        }
      }
      return clients.openWindow(absolute);
    })
  );
});
