/* db_meet — Discussion de l'association et remarques sur les informations.
   • Message : conversation libre entre les membres.
   • Remarque : signalement attaché à une page (fiche membre, réunion, prêt, rapport…). Le bureau
     (président, secrétaire, trésorier) la traite : « corrigée » ou « pas d'erreur », avec une réponse.
   Collection Firestore : associations/{aid}/messages/{id} (voir firestore.rules). */
import { S, ctx, role, monRole, nomMembre, rendre } from './app.js';
import { VUES, ACTIONS } from './vues.js';
import { ROLES } from './calculs.js';
import { h, brut, toast, formulaire, confirmer } from './ui.js';

const ecrire = doc => S.moteur.ecrire(S.aid, 'messages', doc);
const LONGUEUR = 2000;
const STATUTS = { ouverte: 'À vérifier', corrigee: 'Corrigée', rejetee: 'Pas d’erreur' };

/* Le bureau peut traiter les remarques (mêmes profils que dans firestore.rules). */
export const peutTraiter = () => ['president', 'secretaire', 'tresorier'].includes(role());
const peutSupprimer = m => m.auteur === S.utilisateur?.uid || role() === 'president';

function monNom() {
  const r = monRole();
  if (r?.membreId && nomMembre(r.membreId) !== '?') return nomMembre(r.membreId);
  return r?.nom && !String(r.nom).includes('@') ? r.nom : String(S.utilisateur?.email || 'Membre').split('@')[0];
}

/* ───────── lu / non lu (mémorisé sur l'appareil) ───────── */
const cleLu = () => 'dbmeet-discussion-lu-' + S.aid;
const dernierLu = () => localStorage.getItem(cleLu()) || '';
function marquerLu() {
  const d = ctx().messages.at(-1)?.creeLe;
  if (d && d > dernierLu()) try { localStorage.setItem(cleLu(), d); } catch {}
}
const recus = () => ctx().messages.filter(m => m.auteur !== S.utilisateur?.uid);
export const nonLus = () => {
  if (CHAT.ouvert) return 0;
  const lu = dernierLu();
  return recus().filter(m => String(m.creeLe || '') > lu).length;
};

/* ───────── contexte de la page courante (pour attacher une remarque) ───────── */
function contexte() {
  const [vue = 'tableau', ...p] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const c = ctx();
  const titre = document.querySelector('.titre-page')?.textContent || 'Page';
  let libelle = titre;
  if (vue === 'membre' && p[0]) libelle = 'Fiche de ' + nomMembre(p[0]);
  else if (vue === 'reunion' && p[0]) {
    const r = c.reunions.find(x => x.id === p[0]);
    libelle = 'Réunion' + (r?.date ? ' du ' + new Date(r.date + 'T12:00').toLocaleDateString('fr-FR') : '') + (r?.hote ? ' chez ' + r.hote : '');
  } else if (vue === 'cassation') libelle = 'Cassation' + (p[0] ? ' ' + p[0] : '');
  return { vue, lien: location.hash || '#/tableau', libelle };
}
const remarquesOuvertesSur = lien => ctx().messages.filter(m => m.type === 'remarque' && m.statut === 'ouverte' && m.cible?.lien === lien);

/* Bandeau en bas de chaque page : bouton « Signaler » + remarques en attente sur cette page. */
export function barreRemarques(vue) {
  if (['discussion', 'profil', 'menu', 'admin'].includes(vue)) return '';
  const ouvertes = remarquesOuvertesSur(location.hash || '#/tableau');
  return h`<div class="barre-remarques pas-imprime">
    ${ouvertes.length ? h`<a href="#/discussion/remarques" class="remarques-page">⚑ ${ouvertes.length} remarque${ouvertes.length > 1 ? 's' : ''} à vérifier sur cette page</a>` : h`<span class="petit">Une information vous semble fausse ?</span>`}
    <button class="btn sec petit-btn" data-action="remarque">✎ Faire une remarque</button></div>`;
}

