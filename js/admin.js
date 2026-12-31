/* db_meet — Console d'administration de la plateforme (SaaS).
   Réservée aux comptes inscrits dans plateforme/admins/liste (voir firestore.rules).
   Rubriques : vue d'ensemble, associations (statut, abonnement), comptes utilisateurs, offres, annonces, administrateurs, journal.
   L'administrateur voit des chiffres (nombre de membres, de réunions…) et non les données financières des familles. */
import { S, rendre } from './app.js';
import { ACTIONS } from './vues.js';
import { h, brut, toast, formulaire, confirmer, telecharger } from './ui.js';
import { versCSV, ROLES } from './calculs.js';
import { APPLICATION } from './config.js';

export const OFFRES_DEFAUT = [
  { id: 'gratuit', nom: 'Gratuit', prix: 0, membresMax: 15, description: 'Petite association, fonctions de base.' },
  { id: 'essai', nom: 'Essai 30 jours', prix: 0, membresMax: 0, description: 'Toutes les fonctions pendant 30 jours.' },
  { id: 'standard', nom: 'Standard', prix: 2500, membresMax: 50, description: 'Réunions, caisses, prêts, rapports.' },
  { id: 'pro', nom: 'Pro', prix: 5000, membresMax: 0, description: 'Sans limite de membres, statistiques, paiements Mobile Money.' },
];
const RUBRIQUES = [['apercu', '▦', 'Vue d’ensemble'], ['associations', '☺', 'Associations'], ['comptes', '⚿', 'Comptes'], ['offres', '¤', 'Offres'],
  ['annonces', '✉', 'Annonces'], ['admins', '★', 'Administrateurs'], ['journal', '▤', 'Journal']];

const D = { pret: false, charge: false, assos: [], stats: {}, config: null, annonces: [], admins: [], journal: [], filtre: '', erreur: '',
  comptes: null, comptesCharge: false, serveur: null, filtreComptes: '' };
