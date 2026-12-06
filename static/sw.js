"use strict";
const name = "jadualcikgu-public-v26";
const demoCacheName = "jadualcikgu-demo-data";
const files = ["./","./style.css","./app.js","./scan.js","./personal-schedule.js","./icon-192.png","./icon-512.png","./manifest.webmanifest",
  "./noto.ttf","./noto-bold.ttf","./demo-hana.webp","./demo-zaki.webp","./demo-aina.webp","./demo-haris.webp"];
const demoPath = new URL("./api/demo", self.registration.scope).pathname;
const offlinePaths = new Set(files.map(path => new URL(path, self.registration.scope).pathname).concat(demoPath));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith("jadualcikgu-public-") && key !== name);
    const demo = await caches.open(demoCacheName);
    if (!await demo.match(demoPath)) {
      for (const key of old.reverse()) {
        const response = await caches.match(demoPath,{cacheName:key});
        if (response) {
          await demo.put(demoPath,response);
          break;
        }
      }
    }
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !offlinePaths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(url.pathname === demoPath ? demoCacheName : name);
    try {
      const response = await fetch(event.request);
      if (url.pathname === demoPath && response.ok) await cache.put(event.request,response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(event.request,{ignoreSearch:true})) || Response.error();
    }
  })());
});
