/* db_meet — Statistiques avec recherche multicritère.
   Calculs purs (filtrer, agréger) + vue « #/statistiques ». Le module s'enregistre dans VUES et ACTIONS. */
import { ctx, fmt, nomMembre, nomCaisse, aller } from './app.js';
import { VUES, ACTIONS } from './vues.js';
import { NATURES, versCSV, aujourdhui } from './calculs.js';
import { FILTRES_VIDES, filtrerMouvements, agreger, assiduite } from './calculs-stats.js';
import { h, brut, options, telecharger, graphiqueBarres } from './ui.js';

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MODES = { especes: 'Espèces', mtn_momo: 'MTN Mobile Money', orange_money: 'Orange Money', virement: 'Virement' };

/* ─────────────────────────── vue ─────────────────────────── */
let F = { ...FILTRES_VIDES };
let ouvert = true;

const moisLib = k => (/^\d{4}-\d{2}$/.test(k) ? `${MOIS[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}` : k);
const pct = v => (v === null ? '—' : Math.round(v * 100) + ' %');
const nbCriteres = () => Object.entries(F).filter(([k, v]) => (Array.isArray(v) ? v.length : v !== '')).length;

VUES.statistiques = () => {
  const c = ctx();
  const liste = filtrerMouvements(c.mouvements.filter(x => x.nature !== 'report' || F.nature === 'report'), c.membres, F);
  const a = agreger(liste);
  const pres = assiduite(c.reunions, c.membres, F);
  const foyers = [...new Set(c.membres.map(m => m.foyer).filter(Boolean))].sort();
  const reunions = [...c.reunions].sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  const membresTri = [...c.membres].sort((x, y) => (x.appellation || x.nom).localeCompare(y.appellation || y.nom));
  const sel = (nom, choix, val, vide = 'Tous') => h`<select name="${nom}">${options([['', vide], ...choix], val)}</select>`;
  const mois = Object.keys(a.parMois).filter(k => k !== '—').sort();
  const topMembres = Object.entries(a.parMembre).sort((x, y) => y[1].entrees - x[1].entrees).slice(0, 10);
  const caisses = Object.entries(a.parCaisse).sort((x, y) => y[1].entrees + y[1].sorties - x[1].entrees - x[1].sorties);
  const fmtCourt = v => (v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + ' M' : v >= 1e3 ? Math.round(v / 1e3) + ' k' : String(v));

  return h`<div class="entete"><h1>Statistiques</h1><div class="actions">
    <button class="btn sec" data-action="stat-basculer">${ouvert ? 'Masquer les critères' : 'Critères'}${nbCriteres() ? ` (${nbCriteres()})` : ''}</button>
    <button class="btn sec" data-action="stat-csv">Exporter (CSV)</button></div></div>

  ${ouvert ? h`<div class="carte pas-imprime"><h2>Recherche multicritère</h2>
  <form data-submit="stat-filtrer" class="filtres-stat">
    <div class="ligne-form"><label>Du<input type="date" name="du" value="${F.du}"></label><label>Au<input type="date" name="au" value="${F.au}"></label></div>
    <div class="ligne-form"><label>Réunion${sel('reunionId', reunions.map(r => [r.id, `${r.date}${r.hote ? ' · ' + r.hote : ''}`]), F.reunionId, 'Toutes')}</label>
      <label>Caisse${sel('caisse', c.caisses.map(k => [k.id, k.nom]), F.caisse, 'Toutes')}</label></div>
    <div class="ligne-form"><label>Nature${sel('nature', Object.entries(NATURES), F.nature, 'Toutes')}</label>
      <label>Sens${sel('sens', [['entree', 'Entrées'], ['sortie', 'Sorties']], F.sens)}</label></div>
    <div class="ligne-form"><label>Catégorie${sel('categorie', [['titulaire', 'Titulaires'], ['enfant', 'Enfants']], F.categorie, 'Toutes')}</label>
      <label>Foyer${sel('foyer', foyers.map(x => [x, x]), F.foyer)}</label></div>
    <div class="ligne-form"><label>Mode de paiement${sel('mode', Object.entries(MODES), F.mode)}</label>
      <label>Mot-clé (nom, motif)<input name="texte" value="${F.texte}" placeholder="Ex. aide, Mama Laure…"></label></div>
    <div class="ligne-form"><label>Montant min.<input name="min" inputmode="numeric" value="${F.min}"></label><label>Montant max.<input name="max" inputmode="numeric" value="${F.max}"></label></div>
    <label>Membres (Ctrl ou appui long pour en choisir plusieurs ; aucun = tous)
      <select name="membres" multiple size="6">${membresTri.map(m => h`<option value="${m.id}" ${F.membres.includes(m.id) ? brut('selected') : ''}>${m.appellation || m.nom}</option>`)}</select></label>
    <div class="actions-form" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn">Rechercher</button><button type="button" class="btn sec" data-action="stat-reinit">Effacer les critères</button></div>
  </form></div>` : ''}

  <div class="tuiles">
    <div class="tuile"><span>Entrées</span><b class="pos">${fmt(a.entrees)}</b></div>
    <div class="tuile"><span>Sorties</span><b class="neg">${fmt(a.sorties)}</b></div>
    <div class="tuile"><span>Solde</span><b>${fmt(a.solde)}</b></div>
    <div class="tuile"><span>Opérations</span><b>${a.nb}</b><span class="petit">${a.nbMembres} membre(s)</span></div>
    <div class="tuile"><span>Assiduité moyenne</span><b>${pct(pres.global)}</b><span class="petit">${pres.nbReunions} réunion(s)</span></div>
  </div>

  <div class="grille g2">
    <div class="carte"><h2>Entrées par mois</h2>${graphiqueBarres(mois.map(k => ({ l: moisLib(k), v: a.parMois[k].entrees, titre: moisLib(k) })), { formatV: fmtCourt })}</div>
    <div class="carte"><h2>Par caisse</h2><div class="defile"><table><thead><tr><th>Caisse</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">Opér.</th></tr></thead><tbody>
      ${caisses.map(([k, v]) => h`<tr><td>${nomCaisse(k)}</td><td class="num">${fmt(v.entrees)}</td><td class="num">${fmt(v.sorties)}</td><td class="num">${v.nb}</td></tr>`)}</tbody></table></div></div>
  </div>
  <div class="grille g2">
    <div class="carte"><h2>Membres qui versent le plus</h2>${graphiqueBarres(topMembres.map(([id, v]) => ({ l: (nomMembre(id) || id).split(' ')[0].slice(0, 9), v: v.entrees, titre: nomMembre(id) })), { formatV: fmtCourt })}</div>
    <div class="carte"><h2>Par nature</h2><div class="defile"><table><thead><tr><th>Nature</th><th class="num">Entrées</th><th class="num">Sorties</th></tr></thead><tbody>
      ${Object.entries(a.parNature).map(([k, v]) => h`<tr><td>${NATURES[k] || k}</td><td class="num">${fmt(v.entrees)}</td><td class="num">${fmt(v.sorties)}</td></tr>`)}</tbody></table></div></div>
  </div>

  <div class="carte"><h2>Assiduité des titulaires</h2>${pres.nbReunions ? h`<div class="defile"><table><thead><tr><th>Membre</th><th class="num">Présent</th><th class="num">Excusé</th><th class="num">Absent</th><th class="num">Taux</th></tr></thead><tbody>
    ${pres.lignes.map(l => h`<tr class="cliquable" data-lien="#/membre/${l.membre.id}"><td>${l.membre.appellation || l.membre.nom}</td><td class="num">${l.venu}</td><td class="num">${l.excuse}</td><td class="num">${l.absent}</td><td class="num"><b>${pct(l.taux)}</b></td></tr>`)}</tbody></table></div>` : h`<p class="vide">Aucune présence relevée sur la période.</p>`}</div>

  <div class="carte"><h2>Opérations trouvées (${liste.length})</h2>${liste.length ? h`<div class="defile"><table><thead><tr><th>Date</th><th>Membre</th><th>Caisse</th><th>Nature</th><th class="num">Montant</th></tr></thead><tbody>
    ${[...liste].sort((x, y) => (y.date || '').localeCompare(x.date || '')).slice(0, 50).map(x => h`<tr><td>${x.date || ''}</td><td>${x.membreId ? nomMembre(x.membreId) : '—'}</td><td>${nomCaisse(x.caisse)}</td><td>${NATURES[x.nature] || x.nature}</td><td class="num ${x.sens === 'sortie' ? 'neg' : ''}">${x.sens === 'sortie' ? '−' : ''}${fmt(x.montant)}</td></tr>`)}</tbody></table></div>
    ${liste.length > 50 ? h`<p class="petit" style="margin-top:8px">50 dernières lignes affichées ; l’export CSV contient tout.</p>` : ''}` : h`<p class="vide">Aucune opération ne correspond aux critères.</p>`}</div>`;
};

