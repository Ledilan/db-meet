/* db_meet — écrans de l'association. */

import { S, ctx, droit, role, monRole, fmt, nomMembre, nomCaisse, aller, lienSur } from './app.js';
import {
  NATURES, ROLES, format, soldesCaisses, compteMembre, situationEmprunt, montantEmpruntable,
  bilanPresences, rapportReunion, tableauDeBord, arrieres, repartir, aujourdhui, versCSV, verifierImport,
  calculCassation, operationsCassation, REPARTITIONS, PARAMETRES_PAR_DEFAUT, echeanceParDefaut,
} from './calculs.js';
import { h, brut, dateFr, toast, formulaire, confirmer, options, telecharger, graphiqueBarres } from './ui.js';
import { nouvelId, FONCTIONS } from './donnees.js';
import { APPLICATION } from './config.js';

export const VUES = {};
export const ACTIONS = {};

const ecrire = (col, doc) => S.moteur.ecrire(S.aid, col, doc);
const supprimer = (col, id) => S.moteur.supprimer(S.aid, col, id);
const lot = ops => S.moteur.lot(S.aid, ops);
const n = v => Number(String(v ?? '').replace(/[\s  ]/g, '').replace(',', '.')) || 0;
const fmtc = v => format(v, ''); // sans devise, pour les tableaux
const lectureSeule = () => ctx().asso.statut === 'suspendue';
const peutEcrire = action => droit(action) && !lectureSeule();

const STATUT_REUNION = { planifiee: ['Planifiée', ''], en_cours: ['En cours', 'direct'], cloturee: ['Clôturée', 'ok'] };
const STATUT_RESOLUTION = { adoptee: ['Adoptée', 'ok'], en_suivi: ['En suivi', 'warn'], realisee: ['Réalisée', 'ok'], rejetee: ['Rejetée', 'danger'] };
const CAT_RESOLUTION = { regle: 'Règle', action: 'Action à mener', sanction: 'Sanction', aide: 'Aide', autre: 'Autre' };
const OPERATEURS = { especes: 'Espèces', mtn_momo: 'MTN Mobile Money', orange_money: 'Orange Money', virement: 'Virement', en_ligne: 'En ligne (MoMo, OM ou carte)' };
const PRESENCES = [['present', 'P', 'Présent'], ['retard', 'R', 'En retard'], ['excuse', 'E', 'Excusé'], ['absent', 'A', 'Absent']];
const ODJ_DEFAUT = ['Prière et chant', 'Annonces et nouvelles des familles', 'Lecture du compte rendu', 'Rappel des résolutions', 'Finances', 'Divers'];

const etiq = ([t, c]) => h`<span class="etiq ${c}">${t}</span>`;
const membresOptions = (choisi, vide = '— Aucun —', filtre = () => true) =>
  options(ctx().membres.filter(filtre).map(m => [m.id, m.nom + (m.appellation && m.appellation !== m.nom ? ` (${m.appellation})` : '')]), choisi, vide);
const actifs = c => c.membres.filter(m => m.statut !== 'decede' && m.statut !== 'inactif');
const titulaires = c => actifs(c).filter(m => m.categorie !== 'enfant');

/* ═══════════════════════════ TABLEAU DE BORD ═══════════════════════════ */
VUES.tableau = () => {
  const c = ctx();
  const annee = String(new Date().getFullYear());
  const tb = tableauDeBord(c, { depuis: annee + '-01-01', jusquau: annee + '-12-31' });
  const prochaine = c.reunions.filter(r => r.statut !== 'cloturee').sort((a, b) => a.date.localeCompare(b.date))[0];
  const derniere = c.reunions.find(r => r.statut === 'cloturee');
  const moi = monRole()?.membreId;
  const suivi = c.resolutions.filter(r => r.statut === 'en_suivi');
  const enRetard = c.emprunts.map(e => situationEmprunt(e, c.mouvements)).filter(e => e.enRetard);
  return h`<div class="entete"><div><h1>${c.asso.nom}</h1><p class="petit">Situation au ${dateFr(aujourdhui(), true)} · année ${annee}</p></div>
    <div class="actions">${peutEcrire('reunions') ? h`<button class="btn" data-action="nouvelle-reunion">+ Nouvelle réunion</button>` : ''}</div></div>
  <div class="tuiles">
    ${tb.soldes.filter(s => !s.depenseDuJour).map(s => h`<div class="tuile"><small>Caisse ${s.nom}</small><b class="${s.solde < 0 ? 'neg' : ''}">${fmt(s.solde)}</b><span>+${fmtc(s.entrees)} / −${fmtc(s.sorties)}</span></div>`)}
    <div class="tuile"><small>Montant empruntable</small><b>${fmt(tb.empruntable)}</b><span>${Math.round(c.parametres.ratioEmpruntable * 100)} % de la caisse ${nomCaisse(c.parametres.caissePrets)}</span></div>
    <div class="tuile"><small>Prêts en cours</small><b>${fmt(tb.encours)}</b><span>${tb.pretsEnRetard ? h`<span class="neg">${tb.pretsEnRetard} en retard</span>` : 'aucun retard'}</span></div>
    <div class="tuile"><small>Collecté en ${annee}</small><b>${fmt(tb.collecte)}</b><span>${tb.nbReunions} réunion(s)</span></div>
    <div class="tuile"><small>Présence moyenne</small><b>${tb.tauxPresence === null ? '—' : Math.round(tb.tauxPresence * 100) + ' %'}</b><span>${tb.membresActifs} membres actifs</span></div>
  </div>
  <div class="grille g2">
    <div class="carte"><h2>Collecte par réunion (${annee})</h2>
      ${graphiqueBarres(tb.parReunion.map(p => ({ l: dateFr(p.reunion.date).slice(0, 5), titre: dateFr(p.reunion.date), v: p.totaux.reduce((s, t) => s + t.entrees, 0) })), { formatV: v => fmtc(v) })}
      <p class="petit">Toutes caisses confondues, plat compris. Le détail est dans <a href="#/rapports">Rapports</a>.</p></div>
    <div>
      <div class="carte"><h2>Réunions</h2>
        ${prochaine ? h`<p><b>Prochaine :</b> ${dateFr(prochaine.date, true)} chez ${prochaine.hote || '—'} ${etiq(STATUT_REUNION[prochaine.statut] || STATUT_REUNION.planifiee)} <a href="#/reunion/${prochaine.id}">Ouvrir</a></p>` : h`<p class="petit">Aucune réunion planifiée.</p>`}
        ${derniere ? h`<p style="margin-top:6px"><b>Dernière :</b> ${dateFr(derniere.date)} — <a href="#/reunion/${derniere.id}/rapport">compte rendu</a></p>` : ''}
      </div>
      ${moi ? carteMonCompte(moi, c) : ''}
      <div class="carte"><h2>À suivre</h2>
        ${!suivi.length && !enRetard.length ? h`<p class="petit">Rien en attente.</p>` : ''}
        ${enRetard.map(e => h`<p>⚠ Prêt de <b>${nomMembre(e.membreId)}</b> : reste ${fmt(e.reste)}${e.interetDu ? ` + intérêt ${fmt(e.interetDu)}` : ''}, échéance ${dateFr(e.echeance)} dépassée.</p>`)}
        ${suivi.slice(0, 6).map(r => h`<p>• ${r.texte} ${r.responsable ? h`<span class="petit">(${r.responsable})</span>` : ''}</p>`)}
        ${suivi.length > 6 ? h`<p><a href="#/resolutions">Toutes les résolutions</a></p>` : ''}
      </div>
    </div>
  </div>`;
};

function carteMonCompte(mid, c) {
  const cm = compteMembre(mid, c.caisses, c.mouvements);
  const prets = c.emprunts.filter(e => e.membreId === mid).map(e => situationEmprunt(e, c.mouvements)).filter(e => e.statut === 'en_cours');
  return h`<div class="carte"><h2>Mon compte</h2><table><tbody>
    ${cm.parCaisse.filter(x => x.verse || x.impute).map(x => h`<tr><td>${x.nom}</td><td class="num">${fmt(x.verse)} versés</td>${x.impute ? h`<td class="num ${x.solde < 0 ? 'neg' : 'pos'}">solde ${fmtc(x.solde)}</td>` : h`<td></td>`}</tr>`)}
    ${prets.map(e => h`<tr><td>Prêt du ${dateFr(e.date)}</td><td class="num">reste ${fmt(e.reste)}</td><td></td></tr>`)}
  </tbody></table><p style="margin-top:8px"><a href="#/membre/${mid}">Mon relevé complet</a> · <a href="#/paiements">Déclarer un paiement</a></p></div>`;
}

/* ═══════════════════════════ RÉUNIONS ═══════════════════════════ */
VUES.reunions = () => {
  const c = ctx();
  return h`<div class="entete"><h1>Réunions</h1><div class="actions">${peutEcrire('reunions') ? h`<button class="btn" data-action="nouvelle-reunion">+ Nouvelle réunion</button>` : ''}</div></div>
  <div class="carte defile">${c.reunions.length ? h`<table><thead><tr><th>Date</th><th>Hôte / lieu</th><th>Statut</th><th class="num">Présents</th><th class="num">Entrée en caisse</th><th class="num">Sorties</th></tr></thead><tbody>
  ${c.reunions.map(r => {
    const rr = rapportReunion(r, c);
    return h`<tr class="cliquable" data-lien="#/reunion/${r.id}"><td><b>${dateFr(r.date)}</b></td><td>${r.hote || '—'}${r.lieu && r.lieu !== 'Domicile de ' + r.hote ? h`<div class="petit">${r.lieu}</div>` : ''}</td>
      <td>${etiq(STATUT_REUNION[r.statut] || STATUT_REUNION.planifiee)}</td><td class="num">${rr.presences.venus}/${rr.presences.total}</td>
      <td class="num">${fmtc(rr.entreeDuJour)}</td><td class="num">${fmtc(rr.totalSorties)}</td></tr>`;
  })}</tbody></table>` : h`<p class="vide">Aucune réunion pour l’instant.</p>`}</div>`;
};

const ONGLETS = [['deroule', 'Déroulé'], ['presences', 'Présences'], ['annonces', 'Annonces'], ['finances', 'Finances'], ['sorties', 'Sorties et prêts'], ['resolutions', 'Résolutions'], ['rapport', 'Compte rendu']];

VUES.reunion = (id, onglet = 'deroule') => {
  const c = ctx();
  const r = c.reunions.find(x => x.id === id);
  if (!r) return h`<div class="carte"><p>Réunion introuvable.</p><a href="#/reunions">Retour</a></div>`;
  const corps = { deroule: ongletDeroule, presences: ongletPresences, annonces: ongletAnnonces, finances: ongletFinances, sorties: ongletSorties, resolutions: ongletResolutions, rapport: ongletRapport }[onglet] || ongletDeroule;
  return h`<div class="entete"><div><p class="petit"><a href="#/reunions">‹ Réunions</a></p>
    <h1>Réunion du ${dateFr(r.date, true)}</h1><p class="petit">Chez ${r.hote || '—'}${r.lieu ? ' · ' + r.lieu : ''} ${etiq(STATUT_REUNION[r.statut] || STATUT_REUNION.planifiee)}</p></div>
    <div class="actions">${r.visio ? h`<a class="btn sec" href="${lienSur(r.visio)}" target="_blank" rel="noopener">Visioconférence</a>` : ''}
    ${peutEcrire('reunions') && r.statut !== 'en_cours' && r.statut !== 'cloturee' ? h`<button class="btn" data-action="statut-reunion" data-id="${r.id}" data-statut="en_cours">Ouvrir la séance</button>` : ''}
    ${peutEcrire('reunions') && r.statut === 'en_cours' ? h`<button class="btn" data-action="statut-reunion" data-id="${r.id}" data-statut="cloturee">Clôturer la séance</button>` : ''}
    ${peutEcrire('reunions') && r.statut === 'cloturee' ? h`<button class="btn sec" data-action="statut-reunion" data-id="${r.id}" data-statut="en_cours">Rouvrir</button>` : ''}</div></div>
  <nav class="onglets">${ONGLETS.map(([k, t]) => h`<a href="#/reunion/${r.id}/${k}" class="${k === onglet ? 'on' : ''}">${t}</a>`)}</nav>
  ${corps(r, c)}`;
};

function ongletDeroule(r, c) {
  const odj = r.ordreDuJour || [];
  const ed = peutEcrire('reunions');
  return h`<div class="grille g2"><div class="carte"><h2>Ordre du jour</h2>
    ${odj.length ? h`<ul class="odj">${odj.map((p, i) => h`<li class="${p.fait ? 'fait' : ''}">
      <input type="checkbox" ${p.fait ? brut('checked') : ''} ${ed ? '' : brut('disabled')} data-change="odj-fait" data-id="${r.id}" data-i="${i}" aria-label="Point traité">
      <span>${i + 1}. ${p.texte}</span>${ed ? h`<button class="lien danger" data-action="odj-suppr" data-id="${r.id}" data-i="${i}" aria-label="Retirer">✕</button>` : ''}</li>`)}</ul>` : h`<p class="petit">Pas d’ordre du jour.</p>`}
    ${ed ? h`<form data-submit="odj-ajout" data-id="${r.id}" class="ligne-form" style="margin-top:10px"><label style="margin:0">Ajouter un point<input name="texte" required></label><button class="btn" style="width:auto">Ajouter</button></form>` : ''}
  </div>
  <div class="carte"><h2>Informations</h2>
    <table><tbody>
      <tr><td>Date</td><td>${dateFr(r.date, true)}</td></tr>
      <tr><td>Hôte</td><td>${r.hote || '—'}</td></tr>
      <tr><td>Lieu</td><td>${r.lieu || '—'}</td></tr>
      <tr><td>Horaires</td><td>${r.debut || '—'} → ${r.fin || '—'}</td></tr>
      <tr><td>Visioconférence</td><td>${r.visio ? h`<a href="${lienSur(r.visio)}" target="_blank" rel="noopener">${r.visio}</a>` : '—'}</td></tr>
      <tr><td>Présents</td><td>${bilanPresences(r, c.membres).venus} / ${bilanPresences(r, c.membres).total}</td></tr>
    </tbody></table>
    ${ed ? h`<p style="margin-top:12px"><button class="btn sec" data-action="modifier-reunion" data-id="${r.id}">Modifier</button>
      <button class="btn danger" data-action="supprimer-reunion" data-id="${r.id}">Supprimer</button></p>` : ''}
    <p class="petit pas-imprime" style="margin-top:12px">Tout ce qui est saisi pendant la séance apparaît aussitôt chez tous les membres connectés.</p>
  </div></div>`;
}

function ongletPresences(r, c) {
  const ed = peutEcrire('presences');
  const b = bilanPresences(r, c.membres);
  const liste = titulaires(c);
  return h`<div class="carte"><div class="entete" style="margin-bottom:12px"><h2 style="margin:0">Présences — ${b.venus} présent(s) sur ${b.total}</h2>
    <p class="petit">P présent · R en retard · E excusé · A absent</p>
    ${ed ? h`<button class="btn sec petit" data-action="tous-presents" data-id="${r.id}">Marquer tout le monde présent</button>` : ''}</div>
  <div class="presences">${liste.map(m => h`<div class="presence"><span>${m.nom}<span class="petit">${m.appellation && m.appellation !== m.nom ? ' · ' + m.appellation : ''}</span></span>
    <span class="choix">${PRESENCES.map(([v, l, t]) => h`<button data-action="${ed ? 'presence' : ''}" data-id="${r.id}" data-m="${m.id}" data-v="${v}" title="${t}" class="${(r.presences || {})[m.id] === v ? 'on' : ''}" ${ed ? '' : brut('disabled')}>${l}</button>`)}</span></div>`)}</div></div>`;
}

function ongletAnnonces(r, c) {
  const ed = peutEcrire('reunions');
  const a = r.annonces || {};
  const presents = titulaires(c).filter(m => ['present', 'retard'].includes((r.presences || {})[m.id]) || a[m.id]);
  const liste = presents.length ? presents : titulaires(c);
  return h`<div class="carte"><h2>Annonces et nouvelles des familles</h2>
    ${ed ? h`<p class="petit pas-imprime" style="margin-bottom:10px">Saisissez les nouvelles de chacun ; l’enregistrement se fait en quittant le champ.</p>
      ${liste.map(m => h`<label>${m.nom}<textarea data-change="annonce" data-id="${r.id}" data-m="${m.id}" rows="2" style="min-height:52px">${a[m.id] || ''}</textarea></label>`)}`
    : Object.keys(a).length ? Object.entries(a).filter(([, t]) => t).map(([mid, t]) => h`<div class="annonce"><b>${nomMembre(mid)}</b>${t}</div>`) : h`<p class="vide">Aucune annonce enregistrée.</p>`}
  </div>`;
}

