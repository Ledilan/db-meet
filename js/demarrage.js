/* db_meet — point d'entrée.
   Dans l'application Android (fichiers embarqués servis sur https://localhost), on charge d'abord la dernière version
   publiée sur GitHub Pages : les téléphones sont ainsi à jour sans réinstaller l'APK. Sans réseau, ou si la version
   en ligne ne répond pas à temps, on démarre la copie embarquée. Partout ailleurs, on démarre directement. */
import { APPLICATION } from './config.js';

const MODULES = ['app', 'config', 'vues', 'calculs', 'ui', 'donnees', 'demo', 'statistiques', 'calculs-stats', 'discussion', 'notif-os', 'admin', 'partage'];
const natif = !!window.Capacitor?.isNativePlatform?.() && location.hostname === 'localhost';

// Les APK ≥ 1.8.3 réservent elles-mêmes la place des barres du téléphone (adjustMarginsForEdgeToEdge).
window.__dbmeetMarges = true;

async function lancer() {
  if (natif && APPLICATION.pages && navigator.onLine !== false) {
    const base = APPLICATION.pages.replace(/\/?$/, '/');
    // Tous les modules sont demandés en parallèle (au lieu d'une cascade d'imports) : démarrage bien plus rapide en 4G.
    for (const m of MODULES) {
      const l = document.createElement('link');
      l.rel = 'modulepreload'; l.href = `${base}js/${m}.js`;
      document.head.appendChild(l);
    }
    try {
      await Promise.race([
        import(`${base}js/app.js`), // sans paramètre : les autres modules importent « ./app.js » et doivent partager la même instance
        new Promise((_, ko) => setTimeout(() => ko(new Error('délai dépassé')), 5000)),
      ]);
      const css = document.querySelector('link[rel=stylesheet]');
      if (css) css.href = `${base}css/app.css?t=${Date.now()}`;
      window.__dbmeetSource = 'en ligne';
      return;
    } catch (e) {
      console.warn('Version en ligne indisponible, copie embarquée utilisée :', e.message);
    }
  }
  window.__dbmeetSource = natif ? 'embarquée' : 'web';
  await import('./app.js');
}
lancer();