/* ───────── notifications ───────── */
export function notificationsDiscussion() {
  const l = [];
  const n = nonLus();
  if (n) {
    const dern = recus().at(-1);
    l.push({ cle: 'msg-' + (dern?.id || n), ic: '✎', texte: n === 1 ? `Nouveau message de ${nomAuteur(dern)} : ${court(dern.texte, 60)}` : `${n} nouveaux messages dans la discussion`, lien: '#/discussion' });
  }
  if (peutTraiter()) {
    const o = ctx().messages.filter(m => m.type === 'remarque' && m.statut === 'ouverte');
    if (o.length) l.push({ cle: 'rq-' + o.map(x => x.id).join('.'), ic: '⚑', texte: `${o.length} remarque(s) à vérifier`, lien: '#/discussion/remarques', fort: true });
  }
  const moi = S.utilisateur?.uid;
  for (const m of ctx().messages.filter(m => m.type === 'remarque' && m.auteur === moi && m.statut !== 'ouverte').slice(-3)) {
    l.push({ cle: 'rqt-' + m.id + m.statut, ic: m.statut === 'corrigee' ? '✓' : 'ℹ', texte: `Votre remarque « ${court(m.texte, 40)} » : ${STATUTS[m.statut].toLowerCase()}`, lien: '#/discussion/mes' });
  }
  return l;
}
/* Sécurité : un lien de remarque ne peut viser qu'une page de l'application (jamais « javascript: » ni un site externe). */
const lienInterne = l => (/^#\/[\w\-\/%.]*$/.test(String(l || '')) ? l : '#/tableau');
/* Le nom affiché vient du profil de l'auteur dans l'association (et non du nom qu'il a lui-même enregistré). */
function nomAuteur(m) {
  const r = (S.d?.roles || []).find(x => x.id === m.auteur);
  if (r?.membreId && nomMembre(r.membreId) !== '?') return nomMembre(r.membreId);
  if (r?.nom && !String(r.nom).includes('@')) return r.nom;
  return m.auteurNom || 'Membre';
}
const court = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/* ───────── vue ───────── */

function quand(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const auj = new Date();
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === auj.toDateString()) return heure;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: d.getFullYear() === auj.getFullYear() ? undefined : 'numeric' }) + ' · ' + heure;
}

function bulle(m) {
  const moi = m.auteur === S.utilisateur?.uid;
  const rq = m.type === 'remarque';
  return h`<div class="bulle ${moi ? 'de-moi' : ''} ${rq ? 'rq ' + (m.statut || 'ouverte') : ''}" id="msg-${m.id}">
    <div class="bulle-tete"><b>${moi ? 'Vous' : nomAuteur(m)}</b><span>${quand(m.creeLe)}</span></div>
    ${rq ? h`<div class="bulle-cible">⚑ Remarque sur <a href="${lienInterne(m.cible?.lien)}">${m.cible?.libelle || 'une page'}</a> <span class="statut-rq ${m.statut}">${STATUTS[m.statut] || ''}</span></div>` : ''}
    <div class="bulle-texte">${m.texte}</div>
    ${rq && m.statut !== 'ouverte' ? h`<div class="bulle-reponse"><b>${m.traitePar ? nomAuteur({ auteur: m.traitePar, auteurNom: m.traiteParNom }) : 'Le bureau'}</b>${m.reponse ? h` : ${m.reponse}` : ''}</div>` : ''}
    <div class="bulle-actions">
      ${rq && peutTraiter() && m.statut === 'ouverte' ? h`<button class="lien" data-action="traiter-remarque" data-id="${m.id}" data-statut="corrigee">✓ Corrigée</button>
        <button class="lien" data-action="traiter-remarque" data-id="${m.id}" data-statut="rejetee">Pas d’erreur</button>` : ''}
      ${rq && peutTraiter() && m.statut !== 'ouverte' ? h`<button class="lien" data-action="rouvrir-remarque" data-id="${m.id}">Rouvrir</button>` : ''}
      ${peutSupprimer(m) ? h`<button class="lien danger" data-action="suppr-message" data-id="${m.id}">Supprimer</button>` : ''}
    </div></div>`;
}

/* Fenêtre de chat flottante : un bouton rond en bas à droite ouvre la conversation. */
const CHAT = { ouvert: false, filtre: 'tout' };
const FILTRES_COURTS = { tout: 'Tout', remarques: 'À vérifier', traitees: 'Traitées', mes: 'Mes remarques' };