const M = () => S.moteur;
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const fcfa = v => new Intl.NumberFormat('fr-FR').format(Math.round(v || 0)) + ' FCFA';
const dateFr = iso => (iso ? new Date(String(iso).length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('fr-FR') : '—');
const offres = () => (D.config?.offres?.length ? D.config.offres : OFFRES_DEFAUT);
const offre = id => offres().find(o => o.id === id);

/* État de l'abonnement d'une association. */
export function etatAbonnement(a) {
  const o = a.offre || {};
  if (!o.plan) return { cle: 'aucun', texte: 'Sans offre', classe: 'warn' };
  if (o.fin && o.fin < aujourdhui()) return { cle: 'expire', texte: 'Expiré le ' + dateFr(o.fin), classe: 'danger' };
  if (o.fin) {
    const j = Math.ceil((new Date(o.fin + 'T12:00') - Date.now()) / 864e5);
    if (j <= 7) return { cle: 'bientot', texte: `Expire dans ${j} j`, classe: 'warn' };
    return { cle: 'ok', texte: 'Jusqu’au ' + dateFr(o.fin), classe: 'ok' };
  }
  return { cle: 'ok', texte: 'Sans échéance', classe: 'ok' };
}

async function charger(force = false) {
  if (D.charge && !force) return;
  D.charge = true; D.erreur = '';
  try {
    const [assos, config, annonces, admins, journal] = await Promise.all([
      M().toutesAssociations(), M().lireConfig().catch(() => null), M().annonces().catch(() => []),
      M().admins().catch(() => []), M().journal().catch(() => [])]);
    Object.assign(D, { assos: assos.sort((x, y) => String(y.creeLe || '').localeCompare(String(x.creeLe || ''))), config, annonces, admins, journal, pret: true });
    // chiffres de chaque association, en arrière-plan
    for (const a of D.assos) if (!(a.id in D.stats) || force) {
      D.stats[a.id] = null;
      M().statsAssociation(a.id).then(st => { D.stats[a.id] = st; redessiner(); }).catch(() => { D.stats[a.id] = { erreur: true }; });
    }
  } catch (e) { D.erreur = e.message || String(e); D.pret = true; }
  redessiner();
}

/* Comptes : les profils lus dans chaque association, complétés par le serveur (fonction gererComptes) s'il est activé.
   Sans le serveur, la liste et l'e-mail de réinitialisation fonctionnent quand même. */
async function chargerComptes() {
  D.comptesCharge = true;
  const parUid = new Map(), illisibles = [];
  const fiche = uid => { if (!parUid.has(uid)) parUid.set(uid, { uid, nom: '', email: '', acces: [] }); return parUid.get(uid); };
  const serveur = M().appelServeur('gererComptes', { action: 'lister' }).then(r => r.comptes, e => { console.warn(e); return null; });
  await Promise.all(D.assos.map(async a => {
    try {
      for (const r of await M().comptesAssociation(a.id)) {
        const c = fiche(r.uid);
        c.nom = c.nom || r.nom; c.email = c.email || r.email; c.acces.push({ aid: a.id, role: r.role });
      }
    } catch (e) { console.warn(e); illisibles.push(a.nom); }
  }));
  const publier = () => { D.comptes = [...parUid.values()].sort((x, y) => (x.nom || x.email).localeCompare(y.nom || y.email, 'fr')); redessiner(); };
  D.illisibles = illisibles;
  publier(); // sans attendre le serveur, qui peut être lent ou absent
  const l = await serveur;
  D.serveur = !!l;
  // L'adresse du serveur fait foi : c'est celle qui sert à se connecter.
  for (const u of l || []) { const c = fiche(u.uid); Object.assign(c, u, { nom: c.nom || u.nom, email: u.email || c.email }); }
  publier();
}
function redessiner() { if (location.hash.startsWith('#/admin')) rendre(); }
async function noter(action, cible, detail) {
  try { await M().noterJournal(action, cible, detail); } catch (e) { console.warn(e); }
  noterLocal(action, cible, detail);
}
/* Affichage immédiat, sans relire le journal (le serveur inscrit lui-même ses propres actions). */
function noterLocal(action, cible, detail) {
  D.journal.unshift({ id: 'local' + Date.now(), action, cible, detail: detail || '', parNom: S.utilisateur.nom || S.utilisateur.email || 'Vous', le: new Date().toISOString() });
}

/* ───────────────────────── écran ───────────────────────── */
export function ecranConsole(rubrique = 'apercu', id = '') {
  if (!D.charge) charger();
  if (rubrique === 'comptes' && D.pret && !D.erreur && !D.comptesCharge) chargerComptes();
  const contenu = !D.pret ? h`<div class="carte"><p class="petit">Chargement des données de la plateforme…</p></div>`
    : D.erreur ? h`<div class="carte"><h2>Erreur</h2><p>${D.erreur}</p><p class="petit">Vérifiez que les règles Firestore à jour sont publiées.</p></div>`
    : (VUES_ADMIN[rubrique] || VUES_ADMIN.apercu)(id);
  return h`<div id="console">
  <header class="console-haut"><a href="#/admin" class="console-marque"><img src="icones/icone.svg" alt=""><span><b>Console db_meet</b><small>Administration de la plateforme</small></span></a>
    <div class="console-actions"><button class="btn sec petit-btn" data-action="admin-actualiser">⟳ Actualiser</button>
    <a class="btn sec petit-btn" href="#/">Quitter</a></div></header>
  <nav class="console-nav">${RUBRIQUES.map(([k, ic, t]) => h`<a href="#/admin/${k}" class="${k === rubrique ? 'on' : ''}"><span class="ic">${ic}</span>${t}</a>`)}</nav>
  <main class="console-main">${S.moteur.mode === 'demo' ? h`<div class="bandeau info">Démonstration : plateforme fictive, rien n’est enregistré en ligne.</div>` : ''}${contenu}</main>
  <footer id="pied-page"><span>Console d’administration · ${APPLICATION.nom} ${APPLICATION.version}</span><span>D&amp;B Informatique</span></footer></div>`;
}

const VUES_ADMIN = {};

VUES_ADMIN.apercu = () => {
  const actives = D.assos.filter(a => a.statut !== 'suspendue');
  const st = Object.values(D.stats).filter(x => x && !x.erreur);
  const total = k => st.reduce((s, x) => s + (x[k] || 0), 0);
  const mois = new Date(Date.now() - 30 * 864e5).toISOString();
  const nouvelles = D.assos.filter(a => (a.creeLe || '') >= mois);
  const payantes = actives.filter(a => (offre(a.offre?.plan)?.prix || 0) > 0 && etatAbonnement(a).cle !== 'expire');
  const revenu = payantes.reduce((s, a) => s + (offre(a.offre.plan)?.prix || 0), 0);
  const aSurveiller = D.assos.filter(a => ['expire', 'bientot', 'aucun'].includes(etatAbonnement(a).cle) && a.statut !== 'suspendue');
  const tuile = (t, v, d) => h`<div class="tuile"><small>${t}</small><b>${v}</b>${d ? h`<span>${d}</span>` : ''}</div>`;
  return h`<div class="entete"><h1>Vue d’ensemble</h1></div>
  <div class="tuiles">
    ${tuile('Associations', D.assos.length, `${actives.length} actives · ${D.assos.length - actives.length} suspendue(s)`)}
    ${tuile('Nouvelles (30 jours)', nouvelles.length, '')}
    ${tuile('Comptes utilisateurs', total('comptes'), 'tous profils confondus')}
    ${tuile('Membres enregistrés', total('membres'), `${total('reunions')} réunion(s) au total`)}
    ${tuile('Abonnements payants', payantes.length, 'en cours de validité')}
    ${tuile('Revenu mensuel estimé', fcfa(revenu), 'selon le prix des offres')}
  </div>
  <div class="grille g2">
    <div class="carte"><h2>À surveiller</h2>${aSurveiller.length ? h`<table><tbody>${aSurveiller.map(a => h`<tr class="cliquable" data-lien="#/admin/associations/${a.id}"><td>${a.nom}</td><td><span class="etiq ${etatAbonnement(a).classe}">${etatAbonnement(a).texte}</span></td></tr>`)}</tbody></table>` : h`<p class="vide">Rien à signaler.</p>`}</div>
    <div class="carte"><h2>Dernières inscriptions</h2>${D.assos.length ? h`<table><tbody>${D.assos.slice(0, 8).map(a => h`<tr class="cliquable" data-lien="#/admin/associations/${a.id}"><td>${a.nom}</td><td class="petit">${dateFr(a.creeLe)}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucune association.</p>`}</div>
  </div>`;
};

VUES_ADMIN.associations = id => {
  if (id) return ficheAsso(id);
  const q = D.filtre.toLowerCase();
  const liste = D.assos.filter(a => !q || a.nom.toLowerCase().includes(q) || a.id.includes(q));
  const chiffre = (a, k) => { const s = D.stats[a.id]; return s === null || s === undefined ? '…' : s.erreur ? '?' : (s[k] ?? '?'); };
  return h`<div class="entete"><h1>Associations</h1><div class="actions"><button class="btn sec" data-action="admin-csv">Exporter (CSV)</button></div></div>
  <div class="carte"><input type="search" placeholder="Rechercher une association…" value="${D.filtre}" data-input="admin-filtre" aria-label="Rechercher" style="margin-bottom:10px">
  <div class="defile"><table><thead><tr><th>Association</th><th class="num">Membres</th><th class="num">Comptes</th><th>Offre</th><th>Abonnement</th><th>Statut</th></tr></thead><tbody>
  ${liste.map(a => h`<tr class="cliquable" data-lien="#/admin/associations/${a.id}"><td><b>${a.nom}</b><div class="petit">créée le ${dateFr(a.creeLe)}</div></td>
    <td class="num">${chiffre(a, 'membres')}</td><td class="num">${chiffre(a, 'comptes')}</td>
    <td>${offre(a.offre?.plan)?.nom || '—'}</td><td><span class="etiq ${etatAbonnement(a).classe}">${etatAbonnement(a).texte}</span></td>
    <td><span class="etiq ${a.statut === 'suspendue' ? 'danger' : 'ok'}">${a.statut === 'suspendue' ? 'Suspendue' : 'Active'}</span></td></tr>`)}
  </tbody></table></div>${liste.length ? '' : h`<p class="vide">Aucune association ne correspond.</p>`}</div>`;
};

function ficheAsso(id) {
  const a = D.assos.find(x => x.id === id);
  if (!a) return h`<div class="carte"><p>Association introuvable.</p><a href="#/admin/associations">‹ Retour</a></div>`;
  const s = D.stats[id];
  const ab = etatAbonnement(a);
  return h`<p><a href="#/admin/associations">‹ Toutes les associations</a></p>
  <div class="entete"><div><h1>${a.nom}</h1><p class="petit">Identifiant ${a.id} · créée le ${dateFr(a.creeLe)}</p></div>
    <div class="actions"><button class="btn ${a.statut === 'suspendue' ? '' : 'danger'}" data-action="admin-statut" data-id="${a.id}" data-statut="${a.statut === 'suspendue' ? 'active' : 'suspendue'}">${a.statut === 'suspendue' ? 'Réactiver' : 'Suspendre'}</button></div></div>
  ${a.statut === 'suspendue' ? h`<div class="bandeau warn">Suspendue : les membres voient leurs données mais ne peuvent plus rien modifier.</div>` : ''}
  <div class="grille g2">
    <div class="carte"><h2>Activité</h2>${!s ? h`<p class="petit">Chargement…</p>` : s.erreur ? h`<p class="petit">Chiffres indisponibles.</p>` : h`<table><tbody>
      <tr><td>Membres enregistrés</td><td class="num"><b>${s.membres ?? '?'}</b></td></tr>
      <tr><td>Comptes utilisateurs</td><td class="num"><b>${s.comptes ?? '?'}</b></td></tr>
      <tr><td>Réunions</td><td class="num"><b>${s.reunions ?? '?'}</b></td></tr></tbody></table>
      <h3 style="margin-top:14px">Président(e)</h3>${s.presidents?.length ? s.presidents.map(p => h`<p>${p.nom || '—'}${p.email ? h` · <a href="mailto:${p.email}">${p.email}</a>` : ''}</p>`) : h`<p class="petit">—</p>`}`}</div>
    <div class="carte"><h2>Abonnement</h2>
      <p>Offre : <b>${offre(a.offre?.plan)?.nom || 'aucune'}</b> <span class="etiq ${ab.classe}">${ab.texte}</span></p>
      <form data-submit="admin-offre" data-id="${a.id}" style="margin-top:10px">
        <label>Offre<select name="plan">${brut(offres().map(o => h`<option value="${o.id}" ${o.id === a.offre?.plan ? brut('selected') : ''}>${o.nom} — ${o.prix ? fcfa(o.prix) + '/mois' : 'gratuit'}</option>`.s).join(''))}</select></label>
        <label>Valable jusqu’au<input type="date" name="fin" value="${a.offre?.fin || ''}"></label>
        <div class="ligne-form"><button type="button" class="btn sec petit-btn" data-action="admin-prolonger" data-mois="1">+1 mois</button><button type="button" class="btn sec petit-btn" data-action="admin-prolonger" data-mois="12">+1 an</button></div>
        <label>Note interne (visible des seuls administrateurs)<textarea name="noteAdmin" rows="2" maxlength="1000">${a.noteAdmin || ''}</textarea></label>
        <button class="btn">Enregistrer l’abonnement</button>
      </form></div>
  </div>`;
}

VUES_ADMIN.comptes = () => {
  if (!D.comptes) return h`<div class="entete"><h1>Comptes utilisateurs</h1></div><div class="carte"><p class="petit">Chargement des comptes…</p></div>`;
  const q = D.filtreComptes.trim().toLowerCase();
  const liste = D.comptes.filter(c => !q || [c.nom, c.email, ...c.acces.map(a => nomAsso(a.aid))].some(t => String(t).toLowerCase().includes(q)));
  const admins = new Set(D.admins.map(a => a.id));
  return h`<div class="entete"><div><h1>Comptes utilisateurs</h1><p class="petit">${D.comptes.length} compte(s). Le profil de chacun (président, trésorier…) se change dans l’association, page Membres.</p></div></div>
  ${D.illisibles?.length ? h`<div class="bandeau warn">Comptes illisibles pour : ${D.illisibles.join(', ')}.</div>` : ''}
  ${D.serveur === false ? h`<div class="bandeau info">L’envoi de l’e-mail de réinitialisation fonctionne. Le lien à envoyer par WhatsApp, le blocage d’un compte et les comptes sans association n’apparaîtront qu’une fois les fonctions serveur activées dans Firebase.</div>` : ''}
  <div class="carte"><input type="search" placeholder="Rechercher un nom, un e-mail, une association…" value="${D.filtreComptes}" data-input="admin-filtre-comptes" aria-label="Rechercher un compte" style="width:100%">
  <div class="comptes">${liste.map(c => {
    const moi = c.uid === S.utilisateur.uid, protege = moi || admins.has(c.uid);
    return h`<div class="compte"><div class="compte-infos"><b>${c.nom || c.email || 'Sans nom'}</b>${moi ? h` <span class="petit">(vous)</span>` : ''}${admins.has(c.uid) ? h` <span class="etiq">Administrateur</span>` : ''}${c.bloque ? h` <span class="etiq danger">Bloqué</span>` : ''}
      <div class="petit">${c.email || 'Adresse e-mail inconnue'}</div>
      <div class="petit">${c.acces.length ? c.acces.map(a => `${nomAsso(a.aid)} : ${ROLES[a.role] || a.role}`).join(' · ') : 'Aucune association'}${D.serveur ? ' · ' + (c.derniereConnexion ? 'vu le ' + dateFr(c.derniereConnexion) : 'jamais connecté') : ''}</div></div>
    <div class="compte-actions">${c.email && !c.bloque ? h`<button class="btn sec petit-btn" data-action="admin-mdp" data-uid="${c.uid}">Réinitialiser le mot de passe</button>` : ''}
      ${D.serveur && !protege ? h`<button class="btn ${c.bloque ? 'sec' : 'danger'} petit-btn" data-action="admin-bloquer" data-uid="${c.uid}">${c.bloque ? 'Débloquer' : 'Bloquer'}</button>` : ''}</div></div>`;
  })}</div>${liste.length ? '' : h`<p class="vide">Aucun compte ne correspond.</p>`}</div>`;
};

VUES_ADMIN.offres = () => h`<div class="entete"><h1>Offres d’abonnement</h1></div>
  <p class="petit" style="margin-bottom:10px">Les offres et leurs prix (FCFA par mois) sont proposés aux associations. 0 membre maximum = sans limite. Les prix pré-remplis sont des exemples à ajuster.</p>
  <form class="carte" data-submit="admin-sauver-offres"><div class="defile"><table><thead><tr><th>Code</th><th>Nom</th><th class="num">Prix / mois</th><th class="num">Membres max</th><th>Description</th></tr></thead><tbody>
  ${offres().map((o, i) => h`<tr><td><input name="id" value="${o.id}" pattern="[a-z0-9-]{2,20}" required style="width:110px"></td><td><input name="nom" value="${o.nom}" maxlength="40" required></td>
    <td><input name="prix" type="number" min="0" step="100" value="${o.prix}" style="width:110px"></td><td><input name="membresMax" type="number" min="0" value="${o.membresMax || 0}" style="width:90px"></td>
    <td><input name="description" value="${o.description || ''}" maxlength="160"></td></tr>`)}
  <tr><td><input name="id" placeholder="nouveau" pattern="[a-z0-9-]{2,20}" style="width:110px"></td><td><input name="nom" placeholder="Nom de l’offre" maxlength="40"></td><td><input name="prix" type="number" min="0" step="100" style="width:110px"></td><td><input name="membresMax" type="number" min="0" style="width:90px"></td><td><input name="description" maxlength="160"></td></tr>
  </tbody></table></div><p class="petit">Pour supprimer une offre, videz son code.</p><button class="btn" style="margin-top:10px">Enregistrer les offres</button></form>`;

VUES_ADMIN.annonces = () => h`<div class="entete"><h1>Annonces</h1></div>
  <div class="grille g2"><form class="carte" data-submit="admin-annonce"><h2>Nouvelle annonce</h2>
    <p class="petit">Affichée en bandeau à tous les utilisateurs de toutes les associations, et dans leurs notifications.</p>
    <label>Titre<input name="titre" maxlength="120" required placeholder="Ex. Maintenance dimanche"></label>
    <label>Message<textarea name="texte" rows="4" maxlength="1000" required></textarea></label>
    <div class="ligne-form"><label>Importance<select name="niveau"><option value="info">Information</option><option value="important">Important</option></select></label>
    <label>Afficher jusqu’au<input type="date" name="jusquau"></label></div>
    <button class="btn">Publier l’annonce</button></form>
  <div class="carte"><h2>Annonces publiées</h2>${D.annonces.length ? D.annonces.map(n => h`<div class="annonce-admin ${n.niveau}">
    <b>${n.titre || 'Annonce'}</b> <span class="petit">${dateFr(n.creeLe)}${n.jusquau ? ' → ' + dateFr(n.jusquau) : ''}</span><p>${n.texte}</p>
    <button class="lien danger" data-action="admin-suppr-annonce" data-id="${n.id}">Retirer</button></div>`) : h`<p class="vide">Aucune annonce.</p>`}</div></div>`;

VUES_ADMIN.admins = () => h`<div class="entete"><h1>Administrateurs de la plateforme</h1></div>
  <div class="grille g2"><div class="carte"><h2>Liste</h2><table><tbody>${D.admins.map(a => h`<tr><td><b>${a.nom || '—'}</b><div class="petit">${a.id}</div></td>
    <td>${a.id === S.utilisateur.uid ? h`<span class="petit">vous</span>` : h`<button class="lien danger" data-action="admin-retirer" data-id="${a.id}">Retirer</button>`}</td></tr>`)}</tbody></table></div>
  <form class="carte" data-submit="admin-ajouter"><h2>Ajouter un administrateur</h2>
    <p class="petit">La personne doit avoir un compte db_meet. Son identifiant de compte figure dans « Mon profil ». Un administrateur voit la liste des associations et leurs chiffres, et peut suspendre une association.</p>
    <label>Identifiant de compte<input name="uid" required pattern="[A-Za-z0-9_-]{6,128}" autocomplete="off"></label>
    <label>Nom<input name="nom" required maxlength="120"></label>
    <button class="btn">Ajouter</button></form></div>`;

VUES_ADMIN.journal = () => h`<div class="entete"><h1>Journal des actions</h1></div>
  <div class="carte defile">${D.journal.length ? h`<table><thead><tr><th>Date</th><th>Par</th><th>Action</th><th>Cible</th><th>Détail</th></tr></thead><tbody>
  ${D.journal.map(j => h`<tr><td class="petit">${new Date(j.le).toLocaleString('fr-FR')}</td><td>${j.parNom || j.par}</td><td>${j.action}</td><td>${j.cible || ''}</td><td class="petit">${j.detail || ''}</td></tr>`)}
  </tbody></table>` : h`<p class="vide">Aucune action enregistrée.</p>`}</div>
  <p class="petit">Le journal ne peut être ni modifié ni effacé, même par un administrateur.</p>`;

/* ───────────────────────── actions ───────────────────────── */
const nomAsso = id => D.assos.find(a => a.id === id)?.nom || id;
Object.assign(ACTIONS, {
  'admin-actualiser'() { D.pret = false; D.comptes = null; D.comptesCharge = false; D.serveur = null; charger(true); rendre(); },
  'admin-filtre'(el) { D.filtre = el.value; const pos = el.selectionStart; rendre(); const n = document.querySelector('[data-input=admin-filtre]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } },
  'admin-filtre-comptes'(el) { D.filtreComptes = el.value; const pos = el.selectionStart; rendre(); const n = document.querySelector('[data-input=admin-filtre-comptes]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } },
  async 'admin-mdp'(el) {
    const c = D.comptes.find(x => x.uid === el.dataset.uid), nom = c.nom || c.email;
    const lienPossible = D.serveur && c.uid !== S.utilisateur.uid && !D.admins.some(a => a.id === c.uid);
    const v = await formulaire('Réinitialiser le mot de passe', h`<p>${nom} choisira son nouveau mot de passe ; vous ne le verrez pas. L’ancien reste valable d’ici là.</p>
      <label class="choix"><input type="radio" name="moyen" value="email" checked> <span>Envoyer un e-mail à <b>${c.email}</b></span></label>
      ${lienPossible ? h`<label class="choix"><input type="radio" name="moyen" value="lien"> <span>Créer un lien à envoyer par WhatsApp <span class="petit">(si la personne n’a plus accès à sa boîte mail)</span></span></label>` : ''}`, { valider: 'Continuer' });
    if (!v) return;
    if (v.moyen === 'lien') {
      const { lien } = await M().appelServeur('gererComptes', { action: 'lien', uid: c.uid });
      noterLocal('Lien de réinitialisation créé', nom, c.email);
      const message = `Bonjour ${nom}, voici le lien pour choisir votre nouveau mot de passe db_meet (il ne sert qu’une fois et expire vite) :\n${lien}`;
      await formulaire('Lien prêt', h`<p>Envoyez ce lien uniquement à <b>${nom}</b> : il permet d’entrer dans son compte.</p>
        <p class="message-invitation" style="white-space:pre-line;overflow-wrap:anywhere">${message}</p>
        <div class="boutons-ligne"><a class="btn" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">Envoyer par WhatsApp</a>
        <button type="button" class="btn sec" data-action="copier" data-texte="${message}">Copier le message</button></div>`, { valider: 'Fermer' });
      return;
    }
    await M().motDePasseOublie(c.email);
    await noter('Réinitialisation du mot de passe', nom, 'e-mail envoyé à ' + c.email);
    toast(`E-mail envoyé à ${c.email}. Pensez aux spams.`);
  },
  async 'admin-bloquer'(el) {
    const c = D.comptes.find(x => x.uid === el.dataset.uid), nom = c.nom || c.email, bloquer = !c.bloque;
    if (bloquer && !(await confirmer('Bloquer le compte', `${nom} ne pourra plus se connecter. Une session déjà ouverte se ferme en une heure au plus. Ses données sont conservées et vous pourrez le débloquer.`, 'Bloquer'))) return;
    c.bloque = (await M().appelServeur('gererComptes', { action: bloquer ? 'bloquer' : 'debloquer', uid: c.uid })).bloque;
    noterLocal(bloquer ? 'Compte bloqué' : 'Compte débloqué', nom, c.email);
    toast(bloquer ? 'Compte bloqué.' : 'Compte débloqué.'); rendre();
  },
  async 'admin-statut'(el) {
    const susp = el.dataset.statut === 'suspendue';
    if (susp && !(await confirmer('Suspendre l’association', `« ${nomAsso(el.dataset.id)} » passera en lecture seule pour tous ses membres.`, 'Suspendre'))) return;
    await M().majAssociationAdmin(el.dataset.id, { statut: el.dataset.statut });
    await noter(susp ? 'Suspension' : 'Réactivation', nomAsso(el.dataset.id));
    D.assos.find(a => a.id === el.dataset.id).statut = el.dataset.statut;
    toast(susp ? 'Association suspendue.' : 'Association réactivée.'); rendre();
  },
  'admin-prolonger'(el) {
    const f = el.closest('form'), base = f.fin.value && f.fin.value > aujourdhui() ? new Date(f.fin.value + 'T12:00') : new Date();
    base.setMonth(base.getMonth() + Number(el.dataset.mois));
    f.fin.value = base.toISOString().slice(0, 10);
  },
  async 'admin-offre'(f) {
    const id = f.dataset.id;
    const o = { plan: f.plan.value, fin: f.fin.value || null };
    await M().majAssociationAdmin(id, { offre: o, noteAdmin: f.noteAdmin.value.trim().slice(0, 1000) });
    await noter('Abonnement', nomAsso(id), `${offre(o.plan)?.nom || o.plan}${o.fin ? ' jusqu’au ' + dateFr(o.fin) : ''}`);
    Object.assign(D.assos.find(a => a.id === id), { offre: o, noteAdmin: f.noteAdmin.value.trim() });
    toast('Abonnement enregistré.'); rendre();
  },
  async 'admin-sauver-offres'(f) {
    const col = n => [...f.querySelectorAll(`[name=${n}]`)].map(x => x.value.trim());
    const ids = col('id'), noms = col('nom'), prix = col('prix'), max = col('membresMax'), desc = col('description');
    const liste = ids.map((id, i) => ({ id, nom: noms[i] || id, prix: Math.max(0, Number(prix[i]) || 0), membresMax: Math.max(0, Number(max[i]) || 0), description: desc[i] || '' }))
      .filter(o => /^[a-z0-9-]{2,20}$/.test(o.id));
    if (new Set(liste.map(o => o.id)).size !== liste.length) throw new Error('Deux offres ont le même code.');
    await M().ecrireConfig({ ...(D.config || {}), offres: liste });
    D.config = { ...(D.config || {}), offres: liste };
    await noter('Offres', '', liste.map(o => `${o.nom} ${o.prix}`).join(', '));
    toast('Offres enregistrées.'); rendre();
  },
  async 'admin-annonce'(f) {
    const a = { titre: f.titre.value.trim(), texte: f.texte.value.trim(), niveau: f.niveau.value, jusquau: f.jusquau.value || null };
    const id = await M().creerAnnonce(a);
    await noter('Annonce publiée', a.titre);
    D.annonces.unshift({ ...a, id, creeLe: new Date().toISOString() });
    chargerAnnonces();
    toast('Annonce publiée.'); rendre();
  },
  async 'admin-suppr-annonce'(el) {
    if (!(await confirmer('Retirer l’annonce', 'Elle ne sera plus affichée aux utilisateurs.', 'Retirer'))) return;
    await M().supprimerAnnonce(el.dataset.id);
    const n = D.annonces.find(x => x.id === el.dataset.id);
    await noter('Annonce retirée', n?.titre || el.dataset.id);
    D.annonces = D.annonces.filter(x => x.id !== el.dataset.id); chargerAnnonces(); rendre();
  },
  async 'admin-ajouter'(f) {
    await M().ajouterAdmin(f.uid.value.trim(), f.nom.value.trim());
    await noter('Administrateur ajouté', f.nom.value.trim(), f.uid.value.trim());
    D.admins = await M().admins(); toast('Administrateur ajouté.'); rendre();
  },
  async 'admin-retirer'(el) {
    if (!(await confirmer('Retirer l’administrateur', 'Cette personne n’aura plus accès à la console.', 'Retirer'))) return;
    await M().retirerAdmin(el.dataset.id);
    await noter('Administrateur retiré', el.dataset.id);
    D.admins = D.admins.filter(a => a.id !== el.dataset.id); rendre();
  },
  'admin-csv'() {
    telecharger('associations-db_meet.csv', versCSV(D.assos, [
      { titre: 'Association', val: 'nom' }, { titre: 'Identifiant', val: 'id' }, { titre: 'Créée le', val: a => (a.creeLe || '').slice(0, 10) },
      { titre: 'Statut', val: a => a.statut || 'active' }, { titre: 'Offre', val: a => offre(a.offre?.plan)?.nom || '' }, { titre: 'Fin', val: a => a.offre?.fin || '' },
      { titre: 'Membres', val: a => D.stats[a.id]?.membres ?? '' }, { titre: 'Comptes', val: a => D.stats[a.id]?.comptes ?? '' }, { titre: 'Réunions', val: a => D.stats[a.id]?.reunions ?? '' },
    ]));
  },
});

/* ───────────────────────── annonces côté utilisateurs ───────────────────────── */
export async function chargerAnnonces() {
  try {
    const l = await M().annonces();
    S.annonces = l.filter(n => !n.jusquau || n.jusquau >= aujourdhui());
  } catch { S.annonces = []; }
}
const CLE_MASQUEES = 'dbmeet-annonces-masquees';
const masquees = () => { try { return new Set(JSON.parse(localStorage.getItem(CLE_MASQUEES) || '[]')); } catch { return new Set(); } };
export function bandeauAnnonces() {
  const m = masquees();
  const l = (S.annonces || []).filter(n => !m.has(n.id));
  return l.slice(0, 2).map(n => h`<div class="bandeau ${n.niveau === 'important' ? 'warn' : 'info'} pas-imprime annonce"><b>${n.titre || 'Annonce'}</b> — ${n.texte}
    <button class="lien" data-action="masquer-annonce" data-id="${n.id}" aria-label="Masquer">✕</button></div>`);
}
export const notificationsAnnonces = () => (S.annonces || []).slice(0, 3).map(n => ({ cle: 'ann-' + n.id, ic: '📣', texte: (n.titre ? n.titre + ' : ' : '') + n.texte, lien: '#/tableau', fort: n.niveau === 'important' }));
ACTIONS['masquer-annonce'] = el => {
  const m = masquees(); m.add(el.dataset.id);
  try { localStorage.setItem(CLE_MASQUEES, JSON.stringify([...m].slice(-100))); } catch {}
  rendre();
};
