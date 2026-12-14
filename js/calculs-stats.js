/* db_meet — calculs purs des statistiques (recherche multicritère, agrégats, assiduité). */
import { bilanPresences } from './calculs.js';

export const FILTRES_VIDES = { du: '', au: '', reunionId: '', membres: [], categorie: '', foyer: '', caisse: '', nature: '', sens: '', mode: '', min: '', max: '', texte: '' };

const sansAccent = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Filtre les mouvements selon tous les critères renseignés (les critères vides sont ignorés). */
export function filtrerMouvements(mouvements, membres, f) {
  const parId = Object.fromEntries(membres.map(m => [m.id, m]));
  const choisis = new Set(f.membres || []);
  const min = f.min === '' || f.min == null ? null : Number(f.min);
  const max = f.max === '' || f.max == null ? null : Number(f.max);
  const q = sansAccent(f.texte).trim();
  return mouvements.filter(x => {
    const m = parId[x.membreId];
    if (f.du && (x.date || '') < f.du) return false;
    if (f.au && (x.date || '') > f.au) return false;
    if (f.reunionId && x.reunionId !== f.reunionId) return false;
    if (choisis.size && !choisis.has(x.membreId)) return false;
    if (f.categorie && m?.categorie !== f.categorie) return false;
    if (f.foyer && m?.foyer !== f.foyer) return false;
    if (f.caisse && x.caisse !== f.caisse) return false;
    if (f.nature && x.nature !== f.nature) return false;
    if (f.sens && x.sens !== f.sens) return false;
    if (f.mode && (x.mode || 'especes') !== f.mode) return false;
    if (min !== null && Number(x.montant) < min) return false;
    if (max !== null && Number(x.montant) > max) return false;
    if (q && !sansAccent([x.motif, m?.nom, m?.appellation, x.nature].join(' ')).includes(q)) return false;
    return true;
  });
}

/** Totaux et regroupements d'une liste de mouvements. */
export function agreger(liste) {
  const signe = x => (x.sens === 'sortie' ? -1 : x.sens === 'entree' ? 1 : 0);
  const ajoute = (o, k, x) => {
    const e = (o[k] ||= { entrees: 0, sorties: 0, nb: 0 });
    if (x.sens === 'entree') e.entrees += Number(x.montant) || 0;
    if (x.sens === 'sortie') e.sorties += Number(x.montant) || 0;
    e.nb++;
  };
  const r = { entrees: 0, sorties: 0, solde: 0, nb: liste.length, membres: new Set(), parCaisse: {}, parMois: {}, parMembre: {}, parNature: {} };
  for (const x of liste) {
    const v = Number(x.montant) || 0;
    if (x.sens === 'entree') r.entrees += v;
    if (x.sens === 'sortie') r.sorties += v;
    r.solde += signe(x) * v;
    if (x.membreId) r.membres.add(x.membreId);
    ajoute(r.parCaisse, x.caisse || '—', x);
    ajoute(r.parMois, (x.date || '').slice(0, 7) || '—', x);
    if (x.membreId) ajoute(r.parMembre, x.membreId, x);
    ajoute(r.parNature, x.nature || '—', x);
  }
  r.nbMembres = r.membres.size;
  delete r.membres;
  return r;
}

/** Assiduité des titulaires sur les réunions de la période. */
export function assiduite(reunions, membres, f) {
  const rs = reunions.filter(r => (!f.du || r.date >= f.du) && (!f.au || r.date <= f.au) && (!f.reunionId || r.id === f.reunionId)
    && r.presences && Object.keys(r.presences).length);
  const choisis = new Set(f.membres || []);
  const concernes = membres.filter(m => m.categorie !== 'enfant' && m.statut !== 'decede'
    && (!choisis.size || choisis.has(m.id)) && (!f.categorie || m.categorie === f.categorie) && (!f.foyer || m.foyer === f.foyer));
  const lignes = concernes.map(m => {
    let venu = 0, excuse = 0, absent = 0;
    for (const r of rs) { const s = r.presences[m.id]; if (s === 'present' || s === 'retard') venu++; else if (s === 'excuse') excuse++; else if (s === 'absent') absent++; }
    return { membre: m, venu, excuse, absent, taux: rs.length ? venu / rs.length : null };
  }).sort((a, b) => (b.taux ?? -1) - (a.taux ?? -1));
  const global = rs.length ? rs.reduce((s, r) => s + bilanPresences(r, concernes).taux, 0) / rs.length : null;
  return { nbReunions: rs.length, lignes, global };
}