export function bulleChat() {
  if (!S.aid || !S.d) return '';
  const n = nonLus();
  if (!CHAT.ouvert) {
    return h`<button class="chat-bouton pas-imprime" data-action="ouvrir-chat" aria-label="Ouvrir la discussion">💬${n ? h`<span class="pastille">${n > 9 ? '9+' : n}</span>` : ''}</button>`;
  }
  const c = ctx();
  const moi = S.utilisateur?.uid;
  const tous = c.messages;
  const filtre = CHAT.filtre;
  const liste = {
    tout: tous,
    remarques: tous.filter(m => m.type === 'remarque' && m.statut === 'ouverte'),
    traitees: tous.filter(m => m.type === 'remarque' && m.statut !== 'ouverte'),
    mes: tous.filter(m => m.type === 'remarque' && m.auteur === moi),
  }[filtre] || tous;
  const nbOuvertes = tous.filter(m => m.type === 'remarque' && m.statut === 'ouverte').length;
  setTimeout(() => { marquerLu(); const f = document.getElementById('fil'); if (f) f.scrollTop = f.scrollHeight; }, 0);
  return h`<section class="chat-panneau pas-imprime" role="dialog" aria-label="Discussion">
    <div class="chat-tete"><b>Discussion</b><span class="petit">${c.asso.nom || ''}</span>
      <button class="chat-fermer" data-action="fermer-chat" aria-label="Fermer">✕</button></div>
    <div class="chat-filtres">${Object.entries(FILTRES_COURTS).map(([k, t]) => h`<button class="${k === filtre ? 'on' : ''}" data-action="chat-filtre" data-filtre="${k}">${t}${k === 'remarques' && nbOuvertes ? h` <span class="pastille">${nbOuvertes}</span>` : ''}</button>`)}</div>
    <div id="fil" class="fil">${liste.length ? liste.slice(-300).map(bulle) : h`<p class="vide">${filtre === 'tout' ? 'Aucun message pour l’instant. Écrivez le premier !' : 'Rien ici pour l’instant.'}</p>`}</div>
    ${filtre === 'tout' ? h`<form class="saisie-message" data-submit="envoyer-message">
      <textarea name="texte" rows="1" maxlength="${LONGUEUR}" placeholder="Écrire un message…" required></textarea>
      <button class="btn" aria-label="Envoyer">➤</button></form>`
      : h`<p class="petit chat-aide">Pour signaler une erreur : bouton « Faire une remarque » en bas de la page concernée.</p>`}
  </section>`;
}
export function ouvrirChat(filtre = 'tout') {
  CHAT.ouvert = true; CHAT.filtre = FILTRES_COURTS[filtre] ? filtre : 'tout';
  document.getElementById('haut')?.classList.remove('tiroir');
  document.body.classList.remove('sans-defilement');
  rendre();
}

/* Ancienne adresse #/discussion (liens des notifications) : ouvre le chat sur le tableau de bord. */
VUES.discussion = (filtre = 'tout') => {
  CHAT.ouvert = true; if (FILTRES_COURTS[filtre]) CHAT.filtre = filtre;
  return VUES.tableau();
};
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/discussion"]');
  if (!a) return;
  e.preventDefault();
  document.querySelectorAll('.deroulant').forEach(d => d.classList.add('cache'));
  ouvrirChat(a.getAttribute('href').split('/')[2]);
}, true);

/* Téléphone : la fenêtre de chat suit la partie visible de l'écran (le clavier la réduit),
   pour que la bande « Discussion » reste toujours en haut et la saisie juste au-dessus du clavier. */
function suivreEcranVisible() {
  const vv = window.visualViewport;
  if (!vv) return;
  const maj = () => {
    const r = document.documentElement.style;
    r.setProperty('--vv-haut', vv.offsetTop + 'px');
    r.setProperty('--vv-h', vv.height + 'px');
    document.documentElement.classList.toggle('clavier', vv.height < window.innerHeight - 120);
    const f = document.getElementById('fil');
    if (f && CHAT.ouvert) f.scrollTop = f.scrollHeight;
  };
  vv.addEventListener('resize', maj);
  vv.addEventListener('scroll', maj);
  maj();
}
suivreEcranVisible();

