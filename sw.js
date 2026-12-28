// Flamme – service worker minimal pour rendre l'app installable (PWA).
// Stratégie : le réseau d'abord (contenu toujours à jour), le cache en secours hors ligne.
const CACHE_COQUE = "flamme-coque-v1";
const COQUE = [
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/config.js",
  "/manifest.json",
  "/assets/icones/icone-192.png",
  "/assets/icones/icone-512.png",
  "/assets/icones/icone-maskable-512.png",
  "/assets/icones/apple-touch-icon.png",
  "/assets/mascotte/stade-1.webp",
  "/assets/mascotte/stade-2.webp",
  "/assets/mascotte/stade-3.webp",
  "/assets/mascotte/stade-4.webp",
  "/assets/mascotte/stade-5.webp"
];

self.addEventListener("install", (evenement) => {
  evenement.waitUntil(
    caches.open(CACHE_COQUE)
      .then((cache) => cache.addAll(COQUE))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evenement) => {
  evenement.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(
        cles.filter((cle) => cle !== CACHE_COQUE).map((cle) => caches.delete(cle))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evenement) => {
  const requete = evenement.request;
  if (requete.method !== "GET") return;
  const url = new URL(requete.url);
  // On ne touche jamais aux appels Supabase, CDN ou outils Netlify.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/.netlify/") === 0) return;

  evenement.respondWith(
    fetch(requete)
      .then((reponse) => {
        if (reponse && reponse.ok && reponse.type === "basic") {
          const copie = reponse.clone();
          caches.open(CACHE_COQUE).then((cache) => cache.put(requete, copie)).catch(() => {});
        }
        return reponse;
      })
      .catch(() => caches.match(requete).then((enCache) => {
        if (enCache) return enCache;
        if (requete.mode === "navigate") return caches.match("/index.html");
        return new Response("Hors ligne", { status: 503, statusText: "Hors ligne" });
      }))
  );
});