Object.assign(ACTIONS, {
  'stat-filtrer'(f) {
    F = { ...FILTRES_VIDES };
    for (const k of Object.keys(FILTRES_VIDES)) if (k !== 'membres' && f[k]) F[k] = f[k].value.trim();
    F.membres = [...f.membres.selectedOptions].map(o => o.value);
    for (const k of ['min', 'max']) F[k] = F[k].replace(/[\s  ]/g, '');
    aller('#/statistiques');
  },
  'stat-reinit'() { F = { ...FILTRES_VIDES }; aller('#/statistiques'); },
  'stat-basculer'() { ouvert = !ouvert; aller('#/statistiques'); },
  'stat-csv'() {
    const c = ctx();
    const liste = filtrerMouvements(c.mouvements, c.membres, F);
    telecharger(`statistiques_${aujourdhui()}.csv`, versCSV(liste, [
      { titre: 'Date', val: 'date' }, { titre: 'Membre', val: x => (x.membreId ? nomMembre(x.membreId) : '') },
      { titre: 'Caisse', val: x => nomCaisse(x.caisse) }, { titre: 'Nature', val: x => NATURES[x.nature] || x.nature },
      { titre: 'Sens', val: 'sens' }, { titre: 'Montant', val: 'montant' }, { titre: 'Mode', val: x => MODES[x.mode || 'especes'] || x.mode },
      { titre: 'Motif', val: 'motif' }]), 'text/csv;charset=utf-8');
  },
});
