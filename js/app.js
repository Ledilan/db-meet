/* db_meet — application (routage, mise en page, écrans communs). */

import { FIREBASE, APPLICATION } from './config.js';
import { MoteurDemo, MoteurFirebase } from './donnees.js';
import { ROLES, peut, CAISSES_PAR_DEFAUT, PARAMETRES_PAR_DEFAUT, format, situationEmprunt } from './calculs.js';
import { h, brut, esc, toast } from './ui.js';
import { VUES, ACTIONS, COULEUR, LOGO } from './vues.js';
import './statistiques.js';
import { notificationsDiscussion, barreRemarques, bulleChat } from './discussion.js';
import { signalerAuSysteme, preparer as preparerNotifsOS, etatAutorisation, demanderAutorisation } from './notif-os.js';

/* ───────────── état global ───────────── */
export const S = {
  moteur: null,
  utilisateur: null,
  aid: localStorage.getItem('dbmeet-asso') || null,
  d: null,            // données de l'association ouverte
  admin: false,
  fermer: null,       // désabonnement des écouteurs temps réel
  rendreEnAttente: false,
  codeEnAttente: null,
};

export const configure = !!FIREBASE.apiKey;

export function ctx() {
  const d = S.d || {};
  const a = d.asso || {};
  return {
    asso: a,
    caisses: a.caisses?.length ? a.caisses : CAISSES_PAR_DEFAUT,
    parametres: { ...PARAMETRES_PAR_DEFAUT, ...(a.parametres || {}) },
    membres: (d.membres || []).slice().sort(triMembres),
    reunions: (d.reunions || []).slice().sort((x, y) => (y.date || '').localeCompare(x.date || '')),
    mouvements: d.mouvements || [],
    emprunts: (d.emprunts || []).slice().sort((x, y) => (y.date || '').localeCompare(x.date || '')),
    resolutions: d.resolutions || [],
    paiements: d.paiements || [],
    messages: (d.messages || []).slice().sort((x, y) => String(x.creeLe || '').localeCompare(String(y.creeLe || ''))),
    roles: d.roles || [],
    invitations: d.invitations || [],
  };
}
function triMembres(a, b) {
  const c = (a.categorie === 'enfant') - (b.categorie === 'enfant');
  return c || (a.nom || '').localeCompare(b.nom || '', 'fr');
}

export function monRole() {
  const r = (S.d?.roles || []).find(x => x.id === S.utilisateur?.uid);
  return r || null;
}
export function role() { return monRole()?.role || (S.admin ? 'commissaire' : 'membre'); }
export function droit(action) { return peut(role(), action); }
export const devise = () => ctx().parametres.devise || 'FCFA';
export const fmt = v => format(v, devise());
export function nomMembre(id) {
  const m = (S.d?.membres || []).find(x => x.id === id);
  return m ? (m.appellation && m.appellation !== m.nom ? `${m.appellation}` : m.nom) : (id ? '?' : '—');
}
export function nomCaisse(id) { return ctx().caisses.find(c => c.id === id)?.nom || id || '—'; }

export function aller(hash) { if (location.hash === hash) rendre(); else location.hash = hash; }

/* ───────────── démarrage ───────────── */
async function demarrer() {
  if (window.__dbmeetDemarre) return; // une seule instance (copie en ligne ou embarquée)
  window.__dbmeetDemarre = true;
  enregistrerServiceWorker();
  const mode = localStorage.getItem('dbmeet-mode');
  S.moteur = mode === 'demo' || !configure ? new MoteurDemo() : new MoteurFirebase(FIREBASE);
  if (S.moteur.mode === 'demo' && mode !== 'demo') { S.moteur = null; rendre(); return; }
  try {
    await S.moteur.demarrer(async u => {
      S.utilisateur = u;
      if (S.moteur.mode === 'demo') { S.aid = 'demo'; }
      if (u) S.admin = await S.moteur.estAdminPlateforme();
      if (u && S.codeEnAttente && S.moteur.mode === 'firebase') {
        const code = S.codeEnAttente; S.codeEnAttente = null;
        try { S.aid = await S.moteur.rejoindre(code); localStorage.setItem('dbmeet-asso', S.aid); toast('Bienvenue dans l’association !'); }
        catch (e) { toast(e.message, true); }
      }
      if (u && S.aid) ouvrirAssociation(S.aid); else rendre();
    });
  } catch (e) {
    document.getElementById('racine').innerHTML = h`<div class="accueil"><div class="boite"><h2>Connexion impossible</h2><p>${e.message}</p><p class="petit">Vérifiez votre connexion Internet puis rechargez la page.</p><button class="btn sec" data-action="demo">Essayer avec des données fictives</button></div></div>`.s;
  }
}

export function ouvrirAssociation(aid) {
  if (S.fermer) S.fermer();
  S.aid = aid; S.d = null;
  localStorage.setItem('dbmeet-asso', aid);
  rendre();
  S.fermer = S.moteur.ouvrir(aid, donnees => {
    if (donnees.erreur) {
      toast('Accès refusé ou association introuvable.', true);
      fermerAssociation();
      return;
    }
    const premiere = !S.d;
    S.d = donnees;
    if (!S.d.asso) { fermerAssociation(); return; }
    planifierRendu();
    if (premiere) preparerNotifsOS();
    signalerAuSysteme(aid, notifications(), S.d.asso.nom);
  });
}
export function fermerAssociation() {
  if (S.fermer) S.fermer();
  S.fermer = null; S.aid = null; S.d = null;
  localStorage.removeItem('dbmeet-asso');
  aller('#/');
  rendre();
}