/* — grille des finances — */
function ongletFinances(r, c) {
  const ed = peutEcrire('finances');
  const ms = c.mouvements.filter(m => m.reunionId === r.id);
  const cols = c.caisses.filter(x => x.id !== 'interet');
  const cle = (mid, col) => `c_${r.id}_${mid}_${col}`;
  const val = id => ms.find(m => m.id === id)?.montant || '';
  const deMembre = mid => ms.filter(m => m.membreId === mid);
  const liste = c.membres.filter(m => (m.statut !== 'decede' && m.statut !== 'inactif') || deMembre(m.id).length);
  const totaux = {};
  cols.forEach(x => (totaux[x.id] = ms.filter(m => m.caisse === x.id && m.sens === 'entree' && m.nature === 'cotisation').reduce((s, m) => s + m.montant, 0)));
  const totRb = ms.filter(m => m.nature === 'remboursement' && m.sens === 'entree').reduce((s, m) => s + m.montant, 0);
  const totIn = ms.filter(m => m.nature === 'interet' && m.sens === 'entree').reduce((s, m) => s + m.montant, 0);
  const autres = ms.filter(m => m.sens === 'entree' && !['cotisation', 'remboursement', 'interet'].includes(m.nature));
  const pretsOuverts = mid => c.emprunts.filter(e => e.membreId === mid).map(e => situationEmprunt(e, c.mouvements)).filter(e => e.statut === 'en_cours' || ms.some(m => m.empruntId === e.id));
  const cellule = (id, mid, col, extra = '') => ed
    ? h`<td class="saisie"><input inputmode="numeric" data-change="cotisation" data-id="${id}" data-r="${r.id}" data-m="${mid}" data-col="${col}" value="${val(id)}" class="${val(id) ? 'rempli' : ''}" aria-label="${col}" ${brut(extra)}></td>`
    : h`<td class="num">${val(id) ? fmtc(val(id)) : ''}</td>`;
  let groupe = null;
  const lignes = liste.map(m => {
    const g = m.categorie === 'enfant' ? 'Enfants et jeunes' : 'Titulaires';
    const entete = g !== groupe ? ((groupe = g), h`<tr class="groupe"><td colspan="${cols.length + 4}">${g}</td></tr>`) : '';
    const secours = compteMembre(m.id, c.caisses, c.mouvements).parCaisse.find(x => x.caisse === 'secours');
    const pr = pretsOuverts(m.id);
    const aPret = pr.length > 0;
    return h`${entete}<tr><td><b>${m.appellation || m.nom}</b>${m.appellation && m.appellation !== m.nom ? h`<div class="petit">${m.nom}</div>` : ''}
      ${secours && secours.impute ? h`<div class="petit">Secours : <span class="${secours.solde < 0 ? 'neg' : 'pos'}">${fmtc(secours.solde)}</span></div>` : ''}
      ${aPret ? h`<div class="petit">Prêt : reste ${fmtc(pr.reduce((s, e) => s + e.reste, 0))}</div>` : ''}</td>
      ${cols.map(x => cellule(cle(m.id, x.id), m.id, x.id))}
      ${cellule(`rb_${r.id}_${m.id}`, m.id, 'remboursement', aPret ? '' : 'disabled title="Aucun prêt en cours"')}
      ${cellule(`in_${r.id}_${m.id}`, m.id, 'interet', aPret ? '' : 'disabled title="Aucun prêt en cours"')}</tr>`;
  });
  const entree = cols.filter(x => !x.depenseDuJour).reduce((s, x) => s + totaux[x.id], 0) + totRb + totIn;
  return h`<div class="carte"><div class="entete" style="margin-bottom:8px"><h2 style="margin:0">Cotisations du jour</h2>
    <div class="actions">${ed ? h`<button class="btn sec petit" data-action="mouvement-libre" data-reunion="${r.id}">+ Autre entrée</button>` : ''}
    <button class="btn sec petit" data-action="csv-reunion" data-id="${r.id}">Exporter (CSV)</button></div></div>
    ${ed ? h`<p class="petit pas-imprime" style="margin-bottom:8px">Tapez le montant puis passez au champ suivant : l’enregistrement est immédiat. Un champ vidé efface la ligne.</p>` : ''}
    <div class="defile"><table><thead><tr><th>Membre</th>${cols.map(x => h`<th class="num">${x.nom}</th>`)}<th class="num">Rembours.</th><th class="num">Intérêt</th></tr></thead>
    <tbody>${lignes}
    <tr class="total"><td>Total</td>${cols.map(x => h`<td class="num">${fmtc(totaux[x.id])}</td>`)}<td class="num">${fmtc(totRb)}</td><td class="num">${fmtc(totIn)}</td></tr>
    </tbody></table></div>
    <p style="margin-top:10px"><b>Entrée en caisse du jour (hors plat) : ${fmt(entree)}</b></p>
    ${autres.length ? h`<h3 style="margin-top:14px">Autres entrées</h3><table><tbody>${autres.map(m => h`<tr><td>${nomMembre(m.membreId)}</td><td>${NATURES[m.nature] || m.nature} · ${nomCaisse(m.caisse)}</td><td>${m.motif || ''}</td><td class="num">${fmt(m.montant)}</td>
      <td>${ed ? h`<button class="lien danger" data-action="suppr-mouvement" data-id="${m.id}">Supprimer</button>` : ''}</td></tr>`)}</tbody></table>` : ''}
  </div>`;
}

function ongletSorties(r, c) {
  const ed = peutEcrire('finances');
  const edP = peutEcrire('emprunts');
  const ms = c.mouvements.filter(m => m.reunionId === r.id);
  const sorties = ms.filter(m => m.sens === 'sortie');
  const imput = ms.filter(m => m.sens === 'imputation');
  const parMotif = {};
  imput.forEach(m => { const k = (m.motif || 'Sans motif') + '|' + m.caisse; (parMotif[k] = parMotif[k] || { motif: m.motif, caisse: m.caisse, n: 0, total: 0 }); parMotif[k].n++; parMotif[k].total += m.montant; });
  const prets = c.emprunts.filter(e => e.reunionId === r.id).map(e => situationEmprunt(e, c.mouvements));
  const empruntable = montantEmpruntable(c.caisses, c.mouvements, c.parametres);
  return h`<div class="tuiles"><div class="tuile"><small>Montant empruntable aujourd’hui</small><b>${fmt(empruntable)}</b><span>${Math.round(c.parametres.ratioEmpruntable * 100)} % de la caisse ${nomCaisse(c.parametres.caissePrets)}</span></div>
    <div class="tuile"><small>Sorties de la séance</small><b>${fmt(sorties.reduce((s, m) => s + m.montant, 0))}</b><span>${sorties.length} opération(s)</span></div></div>
  <div class="carte"><div class="entete" style="margin-bottom:8px"><h2 style="margin:0">Sorties de caisse (aides, dépenses, prêts)</h2>
    <div class="actions">${ed ? h`<button class="btn" data-action="nouvelle-sortie" data-reunion="${r.id}">+ Aide ou dépense</button>` : ''}
    ${edP ? h`<button class="btn" data-action="nouveau-pret" data-reunion="${r.id}">+ Accorder un prêt</button>` : ''}</div></div>
    ${sorties.length ? h`<div class="defile"><table><thead><tr><th>Bénéficiaire</th><th>Nature</th><th>Caisse</th><th>Motif</th><th class="num">Montant</th><th></th></tr></thead><tbody>
      ${sorties.map(m => h`<tr><td>${m.membreId ? nomMembre(m.membreId) : '—'}</td><td>${NATURES[m.nature] || m.nature}</td><td>${nomCaisse(m.caisse)}</td><td>${m.motif || ''}</td><td class="num">${fmt(m.montant)}</td>
        <td>${ed && m.nature !== 'pret' ? h`<button class="lien danger" data-action="suppr-mouvement" data-id="${m.id}">Supprimer</button>` : ''}</td></tr>`)}</tbody></table></div>` : h`<p class="vide">Aucune sortie pour cette séance.</p>`}
  </div>
  ${prets.length ? h`<div class="carte"><h2>Prêts accordés ce jour</h2><table><thead><tr><th>Bénéficiaire</th><th class="num">Principal</th><th class="num">Intérêt</th><th>Échéance</th><th>Avaliste</th><th class="num">Reste</th></tr></thead><tbody>
    ${prets.map(e => h`<tr class="cliquable" data-lien="#/prets"><td>${nomMembre(e.membreId)}</td><td class="num">${fmt(e.principal)}</td><td class="num">${fmt(e.interet || 0)}</td><td>${dateFr(e.echeance)}</td><td>${e.avaliste || '—'}</td><td class="num">${fmt(e.reste)}</td></tr>`)}</tbody></table></div>` : ''}
  ${Object.keys(parMotif).length ? h`<div class="carte"><h2>Parts imputées aux membres</h2><table><tbody>
    ${Object.values(parMotif).map(p => h`<tr><td>${p.motif || '—'}</td><td>${nomCaisse(p.caisse)}</td><td class="num">${p.n} membre(s)</td><td class="num">${fmt(p.total)}</td></tr>`)}</tbody></table></div>` : ''}`;
}

function ongletResolutions(r, c) {
  const ed = peutEcrire('resolutions');
  const duJour = c.resolutions.filter(x => x.reunionId === r.id);
  const rappel = c.resolutions.filter(x => x.reunionId !== r.id && x.statut === 'en_suivi');
  return h`<div class="carte"><div class="entete" style="margin-bottom:8px"><h2 style="margin:0">Résolutions de la séance</h2>
    ${ed ? h`<button class="btn" data-action="nouvelle-resolution" data-reunion="${r.id}">+ Résolution</button>` : ''}</div>
    ${tableResolutions(duJour, ed)}</div>
  <div class="carte"><h2>Rappel des résolutions en suivi</h2>${tableResolutions(rappel, ed, true)}</div>`;
}

function tableResolutions(liste, ed, avecDate = false) {
  if (!liste.length) return h`<p class="vide">Aucune résolution.</p>`;
  const dates = Object.fromEntries(ctx().reunions.map(r => [r.id, r.date]));
  return h`<div class="defile"><table><thead><tr>${avecDate ? h`<th>Séance</th>` : ''}<th>Résolution</th><th>Type</th><th>Responsable</th><th>Échéance</th><th>Statut</th><th></th></tr></thead><tbody>
  ${liste.map(x => h`<tr>${avecDate ? h`<td>${x.reunionId ? h`<a href="#/reunion/${x.reunionId}/resolutions">${dateFr(dates[x.reunionId])}</a>` : '—'}</td>` : ''}<td>${x.texte}</td><td>${CAT_RESOLUTION[x.categorie] || ''}</td><td>${x.responsable || '—'}</td><td>${dateFr(x.echeance)}</td>
    <td>${etiq(STATUT_RESOLUTION[x.statut] || ['—', ''])}</td><td>${ed ? h`<button class="lien" data-action="modifier-resolution" data-id="${x.id}">Modifier</button>` : ''}</td></tr>`)}</tbody></table></div>`;
}

function ongletRapport(r, c) {
  const rr = rapportReunion(r, c);
  const ed = peutEcrire('reunions');
  const pres = r.presences || {};
  const nomsPar = s => titulaires(c).filter(m => pres[m.id] === s).map(m => m.appellation || m.nom).join(', ') || '—';
  const resos = c.resolutions.filter(x => x.reunionId === r.id);
  const annonces = Object.entries(r.annonces || {}).filter(([, t]) => t);
  return h`<div class="entete pas-imprime"><span></span><div class="actions"><button class="btn sec" data-action="imprimer">Imprimer / PDF</button></div></div>
  <div class="carte"><h2 class="imprime-seul">${c.asso.nom}</h2><h2>Compte rendu de la réunion du ${dateFr(r.date, true)}</h2>
    <p>Chez ${r.hote || '—'}${r.lieu ? ', ' + r.lieu : ''}. Début ${r.debut || '—'}, fin ${r.fin || '—'}.</p>
    <h3 style="margin-top:14px">Présences (${rr.presences.venus}/${rr.presences.total})</h3>
    <p><b>Présents :</b> ${nomsPar('present')}<br><b>En retard :</b> ${nomsPar('retard')}<br><b>Excusés :</b> ${nomsPar('excuse')}<br><b>Absents :</b> ${nomsPar('absent')}</p>
    ${(r.ordreDuJour || []).length ? h`<h3 style="margin-top:14px">Ordre du jour</h3><ol style="padding-left:20px">${r.ordreDuJour.map(p => h`<li>${p.texte}</li>`)}</ol>` : ''}
    ${annonces.length ? h`<h3 style="margin-top:14px">Annonces</h3>${annonces.map(([mid, t]) => h`<p><b>${nomMembre(mid)} :</b> ${t}</p>`)}` : ''}
    <h3 style="margin-top:14px">Finances</h3>
    <table><thead><tr><th>Caisse</th><th class="num">Entrées</th><th class="num">Sorties</th></tr></thead><tbody>
      ${rr.totaux.filter(t => t.entrees || t.sorties).map(t => h`<tr><td>${t.nom}</td><td class="num">${fmt(t.entrees)}</td><td class="num">${fmt(t.sorties)}</td></tr>`)}
      <tr class="total"><td>Entrée en caisse (hors plat)</td><td class="num">${fmt(rr.entreeDuJour)}</td><td class="num">${fmt(rr.totalSorties)}</td></tr></tbody></table>
    ${rr.sorties.length ? h`<p style="margin-top:8px"><b>Sorties :</b> ${rr.sorties.map(m => `${m.membreId ? nomMembre(m.membreId) : ''} ${fmt(m.montant)} (${m.motif || NATURES[m.nature]})`).join(' ; ')}</p>` : ''}
    ${rr.prets.length ? h`<p><b>Prêts accordés :</b> ${rr.prets.map(e => `${nomMembre(e.membreId)} ${fmt(e.principal)}`).join(' ; ')}</p>` : ''}
    ${resos.length ? h`<h3 style="margin-top:14px">Résolutions</h3><ol style="padding-left:20px">${resos.map(x => h`<li>${x.texte}${x.responsable ? ` (${x.responsable})` : ''}</li>`)}</ol>` : ''}
    <h3 style="margin-top:14px">Procès-verbal</h3>
    ${ed ? h`<textarea data-change="pv" data-id="${r.id}" rows="8" style="width:100%" class="pas-imprime">${r.pv || ''}</textarea><p class="pv imprime-seul">${r.pv || '—'}</p><p class="petit pas-imprime">Enregistré en quittant le champ.</p>` : h`<p class="pv">${r.pv || '—'}</p>`}
  </div>`;
}

