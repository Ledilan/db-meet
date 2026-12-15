/* db_meet — notifications dans la barre du téléphone (ou du système, dans un navigateur).
   • Application Android : extension Capacitor « LocalNotifications » (incluse dans l'APK ≥ 1.8.4).
   • Navigateur : API Notification du navigateur, après accord de l'utilisateur.
   Les notifications sont calculées par l'application à partir des données reçues en temps réel :
   elles apparaissent tant que l'application tourne (ouverte ou en arrière-plan récent). */

const natif = () => window.Capacitor?.Plugins?.LocalNotifications && window.Capacitor?.isNativePlatform?.();
const LN = () => window.Capacitor.Plugins.LocalNotifications;
let ecouteInstallee = false;

/* Identifiant numérique stable (exigé par Android) tiré de la clé texte. */
function idNum(cle) {
  let x = 0;
  for (const c of String(cle)) x = (x * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(x) % 2000000000 || 1;
}

export function etatAutorisation() {
  if (natif()) return 'natif';
  if (!('Notification' in window)) return 'indisponible';
  return Notification.permission; // granted | denied | default
}

export async function demanderAutorisation() {
  if (natif()) {
    const r = await LN().requestPermissions();
    return r.display === 'granted';
  }
  if (!('Notification' in window)) return false;
  return (await Notification.requestPermission()) === 'granted';
}

/* Ouvre la bonne page quand on touche une notification. */
function installerEcoute() {
  if (ecouteInstallee || !natif()) return;
  ecouteInstallee = true;
  try {
    Promise.resolve(LN().addListener('localNotificationActionPerformed', e => {
      const lien = e?.notification?.extra?.lien;
      if (lien && lien.startsWith('#/')) location.hash = lien;
    })).catch(() => {});
  } catch {}
}

/* Envoie au système les notifications pas encore signalées sur cet appareil.
   La première fois, on mémorise l'existant sans rien envoyer (pas d'avalanche à l'installation). */
export async function signalerAuSysteme(aid, liste, titreAsso) {
  if (!aid) return;
  const cle = 'dbmeet-notifs-os-' + aid;
  let deja;
  try { deja = JSON.parse(localStorage.getItem(cle) || 'null'); } catch { deja = null; }
  const premiere = !Array.isArray(deja);
  const vues = new Set(deja || []);
  const nouvelles = liste.filter(x => !vues.has(x.cle) && String(x.lien || '').startsWith('#/'));
  for (const x of liste) vues.add(x.cle);
  try { localStorage.setItem(cle, JSON.stringify([...vues].slice(-300))); } catch {}
  if (premiere || !nouvelles.length) return;
  // Au premier plan : seuls les messages et remarques de la discussion sont signalés (si la fenêtre de chat
  // est fermée) ; le reste apparaît dans la cloche. En arrière-plan : tout est signalé.
  const chat = x => /^(msg|rq|rqt)-/.test(x.cle);
  const aSignaler = document.visibilityState === 'visible'
    ? (document.querySelector('.chat-panneau') ? [] : nouvelles.filter(chat))
    : nouvelles;
  if (!aSignaler.length) return;
  const titre = titreAsso || 'db_meet';
  try {
    if (natif()) {
      installerEcoute();
      const p = await LN().checkPermissions();
      if (p.display !== 'granted') return;
      await LN().schedule({ notifications: aSignaler.slice(0, 5).map(x => ({ id: idNum(x.cle), title: titre, body: x.texte, extra: { lien: x.lien } })) });
    } else if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      for (const x of aSignaler.slice(0, 5)) {
        const opt = { body: x.texte, tag: x.cle, icon: 'icones/icone-192.png', data: { lien: x.lien } };
        if (reg) await reg.showNotification(titre, opt); else new Notification(titre, opt);
      }
    }
  } catch (e) { console.warn('Notification système impossible :', e.message); }
}

/* Dans l'APK : demande l'autorisation une fois, à l'ouverture d'une association. */
export async function preparer() {
  if (!natif()) return;
  installerEcoute();
  try {
    const p = await LN().checkPermissions();
    if (p.display === 'prompt' || p.display === 'prompt-with-rationale') await LN().requestPermissions();
  } catch {}
}