/* Ne pas redessiner pendant une saisie : on attend que le champ perde le focus. */
function planifierRendu() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#racine') || document.getElementById('fenetre').open) {
    S.rendreEnAttente = true;
    return;
  }
  rendre();
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (S.rendreEnAttente && !document.getElementById('fenetre').open) { S.rendreEnAttente = false; planifierRendu(); }
}, 50));
document.getElementById('fenetre').addEventListener('close', () => setTimeout(() => {
  if (S.rendreEnAttente) { S.rendreEnAttente = false; planifierRendu(); }
}, 50));

/* ───────────── routage ───────────── */
function route() {
  const [vue = 'tableau', ...params] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return { vue, params };
}

export function rendre() {
  const racine = document.getElementById('racine');
  const { vue, params } = route();
  if (vue === 'rejoindre' && params[0]) S.codeEnAttente = params[0];

  if (!S.moteur) { racine.innerHTML = ecranConnexion().s; return; }
  if (!S.utilisateur) { racine.innerHTML = ecranConnexion().s; return; }
  if (vue === 'maj') { history.replaceState(null, '', '#/tableau'); location.reload(); return; }
  if (vue === 'admin' && S.admin) { racine.innerHTML = ecranAdmin().s; chargerAdmin(); return; }
  if (S.codeEnAttente && S.moteur.mode === 'firebase') {
    const code = S.codeEnAttente; S.codeEnAttente = null;
    S.moteur.rejoindre(code).then(aid => { toast('Bienvenue dans l’association !'); location.hash = '#/'; ouvrirAssociation(aid); })
      .catch(e => { toast(e.message, true); location.hash = '#/'; rendre(); });
  }
  if (!S.aid) { racine.innerHTML = ecranAssociations().s; chargerAssociations(); return; }
  if (!S.d) { racine.innerHTML = '<div class="demarrage"><img src="icones/icone-192.png" alt=""><b>db_meet</b><small>Ouverture de l’association…</small></div>'; return; }

  const v = VUES[vue] || VUES.tableau;
  let contenu;
  try { contenu = v(...params); } catch (e) { console.error(e); contenu = h`<div class="carte"><h2>Erreur d’affichage</h2><p>${e.message}</p></div>`; }
  const defilement = window.scrollY;
  const memeVue = racine.dataset.vue === location.hash;
  racine.innerHTML = gabarit(vue, contenu).s;
  racine.dataset.vue = location.hash;
  if (memeVue) window.scrollTo(0, defilement);
  else document.querySelector('#nav a.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  bienvenue();
}

const MENU = [
  ['tableau', '▦', 'Tableau de bord'],
  ['reunions', '◷', 'Réunions'],
  ['membres', '☺', 'Membres'],
  ['caisses', '¤', 'Caisses'],
  ['prets', '⇄', 'Prêts'],
  ['resolutions', '✓', 'Résolutions'],
  ['paiements', '▣', 'Paiements'],
  ['rapports', '▤', 'Rapports'],
  ['statistiques', '▥', 'Statistiques'],
  ['cassation', '⟲', 'Cassation'],
  ['parametres', '⚙', 'Paramètres'],
];
const menuVisible = () => MENU;

/* Initiales pour l'avatar du membre connecté. */
const initiales = t => String(t || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('') || '?';
export const nomCompte = () => {
  const r = monRole();
  const brut = (r?.membreId && nomMembre(r.membreId) !== '?' ? nomMembre(r.membreId) : '')
    || [r?.nom, S.utilisateur.nom].find(x => x && !String(x).includes('@')) || '';
  if (brut) return brut;
  const local = String(S.utilisateur.email || 'Membre').split('@')[0].replace(/[._-]+/g, ' ').trim();
  return local.charAt(0).toUpperCase() + local.slice(1);
};
export function identiteAsso() {
  const c = ctx();
  const ch = c.asso.charte || {};
  return {
    logo: ch.logo && LOGO.test(ch.logo) ? ch.logo : null,
    titre: ch.sigle || c.asso.nom || 'db_meet',
    sous: ch.devise || ch.nomComplet || (ch.sigle ? c.asso.nom : 'db_meet'),
    style: [ch.couleur && COULEUR.test(ch.couleur) ? `--encre:${ch.couleur}` : '', ch.couleur2 && COULEUR.test(ch.couleur2) ? `--indigo:${ch.couleur2};--indigo-d:${ch.couleur2}` : ''].filter(Boolean).join(';'),
  };
}

/* ───────────── notifications (calculées à partir des données, pas de serveur) ───────────── */
export function notifications() {
  const c = ctx();
  const moi = monRole()?.membreId;
  const l = [];
  if (S.majDispo && (!embarque() || enLigneDansApk())) l.push({ cle: 'maj-' + S.majDispo, ic: '⟳', texte: `Version ${S.majDispo} en cours de publication : elle s’installera à la prochaine ouverture`, lien: '#/tableau' });
  if (S.majDispo && embarque() && !enLigneDansApk()) l.push({ cle: 'maj-' + S.majDispo, ic: '⬇', texte: `Nouvelle version ${S.majDispo} disponible : touchez pour la charger (connexion Internet nécessaire)`, lien: '#/maj', fort: true });
  if (S.majFaite) l.push({ cle: 'majok-' + S.majFaite.a, ic: '★', texte: `Application mise à jour : version ${S.majFaite.a} (avant ${S.majFaite.de})`, lien: '#/tableau' });
  const enDirect = c.reunions.find(x => x.statut === 'en_cours');
  if (enDirect) l.push({ cle: 'direct-' + enDirect.id, ic: '●', texte: `Réunion en cours chez ${enDirect.hote || 'l’hôte'}`, lien: '#/reunion/' + enDirect.id, fort: true });
  const auj = new Date().toISOString().slice(0, 10);
  const proch = c.reunions.filter(r => r.statut === 'planifiee' && (r.date || '') >= auj).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (proch) l.push({ cle: 'proch-' + proch.id + proch.date, ic: '◷', texte: `Prochaine réunion le ${new Date(proch.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}${proch.hote ? ' chez ' + proch.hote : ''}`, lien: '#/reunion/' + proch.id });
  if (droit('paiements')) {
    const n = c.paiements.filter(p => p.statut === 'declare').length;
    if (n) l.push({ cle: 'pay-' + n, ic: '▣', texte: `${n} paiement(s) Mobile Money à valider`, lien: '#/paiements', fort: true });
  }
  for (const p of c.paiements.filter(p => moi && p.membreId === moi && p.statut !== 'declare').slice(-3)) {
    l.push({ cle: 'mp-' + p.id + p.statut, ic: p.statut === 'valide' ? '✓' : '✕', texte: `Votre paiement de ${fmt(p.montant)} a été ${p.statut === 'valide' ? 'validé' : 'rejeté'}`, lien: '#/paiements' });
  }
  for (const e of c.emprunts) {
    if (e.statut === 'solde') continue;
    const s = situationEmprunt(e, c.mouvements);
    if (!s.enRetard) continue;
    if (e.membreId === moi) l.push({ cle: 'pret-' + e.id, ic: '⚠', texte: `Votre prêt est en retard : reste ${fmt(s.reste)}`, lien: '#/membre/' + moi, fort: true });
    else if (droit('emprunts')) l.push({ cle: 'pret-' + e.id, ic: '⚠', texte: `Prêt en retard : ${nomMembre(e.membreId)} (reste ${fmt(s.reste)})`, lien: '#/prets' });
  }
  if (droit('acces')) {
    const n = c.invitations.filter(i => !i.utilisePar).length;
    if (n) l.push({ cle: 'inv-' + n, ic: '✉', texte: `${n} invitation(s) pas encore utilisée(s)`, lien: '#/membres' });
  }
  l.push(...notificationsDiscussion());
  for (const r of c.resolutions.filter(r => r.statut === 'en_suivi').slice(0, 3)) l.push({ cle: 'res-' + r.id, ic: '✓', texte: 'À suivre : ' + r.texte, lien: '#/resolutions' });
  return l;
}
const CLE_VUES = 'dbmeet-notifs-vues';
const notifsVues = () => { try { return new Set(JSON.parse(localStorage.getItem(CLE_VUES) || '[]')); } catch { return new Set(); } };

const TITRES = { discussion: 'Discussion', reunion: 'Réunion', membre: 'Fiche membre', menu: 'Menu', admin: 'Plateforme', profil: 'Mon profil' };
const titrePage = vue => TITRES[vue] || (MENU.find(([id]) => id === vue) || [])[2] || 'db_meet';

function gabarit(vue, contenu) {
  const c = ctx();
  const enDirect = c.reunions.find(x => x.statut === 'en_cours');
  const actif = { reunion: 'reunions', membre: 'membres', menu: 'menu', utilisateurs: 'membres', charte: 'parametres' }[vue] || vue;
  const aValider = c.paiements.filter(p => p.statut === 'declare').length;
  const demo = S.moteur.mode === 'demo';
  const id = identiteAsso();
  const nom = nomCompte();
  const notifs = notifications();
  const vues = notifsVues();
  const nonLues = notifs.filter(x => !vues.has(x.cle)).length;
  return h`<div id="app" style="${id.style}">
  <header id="haut">
    <div class="haut-ligne">
      <button class="icone-haut burger" data-action="menu-lateral" aria-label="Ouvrir le menu" aria-controls="nav">☰</button>
      <span class="titre-page">${titrePage(vue)}</span>
      <a class="marque-haut" href="#/tableau" title="${c.asso.nom}">${id.logo ? h`<img src="${id.logo}" alt="Logo" class="logo-asso">` : h`<img src="icones/icone.svg" alt="">`}
        <span><b>${id.titre}</b><small>${id.sous}</small></span></a>
      <div class="recherche" role="search">
        <span class="loupe" aria-hidden="true">⌕</span>
        <input type="search" id="recherche" data-input="rechercher" placeholder="Rechercher un membre, une réunion, un prêt…" autocomplete="off" aria-label="Rechercher">
        <div id="resultats" class="deroulant cache"></div>
      </div>
      <div class="haut-actions">
        <button class="icone-haut" data-action="ouvrir-recherche" aria-label="Rechercher">⌕</button>
        <div class="cloche-zone">
          <button class="icone-haut cloche" data-action="cloche" aria-label="Notifications">🔔${nonLues ? h`<span class="pastille">${nonLues > 9 ? '9+' : nonLues}</span>` : ''}</button>
          <div id="notifs" class="deroulant cache">
            <div class="deroulant-titre">Notifications</div>
            ${etatAutorisation() === 'default' ? h`<a href="#" class="notif" data-action="activer-notifs-os"><span class="ic">🔔</span><span><b>Recevoir les notifications sur cet appareil</b></span></a>` : ''}
            ${notifs.length ? notifs.map(x => h`<a href="${x.lien}" class="notif ${vues.has(x.cle) ? '' : 'nouvelle'} ${x.fort ? 'forte' : ''}"><span class="ic">${x.ic}</span><span>${x.texte}</span></a>`) : h`<p class="petit" style="padding:12px">Rien de nouveau.</p>`}
          </div>
        </div>
        <div class="cloche-zone">
          <button class="moi" data-action="menu-compte" aria-label="Mon compte"><span class="avatar">${initiales(nom)}</span><span class="moi-txt"><b>${nom}</b><small>${ROLES[role()] || role()}</small></span></button>
          <div id="menu-compte" class="deroulant droite cache">
            <div class="deroulant-titre">${nom}<div class="petit">${S.utilisateur.email || ''} · ${ROLES[role()] || role()}</div></div>
            <a href="#/profil">◉&nbsp; Mon profil</a>
            ${monRole()?.membreId ? h`<a href="#/membre/${monRole().membreId}">¤&nbsp; Mon compte (cotisations, prêts)</a>` : ''}
            ${S.admin ? h`<a href="#/admin">★&nbsp; Plateforme</a>` : ''}
            ${demo ? h`<label style="padding:8px 14px;margin:0">Voir comme<select data-change="profil-demo">${Object.entries(ROLES).map(([k, t]) => h`<option value="${k}" ${k === role() ? brut('selected') : ''}>${t}</option>`)}</select></label>` : ''}
            <a href="#" data-action="changer-asso">⇆&nbsp; Changer d’association</a>
            <a href="#" data-action="deconnexion" class="danger">⏻&nbsp; ${demo ? 'Quitter la démo' : 'Déconnexion'}</a>
          </div>
        </div>
      </div>
    </div>
    <div id="voile" data-action="menu-lateral"></div>
    <nav id="nav"><div class="tiroir-tete">${id.logo ? h`<img src="${id.logo}" alt="Logo" class="logo-asso">` : h`<img src="icones/icone.svg" alt="">`}<span><b>${id.titre}</b><small>${nom} · ${ROLES[role()] || role()}</small></span></div>${menuVisible().map(([mid, ic, t]) => h`<a href="#/${mid}" class="${actif === mid ? 'on' : ''}"><span class="ic">${ic}</span><span class="t">${t}</span>${mid === 'paiements' && aValider && droit('paiements') ? h`<span class="pastille">${aValider}</span>` : ''}${mid === 'reunions' && enDirect ? h`<span class="pastille">●</span>` : ''}</a>`)}</nav>
  </header>
  <main>
    ${demo ? h`<div class="bandeau info pas-imprime">Mode démonstration : données fictives enregistrées seulement dans ce navigateur. <button class="lien" data-action="reinit-demo">Réinitialiser</button></div>` : ''}
    ${c.asso.statut === 'suspendue' ? h`<div class="bandeau warn">Cette association est suspendue par l’administrateur de la plateforme : les données sont en lecture seule.</div>` : ''}
    ${enDirect && vue !== 'reunion' ? h`<div class="bandeau direct pas-imprime"><span class="point-direct"></span>Réunion en cours (${enDirect.hote || 'hôte non précisé'}). <a href="#/reunion/${enDirect.id}">Rejoindre</a>${enDirect.visio ? h` · <a href="${lienSur(enDirect.visio)}" target="_blank" rel="noopener">Visioconférence</a>` : ''}</div>` : ''}
    <div class="imprime-seul entete-impression">${id.logo ? h`<img src="${id.logo}" alt="">` : ''}<div><b>${c.asso.charte?.nomComplet || c.asso.nom}</b>${c.asso.charte?.devise ? h`<div class="petit">${c.asso.charte.devise}</div>` : ''}</div></div>
    ${contenu}
    ${barreRemarques(vue)}
  </main>
  <footer id="pied-page"><span>© ${new Date().getFullYear()} ${c.asso.charte?.nomComplet || c.asso.nom}${c.asso.charte?.devise ? ' · ' + c.asso.charte.devise : ''}</span>
    <span>db_meet ${APPLICATION.version} · <a href="https://dbinformatique.cm" target="_blank" rel="noopener">D&amp;B Informatique</a></span></footer>
  ${bulleChat()}
  </div>`;
}

/* ───────────── recherche globale ───────────── */
const sansAccent = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function rechercher(q) {
  const c = ctx();
  const t = sansAccent(q).trim();
  if (t.length < 2) return [];
  const ok = (...champs) => champs.some(x => sansAccent(x).includes(t));
  const r = [];
  for (const [mid, ic, titre] of MENU) if (ok(titre)) r.push({ ic, texte: titre, detail: 'Rubrique', lien: '#/' + mid });
  for (const m of c.membres) if (ok(m.nom, m.appellation, m.foyer, m.telephone)) r.push({ ic: '☺', texte: m.nom, detail: [m.appellation, m.foyer].filter(Boolean).join(' · ') || 'Membre', lien: '#/membre/' + m.id });
  for (const x of c.reunions) {
    const d = x.date ? new Date(x.date + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    if (ok(d, x.date, x.hote, x.lieu, x.pv)) r.push({ ic: '◷', texte: 'Réunion du ' + d, detail: x.hote ? 'chez ' + x.hote : '', lien: '#/reunion/' + x.id });
  }
  for (const e of c.emprunts) if (ok(nomMembre(e.membreId), c.membres.find(m => m.id === e.membreId)?.nom, e.remarque)) r.push({ ic: '⇄', texte: 'Prêt de ' + nomMembre(e.membreId), detail: fmt(e.principal), lien: '#/prets' });
  for (const x of c.resolutions) if (ok(x.texte, x.responsable)) r.push({ ic: '✓', texte: x.texte, detail: 'Résolution', lien: '#/resolutions' });
  return r.slice(0, 12);
}
function fermerDeroulants(sauf) {
  for (const el of document.querySelectorAll('.deroulant')) if (el.id !== sauf) el.classList.add('cache');
}
/* Un clic ailleurs ferme les menus déroulants (sauf celui dans lequel on clique). */
document.addEventListener('click', e => {
  for (const el of document.querySelectorAll('.deroulant')) {
    const zone = el.closest('.cloche-zone, .recherche');
    if (!zone || !zone.contains(e.target)) el.classList.add('cache');
  }
}, true);
document.addEventListener('focusin', e => { if (e.target.id === 'recherche' && e.target.value.trim()) document.getElementById('resultats')?.classList.remove('cache'); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { fermerDeroulants(); document.getElementById('haut')?.classList.remove('cherche'); }
  if (e.key === 'Enter' && e.target.id === 'recherche') {
    const premier = document.querySelector('#resultats a');
    if (premier) { e.preventDefault(); e.target.blur(); ACTIONS['aller-resultat'](premier); }
  }
});

/* ───────────── message de bienvenue (une fois par connexion) ───────────── */
function bienvenue() {
  if (sessionStorage.getItem('dbmeet-bienvenue') === S.aid) return;
  sessionStorage.setItem('dbmeet-bienvenue', S.aid);
  const c = ctx();
  const id = identiteAsso();
  const nom = nomCompte();
  const prenom = String(nom).split(/\s+/).find(x => x && x !== x.toUpperCase()) || String(nom).split(/\s+/)[0];
  const heure = new Date().getHours();
  const salut = heure < 5 || heure >= 18 ? 'Bonsoir' : 'Bonjour';
  const notifs = notifications();
  const d = document.getElementById('fenetre');
  if (d.open) return;
  d.innerHTML = h`<form method="dialog" class="bienvenue">
    <div class="bienvenue-tete">${id.logo ? h`<img src="${id.logo}" alt="">` : h`<img src="icones/icone.svg" alt="">`}
      <div><small>${c.asso.charte?.nomComplet || c.asso.nom}</small><h2>${salut} ${prenom} !</h2></div></div>
    <div class="bienvenue-corps">
      <p>Bienvenue dans l’espace de <b>${c.asso.nom}</b>. Vous êtes connecté(e) en tant que <b>${ROLES[role()] || role()}</b>.</p>
      ${c.asso.charte?.devise ? h`<p class="devise">« ${c.asso.charte.devise} »</p>` : ''}
      ${notifs.length ? h`<ul>${notifs.slice(0, 4).map(x => h`<li><span class="ic">${x.ic}</span> ${x.texte}</li>`)}</ul>` : h`<p class="petit">Rien de nouveau depuis votre dernière visite.</p>`}
      <div class="boutons"><button class="btn" value="ok">Commencer</button></div>
    </div></form>`.s;
  d.setAttribute('style', id.style);
  d.addEventListener('close', () => d.removeAttribute('style'), { once: true });
  d.returnValue = '';
  d.showModal();
}

export function lienSur(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.href : '#'; } catch { return '#'; }
}

/* Menu complet sur mobile. */
VUES.menu = () => h`<div class="entete"><h1>Menu</h1></div><div class="carte liste-assos">
  ${menuVisible().map(([id, ic, t]) => h`<a href="#/${id}"><span>${ic}&nbsp; ${t}</span><span>›</span></a>`)}
  ${S.admin ? h`<a href="#/admin"><span>★&nbsp; Plateforme</span><span>›</span></a>` : ''}
  <a href="#" data-action="changer-asso"><span>Changer d’association</span><span>›</span></a>
  <a href="#" data-action="deconnexion"><span>${S.moteur.mode === 'demo' ? 'Quitter la démo' : 'Déconnexion'}</span><span>›</span></a></div>
  ${S.moteur.mode === 'demo' ? h`<div class="carte"><label>Voir l’application comme
  <select data-change="profil-demo">${Object.entries(ROLES).map(([k, t]) => h`<option value="${k}" ${k === role() ? brut('selected') : ''}>${t}</option>`)}</select></label></div>` : ''}`;

/* ───────────── écrans hors association ───────────── */
function marque(sous = 'Réunions, cotisations et caisses') {
  return h`<div class="marque"><img src="icones/icone.svg" alt=""><div><b>db<i>_</i>meet</b><span>${sous}</span></div></div>`;
}

function ecranConnexion() {
  const inscription = route().params[0] === 'inscription' || route().vue === 'inscription';
  return h`<div class="accueil"><div class="boite">${marque()}
  ${configure ? h`<form data-submit="${inscription ? 'inscription' : 'connexion'}">
    <h2>${inscription ? 'Créer mon compte' : 'Se connecter'}</h2>
    ${inscription ? h`<label>Nom et prénom<input name="nom" required autocomplete="name"></label>` : ''}
    <label>Adresse e-mail<input name="email" type="email" required autocomplete="email"></label>
    <label>Mot de passe<input name="mdp" type="password" required minlength="8" autocomplete="${inscription ? 'new-password' : 'current-password'}"></label>
    <p class="erreur" data-erreur></p>
    <button class="btn">${inscription ? 'Créer le compte' : 'Se connecter'}</button>
    <p class="petit" style="margin-top:12px;text-align:center">${inscription
      ? h`Déjà un compte ? <a href="#/connexion">Se connecter</a>`
      : h`<a href="#/inscription">Créer un compte</a> · <a href="#" data-action="mdp-oublie">Mot de passe oublié</a>`}</p>
    ${S.codeEnAttente ? h`<p class="bandeau info" style="margin-top:12px">Vous avez reçu une invitation : connectez-vous ou créez votre compte pour rejoindre l’association.</p>` : ''}
  </form><div class="separateur">ou</div>` : h`<p class="petit" style="margin-bottom:14px">Le serveur n’est pas encore configuré : seule la démonstration est disponible.</p>`}
  <button class="btn sec" data-action="demo">Essayer avec des données fictives</button>
  <p class="petit" style="margin-top:16px;text-align:center">${APPLICATION.nom} ${APPLICATION.version} · ${APPLICATION.editeur}</p>
  </div></div>`;
}

let assosChargees = null;
function ecranAssociations() {
  return h`<div class="accueil"><div class="boite">${marque('Bonjour ' + (S.utilisateur.nom || ''))}
    <h2>Mes associations</h2>
    <div class="liste-assos" id="mes-assos">${assosChargees ? listeAssos(assosChargees) : h`<p class="petit">Chargement…</p>`}</div>
    <div class="separateur">rejoindre</div>
    <form data-submit="rejoindre" class="ligne-form"><label style="margin:0">Code d’invitation<input name="code" required autocomplete="off"></label><button class="btn" style="width:auto">Rejoindre</button></form>
    <div class="separateur">ou</div>
    <button class="btn sec" data-action="creer-asso">Créer une nouvelle association</button>
    ${S.admin ? h`<p style="margin-top:12px;text-align:center"><a href="#/admin">Administration de la plateforme</a></p>` : ''}
    <p style="margin-top:14px;text-align:center"><button class="lien" data-action="deconnexion">Déconnexion</button></p>
  </div></div>`;
}
function listeAssos(l) {
  return l.length ? h`${l.map(a => h`<a href="#" data-action="ouvrir-asso" data-id="${a.id}"><span>${a.nom}</span><span>›</span></a>`)}`
    : h`<p class="petit">Vous ne faites encore partie d’aucune association. Demandez un code d’invitation au président ou à la présidente, ou créez la vôtre.</p>`;
}
async function chargerAssociations() {
  try {
    assosChargees = await S.moteur.mesAssociations();
    if (assosChargees.length === 1 && !sessionStorage.getItem('dbmeet-choix')) { ouvrirAssociation(assosChargees[0].id); return; }
    const el = document.getElementById('mes-assos');
    if (el) el.innerHTML = listeAssos(assosChargees).s;
  } catch (e) { toast(e.message, true); }
}

/* ───────────── administration de la plateforme ───────────── */
let toutesAssos = null;
function ecranAdmin() {
  return h`<div class="accueil" style="align-items:flex-start"><div class="boite" style="max-width:820px">${marque('Administration de la plateforme')}
    <p style="margin-bottom:12px"><a href="#/">‹ Retour</a></p>
    <div class="defile" id="admin-liste">${toutesAssos ? tableAdmin() : h`<p class="petit">Chargement…</p>`}</div></div></div>`;
}
function tableAdmin() {
  return h`<table><thead><tr><th>Association</th><th>Statut</th><th>Créée le</th><th></th></tr></thead><tbody>
  ${toutesAssos.map(a => h`<tr><td><b>${a.nom}</b><div class="petit">${a.id}</div></td>
    <td><span class="etiq ${a.statut === 'active' ? 'ok' : 'warn'}">${a.statut || 'active'}</span></td>
    <td>${a.creeLe?.toDate ? a.creeLe.toDate().toLocaleDateString('fr-FR') : '—'}</td>
    <td><button class="btn petit sec" data-action="admin-statut" data-id="${a.id}" data-statut="${a.statut === 'suspendue' ? 'active' : 'suspendue'}">${a.statut === 'suspendue' ? 'Réactiver' : 'Suspendre'}</button></td></tr>`)}
  </tbody></table>`;
}
async function chargerAdmin() {
  try {
    toutesAssos = await S.moteur.toutesAssociations();
    const el = document.getElementById('admin-liste');
    if (el) el.innerHTML = tableAdmin().s;
  } catch (e) { toast(e.message, true); }
}

/* ───────────── actions communes ───────────── */
Object.assign(ACTIONS, {
  async demo() {
    localStorage.setItem('dbmeet-mode', 'demo');
    S.moteur = new MoteurDemo();
    await S.moteur.demarrer(u => { S.utilisateur = u; S.aid = 'demo'; });
    location.hash = '#/tableau';
    ouvrirAssociation('demo');
  },
  async deconnexion() {
    if (S.fermer) S.fermer();
    if (S.moteur?.mode === 'demo') {
      localStorage.removeItem('dbmeet-mode');
      localStorage.removeItem('dbmeet-asso');
      location.hash = '';
      location.reload();
      return;
    }
    localStorage.removeItem('dbmeet-asso');
    sessionStorage.removeItem('dbmeet-bienvenue');
    S.aid = null; S.d = null; assosChargees = null;
    await S.moteur.deconnecter();
  },
  'changer-asso'() {
    if (S.moteur.mode === 'demo') { toast('La démonstration ne contient qu’une association.'); return; }
    sessionStorage.setItem('dbmeet-choix', '1');
    assosChargees = null;
    fermerAssociation();
  },
  'ouvrir-asso'(el) { location.hash = '#/tableau'; ouvrirAssociation(el.dataset.id); },
  async 'creer-asso'() {
    const { formulaire } = await import('./ui.js');
    const v = await formulaire('Nouvelle association', h`<label>Nom de l’association ou de la réunion<input name="nom" required maxlength="80"></label>
      <p class="petit">Vous en serez le président ou la présidente. Vous pourrez ensuite inviter les membres et répartir les rôles.</p>`, { valider: 'Créer' });
    if (!v) return;
    try { const aid = await S.moteur.creerAssociation(v.nom.trim()); location.hash = '#/parametres'; ouvrirAssociation(aid); toast('Association créée.'); }
    catch (e) { toast(e.message, true); }
  },
  async 'mdp-oublie'() {
    const email = document.querySelector('input[name=email]')?.value;
    if (!email) { toast('Saisissez d’abord votre adresse e-mail.', true); return; }
    try { await S.moteur.motDePasseOublie(email); toast('Un e-mail de réinitialisation a été envoyé.'); } catch (e) { toast(traduireErreur(e), true); }
  },
  async 'admin-statut'(el) {
    try {
      await S.moteur.F.updateDoc(S.moteur.F.doc(S.moteur.db, 'associations', el.dataset.id), { statut: el.dataset.statut });
      toast('Statut mis à jour.'); chargerAdmin();
    } catch (e) { toast(e.message, true); }
  },
  async 'activer-notifs-os'() {
    toast((await demanderAutorisation()) ? 'Notifications activées sur cet appareil.' : 'Notifications refusées : vous pouvez les autoriser dans les réglages.', false);
    rendre();
  },
  cloche() {
    const p = document.getElementById('notifs');
    fermerDeroulants('notifs');
    p.classList.toggle('cache');
    if (!p.classList.contains('cache')) {
      const vues = notifsVues();
      for (const x of notifications()) vues.add(x.cle);
      try { localStorage.setItem(CLE_VUES, JSON.stringify([...vues].slice(-200))); } catch {}
      document.querySelector('.cloche .pastille')?.remove();
    }
  },
  'menu-lateral'() {
    const haut = document.getElementById('haut');
    fermerDeroulants();
    haut.classList.toggle('tiroir');
    document.body.classList.toggle('sans-defilement', haut.classList.contains('tiroir'));
  },
  'menu-compte'() { fermerDeroulants('menu-compte'); document.getElementById('menu-compte').classList.toggle('cache'); },
  'ouvrir-recherche'() {
    const haut = document.getElementById('haut');
    haut.classList.toggle('cherche');
    if (haut.classList.contains('cherche')) document.getElementById('recherche').focus();
  },
  rechercher(el) {
    const zone = document.getElementById('resultats');
    const res = rechercher(el.value);
    zone.classList.toggle('cache', !el.value.trim());
    zone.innerHTML = (res.length
      ? h`${res.map(x => h`<a href="${x.lien}" data-action="aller-resultat"><span class="ic">${x.ic}</span><span><b>${x.texte}</b>${x.detail ? h`<small>${x.detail}</small>` : ''}</span></a>`)}`
      : h`<p class="petit" style="padding:12px">${el.value.trim().length < 2 ? 'Tapez au moins 2 lettres.' : 'Aucun résultat.'}</p>`).s;
  },
  'aller-resultat'(el) {
    document.getElementById('haut')?.classList.remove('cherche');
    location.hash = el.getAttribute('href');
  },
  async 'reinit-demo'() {
    S.moteur.reinitialiserDemo(); S.moteur.notifier(); toast('Démonstration réinitialisée.');
  },
});

const SOUMISSIONS = {
  async connexion(f) {
    await S.moteur.connecter(f.email.value.trim(), f.mdp.value);
  },
  async inscription(f) {
    await S.moteur.inscrire(f.email.value.trim(), f.mdp.value, f.nom.value.trim());
    toast('Compte créé. Un e-mail de vérification vous a été envoyé.');
  },
  async rejoindre(f) {
    const aid = await S.moteur.rejoindre(f.code.value);
    toast('Bienvenue dans l’association !');
    location.hash = '#/tableau';
    ouvrirAssociation(aid);
  },
};

export function traduireErreur(e) {
  const c = e?.code || '';
  return ({
    'auth/invalid-credential': 'Adresse e-mail ou mot de passe incorrect.',
    'auth/wrong-password': 'Mot de passe incorrect.',
    'auth/user-not-found': 'Aucun compte avec cette adresse.',
    'auth/email-already-in-use': 'Un compte existe déjà avec cette adresse.',
    'auth/weak-password': 'Mot de passe trop faible (8 caractères au moins).',
    'auth/too-many-requests': 'Trop de tentatives. Réessayez dans quelques minutes.',
    'auth/network-request-failed': 'Pas de connexion Internet.',
    'permission-denied': 'Vous n’avez pas le droit de faire cela.',
  })[c] || e?.message || String(e);
}

/* ───────────── délégation des événements ───────────── */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) {
    const tr = e.target.closest('tr[data-lien]');
    if (tr && !e.target.closest('a,button,input,select')) location.hash = tr.dataset.lien;
    return;
  }
  e.preventDefault();
  const f = ACTIONS[el.dataset.action];
  if (!f) return;
  try { await f(el, e); } catch (err) { console.error(err); toast(traduireErreur(err), true); }
});
document.addEventListener('change', async e => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const f = ACTIONS[el.dataset.change];
  if (!f) return;
  try { await f(el, e); } catch (err) { console.error(err); toast(traduireErreur(err), true); }
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-input]');
  if (el) ACTIONS[el.dataset.input]?.(el, e);
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-submit]');
  if (!f) return;
  e.preventDefault();
  const err = f.querySelector('[data-erreur]');
  const btn = f.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  try {
    const g = SOUMISSIONS[f.dataset.submit] || ACTIONS[f.dataset.submit];
    await g(f);
    if (err) err.textContent = '';
  } catch (x) {
    console.error(x);
    if (err) err.textContent = traduireErreur(x); else toast(traduireErreur(x), true);
  } finally { if (btn) btn.disabled = false; }
});
window.addEventListener('hashchange', () => { document.body.classList.remove('sans-defilement'); rendre(); });
document.addEventListener('click', e => {
  if (e.target.closest('#nav a')) { document.getElementById('haut')?.classList.remove('tiroir'); document.body.classList.remove('sans-defilement'); }
});