/* — actions des réunions — */
async function formReunion(r = {}) {
  const c = ctx();
  return formulaire(r.id ? 'Modifier la réunion' : 'Nouvelle réunion', h`
    <div class="ligne-form"><label>Date<input type="date" name="date" required value="${r.date || aujourdhui()}"></label>
    <label>Début<input type="time" name="debut" value="${r.debut || '17:00'}"></label><label>Fin<input type="time" name="fin" value="${r.fin || ''}"></label></div>
    <label>Hôte<input name="hote" value="${r.hote || ''}" list="liste-membres" placeholder="Qui reçoit ?"></label>
    <datalist id="liste-membres">${titulaires(c).map(m => h`<option value="${m.appellation || m.nom}">`)}</datalist>
    <label>Lieu<input name="lieu" value="${r.lieu || ''}"></label>
    <label>Lien de visioconférence (facultatif)<input name="visio" type="url" value="${r.visio || ''}" placeholder="https://meet.jit.si/…"></label>`);
}
Object.assign(ACTIONS, {
  async 'nouvelle-reunion'() {
    const v = await formReunion();
    if (!v) return;
    const odj = (ctx().parametres.ordreDuJour || ODJ_DEFAUT).map(texte => ({ texte, fait: false }));
    const id = await ecrire('reunions', { ...v, statut: 'planifiee', ordreDuJour: odj, presences: {}, annonces: {}, pv: '' });
    toast('Réunion créée.'); aller('#/reunion/' + id);
  },
  async 'modifier-reunion'(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    const v = await formReunion(r);
    if (!v) return;
    await ecrire('reunions', { ...r, ...v });
    // La date des mouvements suit celle de la réunion.
    if (v.date !== r.date) await lot(ctx().mouvements.filter(m => m.reunionId === r.id).map(m => ({ col: 'mouvements', doc: { ...m, date: v.date } })));
    toast('Réunion modifiée.');
  },
  async 'supprimer-reunion'(el) {
    const c = ctx();
    const id = el.dataset.id;
    const nb = c.mouvements.filter(m => m.reunionId === id).length + c.emprunts.filter(e => e.reunionId === id).length;
    if (nb) { toast(`Impossible : ${nb} opération(s) financière(s) sont rattachées à cette réunion.`, true); return; }
    if (!(await confirmer('Supprimer la réunion', 'La réunion, ses présences et son compte rendu seront supprimés.', 'Supprimer'))) return;
    await supprimer('reunions', id); aller('#/reunions'); toast('Réunion supprimée.');
  },
  async 'statut-reunion'(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    const maj = { ...r, statut: el.dataset.statut };
    if (el.dataset.statut === 'en_cours' && !r.debut) maj.debut = new Date().toTimeString().slice(0, 5);
    if (el.dataset.statut === 'cloturee') maj.fin = new Date().toTimeString().slice(0, 5);
    await ecrire('reunions', maj);
    toast(el.dataset.statut === 'cloturee' ? 'Séance clôturée.' : 'Séance ouverte : les membres peuvent la suivre en direct.');
  },
  async 'odj-fait'(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    const odj = (r.ordreDuJour || []).map((p, i) => (i === +el.dataset.i ? { ...p, fait: el.checked } : p));
    await ecrire('reunions', { ...r, ordreDuJour: odj });
  },
  async 'odj-suppr'(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    await ecrire('reunions', { ...r, ordreDuJour: (r.ordreDuJour || []).filter((_, i) => i !== +el.dataset.i) });
  },
  async 'odj-ajout'(f) {
    const r = ctx().reunions.find(x => x.id === f.dataset.id);
    await ecrire('reunions', { ...r, ordreDuJour: [...(r.ordreDuJour || []), { texte: f.texte.value.trim(), fait: false }] });
    f.reset();
  },
  async presence(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    const p = { ...(r.presences || {}) };
    p[el.dataset.m] = p[el.dataset.m] === el.dataset.v ? null : el.dataset.v;
    if (!p[el.dataset.m]) delete p[el.dataset.m];
    await ecrire('reunions', { ...r, presences: p });
  },
  async 'tous-presents'(el) {
    const c = ctx();
    const r = c.reunions.find(x => x.id === el.dataset.id);
    const p = { ...(r.presences || {}) };
    titulaires(c).forEach(m => { if (!p[m.id]) p[m.id] = 'present'; });
    await ecrire('reunions', { ...r, presences: p });
  },
  async annonce(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    await ecrire('reunions', { ...r, annonces: { ...(r.annonces || {}), [el.dataset.m]: el.value.trim() } });
    toast('Annonce enregistrée.');
  },
  async pv(el) {
    const r = ctx().reunions.find(x => x.id === el.dataset.id);
    await ecrire('reunions', { ...r, pv: el.value });
    toast('Procès-verbal enregistré.');
  },
  async imprimer() {
    // Dans l'application Android, window.print() ne fait rien : on passe par l'extension native « Impression » (APK ≥ 1.10.1).
    if (window.Capacitor?.isNativePlatform?.()) {
      const natif = window.Capacitor.Plugins?.Impression;
      if (natif) { await natif.imprimer({ titre: document.querySelector('main h1')?.textContent.trim() || 'db_meet' }); return; }
      if (await formulaire('Mettre à jour l’application', h`<p>Pour imprimer depuis le téléphone, installez la dernière version de l’application db_meet, puis touchez de nouveau « Imprimer ».</p>`, { valider: 'Télécharger' })) window.open(APPLICATION.apk, '_blank');
      return;
    }
    if (typeof window.print !== 'function') { toast('Ce navigateur ne sait pas imprimer : ouvrez db_meet dans Chrome.', true); return; }
    window.print();
  },

  /* Saisie d'une case de la grille des finances. */
  async cotisation(el) {
    const c = ctx();
    const id = el.dataset.id, mid = el.dataset.m, col = el.dataset.col;
    const rid = el.dataset.r;
    const r = c.reunions.find(x => x.id === rid);
    const montant = Math.round(n(el.value));
    const existant = c.mouvements.find(m => m.id === id);
    if (!montant) { if (existant) { await supprimer('mouvements', id); toast('Ligne effacée.'); } return; }
    if (montant < 0) { toast('Montant négatif refusé.', true); el.value = existant?.montant || ''; return; }
    let doc = { id, reunionId: rid, date: r.date, membreId: mid, montant, sens: 'entree', mode: existant?.mode || 'especes' };
    if (col === 'remboursement' || col === 'interet') {
      const pret = existant?.empruntId ? c.emprunts.find(e => e.id === existant.empruntId)
        : c.emprunts.filter(e => e.membreId === mid).map(e => situationEmprunt(e, c.mouvements)).filter(e => e.statut === 'en_cours').sort((a, b) => (a.date || '').localeCompare(b.date || ''))[0];
      if (!pret) { toast('Ce membre n’a pas de prêt en cours.', true); el.value = ''; return; }
      doc = { ...doc, nature: col, empruntId: pret.id, caisse: col === 'interet' ? 'interet' : (pret.caisse || c.parametres.caissePrets) };
    } else doc = { ...doc, caisse: col, nature: 'cotisation' };
    await ecrire('mouvements', doc);
    el.classList.add('rempli');
  },
  async 'suppr-mouvement'(el) {
    if (!(await confirmer('Supprimer l’opération', 'Cette opération sera retirée des caisses.', 'Supprimer'))) return;
    await supprimer('mouvements', el.dataset.id); toast('Opération supprimée.');
  },
  async 'mouvement-libre'(el) {
    const c = ctx();
    const rid = el.dataset.reunion;
    const v = await formulaire('Enregistrer une opération', h`
      <div class="ligne-form"><label>Sens<select name="sens">${options([['entree', 'Entrée (argent reçu)'], ['sortie', 'Sortie (argent remis)'], ['imputation', 'Part due par le membre (sans argent)']], 'entree')}</select></label>
      <label>Nature<select name="nature">${options(Object.entries(NATURES).filter(([k]) => k !== 'pret'), 'cotisation')}</select></label></div>
      <div class="ligne-form"><label>Caisse<select name="caisse" required>${options(c.caisses.map(x => [x.id, x.nom]))}</select></label>
      <label>Montant<input name="montant" inputmode="numeric" required pattern="[0-9 ]+"></label></div>
      <label>Membre<select name="membreId">${membresOptions('')}</select></label>
      ${rid ? '' : h`<label>Date<input type="date" name="date" required value="${aujourdhui()}"></label>`}
      <label>Motif<input name="motif"></label>
      <label>Mode de paiement<select name="mode">${options(Object.entries(OPERATEURS), 'especes')}</select></label>`);
    if (!v) return;
    const r = rid && c.reunions.find(x => x.id === rid);
    await ecrire('mouvements', { reunionId: rid || null, date: r ? r.date : v.date, membreId: v.membreId || null, caisse: v.caisse, montant: Math.round(n(v.montant)), sens: v.sens, nature: v.nature, motif: v.motif, mode: v.mode });
    toast('Opération enregistrée.');
  },
  async 'nouvelle-sortie'(el) {
    const c = ctx();
    const r = c.reunions.find(x => x.id === el.dataset.reunion);
    const nbTit = titulaires(c).length;
    const v = await formulaire('Aide ou dépense', h`
      <label>Bénéficiaire<select name="membreId">${membresOptions('', '— Aucun (dépense) —')}</select></label>
      <div class="ligne-form"><label>Caisse<select name="caisse">${options(c.caisses.map(x => [x.id, x.nom]), 'secours')}</select></label>
      <label>Montant<input name="montant" inputmode="numeric" required pattern="[0-9 ]+"></label></div>
      <label>Nature<select name="nature">${options([['aide', 'Aide / secours'], ['depense', 'Dépense'], ['ajustement', 'Ajustement']], 'aide')}</select></label>
      <label>Motif<input name="motif" required placeholder="Ex. naissance, deuil, santé…"></label>
      <label class="case"><input type="checkbox" name="imputer"> Imputer une part à chaque titulaire actif (${nbTit} personnes)</label>
      <label>Part de chacun (laisser vide pour partager le montant)<input name="part" inputmode="numeric"></label>`);
    if (!v) return;
    const montant = Math.round(n(v.montant));
    const ops = [{ col: 'mouvements', doc: { id: nouvelId('s'), reunionId: r.id, date: r.date, membreId: v.membreId || null, caisse: v.caisse, montant, sens: 'sortie', nature: v.nature, motif: v.motif, mode: 'especes' } }];
    if (v.imputer) {
      const ids = titulaires(c).map(m => m.id);
      const parts = v.part ? ids.map(id => ({ membreId: id, montant: Math.round(n(v.part)) })) : repartir(montant, ids);
      parts.forEach(p => ops.push({ col: 'mouvements', doc: { id: nouvelId('i'), reunionId: r.id, date: r.date, membreId: p.membreId, caisse: v.caisse, montant: p.montant, sens: 'imputation', nature: 'imputation', motif: 'Part : ' + v.motif } }));
    }
    await lot(ops);
    toast('Sortie enregistrée.');
  },
  async 'nouveau-pret'(el) {
    const c = ctx();
    const r = c.reunions.find(x => x.id === el.dataset.reunion) || { id: null, date: aujourdhui() };
    const emp = montantEmpruntable(c.caisses, c.mouvements, c.parametres);
    const v = await formulaire('Accorder un prêt', h`
      <p class="bandeau info">Montant empruntable : <b>${fmt(emp)}</b></p>
      <label>Emprunteur<select name="membreId" required>${membresOptions('', '— Choisir —', m => m.categorie !== 'enfant')}</select></label>
      <div class="ligne-form"><label>Montant prêté<input name="principal" inputmode="numeric" required pattern="[0-9 ]+"></label>
      <label>Taux d’intérêt (%)<input name="taux" inputmode="decimal" value="${c.parametres.tauxInteret}"></label></div>
      <div class="ligne-form"><label>Échéance<input type="date" name="echeance" value="${echeanceParDefaut(r.date, c.parametres.dureePret)}"></label><label>Avaliste<input name="avaliste"></label></div>
      <label class="case"><input type="checkbox" name="interetPaye" checked> Intérêt payé aujourd’hui</label>
      <label>Remarque<input name="remarque"></label>`, { valider: 'Accorder' });
    if (!v) return;
    const principal = Math.round(n(v.principal));
    if (principal > emp && !(await confirmer('Montant élevé', `Le prêt (${fmt(principal)}) dépasse le montant empruntable (${fmt(emp)}). Continuer ?`))) return;
    const interet = Math.round(principal * n(v.taux) / 100);
    const pid = nouvelId('p');
    const caisse = c.parametres.caissePrets || 'epargne';
    const ops = [
      { col: 'emprunts', doc: { id: pid, membreId: v.membreId, reunionId: r.id, date: r.date, principal, interet, taux: n(v.taux), echeance: v.echeance || '', avaliste: v.avaliste || '', remarque: v.remarque || '', statut: 'en_cours', caisse } },
      { col: 'mouvements', doc: { id: 'pr_' + pid, reunionId: r.id, date: r.date, membreId: v.membreId, caisse, montant: principal, sens: 'sortie', nature: 'pret', empruntId: pid, motif: 'Prêt accordé', mode: 'especes' } },
    ];
    if (v.interetPaye && interet) ops.push({ col: 'mouvements', doc: { id: 'in_' + pid, reunionId: r.id, date: r.date, membreId: v.membreId, caisse: 'interet', montant: interet, sens: 'entree', nature: 'interet', empruntId: pid, mode: 'especes' } });
    await lot(ops);
    toast('Prêt enregistré.');
  },
  async 'nouvelle-resolution'(el) { await formResolution({ reunionId: el.dataset.reunion, statut: 'adoptee', categorie: 'regle' }); },
  async 'modifier-resolution'(el) { await formResolution(ctx().resolutions.find(x => x.id === el.dataset.id)); },
  async 'csv-reunion'(el) {
    const c = ctx();
    const r = c.reunions.find(x => x.id === el.dataset.id);
    telecharger(`reunion_${r.date}.csv`, csvMouvements(c.mouvements.filter(m => m.reunionId === r.id)));
  },
});

async function formResolution(x) {
  const c = ctx();
  const v = await formulaire(x.id ? 'Modifier la résolution' : 'Nouvelle résolution', h`
    <label>Texte<textarea name="texte" required>${x.texte || ''}</textarea></label>
    <div class="ligne-form"><label>Type<select name="categorie">${options(Object.entries(CAT_RESOLUTION), x.categorie)}</select></label>
    <label>Statut<select name="statut">${options(Object.entries(STATUT_RESOLUTION).map(([k, v]) => [k, v[0]]), x.statut)}</select></label></div>
    <div class="ligne-form"><label>Responsable<input name="responsable" value="${x.responsable || ''}"></label><label>Échéance<input type="date" name="echeance" value="${x.echeance || ''}"></label></div>
    <label>Séance<select name="reunionId">${options(c.reunions.map(r => [r.id, dateFr(r.date)]), x.reunionId, '— Hors séance —')}</select></label>
    ${x.id ? h`<label class="case"><input type="checkbox" name="supprimer"> Supprimer cette résolution</label>` : ''}`);
  if (!v) return;
  if (v.supprimer) { await supprimer('resolutions', x.id); toast('Résolution supprimée.'); return; }
  delete v.supprimer;
  await ecrire('resolutions', { ...x, ...v, reunionId: v.reunionId || null });
  toast('Résolution enregistrée.');
}

/* ═══════════════════════════ MEMBRES ═══════════════════════════ */
/* Accès à l'application d'un membre : chaque membre est par défaut un utilisateur au profil « Membre ». */
function accesMembre(m, c) {
  const compte = c.roles.find(r => r.membreId === m.id);
  const inv = c.invitations.find(i => !i.utilisePar && i.membreId === m.id);
  return { compte, inv };
}
function celluleAcces(m, c, demo) {
  const { compte, inv } = accesMembre(m, c);
  if (compte) {
    const moi = compte.id === S.utilisateur.uid && !demo;
    return moi ? h`<span class="etiq ok">${ROLES[compte.role]}</span> <span class="petit">(vous)</span>`
      : h`<select class="select-role" data-change="changer-role" data-id="${compte.id}" aria-label="Profil de ${m.nom}">${options(Object.entries(ROLES), compte.role)}</select>`;
  }
  if (m.statut === 'decede') return h`<span class="petit">—</span>`;
  if (inv) return h`<span class="etiq warn">Invité · ${ROLES[inv.role]}</span> <button class="lien" data-action="partager-invitation" data-id="${inv.id}">Renvoyer</button>`;
  return h`<button class="btn petit sec" data-action="inviter" data-membre="${m.id}">Inviter</button>`;
}

VUES.membres = () => {
  const c = ctx();
  const ed = peutEcrire('membres');
  const gere = droit('acces');
  const demo = S.moteur.mode === 'demo';
  const statut = { actif: ['Actif', 'ok'], inactif: ['Inactif', ''], decede: ['Décédé(e)', ''] };
  const ligne = m => {
    const cm = compteMembre(m.id, c.caisses, c.mouvements);
    const sec = cm.parCaisse.find(x => x.caisse === 'secours');
    const ep = cm.parCaisse.find(x => x.caisse === 'epargne');
    const pret = c.emprunts.filter(e => e.membreId === m.id).map(e => situationEmprunt(e, c.mouvements)).reduce((s, e) => s + (e.statut === 'en_cours' ? e.reste : 0), 0);
    const { compte } = accesMembre(m, c);
    return h`<tr class="cliquable" data-lien="#/membre/${m.id}"><td><span class="nom-photo">${m.photo && PHOTO.test(m.photo) ? h`<img class="photo-membre" src="${m.photo}" alt="">` : h`<span class="photo-membre initiales">${(m.appellation || m.nom || '?').trim().charAt(0).toUpperCase()}</span>`}<span><b>${m.nom}</b>${m.appellation && m.appellation !== m.nom ? h`<div class="petit">${m.appellation}</div>` : ''}${m.profession || m.ville ? h`<div class="petit">${[m.profession, m.ville].filter(Boolean).join(' · ')}</div>` : ''}</span></span>
        <div class="mob-seul petit">${m.foyer || ''}${!gere && compte ? ' · ' + ROLES[compte.role] : ''}</div></td>
      <td class="mob-cache">${m.foyer || '—'}</td><td class="mob-cache">${m.statut === 'actif' || !m.statut ? (compte ? etiq([ROLES[compte.role], compte.role === 'membre' ? 'ok' : '']) : etiq(statut.actif)) : etiq(statut[m.statut] || statut.actif)}</td>
      ${gere ? h`<td>${celluleAcces(m, c, demo)}</td>` : ''}
      <td class="num">${ep ? fmtc(ep.verse) : '—'}</td><td class="num mob-cache ${sec && sec.solde < 0 ? 'neg' : ''}">${sec && (sec.impute || sec.verse) ? fmtc(sec.solde) : '—'}</td><td class="num mob-cache">${pret ? fmtc(pret) : '—'}</td></tr>`;
  };
  const tit = c.membres.filter(m => m.categorie !== 'enfant'), enf = c.membres.filter(m => m.categorie === 'enfant');
  const entete = h`<thead><tr><th>Nom</th><th class="mob-cache">Foyer</th><th class="mob-cache">Statut</th>${gere ? h`<th>Profil d’accès</th>` : ''}<th class="num">Épargne</th><th class="num mob-cache">Solde secours</th><th class="num mob-cache">Prêt restant</th></tr></thead>`;
  const avecCompte = c.roles.filter(r => r.membreId).length;
  const sansFiche = c.roles.filter(r => !r.membreId || !c.membres.some(m => m.id === r.membreId));
  const aInviter = titulaires(c).filter(m => !accesMembre(m, c).compte && !accesMembre(m, c).inv);
  return h`<div class="entete"><div><h1>Membres</h1><p class="petit">${tit.length} titulaires · ${enf.length} enfants et jeunes · ${avecCompte} avec un compte sur l’application</p></div>
    <div class="actions">${ed ? h`<button class="btn" data-action="nouveau-membre">+ Nouveau membre</button>` : ''}<button class="btn sec" data-action="csv-membres">Exporter (CSV)</button></div></div>
  ${gere ? h`<div class="bandeau info pas-imprime"><span>Chaque membre est un utilisateur de l’application avec le profil <b>Membre</b> par défaut. Invitez-le, puis changez son profil (Secrétaire, Trésorier…) directement dans la colonne « Profil d’accès ».</span>
    ${aInviter.length ? h`<button class="btn petit" data-action="inviter-tous">Inviter les ${aInviter.length} titulaires sans compte</button>` : ''}</div>` : ''}
  <div class="carte defile"><h2>Titulaires</h2><table>${entete}<tbody>${tit.map(ligne)}</tbody></table></div>
  ${enf.length ? h`<div class="carte defile"><h2>Enfants et jeunes</h2><table>${entete}<tbody>${enf.map(ligne)}</tbody></table></div>` : ''}
  ${gere && sansFiche.length ? h`<div class="carte defile"><h2>Comptes non reliés à une fiche (${sansFiche.length})</h2>
    <p class="petit" style="margin-bottom:8px">Ces personnes ont un compte mais ne sont rattachées à aucun membre : reliez-les pour qu’elles voient leurs cotisations et prêts.</p>
    <table><tbody>${sansFiche.map(r => h`<tr><td><b>${r.nom || r.email}</b>${r.email && r.nom !== r.email ? h`<div class="petit">${r.email}</div>` : ''}</td>
      <td>${r.id === S.utilisateur.uid && !demo ? h`<b>${ROLES[r.role]}</b> <span class="petit">(vous)</span>` : h`<select class="select-role" data-change="changer-role" data-id="${r.id}">${options(Object.entries(ROLES), r.role)}</select>`}</td>
      <td>${r.id === S.utilisateur.uid && !demo ? h`<a class="lien" href="#/profil">Relier ma fiche</a>` : h`<button class="lien" data-action="modifier-acces" data-id="${r.id}">Relier / retirer</button>`}</td></tr>`)}</tbody></table></div>` : ''}
  ${gere ? carteAcces(c, demo, true) : ''}`;
};
VUES.utilisateurs = () => VUES.membres();

