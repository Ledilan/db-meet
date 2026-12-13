/* db_meet — application (routage, mise en page, écrans communs). */

import { FIREBASE, APPLICATION } from './config.js';
import { MoteurDemo, MoteurFirebase } from './donnees.js';
import { ROLES, peut, CAISSES_PAR_DEFAUT, PARAMETRES_PAR_DEFAUT, format } from './calculs.js';
import { h, brut, esc, toast } from './ui.js';
import { VUES, ACTIONS, COULEUR, LOGO } from './vues.js';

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
    S.d = donnees;
    if (!S.d.asso) { fermerAssociation(); return; }
    planifierRendu();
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
  if (vue === 'admin' && S.admin) { racine.innerHTML = ecranAdmin().s; chargerAdmin(); return; }
  if (S.codeEnAttente && S.moteur.mode === 'firebase') {
    const code = S.codeEnAttente; S.codeEnAttente = null;
    S.moteur.rejoindre(code).then(aid => { toast('Bienvenue dans l’association !'); location.hash = '#/'; ouvrirAssociation(aid); })
      .catch(e => { toast(e.message, true); location.hash = '#/'; rendre(); });
  }
  if (!S.aid) { racine.innerHTML = ecranAssociations().s; chargerAssociations(); return; }
  if (!S.d) { racine.innerHTML = '<div class="chargement"><div class="rond"></div><p>Ouverture de l’association…</p></div>'; return; }

  const v = VUES[vue] || VUES.tableau;
  let contenu;
  try { contenu = v(...params); } catch (e) { console.error(e); contenu = h`<div class="carte"><h2>Erreur d’affichage</h2><p>${e.message}</p></div>`; }
  const defilement = window.scrollY;
  const memeVue = racine.dataset.vue === location.hash;
  racine.innerHTML = gabarit(vue, contenu).s;
  racine.dataset.vue = location.hash;
  if (memeVue) window.scrollTo(0, defilement);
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
  ['cassation', '⟲', 'Cassation'],
  ['utilisateurs', '☷', 'Utilisateurs'],
  ['charte', '✎', 'Charte graphique'],
  ['parametres', '⚙', 'Paramètres'],
  ['profil', '◉', 'Mon profil'],
];

const RESERVE = { utilisateurs: 'acces', charte: 'parametres' };
const menuVisible = () => MENU.filter(([id]) => !RESERVE[id] || droit(RESERVE[id]));

function gabarit(vue, contenu) {
  const c = ctx();
  const r = monRole();
  const enDirect = c.reunions.find(x => x.statut === 'en_cours');
  const actif = { reunion: 'reunions', membre: 'membres', menu: 'menu' }[vue] || vue;
  const aValider = c.paiements.filter(p => p.statut === 'declare').length;
  const demo = S.moteur.mode === 'demo';
  const ch = c.asso.charte || {};
  const style = [ch.couleur && COULEUR.test(ch.couleur) ? `--encre:${ch.couleur}` : '', ch.couleur2 && COULEUR.test(ch.couleur2) ? `--indigo:${ch.couleur2};--indigo-d:${ch.couleur2}` : ''].filter(Boolean).join(';');
  const logo = ch.logo && LOGO.test(ch.logo) ? ch.logo : null;
  return h`<div id="app" style="${style}">
  <aside id="cote">
    <div class="marque">${logo ? h`<img src="${logo}" alt="Logo" class="logo-asso">` : h`<img src="icones/icone.svg" alt="">`}<div>${logo || ch.sigle ? h`<b>${ch.sigle || c.asso.nom}</b><span>db_meet${ch.devise ? ' · ' + ch.devise : ''}</span>` : h`<b>db<i>_</i>meet</b><span>${c.asso.nom}</span>`}</div></div>
    <nav id="nav">${menuVisible().map(([id, ic, t]) => h`<a href="#/${id}" class="${actif === id ? 'on' : ''}"><span class="ic">${ic}</span>${t}${id === 'paiements' && aValider && droit('paiements') ? h`<span class="pastille">${aValider}</span>` : ''}${id === 'reunions' && enDirect ? h`<span class="pastille">●</span>` : ''}</a>`)}
    ${S.admin ? h`<a href="#/admin"><span class="ic">★</span>Plateforme</a>` : ''}</nav>
    <div class="pied"><a href="#/profil" class="lien-profil"><b>${r?.nom || S.utilisateur.nom || S.utilisateur.email}</b></a>${ROLES[role()] || role()}${r?.membreId ? ' · ' + nomMembre(r.membreId) : ''}
      ${demo ? h`<div style="margin-top:8px"><label style="color:#AEB7EA;margin:0">Voir comme
        <select data-change="profil-demo" style="margin-top:4px;width:100%">${Object.entries(ROLES).map(([k, t]) => h`<option value="${k}" ${k === role() ? brut('selected') : ''}>${t}</option>`)}</select></label></div>` : ''}
      <div><button data-action="changer-asso">Changer d’association</button><button data-action="deconnexion">${demo ? 'Quitter la démo' : 'Déconnexion'}</button></div></div>
  </aside>
  <main>
    ${demo ? h`<div class="bandeau info pas-imprime">Mode démonstration : données fictives enregistrées seulement dans ce navigateur. <button class="lien" data-action="reinit-demo">Réinitialiser</button></div>` : ''}
    ${c.asso.statut === 'suspendue' ? h`<div class="bandeau warn">Cette association est suspendue par l’administrateur de la plateforme : les données sont en lecture seule.</div>` : ''}
    ${enDirect && vue !== 'reunion' ? h`<div class="bandeau direct pas-imprime"><span class="point-direct"></span>Réunion en cours (${enDirect.hote || 'hôte non précisé'}). <a href="#/reunion/${enDirect.id}">Rejoindre</a>${enDirect.visio ? h` · <a href="${lienSur(enDirect.visio)}" target="_blank" rel="noopener">Visioconférence</a>` : ''}</div>` : ''}
    ${contenu}
  </main>
  <nav id="barre-bas">${[['tableau', '▦', 'Accueil'], ['reunions', '◷', 'Réunions'], ['caisses', '¤', 'Caisses'], ['rapports', '▤', 'Rapports'], ['menu', '☰', 'Plus']]
    .map(([id, ic, t]) => h`<a href="#/${id}" class="${actif === id ? 'on' : ''}"><span class="ic">${ic}</span>${t}</a>`)}</nav>
  </div>`;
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
window.addEventListener('hashchange', rendre);

function enregistrerServiceWorker() {
  if (window.Capacitor?.isNativePlatform?.()) return; // application Android : les fichiers sont déjà dans l'APK
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
    navigator.serviceWorker?.register('sw.js').catch(() => {});
  }
}

export { esc, brut };
demarrer();