/* ───────────── mises à jour ─────────────
   - Version web (navigateur, ou APK qui charge la version GitHub Pages) : les fichiers sont pris sur le réseau à chaque
     ouverture ; si une nouvelle version paraît pendant l'utilisation, l'application se recharge d'elle-même.
   - APK avec fichiers embarqués (sans réseau vers GitHub Pages) : une notification propose de télécharger la nouvelle APK. */
/* Anciennes APK (< 1.8.3) : l'appli passe sous la barre de navigation d'Android ; on réserve la place à la main. */
if (window.Capacitor?.isNativePlatform?.() && !window.__dbmeetMarges) document.documentElement.classList.add('bord-a-bord');
const embarque = () => !!window.Capacitor?.isNativePlatform?.() && location.hostname === 'localhost';
// Version en ligne chargée dans l'APK : les mises à jour arrivent seules, pas besoin de télécharger une APK.
const enLigneDansApk = () => embarque() && window.__dbmeetSource === 'en ligne';
const plusRecente = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
};
async function verifierMiseAJour() {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${APPLICATION.depot}/main/js/config.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const v = ((await r.text()).match(/version:\s*'([\d.]+)'/) || [])[1];
    if (!v || !plusRecente(v, APPLICATION.version)) return;
    S.majDispo = v;
    if ((!embarque() || enLigneDansApk()) && sessionStorage.getItem('dbmeet-maj-tentee') !== v) {
      // Version web : on recharge (une seule fois par version) dès que l'utilisateur n'est pas en train de saisir.
      sessionStorage.setItem('dbmeet-maj-tentee', v);
      const recharger = () => { if (!document.getElementById('fenetre')?.open) location.reload(); else setTimeout(recharger, 15000); };
      setTimeout(recharger, 3000);
      toast(`Nouvelle version ${v} : mise à jour automatique…`);
    } else if (S.d) rendre();
  } catch { /* pas de réseau : on réessaiera plus tard */ }
}
function suivreMisesAJour() {
  const avant = localStorage.getItem('dbmeet-version');
  if (avant && avant !== APPLICATION.version) S.majFaite = { de: avant, a: APPLICATION.version };
  localStorage.setItem('dbmeet-version', APPLICATION.version);
  if (!APPLICATION.depot) return;
  setTimeout(verifierMiseAJour, 8000);
  setInterval(verifierMiseAJour, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verifierMiseAJour(); });
}

function enregistrerServiceWorker() {
  suivreMisesAJour();
  if (embarque()) return; // APK : les fichiers sont déjà dans l'application
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
    navigator.serviceWorker?.register('sw.js').catch(() => {});
  }
}

export { esc, brut };
demarrer();