/* Entrée envoie le message (Maj + Entrée : retour à la ligne). */
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || !e.target.closest?.('.saisie-message textarea')) return;
  e.preventDefault();
  e.target.form.requestSubmit();
});

/* ───────── actions ───────── */
Object.assign(ACTIONS, {
  'ouvrir-chat'() { ouvrirChat(CHAT.filtre); },
  'fermer-chat'() { CHAT.ouvert = false; rendre(); },
  'chat-filtre'(el) { ouvrirChat(el.dataset.filtre); },
  async 'envoyer-message'(f) {
    const texte = f.texte.value.trim();
    if (!texte) return;
    f.texte.value = '';
    await ecrire({ type: 'message', texte: texte.slice(0, LONGUEUR), auteur: S.utilisateur.uid, auteurNom: monNom(), membreId: monRole()?.membreId || null, creeLe: new Date().toISOString() });
    // le champ garde le focus : on redessine tout de suite pour afficher le message, puis on y revient
    S.rendreEnAttente = false; rendre();
    document.querySelector('.saisie-message textarea')?.focus();
  },
  async remarque() {
    const cx = contexte();
    const v = await formulaire('Faire une remarque', h`<p class="petit">Sur : <b>${cx.libelle}</b></p>
      <label>Qu’est-ce qui ne va pas ?<textarea name="texte" rows="4" maxlength="${LONGUEUR}" required placeholder="Ex. : mon versement de secours du 30/08 n’apparaît pas ; le solde devrait être…"></textarea></label>
      <p class="petit">Votre remarque est visible par tous les membres dans la Discussion. Le bureau la vérifie et corrige l’information si l’erreur est avérée.</p>`, { valider: 'Envoyer la remarque' });
    if (!v?.texte?.trim()) return;
    await ecrire({ type: 'remarque', statut: 'ouverte', texte: v.texte.trim().slice(0, LONGUEUR), cible: { lien: lienInterne(cx.lien), libelle: String(cx.libelle).slice(0, 120) },
      auteur: S.utilisateur.uid, auteurNom: monNom(), membreId: monRole()?.membreId || null, creeLe: new Date().toISOString() });
    toast('Remarque envoyée au bureau.');
  },
  async 'traiter-remarque'(el) {
    const m = ctx().messages.find(x => x.id === el.dataset.id);
    if (!m) return;
    const corrigee = el.dataset.statut === 'corrigee';
    const v = await formulaire(corrigee ? 'Remarque corrigée' : 'Pas d’erreur', h`<p class="petit">« ${court(m.texte, 160)} »</p>
      <label>Réponse à ${nomAuteur(m)}${corrigee ? ' (facultatif)' : ''}<textarea name="reponse" rows="3" maxlength="${LONGUEUR}" ${corrigee ? '' : brut('required')} placeholder="${corrigee ? 'Ex. : versement ajouté, merci.' : 'Expliquez pourquoi l’information est juste.'}"></textarea></label>
      ${corrigee ? h`<p class="petit">Pensez à faire la correction sur <a href="${lienInterne(m.cible?.lien)}">${m.cible?.libelle || 'la page'}</a> si ce n’est pas déjà fait.</p>` : ''}`, { valider: 'Enregistrer' });
    if (!v) return;
    await ecrire({ id: m.id, statut: el.dataset.statut, reponse: (v.reponse || '').trim().slice(0, LONGUEUR), traitePar: S.utilisateur.uid, traiteParNom: `${monNom()} (${ROLES[role()] || role()})`, traiteLe: new Date().toISOString() });
    toast('Remarque mise à jour.');
  },
  async 'rouvrir-remarque'(el) {
    await ecrire({ id: el.dataset.id, statut: 'ouverte', reponse: '', traitePar: S.utilisateur.uid, traiteParNom: '', traiteLe: new Date().toISOString() });
  },
  async 'suppr-message'(el) {
    if (!(await confirmer('Supprimer le message', 'Ce message sera supprimé pour tout le monde.', 'Supprimer'))) return;
    await S.moteur.supprimer(S.aid, 'messages', el.dataset.id);
    toast('Message supprimé.');
  },
});