VUES.membre = id => {
  const c = ctx();
  const m = c.membres.find(x => x.id === id);
  if (!m) return h`<div class="carte"><p>Membre introuvable.</p></div>`;
  const cm = compteMembre(id, c.caisses, c.mouvements);
  const prets = c.emprunts.filter(e => e.membreId === id).map(e => situationEmprunt(e, c.mouvements));
  const mvts = c.mouvements.filter(x => x.membreId === id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const reus = c.reunions.filter(r => r.statut === 'cloturee' || r.statut === 'en_cours');
  const venues = reus.filter(r => ['present', 'retard'].includes((r.presences || {})[id])).length;
  const comptes = c.roles.filter(r => r.membreId === id);
  return h`<div class="entete"><div><p class="petit"><a href="#/membres">‹ Membres</a></p><h1>${m.nom}</h1>
    <p class="petit">${m.appellation || ''}${m.foyer ? ' · foyer ' + m.foyer : ''}${m.telephone ? ' · ' + m.telephone : ''}${comptes.length ? ' · compte : ' + comptes.map(r => ROLES[r.role]).join(', ') : ''}</p></div>
    <div class="actions">${peutEcrire('membres') ? h`<button class="btn sec" data-action="modifier-membre" data-id="${id}">Modifier</button>` : ''}
    <button class="btn sec" data-action="imprimer">Imprimer le relevé</button><button class="btn sec" data-action="csv-membre" data-id="${id}">CSV</button></div></div>
  ${carteIdentite(m)}
  ${droit('acces') ? h`<div class="carte pas-imprime"><h2>Accès à l’application</h2>
    ${comptes.length ? comptes.map(r => h`<div class="ligne-acces"><div><b>${r.nom || r.email}</b>${r.email ? h`<div class="petit">${r.email}${r.telephone ? ' · ' + r.telephone : ''}</div>` : ''}</div>
      <div>${r.id === S.utilisateur.uid && S.moteur.mode !== 'demo' ? h`<span class="etiq ok">${ROLES[r.role]}</span> <span class="petit">(vous)</span>`
        : h`<select class="select-role" data-change="changer-role" data-id="${r.id}">${options(Object.entries(ROLES), r.role)}</select> <button class="lien" data-action="modifier-acces" data-id="${r.id}">Retirer…</button>`}</div></div>`)
      : h`<div class="ligne-acces"><p class="petit">${m.nom} n’a pas encore de compte.</p>${celluleAcces(m, c, S.moteur.mode === 'demo')}</div>`}</div>` : ''}
  <div class="tuiles">${cm.parCaisse.filter(x => x.verse || x.impute || x.recu).map(x => h`<div class="tuile"><small>${x.nom}</small><b>${fmt(x.verse)}</b>
    <span>${x.impute ? h`dû ${fmtc(x.impute)} · solde <span class="${x.solde < 0 ? 'neg' : 'pos'}">${fmtc(x.solde)}</span>` : 'versé'}${x.recu ? ` · reçu ${fmtc(x.recu)}` : ''}</span></div>`)}
    <div class="tuile"><small>Présence</small><b>${venues}/${reus.length}</b><span>réunions tenues</span></div></div>
  ${prets.length ? h`<div class="carte defile"><h2>Prêts</h2><table><thead><tr><th>Date</th><th class="num">Principal</th><th class="num">Remboursé</th><th class="num">Reste</th><th class="num">Intérêt dû</th><th>Échéance</th><th>Statut</th></tr></thead><tbody>
    ${prets.map(e => h`<tr><td>${dateFr(e.date)}</td><td class="num">${fmtc(e.principal)}</td><td class="num">${fmtc(e.rembourse)}</td><td class="num">${fmtc(e.reste)}</td><td class="num">${fmtc(e.interetDu)}</td><td>${dateFr(e.echeance)}</td><td>${etiqPret(e)}</td></tr>`)}</tbody></table></div>` : ''}
  <div class="carte defile"><h2>Historique des opérations</h2>${mvts.length ? h`<table><thead><tr><th>Date</th><th>Caisse</th><th>Nature</th><th>Motif</th><th class="num">Versé</th><th class="num">Reçu</th><th class="num">Dû</th></tr></thead><tbody>
    ${mvts.map(x => h`<tr><td>${dateFr(x.date)}</td><td>${nomCaisse(x.caisse)}</td><td>${NATURES[x.nature] || x.nature}</td><td>${x.motif || ''}</td>
      <td class="num">${x.sens === 'entree' ? fmtc(x.montant) : ''}</td><td class="num">${x.sens === 'sortie' ? fmtc(x.montant) : ''}</td><td class="num">${x.sens === 'imputation' ? fmtc(x.montant) : ''}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucune opération.</p>`}</div>`;
};

const SITUATIONS = [['', '—'], ['celibataire', 'Célibataire'], ['marie', 'Marié(e)'], ['union', 'Union libre'], ['veuf', 'Veuf / veuve'], ['divorce', 'Divorcé(e)']];
const SEXES = [['', '—'], ['F', 'Femme'], ['M', 'Homme']];
export const PHOTO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

async function formMembre(m = { categorie: 'titulaire', statut: 'actif' }) {
  const foyers = [...new Set(ctx().membres.map(x => x.foyer).filter(Boolean))];
  const photo = m.photo && PHOTO.test(m.photo) ? m.photo : '';
  const v = await formulaire(m.id ? 'Modifier le membre' : 'Nouveau membre', h`
    <div class="photo-form"><img id="apercu-photo" class="photo-membre grande" src="${photo || 'icones/icone.svg'}" alt="">
      <label style="flex:1">Photo<input type="file" accept="image/*" data-change="photo-membre"></label>
      <input type="hidden" name="photo" value="${photo}"></div>
    <label>Nom complet<input name="nom" required value="${m.nom || ''}"></label>
    <label>Appellation usuelle (surnom)<input name="appellation" value="${m.appellation || ''}"></label>
    <div class="ligne-form"><label>Catégorie<select name="categorie">${options([['titulaire', 'Titulaire'], ['enfant', 'Enfant / jeune']], m.categorie)}</select></label>
    <label>Statut<select name="statut">${options([['actif', 'Actif'], ['inactif', 'Inactif'], ['decede', 'Décédé(e)']], m.statut)}</select></label></div>
    <div class="ligne-form"><label>Sexe<select name="sexe">${options(SEXES, m.sexe || '')}</select></label>
    <label>Foyer / famille<input name="foyer" list="foyers" value="${m.foyer || ''}"></label></div>
    <datalist id="foyers">${foyers.map(f => h`<option value="${f}">`)}</datalist>
    <div class="ligne-form"><label>Date de naissance<input type="date" name="dateNaissance" value="${m.dateNaissance || ''}"></label>
    <label>Lieu de naissance<input name="lieuNaissance" value="${m.lieuNaissance || ''}"></label></div>
    <div class="ligne-form"><label>Profession<input name="profession" value="${m.profession || ''}"></label>
    <label>Employeur / activité<input name="employeur" value="${m.employeur || ''}"></label></div>
    <div class="ligne-form"><label>Domicile (quartier)<input name="domicile" value="${m.domicile || ''}" placeholder="Ex. Bonamoussadi"></label>
    <label>Ville<input name="ville" value="${m.ville || ''}" placeholder="Ex. Douala"></label></div>
    <div class="ligne-form"><label>Pays<input name="pays" value="${m.pays || ''}" placeholder="Cameroun"></label>
    <label>E-mail<input type="email" name="email" value="${m.email || ''}"></label></div>
    <div class="ligne-form"><label>Téléphone<input name="telephone" type="tel" value="${m.telephone || ''}"></label>
    <label>WhatsApp<input name="whatsapp" type="tel" value="${m.whatsapp || ''}" placeholder="si différent"></label></div>
    <div class="ligne-form"><label>Situation familiale<select name="situation">${options(SITUATIONS, m.situation || '')}</select></label>
    <label>Conjoint(e)<input name="conjoint" value="${m.conjoint || ''}"></label></div>
    <div class="ligne-form"><label>Membre depuis<input type="date" name="dateAdhesion" value="${m.dateAdhesion || ''}"></label>
    <label>Personne à prévenir (nom, tél.)<input name="urgence" value="${m.urgence || ''}"></label></div>
    <label>Remarque<input name="remarque" value="${m.remarque || ''}"></label>`);
  if (v && v.photo && !PHOTO.test(v.photo)) v.photo = '';
  return v;
}

/* Fiche d'identité d'un membre (photo, profession, domicile…). */
function carteIdentite(m) {
  const age = m.dateNaissance ? Math.floor((Date.now() - new Date(m.dateNaissance)) / 31557600000) : null;
  const tel = String(m.whatsapp || m.telephone || '').replace(/[^\d]/g, '');
  const lignes = [
    ['Profession', [m.profession, m.employeur].filter(Boolean).join(' · ')],
    ['Domicile', [m.domicile, m.ville, m.pays].filter(Boolean).join(', ')],
    ['Naissance', m.dateNaissance ? `${dateFr(m.dateNaissance)}${m.lieuNaissance ? ' à ' + m.lieuNaissance : ''}${age !== null && age >= 0 ? ` (${age} ans)` : ''}` : (m.lieuNaissance || '')],
    ['Situation', [m.situation ? (SITUATIONS.find(x => x[0] === m.situation) || [])[1] : '', m.conjoint ? 'conjoint(e) : ' + m.conjoint : ''].filter(Boolean).join(' · ')],
    ['Téléphone', [m.telephone, m.whatsapp && m.whatsapp !== m.telephone ? 'WhatsApp ' + m.whatsapp : ''].filter(Boolean).join(' · ')],
    ['E-mail', m.email || ''],
    ['Foyer', m.foyer || ''],
    ['Membre depuis', m.dateAdhesion ? dateFr(m.dateAdhesion) : ''],
    ['À prévenir', m.urgence || ''],
  ].filter(([, v]) => v);
  return h`<div class="carte identite"><img class="photo-membre grande" src="${m.photo && PHOTO.test(m.photo) ? m.photo : 'icones/icone.svg'}" alt="">
    <div class="identite-infos">${lignes.length ? h`<dl>${lignes.map(([k, v]) => h`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : h`<p class="petit">Aucune information complémentaire. ${peutEcrire('membres') ? 'Utilisez « Modifier » pour ajouter la photo, la profession, le domicile…' : ''}</p>`}
    ${tel ? h`<p class="contacts"><a class="btn sec petit" href="tel:+${tel.length === 9 ? '237' + tel : tel}">Appeler</a> <a class="btn sec petit" href="https://wa.me/${tel.length === 9 ? '237' + tel : tel}" target="_blank" rel="noopener">WhatsApp</a></p>` : ''}</div></div>`;
}
const etiqPret = e => e.enRetard ? h`<span class="etiq danger">En retard</span>` : e.statut === 'solde' ? h`<span class="etiq ok">Soldé</span>` : h`<span class="etiq warn">En cours</span>`;

Object.assign(ACTIONS, {
  async 'nouveau-membre'() { const v = await formMembre(); if (v) { const id = await ecrire('membres', v); toast('Membre ajouté.'); aller('#/membre/' + id); } },
  async 'modifier-membre'(el) { const m = ctx().membres.find(x => x.id === el.dataset.id); const v = await formMembre(m); if (v) { await ecrire('membres', { ...m, ...v }); toast('Membre modifié.'); } },
  'csv-membres'() {
    const c = ctx();
    telecharger('membres.csv', versCSV(c.membres.map(m => ({ m, cm: compteMembre(m.id, c.caisses, c.mouvements) })), [
      { titre: 'Nom', val: x => x.m.nom }, { titre: 'Appellation', val: x => x.m.appellation }, { titre: 'Catégorie', val: x => x.m.categorie },
      { titre: 'Foyer', val: x => x.m.foyer }, { titre: 'Statut', val: x => x.m.statut },
      ...c.caisses.map(k => ({ titre: 'Versé ' + k.nom, val: x => x.cm.parCaisse.find(p => p.caisse === k.id)?.verse || 0 })),
      { titre: 'Solde secours', val: x => x.cm.parCaisse.find(p => p.caisse === 'secours')?.solde || 0 },
    ]));
  },
  'csv-membre'(el) { const c = ctx(); telecharger(`releve_${el.dataset.id}.csv`, csvMouvements(c.mouvements.filter(m => m.membreId === el.dataset.id))); },
});

/* ═══════════════════════════ CAISSES ═══════════════════════════ */
/* Regroupe les opérations par séance (réunion) ; hors réunion : par mois. */
function seancesDe(mouvements, reunions) {
  const reu = Object.fromEntries(reunions.map(r => [r.id, r]));
  const g = new Map();
  for (const m of mouvements) {
    const r = m.reunionId && reu[m.reunionId];
    const cle = r ? r.id : 'hors-' + (m.date || '').slice(0, 7);
    if (!g.has(cle)) g.set(cle, { cle, reunion: r || null, date: r ? r.date : (m.date || '').slice(0, 7) + '-01', ops: [] });
    g.get(cle).ops.push(m);
  }
  return [...g.values()].sort((x, y) => (y.date || '').localeCompare(x.date || ''));
}
const totaux = ops => ops.reduce((t, m) => {
  if (m.sens === 'entree') t.e += m.montant; else if (m.sens === 'sortie') t.s += m.montant; else if (m.sens === 'imputation') t.d += m.montant;
  return t;
}, { e: 0, s: 0, d: 0 });
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const titreSeance = g => g.reunion
  ? h`Séance du ${dateFr(g.reunion.date)}${g.reunion.hote ? h` <span class="petit">chez ${g.reunion.hote}</span>` : ''}`
  : h`Hors réunion <span class="petit">${MOIS_LONGS[Number((g.date || '').slice(5, 7)) - 1] || ''} ${(g.date || '').slice(0, 4)}</span>`;

VUES.caisses = (filtreCaisse = '', mode = 'seances') => {
  const c = ctx();
  if (filtreCaisse === 'tout') filtreCaisse = '';
  const soldes = soldesCaisses(c.caisses, c.mouvements);
  const ops = c.mouvements.filter(m => !filtreCaisse || m.caisse === filtreCaisse);
  const seances = seancesDe(ops, c.reunions);
  const arr = arrieres('secours', c);
  const lien = (caisse, md) => `#/caisses/${caisse || 'tout'}/${md}`;
  const caissesVues = c.caisses.filter(k => !filtreCaisse || k.id === filtreCaisse);

  // Vue « par séance » : une ligne repliable par séance, avec le total de chaque caisse.
  const parSeance = () => seances.map((g, i) => {
    const t = totaux(g.ops);
    const lignes = caissesVues.map(k => ({ k, t: totaux(g.ops.filter(m => m.caisse === k.id)) })).filter(x => x.t.e || x.t.s || x.t.d);
    return h`<details class="groupe" ${i === 0 ? brut('open') : ''}><summary>
      <span class="groupe-titre">${titreSeance(g)}</span>
      <span class="groupe-montants"><span class="pos">+${fmtc(t.e)}</span>${t.s ? h`<span class="neg">−${fmtc(t.s)}</span>` : ''}</span></summary>
      <table><thead><tr><th>Caisse</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">Parts dues</th></tr></thead><tbody>
      ${lignes.map(x => h`<tr><td>${x.k.nom}</td><td class="num">${x.t.e ? fmtc(x.t.e) : ''}</td><td class="num">${x.t.s ? fmtc(x.t.s) : ''}</td><td class="num petit">${x.t.d ? fmtc(x.t.d) : ''}</td></tr>`)}
      </tbody></table>
      ${g.reunion ? h`<p class="petit groupe-lien"><a href="#/reunion/${g.reunion.id}">Voir le détail par membre →</a></p>` : detailOps(g.ops)}
    </details>`;
  });

  // Vue « par caisse » : une ligne repliable par caisse, avec son évolution séance par séance.
  const parCaisse = () => caissesVues.map(k => {
    const sk = soldes.find(x => x.id === k.id) || {};
    const lignes = seancesDe(c.mouvements.filter(m => m.caisse === k.id), c.reunions).reverse();
    let cumul = 0;
    const rangs = lignes.map(g => { const t = totaux(g.ops); cumul += t.e - t.s; return { g, t, cumul }; }).reverse();
    if (!rangs.length) return '';
    return h`<details class="groupe" ${filtreCaisse ? brut('open') : ''}><summary>
      <span class="groupe-titre">${k.nom}</span>
      <span class="groupe-montants"><b class="${sk.solde < 0 ? 'neg' : ''}">${sk.depenseDuJour ? fmtc(sk.entrees) + ' collectés' : fmtc(sk.solde)}</b></span></summary>
      <table><thead><tr><th>Séance</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">Solde</th></tr></thead><tbody>
      ${rangs.map(x => h`<tr ${x.g.reunion ? brut(`class="cliquable" data-lien="#/reunion/${x.g.reunion.id}"`) : ''}><td>${titreSeance(x.g)}</td><td class="num">${x.t.e ? fmtc(x.t.e) : ''}</td><td class="num">${x.t.s ? fmtc(x.t.s) : ''}</td><td class="num"><b>${sk.depenseDuJour ? '' : fmtc(x.cumul)}</b></td></tr>`)}
      </tbody></table></details>`;
  });

  return h`<div class="entete"><h1>Caisses</h1><div class="actions">
    ${peutEcrire('finances') ? h`<button class="btn" data-action="mouvement-libre">+ Opération hors réunion</button>` : ''}
    <button class="btn sec" data-action="csv-mouvements">Exporter tout (CSV)</button></div></div>
  <div class="tuiles">${soldes.map(s => h`<a class="tuile" href="${lien(filtreCaisse === s.id ? '' : s.id, mode)}" style="color:inherit;text-decoration:none;${filtreCaisse === s.id ? 'outline:2px solid var(--indigo)' : ''}">
    <small>${s.nom}</small><b class="${s.solde < 0 ? 'neg' : ''}">${s.depenseDuJour ? fmt(s.entrees) : fmt(s.solde)}</b>
    <span>${s.depenseDuJour ? 'collecté, dépensé le jour même' : `entrées ${fmtc(s.entrees)} · sorties ${fmtc(s.sorties)}`}</span></a>`)}</div>
  <div class="grille g21">
    <div class="carte">
      <div class="groupe-entete"><h2>${filtreCaisse ? nomCaisse(filtreCaisse) : 'Toutes les caisses'} ${filtreCaisse ? h`<a class="petit" href="${lien('', mode)}">(tout afficher)</a>` : ''}</h2>
        <div class="bascule">${[['seances', 'Par séance'], ['caisses', 'Par caisse']].map(([k, t]) => h`<a href="${lien(filtreCaisse, k)}" class="${mode === k ? 'on' : ''}">${t}</a>`)}</div></div>
      ${ops.length ? (mode === 'caisses' ? parCaisse() : parSeance()) : h`<p class="vide">Aucune opération.</p>`}
    </div>
    <div class="carte"><h2>Arriérés de secours</h2>${arr.length ? h`<table><tbody>${arr.map(x => h`<tr class="cliquable" data-lien="#/membre/${x.membre.id}"><td>${x.membre.appellation || x.membre.nom}</td><td class="num neg">${fmtc(x.solde)}</td></tr>`)}
      <tr class="total"><td>Total</td><td class="num">${fmtc(arr.reduce((s, x) => s + x.solde, 0))}</td></tr></tbody></table>` : h`<p class="vide">Aucun arriéré.</p>`}</div>
  </div>`;
};

/* Détail des opérations (opérations hors réunion, qui n'ont pas de page de séance). */
function detailOps(ops) {
  return h`<table class="detail"><tbody>${ops.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(m => h`<tr><td>${dateFr(m.date)}</td><td>${nomCaisse(m.caisse)}</td><td>${m.membreId ? nomMembre(m.membreId) : '—'}<div class="petit">${NATURES[m.nature] || m.nature}${m.motif ? ' · ' + m.motif : ''}</div></td>
    <td class="num">${m.sens === 'entree' ? '+' + fmtc(m.montant) : m.sens === 'sortie' ? '−' + fmtc(m.montant) : h`<span class="petit">dû ${fmtc(m.montant)}</span>`}</td></tr>`)}</tbody></table>`;
}

function csvMouvements(liste) {
  const c = ctx();
  const reus = Object.fromEntries(c.reunions.map(r => [r.id, r.date]));
  return versCSV(liste.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')), [
    { titre: 'Date', val: 'date' }, { titre: 'Réunion du', val: m => reus[m.reunionId] || '' }, { titre: 'Membre', val: m => m.membreId ? nomMembre(m.membreId) : '' },
    { titre: 'Caisse', val: m => nomCaisse(m.caisse) }, { titre: 'Nature', val: m => NATURES[m.nature] || m.nature },
    { titre: 'Entrée', val: m => m.sens === 'entree' ? m.montant : '' }, { titre: 'Sortie', val: m => m.sens === 'sortie' ? m.montant : '' },
    { titre: 'Part due', val: m => m.sens === 'imputation' ? m.montant : '' }, { titre: 'Motif', val: 'motif' }, { titre: 'Mode', val: m => OPERATEURS[m.mode] || m.mode || '' },
  ]);
}
ACTIONS['csv-mouvements'] = () => telecharger('mouvements.csv', csvMouvements(ctx().mouvements));

/* ═══════════════════════════ PRÊTS ═══════════════════════════ */
VUES.prets = (filtre = 'en_cours') => {
  const c = ctx();
  const tous = c.emprunts.map(e => situationEmprunt(e, c.mouvements));
  const liste = tous.filter(e => filtre === 'tous' || e.statut === filtre);
  const edP = peutEcrire('emprunts');
  return h`<div class="entete"><div><h1>Prêts</h1><p class="petit">Encours : ${fmt(tous.filter(e => e.statut === 'en_cours').reduce((s, e) => s + e.reste, 0))} · montant empruntable : ${fmt(montantEmpruntable(c.caisses, c.mouvements, c.parametres))}</p></div>
    <div class="actions">${edP ? h`<button class="btn" data-action="nouveau-pret">+ Accorder un prêt</button>` : ''}</div></div>
  <nav class="onglets">${[['en_cours', 'En cours'], ['solde', 'Soldés'], ['tous', 'Tous']].map(([k, t]) => h`<a href="#/prets/${k}" class="${k === filtre ? 'on' : ''}">${t} (${k === 'tous' ? tous.length : tous.filter(e => e.statut === k).length})</a>`)}</nav>
  <div class="carte defile">${liste.length ? h`<table><thead><tr><th>Emprunteur</th><th>Accordé le</th><th class="num">Principal</th><th class="num">Remboursé</th><th class="num">Reste</th><th class="num">Intérêt dû</th><th>Échéance</th><th>Statut</th><th></th></tr></thead><tbody>
    ${liste.map(e => h`<tr><td><a href="#/membre/${e.membreId}"><b>${nomMembre(e.membreId)}</b></a>${e.avaliste ? h`<div class="petit">Avaliste : ${e.avaliste}</div>` : ''}${e.remarque ? h`<div class="petit">${e.remarque}</div>` : ''}</td>
      <td>${dateFr(e.date)}</td><td class="num">${fmtc(e.principal)}</td><td class="num">${fmtc(e.rembourse)}</td><td class="num"><b>${fmtc(e.reste)}</b></td><td class="num">${fmtc(e.interetDu)}</td><td>${dateFr(e.echeance)}</td><td>${etiqPret(e)}</td>
      <td>${edP ? h`<button class="lien" data-action="rembourser" data-id="${e.id}">Remboursement</button> · <button class="lien" data-action="modifier-pret" data-id="${e.id}">Modifier</button>` : ''}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucun prêt.</p>`}</div>`;
};

Object.assign(ACTIONS, {
  async rembourser(el) {
    const c = ctx();
    const e = situationEmprunt(c.emprunts.find(x => x.id === el.dataset.id), c.mouvements);
    const v = await formulaire(`Remboursement — ${nomMembre(e.membreId)}`, h`
      <p class="bandeau info">Reste dû : <b>${fmt(e.reste)}</b>${e.interetDu ? h` · intérêt dû : <b>${fmt(e.interetDu)}</b>` : ''}</p>
      <div class="ligne-form"><label>Remboursement<input name="montant" inputmode="numeric" value="${e.reste || ''}"></label><label>Intérêt payé<input name="interet" inputmode="numeric" value="${e.interetDu || ''}"></label></div>
      <label>Séance<select name="reunionId">${options(c.reunions.map(r => [r.id, dateFr(r.date)]), c.reunions.find(r => r.statut === 'en_cours')?.id, '— Hors séance —')}</select></label>
      <label>Date (si hors séance)<input type="date" name="date" value="${aujourdhui()}"></label>
      <label>Mode<select name="mode">${options(Object.entries(OPERATEURS), 'especes')}</select></label>`);
    if (!v) return;
    const r = c.reunions.find(x => x.id === v.reunionId);
    const base = { reunionId: r?.id || null, date: r ? r.date : v.date, membreId: e.membreId, empruntId: e.id, sens: 'entree', mode: v.mode };
    const ops = [];
    if (n(v.montant) > 0) ops.push({ col: 'mouvements', doc: { ...base, id: nouvelId('rb'), caisse: e.caisse || c.parametres.caissePrets, montant: Math.round(n(v.montant)), nature: 'remboursement' } });
    if (n(v.interet) > 0) ops.push({ col: 'mouvements', doc: { ...base, id: nouvelId('in'), caisse: 'interet', montant: Math.round(n(v.interet)), nature: 'interet' } });
    if (!ops.length) return;
    await lot(ops);
    toast('Remboursement enregistré.');
  },
  async 'modifier-pret'(el) {
    const c = ctx();
    const e = c.emprunts.find(x => x.id === el.dataset.id);
    const lies = c.mouvements.filter(m => m.empruntId === e.id);
    const v = await formulaire('Modifier le prêt', h`
      <div class="ligne-form"><label>Principal<input name="principal" inputmode="numeric" value="${e.principal}"></label><label>Intérêt prévu<input name="interet" inputmode="numeric" value="${e.interet || 0}"></label></div>
      <div class="ligne-form"><label>Échéance<input type="date" name="echeance" value="${e.echeance || ''}"></label><label>Avaliste<input name="avaliste" value="${e.avaliste || ''}"></label></div>
      <label>Remarque<input name="remarque" value="${e.remarque || ''}"></label>
      <label class="case"><input type="checkbox" name="supprimer"> Supprimer ce prêt et ses ${lies.length} opération(s)</label>`);
    if (!v) return;
    if (v.supprimer) {
      if (!(await confirmer('Supprimer le prêt', 'Le prêt, sa sortie de caisse et ses remboursements seront supprimés.', 'Supprimer'))) return;
      await lot([{ col: 'emprunts', id: e.id, supprimer: true }, ...lies.map(m => ({ col: 'mouvements', id: m.id, supprimer: true }))]);
      toast('Prêt supprimé.'); return;
    }
    const principal = Math.round(n(v.principal));
    const ops = [{ col: 'emprunts', doc: { ...e, principal, interet: Math.round(n(v.interet)), echeance: v.echeance, avaliste: v.avaliste, remarque: v.remarque } }];
    const sortie = lies.find(m => m.nature === 'pret');
    if (sortie && sortie.montant !== principal) ops.push({ col: 'mouvements', doc: { ...sortie, montant: principal } });
    await lot(ops);
    toast('Prêt modifié.');
  },
});

/* ═══════════════════════════ RÉSOLUTIONS ═══════════════════════════ */
VUES.resolutions = (filtre = 'en_suivi') => {
  const c = ctx();
  const ed = peutEcrire('resolutions');
  const dates = Object.fromEntries(c.reunions.map(r => [r.id, r.date || '']));
  const liste = c.resolutions.filter(x => filtre === 'toutes' || x.statut === filtre).sort((a, b) => (dates[b.reunionId] || '').localeCompare(dates[a.reunionId] || ''));
  return h`<div class="entete"><h1>Résolutions</h1><div class="actions">${ed ? h`<button class="btn" data-action="nouvelle-resolution">+ Résolution</button>` : ''}</div></div>
  <nav class="onglets">${[['en_suivi', 'En suivi'], ['adoptee', 'Adoptées'], ['realisee', 'Réalisées'], ['rejetee', 'Rejetées'], ['toutes', 'Toutes']].map(([k, t]) => h`<a href="#/resolutions/${k}" class="${k === filtre ? 'on' : ''}">${t}</a>`)}</nav>
  <div class="carte">${tableResolutions(liste, ed, true)}</div>`;
};

/* ═══════════════════════════ PAIEMENTS ═══════════════════════════ */
VUES.paiements = () => {
  const c = ctx();
  const moi = monRole()?.membreId;
  const tres = peutEcrire('paiements');
  const liste = c.paiements.filter(p => tres || p.membreId === moi || (role() === 'commissaire')).sort((a, b) => String(b.creeLe || '').localeCompare(String(a.creeLe || '')));
  const p = c.parametres;
  const statut = { declare: ['À valider', 'warn'], valide: ['Validé', 'ok'], rejete: ['Rejeté', 'danger'], en_attente: ['En cours', 'warn'], echoue: ['Échoué', 'danger'], a_verifier: ['À vérifier', 'warn'] };
  const pel = p.paiementEnLigne || {};
  const enLigne = !!(pel.actif && pel.configure);
  const peutPayer = (moi || tres) && !lectureSeule();
  return h`<div class="entete"><div><h1>Paiements</h1><p class="petit">${enLigne ? 'Payez vos cotisations en ligne (MTN MoMo, Orange Money ou carte) : le paiement s’inscrit tout seul dans la caisse. Vous pouvez aussi déclarer un paiement fait directement au numéro de l’association.' : 'Payez vos cotisations par Mobile Money puis déclarez le paiement : le trésorier le valide et il s’inscrit dans la caisse.'}</p></div>
    <div class="actions">${peutPayer && enLigne ? h`<button class="btn" data-action="payer-en-ligne">Payer en ligne</button>` : ''}
    ${peutPayer ? h`<button class="btn ${enLigne ? 'sec' : ''}" data-action="declarer-paiement">+ Déclarer un paiement</button>` : ''}</div></div>
  <div class="grille g2"><div class="carte"><h2>Où payer</h2>
    ${p.numeroMomo || p.numeroOM ? h`<table><tbody>
      ${p.numeroMomo ? h`<tr><td>MTN Mobile Money</td><td><b>${p.numeroMomo}</b></td></tr>` : ''}
      ${p.numeroOM ? h`<tr><td>Orange Money</td><td><b>${p.numeroOM}</b></td></tr>` : ''}
      ${p.titulairePaiement ? h`<tr><td>Au nom de</td><td>${p.titulairePaiement}</td></tr>` : ''}</tbody></table>
      <p class="petit" style="margin-top:8px">Gardez le SMS de confirmation : sa référence vous sera demandée.</p>`
    : h`<p class="petit">Le bureau n’a pas encore indiqué de numéro Mobile Money (Paramètres).</p>`}
  </div><div class="carte"><h2>Paiement en ligne${enLigne && pel.mode !== 'live' ? h` ${etiq(['Mode test', 'warn'])}` : ''}</h2>
    ${enLigne ? h`<p>MTN Mobile Money, Orange Money ou carte bancaire. Touchez « Payer en ligne », choisissez la caisse et le montant, puis validez sur la page de paiement sécurisée (Notch Pay).</p>
      <p class="petit" style="margin-top:6px">L’argent va directement sur le compte de l’association. Dès que le paiement est confirmé, il apparaît dans la caisse sans action du trésorier.${pel.mode !== 'live' ? ' En mode test, aucun argent réel n’est débité.' : ''}</p>`
    : h`<p class="petit">Le paiement en ligne n’est pas encore activé pour cette association. ${droit('acces') ? h`Le président l’active dans <a href="#/parametres">Paramètres › Paiement en ligne</a>.` : 'Le bureau peut l’activer.'} En attendant, la déclaration ci-dessus garde une trace de chaque paiement.</p>`}</div></div>
  <div class="carte defile"><h2>${tres ? 'Paiements déclarés' : 'Mes paiements'}</h2>
  ${liste.length ? h`<table><thead><tr><th>Date</th><th>Membre</th><th>Caisse</th><th>Moyen</th><th>Référence</th><th class="num">Montant</th><th>Statut</th><th></th></tr></thead><tbody>
    ${liste.map(x => h`<tr><td>${dateFr(String(x.creeLe || '').slice(0, 10))}</td><td>${nomMembre(x.membreId)}</td><td>${nomCaisse(x.caisse)}</td><td>${OPERATEURS[x.operateur] || x.operateur}${x.telephone ? h`<div class="petit">${x.telephone}</div>` : ''}</td>
      <td>${x.reference}</td><td class="num">${fmt(x.montant)}</td><td>${etiq(statut[x.statut] || ['—', ''])}</td>
      <td>${x.statut === 'en_attente' && x.fournisseur && (tres || x.declarePar === S.utilisateur.uid) ? h`<button class="lien" data-action="verifier-paiement" data-id="${x.id}">Vérifier</button>${x.lienPaiement && x.declarePar === S.utilisateur.uid ? h` · <a class="lien" href="${x.lienPaiement}" target="_blank" rel="noopener">Reprendre</a>` : ''}` : ''}
      ${tres && (x.statut === 'declare' || (x.fournisseur && ['en_attente', 'a_verifier'].includes(x.statut))) ? h`${x.fournisseur && x.statut === 'en_attente' ? ' · ' : ''}<button class="lien" data-action="valider-paiement" data-id="${x.id}">Valider</button> · <button class="lien danger" data-action="rejeter-paiement" data-id="${x.id}">Rejeter</button>` : ''}
      ${x.anomalie && tres ? h`<div class="petit">${x.anomalie}</div>` : ''}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucun paiement.</p>`}</div>`;
};

Object.assign(ACTIONS, {
  async 'declarer-paiement'() {
    const c = ctx();
    const moi = monRole()?.membreId;
    const tres = peutEcrire('paiements');
    const v = await formulaire('Déclarer un paiement', h`
      ${tres ? h`<label>Membre<select name="membreId" required>${membresOptions(moi, '— Choisir —')}</select></label>` : ''}
      <div class="ligne-form"><label>Montant<input name="montant" inputmode="numeric" required pattern="[0-9 ]+"></label>
      <label>Caisse<select name="caisse">${options(c.caisses.map(x => [x.id, x.nom]), 'secours')}</select></label></div>
      <div class="ligne-form"><label>Moyen<select name="operateur">${options(Object.entries(OPERATEURS).filter(([k]) => k !== 'especes'), 'mtn_momo')}</select></label>
      <label>Numéro utilisé<input name="telephone" type="tel"></label></div>
      <label>Référence de la transaction (SMS)<input name="reference" required></label>`, { valider: 'Déclarer' });
    if (!v) return;
    await ecrire('paiements', { id: nouvelId('y'), membreId: tres ? v.membreId : moi, montant: Math.round(n(v.montant)), caisse: v.caisse, operateur: v.operateur, telephone: v.telephone, reference: v.reference.trim(), statut: 'declare', creeLe: new Date().toISOString(), declarePar: S.utilisateur.uid });
    toast('Paiement déclaré : le trésorier va le valider.');
  },
  async 'payer-en-ligne'() {
    const c = ctx();
    const moi = monRole()?.membreId;
    const tres = peutEcrire('paiements');
    const v = await formulaire('Payer en ligne', h`
      ${tres ? h`<label>Pour le membre<select name="membreId" required>${membresOptions(moi, '— Choisir —')}</select></label>` : ''}
      <div class="ligne-form"><label>Montant (${c.parametres.devise || 'FCFA'})<input name="montant" inputmode="numeric" required pattern="[0-9 ]+"></label>
      <label>Caisse<select name="caisse">${options(c.caisses.map(x => [x.id, x.nom]), 'secours')}</select></label></div>
      <label>Numéro Mobile Money (facultatif)<input name="telephone" type="tel" placeholder="6XX XX XX XX" value="${monRole()?.telephone || ''}"></label>
      <p class="petit">Vous allez être dirigé vers la page de paiement sécurisée Notch Pay : choisissez MTN MoMo, Orange Money ou carte, puis confirmez sur votre téléphone. Revenez ensuite dans l’application : le paiement s’inscrit tout seul.</p>`, { valider: 'Continuer vers le paiement' });
    if (!v) return;
    const montant = Math.round(n(v.montant));
    if (!(montant >= 100)) { toast('Montant minimum : 100.', 'erreur'); return; }
    const natif = !!window.Capacitor?.isNativePlatform?.();
    const tel = String(v.telephone || '').replace(/[^\d+]/g, '');
    toast('Préparation du paiement…');
    let res;
    try {
      res = await S.moteur.appelServeur('initierPaiement', { aid: S.aid, montant, caisse: v.caisse, telephone: tel ? (tel.length === 9 ? '+237' + tel : tel) : '',
        membreId: tres ? v.membreId : undefined, retour: natif ? APPLICATION.pages : location.href });
    } catch (e) { toast(e.message, 'erreur'); return; }
    if (res?.demo) { toast('Démonstration : paiement simulé, confirmé dans quelques secondes.'); return; }
    if (!res?.url) { toast('Le service de paiement n’a pas renvoyé de page de paiement.', 'erreur'); return; }
    // Dans l'application Android, la page de paiement s'ouvre dans le navigateur du téléphone.
    if (natif) { window.open(res.url, '_blank'); toast('Terminez le paiement dans le navigateur, puis revenez ici et touchez « Vérifier ».'); }
    else location.href = res.url;
  },
  async 'verifier-paiement'(el) {
    try {
      const r = await S.moteur.appelServeur('verifierPaiement', { aid: S.aid, id: el.dataset.id });
      const msg = { valide: 'Paiement confirmé et inscrit en caisse.', echoue: 'Le paiement a échoué ou a été annulé.', en_attente: 'Paiement pas encore confirmé par l’opérateur. Réessayez dans un instant.', a_verifier: 'Paiement reçu mais à vérifier par le trésorier.' };
      toast(msg[r?.statut] || 'Statut : ' + (r?.statut || 'inconnu'), r?.statut === 'echoue' ? 'erreur' : undefined);
    } catch (e) { toast(e.message, 'erreur'); }
  },
  async 'valider-paiement'(el) {
    const c = ctx();
    const p = c.paiements.find(x => x.id === el.dataset.id);
    const enCours = c.reunions.find(r => r.statut === 'en_cours');
    const v = await formulaire('Valider le paiement', h`<p>${nomMembre(p.membreId)} · ${fmt(p.montant)} · ${OPERATEURS[p.operateur]} · réf. ${p.reference}</p>
      <p class="petit" style="margin:8px 0">Vérifiez d’abord la réception sur le téléphone de l’association.</p>
      <label>Rattacher à la séance<select name="reunionId">${options(c.reunions.map(r => [r.id, dateFr(r.date)]), enCours?.id, '— Hors séance —')}</select></label>`, { valider: 'Valider' });
    if (!v) return;
    const r = c.reunions.find(x => x.id === v.reunionId);
    await lot([
      { col: 'paiements', doc: { ...p, statut: 'valide', validePar: S.utilisateur.uid, mouvementId: 'mp_' + p.id } },
      { col: 'mouvements', doc: { id: 'mp_' + p.id, reunionId: r?.id || null, date: r ? r.date : aujourdhui(), membreId: p.membreId, caisse: p.caisse, montant: p.montant, sens: 'entree', nature: 'cotisation', mode: p.operateur, motif: 'Paiement ' + (OPERATEURS[p.operateur] || '') + ' réf. ' + p.reference } },
    ]);
    toast('Paiement validé et inscrit en caisse.');
  },
  async 'rejeter-paiement'(el) {
    const p = ctx().paiements.find(x => x.id === el.dataset.id);
    if (!(await confirmer('Rejeter le paiement', 'Le paiement sera marqué rejeté (argent non reçu).', 'Rejeter'))) return;
    await ecrire('paiements', { ...p, statut: 'rejete', validePar: S.utilisateur.uid });
  },
});

/* ═══════════════════════════ RAPPORTS ═══════════════════════════ */
VUES.rapports = (annee = String(new Date().getFullYear())) => {
  const c = ctx();
  const annees = [...new Set([annee, ...c.reunions.map(r => (r.date || '').slice(0, 4))].filter(Boolean))].sort().reverse();
  const depuis = annee + '-01-01', jusquau = annee + '-12-31';
  const tb = tableauDeBord(c, { depuis, jusquau });
  const mvts = c.mouvements.filter(m => m.date >= depuis && m.date <= jusquau && m.nature !== 'report');
  const cols = c.caisses;
  const parMembre = c.membres.map(m => {
    const l = mvts.filter(x => x.membreId === m.id && x.sens === 'entree');
    const reus = tb.parReunion.map(p => p.reunion);
    return {
      m, venues: reus.filter(r => ['present', 'retard'].includes((r.presences || {})[m.id])).length,
      parCaisse: Object.fromEntries(cols.map(k => [k.id, l.filter(x => x.caisse === k.id && x.nature !== 'remboursement').reduce((s, x) => s + x.montant, 0)])),
      rbt: l.filter(x => x.nature === 'remboursement').reduce((s, x) => s + x.montant, 0),
      recu: mvts.filter(x => x.membreId === m.id && x.sens === 'sortie' && x.nature === 'aide').reduce((s, x) => s + x.montant, 0),
    };
  }).filter(x => x.venues || x.rbt || x.recu || Object.values(x.parCaisse).some(Boolean));
  const prets = c.emprunts.filter(e => e.date >= depuis && e.date <= jusquau).map(e => situationEmprunt(e, c.mouvements));
  const aides = mvts.filter(m => m.sens === 'sortie' && m.nature !== 'pret' && m.caisse !== 'plat');
  const resos = c.resolutions.filter(x => { const d = c.reunions.find(r => r.id === x.reunionId)?.date || ''; return d >= depuis && d <= jusquau; });
  const somme = (l, f) => l.reduce((s, x) => s + f(x), 0);
  return h`<div class="entete"><div><h1>Rapport d’activités ${annee}</h1><p class="petit">${c.asso.nom} · généré le ${dateFr(aujourdhui())}</p></div>
    <div class="actions"><select data-change="annee-rapport" aria-label="Année">${options(annees.map(a => [a, a]), annee)}</select>
    <a class="btn sec" href="#/cassation/${annee}">Cassation ${annee}</a><button class="btn sec" data-action="imprimer">Imprimer / PDF</button><button class="btn sec" data-action="csv-rapport" data-annee="${annee}">CSV</button></div></div>
  <div class="tuiles">
    <div class="tuile"><small>Réunions tenues</small><b>${tb.nbReunions}</b><span>${tb.tauxPresence === null ? 'présences non relevées' : 'présence moyenne ' + Math.round(tb.tauxPresence * 100) + ' %'}</span></div>
    <div class="tuile"><small>Total collecté</small><b>${fmt(tb.collecte)}</b><span>toutes caisses</span></div>
    <div class="tuile"><small>Aides versées</small><b>${fmt(tb.aides)}</b><span>${aides.filter(a => a.nature === 'aide').length} aide(s)</span></div>
    <div class="tuile"><small>Prêts accordés</small><b>${fmt(tb.pretsAccordes)}</b><span>${prets.length} prêt(s) · encours ${fmtc(tb.encours)}</span></div>
  </div>
  <div class="carte"><h2>Collecte par réunion</h2>${graphiqueBarres(tb.parReunion.map(p => ({ l: dateFr(p.reunion.date).slice(0, 5), titre: dateFr(p.reunion.date), v: p.totaux.reduce((s, t) => s + t.entrees, 0) })), { formatV: v => fmtc(v) })}</div>
  <div class="carte defile"><h2>Synthèse par réunion</h2><table><thead><tr><th>Date</th><th>Hôte</th><th class="num">Présents</th>${cols.map(k => h`<th class="num">${k.nom}</th>`)}<th class="num">Rbt prêts</th><th class="num">Sorties</th></tr></thead><tbody>
    ${tb.parReunion.map(p => { const ms = mvts.filter(m => m.reunionId === p.reunion.id && m.sens === 'entree'); return h`<tr class="cliquable" data-lien="#/reunion/${p.reunion.id}/rapport"><td>${dateFr(p.reunion.date)}</td><td>${p.reunion.hote || '—'}</td><td class="num">${p.presences.venus}/${p.presences.total}</td>
      ${cols.map(k => h`<td class="num">${fmtc(somme(ms.filter(m => m.caisse === k.id && m.nature !== 'remboursement'), m => m.montant))}</td>`)}
      <td class="num">${fmtc(somme(ms.filter(m => m.nature === 'remboursement'), m => m.montant))}</td><td class="num">${fmtc(p.totalSorties)}</td></tr>`; })}
    <tr class="total"><td colspan="3">Total ${annee}</td>${cols.map(k => h`<td class="num">${fmtc(somme(mvts.filter(m => m.sens === 'entree' && m.caisse === k.id && m.nature !== 'remboursement'), m => m.montant))}</td>`)}
      <td class="num">${fmtc(somme(mvts.filter(m => m.sens === 'entree' && m.nature === 'remboursement'), m => m.montant))}</td><td class="num">${fmtc(somme(mvts.filter(m => m.sens === 'sortie'), m => m.montant))}</td></tr></tbody></table></div>
  <div class="carte defile"><h2>Situation des caisses au 31/12/${annee}</h2><table><thead><tr><th>Caisse</th><th class="num">Entrées (cumul)</th><th class="num">Sorties (cumul)</th><th class="num">Solde</th></tr></thead><tbody>
    ${tb.soldes.map(s => h`<tr><td>${s.nom}</td><td class="num">${fmtc(s.entrees)}</td><td class="num">${fmtc(s.sorties)}</td><td class="num"><b>${s.depenseDuJour ? '—' : fmtc(s.solde)}</b></td></tr>`)}</tbody></table>
    <p class="petit" style="margin-top:6px">Les soldes ne tiennent compte que des opérations enregistrées dans l’application (y compris les reports de solde éventuels).</p></div>
  <div class="carte defile"><h2>Contributions par membre</h2><table><thead><tr><th>Membre</th><th class="num">Présences</th>${cols.map(k => h`<th class="num">${k.nom}</th>`)}<th class="num">Rbt prêts</th><th class="num">Aides reçues</th></tr></thead><tbody>
    ${parMembre.map(x => h`<tr class="cliquable" data-lien="#/membre/${x.m.id}"><td>${x.m.appellation || x.m.nom}</td><td class="num">${x.m.categorie === 'enfant' ? '' : x.venues}</td>${cols.map(k => h`<td class="num">${x.parCaisse[k.id] ? fmtc(x.parCaisse[k.id]) : ''}</td>`)}<td class="num">${x.rbt ? fmtc(x.rbt) : ''}</td><td class="num">${x.recu ? fmtc(x.recu) : ''}</td></tr>`)}</tbody></table></div>
  <div class="grille g2">
    <div class="carte defile"><h2>Aides et dépenses</h2>${aides.length ? h`<table><tbody>${aides.map(m => h`<tr><td>${dateFr(m.date)}</td><td>${m.membreId ? nomMembre(m.membreId) : '—'}</td><td>${m.motif || NATURES[m.nature]}</td><td class="num">${fmtc(m.montant)}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucune.</p>`}</div>
    <div class="carte defile"><h2>Prêts de l’année</h2>${prets.length ? h`<table><tbody>${prets.map(e => h`<tr><td>${dateFr(e.date)}</td><td>${nomMembre(e.membreId)}</td><td class="num">${fmtc(e.principal)}</td><td>${etiqPret(e)}</td></tr>`)}</tbody></table>` : h`<p class="vide">Aucun.</p>`}</div>
  </div>
  <div class="carte"><h2>Résolutions de l’année</h2>${tableResolutions(resos, false, true)}</div>`;
};
Object.assign(ACTIONS, {
  'annee-rapport'(el) { aller('#/rapports/' + el.value); },
  'csv-rapport'(el) { const a = el.dataset.annee; telecharger(`operations_${a}.csv`, csvMouvements(ctx().mouvements.filter(m => (m.date || '').startsWith(a)))); },
});

/* ═══════════════════════════ PARAMÈTRES ═══════════════════════════ */
VUES.parametres = () => {
  const c = ctx();
  const p = c.parametres;
  const edP = peutEcrire('parametres'), edA = droit('acces');
  const demo = S.moteur.mode === 'demo';
  return h`<div class="entete"><h1>Paramètres</h1></div>
  <div class="grille g2">
  <div class="carte"><h2>Association</h2>
    <form data-submit="sauver-parametres">
      <label>Nom<input name="nom" value="${c.asso.nom}" required ${edP ? '' : brut('disabled')}></label>
      <div class="ligne-form"><label>Devise<input name="devise" value="${p.devise}" ${edP ? '' : brut('disabled')}></label><label>Plat par titulaire<input name="plat" inputmode="numeric" value="${p.plat}" ${edP ? '' : brut('disabled')}></label></div>
      <div class="ligne-form"><label>Taux d’intérêt des prêts (%)<input name="tauxInteret" inputmode="decimal" value="${p.tauxInteret}" ${edP ? '' : brut('disabled')}></label>
      <label>Durée d’un prêt (mois)<input name="dureePret" inputmode="numeric" value="${p.dureePret || ''}" ${edP ? '' : brut('disabled')}></label>
      <label>Part prêtable de la caisse (%)<input name="ratio" inputmode="decimal" value="${Math.round(p.ratioEmpruntable * 1000) / 10}" ${edP ? '' : brut('disabled')}></label></div>
      <label>Caisse qui finance les prêts<select name="caissePrets" ${edP ? '' : brut('disabled')}>${options(c.caisses.map(k => [k.id, k.nom]), p.caissePrets)}</select></label>
      <div class="ligne-form"><label>Numéro MTN MoMo<input name="numeroMomo" value="${p.numeroMomo || ''}" ${edP ? '' : brut('disabled')}></label><label>Numéro Orange Money<input name="numeroOM" value="${p.numeroOM || ''}" ${edP ? '' : brut('disabled')}></label></div>
      <label>Nom du titulaire des numéros<input name="titulairePaiement" value="${p.titulairePaiement || ''}" ${edP ? '' : brut('disabled')}></label>
      <h3 style="margin-top:14px">Cassation de l’épargne (31 décembre)</h3>
      <label class="case"><input type="checkbox" name="casActive" ${p.cassation?.active ? brut('checked') : ''} ${edP ? '' : brut('disabled')}> L’association fait une cassation chaque fin d’année</label>
      <div class="ligne-form"><label>Part remise aux membres (%)<input name="casPart" inputmode="decimal" value="${Math.round(((p.cassation?.partRemise ?? 2 / 3)) * 1000) / 10}" ${edP ? '' : brut('disabled')}></label>
      <label>Caisse épargne<select name="casEpargne" ${edP ? '' : brut('disabled')}>${options(c.caisses.map(k => [k.id, k.nom]), p.cassation?.caisseEpargne || 'epargne')}</select></label>
      <label>Caisse des intérêts<select name="casInterets" ${edP ? '' : brut('disabled')}>${options(c.caisses.map(k => [k.id, k.nom]), p.cassation?.caisseInterets || 'interet')}</select></label></div>
      <label>Partage des intérêts<select name="casRepartition" ${edP ? '' : brut('disabled')}>${options(Object.entries(REPARTITIONS), p.cassation?.repartition || 'ponderee_mensuelle')}</select></label>
      <label class="case"><input type="checkbox" name="casDettes" ${p.cassation?.deduireDettes ?? true ? brut('checked') : ''} ${edP ? '' : brut('disabled')}> Retenir les prêts et intérêts non payés sur ce qui est remis</label>
      <label class="case"><input type="checkbox" name="casPartager" ${p.cassation?.partagerInteretsRetenus ? brut('checked') : ''} ${edP ? '' : brut('disabled')}> Partager dès cette année les intérêts récupérés par retenue</label>
      <label>Ordre du jour par défaut (un point par ligne)<textarea name="odj" ${edP ? '' : brut('disabled')}>${(p.ordreDuJour || ODJ_DEFAUT).join('\n')}</textarea></label>
      ${edP ? h`<button class="btn">Enregistrer</button>` : ''}
    </form></div>
  <div>
  <div class="carte"><h2>Caisses</h2><table><tbody>${c.caisses.map(k => h`<tr><td><b>${k.nom}</b> <span class="petit">(${k.id})</span>${k.depenseDuJour ? h`<div class="petit">dépensée le jour même</div>` : ''}</td>
      <td>${edP ? h`<button class="lien" data-action="modifier-caisse" data-id="${k.id}">Renommer</button>` : ''}</td></tr>`)}</tbody></table>
    ${edP ? h`<p style="margin-top:10px"><button class="btn sec" data-action="ajouter-caisse">+ Ajouter une caisse</button></p>` : ''}</div>
  <div class="carte"><h2>Accès et profils</h2>
    <p>Votre profil : <b>${ROLES[role()]}</b> · <a href="#/profil">Mon profil</a></p>
    ${edA ? h`<p class="petit" style="margin-top:6px">Les invitations et les profils (Président, Secrétaire, Trésorier…) se gèrent dans <a href="#/membres">Membres</a>, colonne « Profil d’accès ».</p>` : ''}</div>
  ${edA ? cartePaiementEnLigne(c) : ''}
  ${edA ? carteCharte(c) : ''}
  ${edP ? h`<div class="carte"><h2>Import et sauvegarde</h2>
    <p class="petit" style="margin-bottom:10px">La sauvegarde contient toutes les données de l’association (format JSON). L’import ajoute ou remplace les éléments ayant le même identifiant.</p>
    <p><button class="btn sec" data-action="sauvegarde">Télécharger une sauvegarde</button></p>
    <label style="margin-top:10px">Importer un fichier JSON<input type="file" accept="application/json,.json" data-change="importer"></label></div>` : ''}
  </div></div>`;
};

/* Paiement en ligne (Notch Pay) : chaque association branche SON compte marchand.
   Les clés sont écrites dans un document que l'application ne peut pas relire (seul le serveur le lit). */
function cartePaiementEnLigne(c) {
  const pel = c.parametres.paiementEnLigne || {};
  const webhook = `${FONCTIONS}/webhookNotchpay?aid=${encodeURIComponent(S.aid || 'demo')}`;
  return h`<div class="carte" id="paiement-en-ligne"><h2>Paiement en ligne</h2>
    <p class="petit">Les membres paient par MTN MoMo, Orange Money ou carte via <b>Notch Pay</b> ; l’argent arrive sur le compte Notch Pay de l’association et chaque paiement confirmé s’inscrit tout seul dans la caisse.</p>
    <p style="margin:8px 0">État : ${pel.actif && pel.configure ? etiq([pel.mode === 'live' ? 'Activé (réel)' : 'Activé (test)', pel.mode === 'live' ? 'ok' : 'warn']) : pel.configure ? etiq(['Clés enregistrées, désactivé', '']) : etiq(['Non configuré', ''])}
      ${pel.configure && pel.cleDebut ? h`<span class="petit"> · clé ${pel.cleDebut}…</span>` : ''}</p>
    <form data-submit="sauver-paiement-en-ligne">
      <label class="case"><input type="checkbox" name="actif" ${pel.actif ? brut('checked') : ''}> Proposer le paiement en ligne aux membres</label>
      <label>Mode<select name="mode">${options([['test', 'Test (aucun argent réel)'], ['live', 'Réel']], pel.mode || 'test')}</select></label>
      <label>Clé publique Notch Pay${pel.configure ? ' (laisser vide pour garder la clé actuelle)' : ''}<input name="cle" autocomplete="off" placeholder="pk_test.… ou pk.…"></label>
      <label>Clé de hachage du webhook (facultatif mais recommandé)<input name="secret" type="password" autocomplete="new-password" placeholder="${pel.configure ? '•••••• (inchangée si vide)' : ''}"></label>
      <label>Adresse du webhook à copier dans Notch Pay<input readonly value="${webhook}"></label>
      <div class="boutons-ligne"><button class="btn">Enregistrer</button>
        <button type="button" class="btn sec" data-action="copier" data-texte="${webhook}">Copier l’adresse du webhook</button>
        ${pel.configure ? h`<button type="button" class="btn sec danger" data-action="effacer-paiement-en-ligne">Effacer les clés</button>` : ''}</div>
    </form>
    <p class="petit" style="margin-top:8px">Les clés se trouvent dans le tableau de bord Notch Pay (business.notchpay.co › Paramètres › Développeurs). Elles ne sont plus jamais affichées après l’enregistrement.</p></div>`;
}

/** Message d'invitation : lien de l'application Android + code à saisir (et lien web si l'application est en ligne). */
export function messageInvitation(code, m, asso) {
  const web = APPLICATION.web ? `${APPLICATION.web.replace(/\/$/, '')}/#/rejoindre/${code}` : '';
  return `Bonjour${m ? ' ' + (m.appellation || m.nom) : ''}, vous êtes invité(e) à rejoindre ${asso} sur l’application db_meet.\n\n`
    + `1) Téléchargez l’application Android : ${APPLICATION.apk}\n`
    + `2) Installez-la (autorisez l’installation si le téléphone le demande), ouvrez-la et créez votre compte avec votre e-mail et un mot de passe.\n`
    + `3) Touchez « Rejoindre » et saisissez ce code d’invitation :\n${code}\n`
    + (web ? `\nSur ordinateur, ouvrez simplement : ${web}\n` : '')
    + `\nLe code ne sert qu’une fois et vous est personnel.`;
}

async function partagerInvitation(code, membreId) {
  const c = ctx();
  const m = c.membres.find(x => x.id === membreId);
  const message = messageInvitation(code, m, c.asso.nom);
  const tel = String(m?.telephone || '').replace(/[^\d]/g, '');
  const wa = `https://wa.me/${tel.length === 9 ? '237' + tel : tel}?text=${encodeURIComponent(message)}`;
  navigator.clipboard?.writeText(message).catch(() => {});
  await formulaire('Invitation prête', h`<p>Envoyez ce message${m ? h` à <b>${m.nom}</b>` : ''} (il est déjà copié) :</p>
    <p class="message-invitation" style="white-space:pre-line">${message}</p>
    <div class="boutons-ligne"><a class="btn" href="${wa}" target="_blank" rel="noopener">Envoyer par WhatsApp</a>
    <button type="button" class="btn sec" data-action="copier" data-texte="${message}">Copier le message</button>
    <button type="button" class="btn sec" data-action="copier" data-texte="${code}">Copier le code</button></div>
    <p class="petit" style="margin-top:8px">L’invitation ne sert qu’une fois. Le profil pourra être changé ensuite dans Membres.</p>`, { valider: 'Fermer' });
}

function carteAcces(c, demo, invitationsSeules = false) {
  const inv = c.invitations.filter(i => !i.utilisePar);
  const lien = i => messageInvitation(i.id, c.membres.find(m => m.id === i.membreId), c.asso.nom);
  return h`<div class="carte pas-partage"><h2>${invitationsSeules ? 'Invitations' : 'Accès et profils'}</h2>
    ${invitationsSeules ? '' : h`<p style="margin-bottom:8px"><a href="#/membres">Gérer les profils dans Membres ›</a></p>`}
    ${invitationsSeules ? '' : h`<table><tbody>${c.roles.map(r => h`<tr><td><b>${r.nom || r.email || r.id}</b>${r.email ? h`<div class="petit">${r.email}</div>` : ''}${r.membreId ? h`<div class="petit">Fiche : ${nomMembre(r.membreId)}</div>` : ''}</td>
      <td>${ROLES[r.role] || r.role}</td><td>${r.id !== S.utilisateur.uid || demo ? h`<button class="lien" data-action="modifier-acces" data-id="${r.id}">Modifier</button>` : h`<a class="lien" href="#/profil">Mon profil</a>`}</td></tr>`)}</tbody></table>`}
    <h3 style="margin-top:14px">Invitations en attente</h3>
    ${inv.length ? h`<table><tbody>${inv.map(i => h`<tr><td><code>${i.id}</code><div class="petit">${ROLES[i.role]}${i.membreId ? ' · ' + nomMembre(i.membreId) : ''}</div></td>
      <td><button class="lien" data-action="copier" data-texte="${lien(i)}">Copier le message</button> · <button class="lien" data-action="copier" data-texte="${i.id}">Copier le code</button> · <button class="lien danger" data-action="annuler-invitation" data-id="${i.id}">Annuler</button></td></tr>`)}</tbody></table>` : h`<p class="petit">Aucune.</p>`}
    <p style="margin-top:10px"><button class="btn" data-action="inviter">+ Inviter un membre</button></p>
    <p class="petit" style="margin-top:8px">Chaque invitation ne sert qu’une fois. Le message contient le lien de téléchargement de l’application Android et le code à saisir dans « Rejoindre ».</p></div>`;
}

Object.assign(ACTIONS, {
  async 'sauver-parametres'(f) {
    const c = ctx();
    const ratio = Math.min(100, Math.max(0, n(f.ratio.value))) / 100;
    await S.moteur.majAssociation(S.aid, {
      nom: f.nom.value.trim(),
      parametres: { ...c.parametres, devise: f.devise.value.trim() || 'FCFA', plat: Math.round(n(f.plat.value)), tauxInteret: n(f.tauxInteret.value), dureePret: Math.round(n(f.dureePret.value)), ratioEmpruntable: ratio,
        caissePrets: f.caissePrets.value, numeroMomo: f.numeroMomo.value.trim(), numeroOM: f.numeroOM.value.trim(), titulairePaiement: f.titulairePaiement.value.trim(),
        ordreDuJour: f.odj.value.split('\n').map(s => s.trim()).filter(Boolean),
        cassation: { active: f.casActive.checked, partRemise: Math.min(100, Math.max(0, n(f.casPart.value))) / 100, repartition: f.casRepartition.value,
          deduireDettes: f.casDettes.checked, partagerInteretsRetenus: f.casPartager.checked, caisseEpargne: f.casEpargne.value, caisseInterets: f.casInterets.value } },
    });
    toast('Paramètres enregistrés.');
  },
  async 'sauver-paiement-en-ligne'(f) {
    const c = ctx();
    const pel = c.parametres.paiementEnLigne || {};
    const cle = f.cle.value.trim(), secret = f.secret.value.trim(), mode = f.mode.value === 'live' ? 'live' : 'test';
    if (cle && !/^pk(_test)?[._A-Za-z0-9-]+$/.test(cle)) { toast('La clé publique Notch Pay commence par « pk_test. » (test) ou « pk. » (réel).', 'erreur'); return; }
    if (cle && (mode === 'test') !== cle.startsWith('pk_test')) { toast(mode === 'test' ? 'En mode test, utilisez la clé « pk_test.… ».' : 'En mode réel, utilisez la clé « pk.… » (pas pk_test).', 'erreur'); return; }
    if (secret && !cle) { toast('Pour changer la clé du webhook, saisissez aussi la clé publique.', 'erreur'); return; }
    if (!cle && pel.configure && mode !== (pel.mode || 'test')) { toast('Pour changer de mode, saisissez la clé publique correspondante.', 'erreur'); return; }
    if (f.actif.checked && !cle && !pel.configure) { toast('Saisissez d’abord la clé publique Notch Pay.', 'erreur'); return; }
    if (cle) await S.moteur.enregistrerClesPaiement(S.aid, { clePublique: cle, mode, ...(secret ? { secretWebhook: secret } : {}) });
    await S.moteur.majAssociation(S.aid, { parametres: { ...c.parametres, paiementEnLigne: {
      actif: f.actif.checked, mode, configure: !!(cle || pel.configure), cleDebut: cle ? cle.slice(0, cle.indexOf('.') + 5) : (pel.cleDebut || ''), majLe: new Date().toISOString() } } });
    toast(f.actif.checked ? 'Paiement en ligne activé.' : 'Réglages du paiement en ligne enregistrés.');
  },
  async 'effacer-paiement-en-ligne'() {
    if (!(await confirmer('Effacer les clés Notch Pay', 'Le paiement en ligne sera désactivé. Les paiements déjà faits restent dans l’historique.', 'Effacer'))) return;
    const c = ctx();
    await S.moteur.effacerClesPaiement(S.aid);
    await S.moteur.majAssociation(S.aid, { parametres: { ...c.parametres, paiementEnLigne: { actif: false, mode: 'test', configure: false, cleDebut: '' } } });
    toast('Clés effacées, paiement en ligne désactivé.');
  },
  async 'ajouter-caisse'() {
    const v = await formulaire('Nouvelle caisse', h`<label>Nom<input name="nom" required></label><label class="case"><input type="checkbox" name="jour"> Dépensée le jour même (comme le plat)</label>`);
    if (!v) return;
    const c = ctx();
    const id = v.nom.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '').slice(0, 20) || nouvelId('k');
    if (c.caisses.some(k => k.id === id)) { toast('Cette caisse existe déjà.', true); return; }
    await S.moteur.majAssociation(S.aid, { caisses: [...c.caisses, { id, nom: v.nom.trim(), ...(v.jour ? { depenseDuJour: true } : {}) }] });
  },
  async 'modifier-caisse'(el) {
    const c = ctx();
    const k = c.caisses.find(x => x.id === el.dataset.id);
    const v = await formulaire('Renommer la caisse', h`<label>Nom<input name="nom" required value="${k.nom}"></label>`);
    if (!v) return;
    await S.moteur.majAssociation(S.aid, { caisses: c.caisses.map(x => (x.id === k.id ? { ...x, nom: v.nom.trim() } : x)) });
  },
  async inviter(el) {
    const c = ctx();
    const preset = el?.dataset?.membre || '';
    const m = c.membres.find(x => x.id === preset);
    const v = await formulaire(m ? `Inviter ${m.nom}` : 'Inviter un membre', h`
      ${m ? h`<input type="hidden" name="membreId" value="${m.id}">` : h`<label>Fiche du membre (pour « Mon compte »)<select name="membreId" required>${membresOptions('', '— Choisir —')}</select></label>`}
      <label>Profil<select name="role">${options(Object.entries(ROLES), 'membre')}</select></label>
      <p class="petit">Par défaut, un membre a le profil « Membre » : il consulte les réunions, les caisses et son propre compte. Vous pourrez changer son profil à tout moment.</p>`, { valider: 'Créer l’invitation' });
    if (!v) return;
    const code = await S.moteur.creerInvitation(S.aid, c.asso.nom, v.role, v.membreId || null);
    await partagerInvitation(code, v.membreId);
  },
  async 'partager-invitation'(el) { const i = ctx().invitations.find(x => x.id === el.dataset.id); if (i) await partagerInvitation(i.id, i.membreId); },
  async 'inviter-tous'() {
    const c = ctx();
    const liste = titulaires(c).filter(m => !accesMembre(m, c).compte && !accesMembre(m, c).inv);
    if (!liste.length || !(await confirmer('Inviter tous les titulaires', `${liste.length} invitations à usage unique seront créées, avec le profil « Membre ». Vous les enverrez ensuite une par une (bouton « Renvoyer »).`, 'Créer les invitations'))) return;
    for (const m of liste) await S.moteur.creerInvitation(S.aid, c.asso.nom, 'membre', m.id);
    toast(`${liste.length} invitations créées.`);
  },
  async 'annuler-invitation'(el) { await S.moteur.annulerInvitation(S.aid, el.dataset.id); toast('Invitation annulée.'); },
  copier(el) { navigator.clipboard?.writeText(el.dataset.texte).then(() => toast('Copié.'), () => toast(el.dataset.texte)); },
  async 'modifier-acces'(el) {
    const r = ctx().roles.find(x => x.id === el.dataset.id);
    const v = await formulaire('Modifier l’accès', h`<p><b>${r.nom || r.email}</b></p>
      <label>Profil<select name="role">${options(Object.entries(ROLES), r.role)}</select></label>
      <label>Fiche du membre<select name="membreId">${membresOptions(r.membreId, '— Aucune —')}</select></label>
      <label class="case"><input type="checkbox" name="retirer"> Retirer l’accès à l’association</label>`);
    if (!v) return;
    if (v.retirer) { await supprimer('roles', r.id); toast('Accès retiré.'); return; }
    await ecrire('roles', { ...r, role: v.role, membreId: v.membreId || null });
    toast('Accès modifié.');
  },
  async 'profil-demo'(el) { await S.moteur.changerProfilDemo(el.value); S.utilisateur = S.moteur.utilisateur; aller(location.hash); toast('Vous voyez l’application comme : ' + ROLES[el.value]); },
  sauvegarde() {
    const d = S.d;
    const exp = { format: 'db_meet', version: 1, exporteLe: new Date().toISOString(), association: { nom: d.asso.nom, parametres: d.asso.parametres, caisses: d.asso.caisses } };
    for (const k of ['membres', 'reunions', 'mouvements', 'emprunts', 'resolutions', 'paiements']) exp[k] = (d[k] || []).map(({ majLe, majPar, ...x }) => x);
    telecharger(`sauvegarde_${(d.asso.nom || 'asso').replace(/\W+/g, '_')}_${aujourdhui()}.json`, JSON.stringify(exp, null, 1), 'application/json');
  },
  async importer(el) {
    const f = el.files[0];
    if (!f) return;
    let d;
    try { d = JSON.parse(await f.text()); } catch { toast('Fichier JSON illisible.', true); return; }
    d.emprunts = d.emprunts || []; d.resolutions = d.resolutions || [];
    const err = verifierImport(d);
    if (err.length) { await formulaire('Import refusé', h`<ul style="padding-left:18px">${err.map(e => h`<li>${e}</li>`)}</ul>`, { valider: 'Fermer' }); el.value = ''; return; }
    const nb = ['membres', 'reunions', 'mouvements', 'emprunts', 'resolutions'].map(k => `${d[k].length} ${k}`).join(', ');
    if (!(await confirmer('Importer les données', `Le fichier contient ${nb}. Les éléments ayant le même identifiant seront remplacés.`, 'Importer'))) { el.value = ''; return; }
    if (d.association?.caisses?.length || d.association?.parametres) {
      const c = ctx();
      const caisses = [...c.caisses];
      for (const k of d.association.caisses || []) if (!caisses.some(x => x.id === k.id)) caisses.push(k);
      await S.moteur.majAssociation(S.aid, { caisses, parametres: { ...c.parametres, ...(d.association.parametres || {}) } });
    }
    const ops = [];
    for (const k of ['membres', 'reunions', 'emprunts', 'resolutions', 'mouvements', 'paiements']) for (const doc of d[k] || []) ops.push({ col: k, doc });
    // Éléments d'un import précédent devenus caducs (corrections du cahier).
    for (const k of ['mouvements', 'emprunts', 'resolutions']) for (const id of d.supprimer?.[k] || []) {
      if (typeof id === 'string' && !(d[k] || []).some(x => x.id === id)) ops.push({ col: k, id, supprimer: true });
    }
    toast(`Import de ${ops.length} éléments…`);
    await lot(ops);
    el.value = '';
    toast('Import terminé.');
  },
});

/* ═══════════════════════════ CASSATION ═══════════════════════════ */
const regleCassation = () => ({ ...PARAMETRES_PAR_DEFAUT.cassation, ...(ctx().parametres.cassation || {}) });

/* Détail par membre : les colonnes suivent l'ordre du calcul (voir calculCassation), pour que chaque retenue se vérifie de gauche à droite. */
function tableauCassation(cas, pct) {
  if (!cas.lignes.length) return h`<div class="carte"><h2>Détail par membre</h2><p class="vide">Aucune épargne enregistrée pour ${cas.annee}.</p></div>`;
  const T = cas.totaux;
  const dettes = T.detteInteret > 0 || T.dettePret > 0;
  const retenues = cas.regle.deduireDettes && dettes;
  const num = (v, classe = '') => h`<td class="num ${classe}">${v}</td>`;
  const du = v => num(v ? fmtc(v) : '');
  const retenu = (v, dette) => h`<td class="num"><span class="neg">${v ? '−' + fmtc(v) : ''}</span>${dette > v ? h`<div class="petit">reste dû ${fmtc(dette - v)}</div>` : ''}</td>`;
  const cellules = l => h`${num(fmtc(l.epargne))}${num(fmtc(l.reconduit))}${num(fmtc(l.remise), 'etape')}
    ${retenues ? h`${du(l.detteInteret)}${retenu(l.interetRetenu, l.detteInteret)}${num(fmtc(l.remise - l.interetRetenu))}` : ''}
    ${num(fmtc(l.benefice), retenues ? 'etape' : '')}
    ${retenues ? h`${du(l.dettePret)}${retenu(l.pretRetenu, l.dettePret)}` : ''}
    <td class="num etape"><b>${fmtc(l.net)}</b></td>
    ${dettes && !retenues ? du(l.detteInteret + l.dettePret) : ''}`;
  return h`<div class="carte defile"><h2>Détail par membre</h2>
  ${retenues ? h`<p class="petit">Chaque ligne se lit de gauche à droite. <b>Étape 1</b> : les intérêts dus sont retenus sur les ${pct} % d’épargne remis.
    <b>Étape 2</b> : le prêt est retenu sur ce qui reste, plus le bénéfice. Le net à remettre est ce qui reste après ces deux retenues.</p>` : ''}
  <table class="cassation"><thead>
    ${retenues ? h`<tr class="etapes"><th></th><th colspan="2"></th><th colspan="4" class="etape">Étape 1 : intérêts dus</th><th colspan="3" class="etape">Étape 2 : prêt</th><th class="etape"></th></tr>` : ''}
    <tr><th>Membre</th><th class="num">Épargne</th><th class="num">Reconduit</th><th class="num etape">Remis ${pct} %</th>
    ${retenues ? h`<th class="num">Intérêts dus</th><th class="num">Retenu sur intérêts</th><th class="num">Reste du remis</th>` : ''}
    <th class="num ${retenues ? 'etape' : ''}">+&nbsp;Bénéfice</th>
    ${retenues ? h`<th class="num">Prêt dû</th><th class="num">Retenu sur prêt</th>` : ''}
    <th class="num etape">Net à remettre</th>${dettes && !retenues ? h`<th class="num">Dettes non retenues</th>` : ''}</tr></thead><tbody>
    ${cas.lignes.map(l => h`<tr class="cliquable" data-lien="#/membre/${l.membre.id}"><td>${l.membre.appellation || l.membre.nom}</td>${cellules(l)}</tr>`)}
    <tr class="total"><td>Total</td>${cellules(T)}</tr>
  </tbody></table></div>`;
}

VUES.cassation = (annee = String(new Date().getFullYear())) => {
  const c = ctx();
  const regle = regleCassation();
  const cas = calculCassation(c, annee, regle);
  const ed = peutEcrire('finances') && peutEcrire('emprunts');
  const pct = (Math.round(regle.partRemise * 1000) / 10).toLocaleString('fr-FR');
  const pctReste = (Math.round((1 - regle.partRemise) * 1000) / 10).toLocaleString('fr-FR');
  const annees = [...new Set([annee, String(new Date().getFullYear()), ...c.reunions.map(r => (r.date || '').slice(0, 4))].filter(Boolean))].sort().reverse();
  const T = cas.totaux;
  return h`<div class="entete"><div><h1>Cassation de l’épargne ${annee}</h1>
    <p class="petit">Au 31/12/${annee} : ${pct} % de l’épargne remis à chacun avec sa part des intérêts, ${pctReste} % reconduit pour ${+annee + 1}.</p></div>
    <div class="actions"><select data-change="annee-cassation" aria-label="Année">${options(annees.map(a => [a, a]), annee)}</select>
    <button class="btn sec" data-action="imprimer">Imprimer / PDF</button><button class="btn sec" data-action="csv-cassation" data-annee="${annee}">CSV</button>
    ${ed && !cas.deja && regle.active ? h`<button class="btn" data-action="enregistrer-cassation" data-annee="${annee}">Enregistrer la cassation</button>` : ''}
    ${ed && cas.deja ? h`<button class="btn danger" data-action="annuler-cassation" data-annee="${annee}">Annuler la cassation enregistrée</button>` : ''}</div></div>
  ${!regle.active ? h`<div class="bandeau warn">La cassation n’est pas activée pour cette association : ce tableau est une simulation. Le président l’active dans <a href="#/parametres">Paramètres</a>.</div>` : ''}
  ${cas.deja ? h`<div class="bandeau info">La cassation ${annee} est enregistrée : les remises figurent dans les caisses au 31/12/${annee}. Le tableau ci-dessous montre le calcul.</div>` : ''}
  <div class="tuiles">
    <div class="tuile"><small>Épargne au 31/12</small><b>${fmt(T.epargne)}</b><span>${cas.lignes.filter(l => l.epargne > 0).length} épargnants</span></div>
    <div class="tuile"><small>Remis (${pct} %)</small><b>${fmt(T.remise)}</b><span>reconduit ${fmtc(T.reconduit)}</span></div>
    <div class="tuile"><small>Intérêts partagés</small><b>${fmt(T.benefice)}</b><span>sur ${fmtc(cas.interetsAPartager)} produits</span></div>
    <div class="tuile"><small>Dettes retenues</small><b>${fmt(T.interetRetenu + T.pretRetenu)}</b><span>prêts ${fmtc(T.pretRetenu)} · intérêts ${fmtc(T.interetRetenu)}</span></div>
    <div class="tuile"><small>Net à remettre</small><b>${fmt(T.net)}</b><span>en espèces ou Mobile Money</span></div>
    <div class="tuile"><small>Solde après toutes les dettes</small><b class="${T.soldeApresDettes < 0 ? 'neg' : ''}">${fmt(T.soldeApresDettes)}</b><span>dettes restant dues après cassation : ${fmtc(T.dettePret + T.detteInteret - T.pretRetenu - T.interetRetenu)}</span></div>
  </div>
  ${tableauCassation(cas, pct)}
  <div class="grille g2"><div class="carte"><h2>Intérêts produits par mois</h2><table><tbody>
    ${cas.interetsMois.map((v, k) => v ? h`<tr><td>${new Date(2000, k, 1).toLocaleDateString('fr-FR', { month: 'long' })}</td><td class="num">${fmtc(v)}</td></tr>` : '')}
    <tr class="total"><td>Total</td><td class="num">${fmtc(cas.interetsAPartager)}</td></tr></tbody></table>
    ${regle.partagerInteretsRetenus ? h`<p class="petit" style="margin-top:6px">Décembre comprend les intérêts dus retenus lors de la cassation.</p>` : ''}</div>
  <div class="carte"><h2>Règle appliquée</h2><p>${REPARTITIONS[regle.repartition] || regle.repartition}.</p>
    <p style="margin-top:6px">Part remise : <b>${pct} %</b> · reconduite : <b>${pctReste} %</b>.</p>
    <p style="margin-top:6px">${regle.deduireDettes ? 'Les dettes sont retenues dans cet ordre : d’abord les intérêts dus, sur la part d’épargne remise ; ensuite le prêt, sur le reste et le bénéfice.' : 'Les dettes ne sont pas retenues.'}</p>
    <p class="petit" style="margin-top:8px">L’épargne de chacun comprend ses versements et le report de l’année précédente ; les remboursements de prêt n’en font pas partie. Les montants sont arrondis au franc le plus proche ; la somme des bénéfices égale exactement les intérêts partagés.</p></div></div>`;
};

Object.assign(ACTIONS, {
  'annee-cassation'(el) { aller('#/cassation/' + el.value); },
  'csv-cassation'(el) {
    const cas = calculCassation(ctx(), el.dataset.annee, regleCassation());
    telecharger(`cassation_${el.dataset.annee}.csv`, versCSV(cas.lignes, [
      { titre: 'Membre', val: l => l.membre.nom }, { titre: 'Épargne', val: 'epargne' }, { titre: 'Remis', val: 'remise' }, { titre: 'Reconduit', val: 'reconduit' },
      { titre: 'Intérêts dus', val: 'detteInteret' }, { titre: 'Retenu sur intérêts', val: 'interetRetenu' }, { titre: 'Reste du remis', val: l => l.remise - l.interetRetenu },
      { titre: 'Bénéfice', val: 'benefice' }, { titre: 'Prêt dû', val: 'dettePret' }, { titre: 'Retenu sur prêt', val: 'pretRetenu' }, { titre: 'Net à remettre', val: 'net' },
    ]));
  },
  async 'enregistrer-cassation'(el) {
    const a = el.dataset.annee;
    const cas = calculCassation(ctx(), a, regleCassation());
    if (!(await confirmer(`Enregistrer la cassation ${a}`, `${fmt(cas.totaux.net)} seront inscrits comme remis aux membres au 31/12/${a}, et les dettes retenues seront soldées d’autant. Vous pourrez annuler tant que l’année suivante n’a pas commencé.`, 'Enregistrer'))) return;
    await lot(operationsCassation(cas).map(doc => ({ col: 'mouvements', doc })));
    toast('Cassation enregistrée.');
  },
  async 'annuler-cassation'(el) {
    const a = el.dataset.annee;
    const ids = ctx().mouvements.filter(m => (m.id || '').startsWith(`cas_${a}_`)).map(m => m.id);
    if (!(await confirmer(`Annuler la cassation ${a}`, `${ids.length} opérations de cassation seront supprimées.`, 'Annuler la cassation'))) return;
    await lot(ids.map(id => ({ col: 'mouvements', id, supprimer: true })));
    toast('Cassation annulée.');
  },
});

/* ═══════════════════════════ MON PROFIL ═══════════════════════════ */
ACTIONS['copier-uid'] = el => { el.select(); navigator.clipboard?.writeText(el.value).then(() => toast('Identifiant copié.')).catch(() => {}); };
VUES.profil = () => {
  const c = ctx();
  const r = c.roles.find(x => x.id === S.utilisateur.uid) || {};
  const demo = S.moteur.mode === 'demo';
  const president = role() === 'president';
  return h`<div class="entete"><h1>Mon profil</h1></div>
  <div class="grille g2"><div class="carte"><h2>Mes informations</h2>
    <form data-submit="sauver-profil">
      <label>Adresse e-mail<input value="${S.utilisateur.email || ''}" disabled></label>
      <label>Identifiant de compte <span class="petit">(à donner à l’administrateur de la plateforme si besoin)</span><input value="${S.utilisateur.uid}" readonly data-action="copier-uid"></label>
      <label>Nom affiché<input name="nom" value="${r.nom && r.nom !== r.email ? r.nom : ''}" placeholder="Ex. Claude Dilangué" maxlength="80"></label>
      <label>Téléphone<input name="telephone" inputmode="tel" value="${r.telephone || ''}" maxlength="30"></label>
      ${president ? h`<label>Ma fiche de membre<select name="membreId">${membresOptions(r.membreId, '— Aucune —')}</select></label>`
        : h`<label>Ma fiche de membre<input value="${r.membreId ? nomMembre(r.membreId) : 'Non reliée (demandez au président)'}" disabled></label>`}
      <button class="btn">Enregistrer</button>
    </form></div>
  <div><div class="carte"><h2>Mon accès</h2>
    <p>Association : <b>${c.asso.nom}</b></p>
    <p>Profil : <b>${ROLES[role()] || role()}</b></p>
    ${r.membreId ? h`<p style="margin-top:8px"><a href="#/membre/${r.membreId}">Voir mon compte (cotisations, prêts, épargne) ›</a></p>` : ''}
    <p class="petit" style="margin-top:8px">${president ? 'Pour transmettre la présidence, attribuez le profil Président à un autre membre dans « Membres », colonne « Profil d’accès ».' : 'Seul le président peut changer votre profil.'}</p></div>
  <div class="carte"><h2>Mot de passe</h2>
    <p class="petit" style="margin-bottom:10px">Vous recevrez un e-mail avec un lien pour choisir un nouveau mot de passe.</p>
    <button class="btn sec" data-action="changer-mdp" ${demo ? brut('disabled') : ''}>Changer mon mot de passe</button></div></div></div>`;
};

/* ═══════════════════════════ CHARTE GRAPHIQUE ═══════════════════════════ */
export const COULEUR = /^#[0-9a-fA-F]{6}$/;
export const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
let logoEnCours = null;

VUES.charte = () => VUES.parametres();

/* Section « Charte graphique » de Paramètres (président). */
function carteCharte(c) {
  const ch = c.asso.charte || {};
  const ed = peutEcrire('parametres');
  const logo = logoEnCours ?? ch.logo ?? '';
  const dis = ed ? '' : brut('disabled');
  return h`<div class="carte" id="charte"><h2>Charte graphique et emblème</h2>
    <div class="apercu-charte" style="background:${ch.couleur && COULEUR.test(ch.couleur) ? ch.couleur : '#21255C'};margin-bottom:14px">
      ${logo && LOGO.test(logo) ? h`<img src="${logo}" alt="Logo">` : h`<img src="icones/icone.svg" alt="">`}
      <div><b>${ch.sigle || c.asso.nom}</b><span>${ch.devise || ch.nomComplet || ''}</span></div></div>
    <form data-submit="sauver-charte">
      <label>Sigle (court, affiché dans le menu)<input name="sigle" value="${ch.sigle || ''}" maxlength="20" placeholder="Ex. REDEDI" ${dis}></label>
      <label>Nom complet<input name="nomComplet" value="${ch.nomComplet || ''}" maxlength="120" placeholder="Ex. Réunion des descendants Dilangué" ${dis}></label>
      <label>Devise / slogan<input name="devise" value="${ch.devise || ''}" maxlength="120" ${dis}></label>
      <label>Logo ou emblème (PNG/JPG, réduit automatiquement)<input type="file" accept="image/png,image/jpeg,image/webp" data-change="charger-logo" ${dis}></label>
      ${logo ? h`<p><button type="button" class="lien danger" data-action="retirer-logo" ${dis}>Retirer le logo</button></p>` : ''}
      <div class="ligne-form"><label>Couleur principale<input type="color" name="couleur" value="${ch.couleur || '#21255C'}" ${dis}></label>
      <label>Couleur des boutons<input type="color" name="couleur2" value="${ch.couleur2 || '#3E4CB8'}" ${dis}></label></div>
      ${ed ? h`<div class="boutons-ligne"><button class="btn">Enregistrer la charte</button> <button type="button" class="btn sec" data-action="charte-defaut">Couleurs par défaut</button></div>` : ''}
    </form>
    <p class="petit" style="margin-top:10px">Le logo, le sigle et les couleurs s’affichent dans la barre du haut, le message de bienvenue et les documents imprimés, pour tous les membres.</p></div>`;
}

Object.assign(ACTIONS, {
  async 'sauver-profil'(f) {
    const r = ctx().roles.find(x => x.id === S.utilisateur.uid) || { id: S.utilisateur.uid };
    const doc = { id: r.id, nom: f.nom.value.trim() || S.utilisateur.email, telephone: f.telephone.value.trim() };
    if (f.membreId && role() === 'president') doc.membreId = f.membreId.value || null;
    await ecrire('roles', S.moteur.mode === 'demo' ? { ...r, ...doc } : doc);
    toast('Profil enregistré.');
  },
  async 'changer-mdp'() {
    try { await S.moteur.motDePasseOublie(S.utilisateur.email); toast('E-mail envoyé à ' + S.utilisateur.email + '.'); }
    catch (e) { toast(e.message, true); }
  },
  async 'changer-role'(el) {
    const r = ctx().roles.find(x => x.id === el.dataset.id);
    if (!r || r.role === el.value) return;
    if (el.value === 'president' && !(await confirmer('Nommer un autre président', `${r.nom || r.email} aura tous les droits, y compris celui de modifier votre propre profil.`, 'Confirmer'))) { el.value = r.role; return; }
    await ecrire('roles', { ...r, role: el.value });
    toast(`${r.nom || r.email} : ${ROLES[el.value]}.`);
  },
  async 'photo-membre'(el) {
    const f = el.files[0];
    if (!f) return;
    try {
      const d = await reduireImage(f, 240, 0.8);
      el.closest('form').querySelector('input[name=photo]').value = d;
      document.getElementById('apercu-photo').src = d;
    } catch { toast('Image illisible.', true); }
  },
  async 'charger-logo'(el) {
    const f = el.files[0];
    if (!f) return;
    try { logoEnCours = await reduireImage(f, 256); aller(location.hash); toast('Logo prêt : cliquez sur « Enregistrer la charte ».'); }
    catch { toast('Image illisible.', true); }
  },
  'retirer-logo'() { logoEnCours = ''; aller(location.hash); },
  async 'charte-defaut'() {
    const ch = { ...(ctx().asso.charte || {}) }; delete ch.couleur; delete ch.couleur2;
    await S.moteur.majAssociation(S.aid, { charte: ch }); toast('Couleurs par défaut rétablies.');
  },
  async 'sauver-charte'(f) {
    const ch = { ...(ctx().asso.charte || {}) };
    for (const k of ['sigle', 'nomComplet', 'devise']) ch[k] = f[k].value.trim();
    if (COULEUR.test(f.couleur.value)) ch.couleur = f.couleur.value;
    if (COULEUR.test(f.couleur2.value)) ch.couleur2 = f.couleur2.value;
    if (logoEnCours !== null) ch.logo = logoEnCours;
    if (ch.logo && !LOGO.test(ch.logo)) delete ch.logo;
    await S.moteur.majAssociation(S.aid, { charte: ch });
    logoEnCours = null;
    toast('Charte enregistrée.');
  },
});

/** Réduit une image à `cote` px maximum et la renvoie en data URL (PNG si transparence possible, sinon JPEG). */
function reduireImage(fichier, cote, qualiteJpeg = null) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, cote / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      let d = qualiteJpeg ? cv.toDataURL('image/jpeg', qualiteJpeg) : cv.toDataURL('image/png');
      if (d.length > 150000) d = cv.toDataURL('image/jpeg', 0.8);
      ok(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('image')); };
    img.src = url;
  });
}
