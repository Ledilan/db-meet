/* db_meet — service worker : l'application s'ouvre même sans réseau.
   Les données Firestore ont leur propre cache hors ligne : on ne les met jamais en cache ici.
   Changer VERSION à chaque mise en ligne pour que les téléphones reprennent les nouveaux fichiers. */
const VERSION = 'dbmeet-v1.12.0';
const COQUILLE = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/demarrage.js', './js/app.js', './js/vues.js', './js/calculs.js', './js/donnees.js', './js/demo.js', './js/ui.js', './js/config.js', './js/statistiques.js', './js/calculs-stats.js', './js/discussion.js', './js/notif-os.js', './js/admin.js', './js/partage.js', './js/vendor/firebase/firebase-app.js', './js/vendor/firebase/firebase-auth.js', './js/vendor/firebase/firebase-firestore.js',
  './icones/icone.svg', './icones/icone-192.png', './icones/icone-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('firebaseio.com')) return;

  /* Kit Firebase : cache d'abord, rafraîchi en arrière-plan. */
  if (url.hostname === 'www.gstatic.com') {
    e.respondWith(caches.open(VERSION).then(async c => {
      const enCache = await c.match(req);
      const reseau = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => enCache);
      return enCache || reseau;
    }));
    return;
  }

  if (url.origin !== location.origin) return;

  /* Fichiers de l'application : réseau d'abord (pour les mises à jour), cache si hors ligne. */
  e.respondWith(fetch(req).then(r => {
    if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(req, copie)); }
    return r;
  }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
});

/* Toucher une notification : ouvrir (ou ramener) l'application sur la bonne page. */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const lien = String(e.notification.data?.lien || '#/');
  const cible = new URL('./' + (lien.startsWith('#/') ? lien : '#/'), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const c = l[0];
    if (c) { c.navigate(cible).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(cible);
  }));
});
