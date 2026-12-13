/* db_meet — calculs purs (aucun accès au réseau ni à l'interface).
   Toutes les sommes sont en unités entières de la devise (FCFA : pas de centimes).

   Modèle d'un mouvement :
     { reunionId, date, membreId, caisse, montant, sens, nature, empruntId, motif }
     sens = 'entree'     : argent reçu dans la caisse (cotisation, remboursement, intérêt…)
            'sortie'     : argent sorti de la caisse (aide, prêt accordé, dépense…)
            'imputation' : aucune circulation d'argent ; inscrit une somme DUE par le membre
                           sur une caisse (ex. part de chacun dans une aide). Un montant
                           négatif inscrit au contraire un crédit.
*/

export const SENS = ['entree', 'sortie', 'imputation'];

export const NATURES = {
  cotisation: 'Cotisation',
  remboursement: 'Remboursement de prêt',
  interet: 'Intérêt de prêt',
  penalite: 'Pénalité / amende',
  aide: 'Aide / secours',
  pret: 'Prêt accordé',
  depense: 'Dépense',
  imputation: 'Part imputée',
  report: 'Report de solde',
  ajustement: 'Ajustement',
  cassation: 'Cassation : part d’épargne remise',
  benefice: 'Cassation : bénéfice remis',
  compensation: 'Cassation : dette retenue',
};

export const ROLES = {
  president: 'Président(e)',
  secretaire: 'Secrétaire',
  tresorier: 'Trésorier(ère)',
  commissaire: 'Commissaire aux comptes',
  membre: 'Membre',
};

/* Ce que chaque profil peut faire dans l'application. Les règles Firestore
   (firestore.rules) appliquent les mêmes droits côté serveur : ce tableau ne sert
   qu'à afficher ou masquer les boutons. */
export const DROITS = {
  president:   { reunions: 1, presences: 1, finances: 1, emprunts: 1, resolutions: 1, membres: 1, acces: 1, parametres: 1, paiements: 1 },
  secretaire:  { reunions: 1, presences: 1, finances: 0, emprunts: 0, resolutions: 1, membres: 1, acces: 0, parametres: 0, paiements: 0 },
  tresorier:   { reunions: 0, presences: 1, finances: 1, emprunts: 1, resolutions: 0, membres: 0, acces: 0, parametres: 0, paiements: 1 },
  commissaire: { reunions: 0, presences: 0, finances: 0, emprunts: 0, resolutions: 0, membres: 0, acces: 0, parametres: 0, paiements: 0 },
  membre:      { reunions: 0, presences: 0, finances: 0, emprunts: 0, resolutions: 0, membres: 0, acces: 0, parametres: 0, paiements: 0 },
};

export function peut(role, action) {
  return !!(DROITS[role] && DROITS[role][action]);
}

export const CAISSES_PAR_DEFAUT = [
  { id: 'plat', nom: 'Plat (agape)', depenseDuJour: true },
  { id: 'secours', nom: 'Secours' },
  { id: 'projet', nom: 'Projet' },
  { id: 'epargne', nom: 'Épargne' },
  { id: 'interet', nom: 'Intérêts' },
];

export const PARAMETRES_PAR_DEFAUT = {
  devise: 'FCFA',
  plat: 1000,
  tauxInteret: 3,          // % du principal, prélevé à l'octroi
  dureePret: 0,            // durée par défaut d'un prêt en mois (0 = pas d'échéance proposée)
  ratioEmpruntable: 2 / 3, // part de la caisse épargne que l'on peut prêter
  caissePrets: 'epargne',
  cassation: {
    active: false,
    partRemise: 2 / 3,                  // part de l'épargne rendue à chaque membre ; le reste est reconduit
    repartition: 'ponderee_mensuelle',  // 'ponderee_mensuelle' | 'solde_final' | 'egale' | 'aucune'
    deduireDettes: true,                // prêt et intérêts non payés retenus sur ce qui est remis
    partagerInteretsRetenus: false,     // les intérêts récupérés par retenue sont-ils partagés la même année ?
    caisseEpargne: 'epargne',
    caisseInterets: 'interet',
  },
};

export const REPARTITIONS = {
  ponderee_mensuelle: 'Pondérée mois par mois : les intérêts de chaque mois sont partagés selon l’épargne cumulée de chacun ce mois-là',
  solde_final: 'Selon l’épargne de chacun au jour de la cassation',
  egale: 'Parts égales entre les épargnants',
  aucune: 'Pas de partage des intérêts',
};

const n = v => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);

export function format(montant, devise = 'FCFA') {
  const v = Math.round(n(montant));
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (v < 0 ? '−' : '') + s + (devise ? ' ' + devise : '');
}

/* Effet d'un mouvement sur la trésorerie d'une caisse. */
export function effetCaisse(m) {
  if (m.sens === 'entree') return n(m.montant);
  if (m.sens === 'sortie') return -n(m.montant);
  return 0;
}

/* Effet d'un mouvement sur le compte d'un membre dans une caisse
   (positif = le membre a versé / est en avance ; négatif = il doit). */
export function effetMembre(m) {
  if (m.sens === 'entree') return n(m.montant);
  if (m.sens === 'imputation') return -n(m.montant);
  return 0;
}

/* Filtre commun : jusqu'à une date (incluse), pour une réunion, une caisse, un membre. */
export function filtrer(mouvements, { jusquau, depuis, reunionId, caisse, membreId, nature } = {}) {
  return mouvements.filter(m =>
    (!jusquau || (m.date || '') <= jusquau) &&
    (!depuis || (m.date || '') >= depuis) &&
    (!reunionId || m.reunionId === reunionId) &&
    (!caisse || m.caisse === caisse) &&
    (!membreId || m.membreId === membreId) &&
    (!nature || m.nature === nature));
}

/* Solde de chaque caisse. Une caisse « dépensée le jour même » (plat) revient à zéro
   après chaque réunion : on la présente donc en collecté / dépensé. */
export function soldesCaisses(caisses, mouvements, opts = {}) {
  const liste = filtrer(mouvements, opts);
  return caisses.map(c => {
    const ms = liste.filter(m => m.caisse === c.id);
    const entrees = ms.filter(m => m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0);
    const sorties = ms.filter(m => m.sens === 'sortie').reduce((s, m) => s + n(m.montant), 0);
    return { ...c, entrees, sorties, solde: c.depenseDuJour ? 0 : entrees - sorties };
  });
}

/* Compte d'un membre dans chaque caisse (versé, imputé, solde). */
export function compteMembre(membreId, caisses, mouvements, opts = {}) {
  const ms = filtrer(mouvements, { ...opts, membreId });
  const parCaisse = caisses.map(c => {
    const l = ms.filter(m => m.caisse === c.id);
    const verse = l.filter(m => m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0);
    const recu = l.filter(m => m.sens === 'sortie').reduce((s, m) => s + n(m.montant), 0);
    const impute = l.filter(m => m.sens === 'imputation').reduce((s, m) => s + n(m.montant), 0);
    return { caisse: c.id, nom: c.nom, verse, recu, impute, solde: verse - impute };
  });
  return { membreId, parCaisse, totalVerse: parCaisse.reduce((s, c) => s + c.verse, 0) };
}

/* Situation d'un prêt : remboursé, reste dû, intérêt payé. */
export function situationEmprunt(e, mouvements) {
  const lies = mouvements.filter(m => m.empruntId === e.id);
  const rembourse = lies.filter(m => m.nature === 'remboursement' && m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0);
  const interetPaye = lies.filter(m => m.nature === 'interet' && m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0);
  const reste = Math.max(0, n(e.principal) - rembourse);
  const interetDu = Math.max(0, n(e.interet) - interetPaye);
  let statut = e.statut || 'en_cours';
  if (statut !== 'annule') statut = reste === 0 && interetDu === 0 ? 'solde' : 'en_cours';
  const enRetard = statut === 'en_cours' && e.echeance && e.echeance < aujourdhui();
  return { ...e, rembourse, interetPaye, reste, interetDu, statut, enRetard, remboursements: lies };
}

export function encoursPrets(emprunts, mouvements) {
  return emprunts.map(e => situationEmprunt(e, mouvements)).filter(e => e.statut === 'en_cours')
    .reduce((s, e) => s + e.reste, 0);
}

/* Montant que l'association peut encore prêter : part de la caisse des prêts. */
export function montantEmpruntable(caisses, mouvements, parametres = PARAMETRES_PAR_DEFAUT, opts = {}) {
  const id = parametres.caissePrets || 'epargne';
  const c = soldesCaisses(caisses, mouvements, opts).find(x => x.id === id);
  if (!c) return 0;
  return Math.max(0, Math.floor(c.solde * n(parametres.ratioEmpruntable || 0)));
}

/* Présences d'une réunion. */
export function bilanPresences(reunion, membres) {
  const p = reunion.presences || {};
  const concernes = membres.filter(m => m.categorie !== 'enfant' && m.statut !== 'decede');
  const compte = { present: 0, retard: 0, excuse: 0, absent: 0, nonNote: 0 };
  for (const m of concernes) {
    const s = p[m.id];
    if (s && compte[s] !== undefined) compte[s]++; else compte.nonNote++;
  }
  const venus = compte.present + compte.retard;
  return { ...compte, total: concernes.length, venus, taux: concernes.length ? venus / concernes.length : 0 };
}

/* Rapport d'une réunion : totaux par caisse, sorties, prêts accordés. */
/* Les reports de solde d'ouverture ne sont pas de l'argent collecté pendant la période. */
export const horsReport = m => m.nature !== 'report';

export function rapportReunion(reunion, ctx) {
  const { caisses, mouvements, membres, emprunts } = ctx;
  const ms = mouvements.filter(m => m.reunionId === reunion.id && horsReport(m));
  const totaux = caisses.map(c => {
    const l = ms.filter(m => m.caisse === c.id);
    return {
      caisse: c.id, nom: c.nom,
      entrees: l.filter(m => m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0),
      sorties: l.filter(m => m.sens === 'sortie').reduce((s, m) => s + n(m.montant), 0),
    };
  });
  const entreeDuJour = totaux.filter(t => !caisses.find(c => c.id === t.caisse)?.depenseDuJour)
    .reduce((s, t) => s + t.entrees, 0);
  const sorties = ms.filter(m => m.sens === 'sortie');
  const prets = emprunts.filter(e => e.reunionId === reunion.id);
  const cotisants = new Set(ms.filter(m => m.sens === 'entree' && m.membreId).map(m => m.membreId)).size;
  return {
    totaux, entreeDuJour, sorties, prets, cotisants,
    totalSorties: sorties.reduce((s, m) => s + n(m.montant), 0),
    presences: bilanPresences(reunion, membres),
  };
}

/* Tableau de bord sur une période. */
export function tableauDeBord(ctx, { depuis, jusquau } = {}) {
  const { caisses, mouvements, membres, reunions, emprunts, resolutions, parametres } = ctx;
  const periode = filtrer(mouvements, { depuis, jusquau }).filter(horsReport);
  const reus = reunions.filter(r => (!depuis || r.date >= depuis) && (!jusquau || r.date <= jusquau))
    .sort((a, b) => a.date.localeCompare(b.date));
  // Seules les réunions où les présences ont été relevées comptent dans la moyenne.
  const notees = reus.map(r => bilanPresences(r, membres)).filter(b => b.nonNote < b.total);
  const tauxPresence = notees.length ? notees.reduce((s, b) => s + b.taux, 0) / notees.length : null;
  const situations = emprunts.map(e => situationEmprunt(e, mouvements));
  return {
    soldes: soldesCaisses(caisses, mouvements, { jusquau }),
    collecte: periode.filter(m => m.sens === 'entree').reduce((s, m) => s + n(m.montant), 0),
    aides: periode.filter(m => m.sens === 'sortie' && m.nature === 'aide').reduce((s, m) => s + n(m.montant), 0),
    pretsAccordes: emprunts.filter(e => (!depuis || e.date >= depuis) && (!jusquau || e.date <= jusquau))
      .reduce((s, e) => s + n(e.principal), 0),
    encours: situations.filter(e => e.statut === 'en_cours').reduce((s, e) => s + e.reste, 0),
    pretsEnRetard: situations.filter(e => e.enRetard).length,
    empruntable: montantEmpruntable(caisses, mouvements, parametres, { jusquau }),
    nbReunions: reus.length,
    tauxPresence,
    membresActifs: membres.filter(m => m.statut !== 'decede' && m.statut !== 'inactif').length,
    resolutionsOuvertes: resolutions.filter(r => r.statut === 'en_suivi').length,
    parReunion: reus.map(r => ({ reunion: r, ...rapportReunion(r, ctx) })),
  };
}

/* Membres dont le compte d'une caisse est négatif (arriérés). */
export function arrieres(caisseId, ctx) {
  return ctx.membres
    .map(m => ({ membre: m, solde: compteMembre(m.id, ctx.caisses, ctx.mouvements).parCaisse.find(c => c.caisse === caisseId)?.solde || 0 }))
    .filter(x => x.solde < 0)
    .sort((a, b) => a.solde - b.solde);
}

/* Partage d'une somme entre des membres, en parts entières (le reste va aux premiers). */
export function repartir(total, ids) {
  const t = Math.round(n(total));
  if (!ids.length) return [];
  const base = Math.floor(t / ids.length);
  let reste = t - base * ids.length;
  return ids.map(id => ({ membreId: id, montant: base + (reste-- > 0 ? 1 : 0) }));
}

export function aujourdhui() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/* Export CSV (séparateur « ; », compatible Excel en français). */
export function versCSV(lignes, colonnes) {
  const esc = v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '﻿' + [colonnes.map(c => esc(c.titre)).join(';'),
    ...lignes.map(l => colonnes.map(c => esc(typeof c.val === 'function' ? c.val(l) : l[c.val])).join(';'))].join('\r\n');
}

/* Vérifie un fichier d'import avant de l'écrire. Renvoie la liste des erreurs. */
export function verifierImport(d) {
  const err = [];
  if (!d || typeof d !== 'object') return ['Fichier illisible.'];
  for (const k of ['membres', 'reunions', 'mouvements']) if (!Array.isArray(d[k])) err.push(`Liste « ${k} » absente.`);
  if (err.length) return err;
  const ids = new Set(d.membres.map(m => m.id));
  const reus = new Set(d.reunions.map(r => r.id));
  const prets = new Set((d.emprunts || []).map(e => e.id));
  d.mouvements.forEach((m, i) => {
    if (m.membreId && !ids.has(m.membreId)) err.push(`Mouvement ${i + 1} : membre inconnu ${m.membreId}.`);
    if (m.reunionId && !reus.has(m.reunionId)) err.push(`Mouvement ${i + 1} : réunion inconnue ${m.reunionId}.`);
    if (m.empruntId && !prets.has(m.empruntId)) err.push(`Mouvement ${i + 1} : prêt inconnu ${m.empruntId}.`);
    if (!SENS.includes(m.sens)) err.push(`Mouvement ${i + 1} : sens invalide.`);
    if (!(typeof m.montant === 'number' && isFinite(m.montant))) err.push(`Mouvement ${i + 1} : montant invalide.`);
  });
  return err.slice(0, 30);
}

/* ───────────── Cassation annuelle de l'épargne ─────────────
   Chaque membre reçoit une part de son épargne (ex. 2/3), plus sa part des intérêts
   produits par les prêts, moins ses dettes ; le reste de son épargne (ex. 1/3) est
   reconduit comme base de l'année suivante. La formule est un réglage de l'association. */

const NATURES_HORS_EPARGNE = ['remboursement', 'interet', 'compensation'];

/* Épargne propre d'un membre à une date : ses versements (et reports) moins ce qui lui a été remis. */
export function epargneMembre(membreId, mouvements, caisse = 'epargne', jusquau) {
  let s = 0;
  for (const m of mouvements) {
    if (m.membreId !== membreId || m.caisse !== caisse) continue;
    if (jusquau && (m.date || '') > jusquau) continue;
    if (m.sens === 'entree' && !NATURES_HORS_EPARGNE.includes(m.nature)) s += n(m.montant);
    else if (m.sens === 'sortie' && m.nature === 'cassation') s -= n(m.montant);
  }
  return s;
}

export function calculCassation(ctx, annee, regleSaisie) {
  const regle = { ...PARAMETRES_PAR_DEFAUT.cassation, ...(regleSaisie || ctx.parametres?.cassation || {}) };
  const { membres, mouvements, emprunts } = ctx;
  const ce = regle.caisseEpargne, ci = regle.caisseInterets;
  const fin = `${annee}-12-31`;
  const ms = mouvements.filter(m => !(m.id || '').startsWith(`cas_${annee}_`)); // sans une cassation déjà enregistrée
  const mois = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

  // Dettes de chacun à la date de la cassation.
  const situations = emprunts.map(e => situationEmprunt(e, ms.filter(m => (m.date || '') <= fin)));
  const detteDe = id => situations.filter(e => e.membreId === id && e.statut === 'en_cours' && (e.date || '') <= fin);

  const lignes = membres.map(m => {
    const epargne = epargneMembre(m.id, ms, ce, fin);
    const remise = Math.max(0, Math.round(epargne * n(regle.partRemise)));
    const dettes = detteDe(m.id);
    return {
      membre: m, epargne, remise, reconduit: epargne - remise,
      cumuls: mois.map(mm => Math.max(0, epargneMembre(m.id, ms, ce, `${annee}-${mm}-31`))),
      detteInteret: dettes.reduce((s, e) => s + e.interetDu, 0),
      dettePret: dettes.reduce((s, e) => s + e.reste, 0),
      prets: dettes,
    };
  }).filter(l => l.epargne || l.detteInteret || l.dettePret);

  // Intérêts encaissés chaque mois, plus les intérêts dus récupérés par retenue (comptés en décembre).
  const interetsMois = mois.map(mm => ms.filter(m => m.caisse === ci && m.sens === 'entree' && m.nature === 'interet'
    && (m.date || '').slice(0, 7) === `${annee}-${mm}`).reduce((s, m) => s + n(m.montant), 0));
  if (regle.deduireDettes) for (const l of lignes) {
    l.interetRetenu = Math.min(l.detteInteret, l.remise);
    if (regle.partagerInteretsRetenus) interetsMois[11] += l.interetRetenu;
  } else lignes.forEach(l => (l.interetRetenu = 0));

  // Partage des intérêts.
  const parts = lignes.map(() => 0);
  if (regle.repartition === 'ponderee_mensuelle') {
    mois.forEach((_, k) => {
      const total = lignes.reduce((s, l) => s + l.cumuls[k], 0);
      if (total > 0) lignes.forEach((l, i) => (parts[i] += interetsMois[k] * l.cumuls[k] / total));
    });
  } else if (regle.repartition === 'solde_final' || regle.repartition === 'egale') {
    const poids = lignes.map(l => (regle.repartition === 'egale' ? (l.epargne > 0 ? 1 : 0) : Math.max(0, l.epargne)));
    const total = poids.reduce((s, x) => s + x, 0);
    const pot = interetsMois.reduce((s, x) => s + x, 0);
    if (total > 0) lignes.forEach((l, i) => (parts[i] = pot * poids[i] / total));
  }
  // Arrondi au franc le plus proche ; le résidu va aux plus grandes décimales pour que la somme
  // des bénéfices égale exactement les intérêts partagés.
  const pot = Math.round(parts.reduce((a, x) => a + x, 0));
  const arr = parts.map(Math.floor);
  let residu = pot - arr.reduce((a, x) => a + x, 0);
  parts.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (residu > 0) { arr[i]++; residu--; } });
  lignes.forEach((l, i) => {
    l.benefice = arr[i];
    l.brut = l.remise + l.benefice;
    l.pretRetenu = regle.deduireDettes ? Math.min(l.dettePret, Math.max(0, l.brut - l.interetRetenu)) : 0;
    l.net = l.brut - l.interetRetenu - l.pretRetenu;
    l.soldeApresDettes = l.brut - l.detteInteret - l.dettePret; // négatif : le membre reste débiteur
  });
  const somme = k => lignes.reduce((s, l) => s + (l[k] || 0), 0);
  return {
    annee, regle, lignes, interetsMois,
    totaux: Object.fromEntries(['epargne', 'remise', 'reconduit', 'benefice', 'interetRetenu', 'pretRetenu', 'net', 'detteInteret', 'dettePret', 'soldeApresDettes'].map(k => [k, somme(k)])),
    interetsAPartager: interetsMois.reduce((s, x) => s + x, 0),
    deja: mouvements.some(m => (m.id || '').startsWith(`cas_${annee}_`)),
  };
}

/* Opérations à enregistrer pour une cassation (identifiants stables : on peut l'annuler et la refaire). */
export function operationsCassation(c, reunionId = null) {
  const { annee, regle } = c;
  const date = `${annee}-12-31`;
  const ops = [];
  for (const l of c.lignes) {
    const mid = l.membre.id;
    const base = { reunionId, date, membreId: mid, mode: 'especes' };
    if (l.remise) ops.push({ ...base, id: `cas_${annee}_${mid}_remise`, caisse: regle.caisseEpargne, montant: l.remise, sens: 'sortie', nature: 'cassation', motif: `Cassation ${annee} : ${Math.round(regle.partRemise * 100)} % de l’épargne remis` });
    if (l.benefice) ops.push({ ...base, id: `cas_${annee}_${mid}_benef`, caisse: regle.caisseInterets, montant: l.benefice, sens: 'sortie', nature: 'benefice', motif: `Cassation ${annee} : part des intérêts` });
    // Les dettes retenues sont des remboursements : le membre reçoit d'autant moins.
    let resteI = l.interetRetenu, resteP = l.pretRetenu;
    for (const e of l.prets) {
      const i = Math.min(resteI, e.interetDu); resteI -= i;
      if (i) ops.push({ ...base, id: `cas_${annee}_${mid}_int_${e.id}`, caisse: regle.caisseInterets, montant: i, sens: 'entree', nature: 'interet', empruntId: e.id, motif: `Cassation ${annee} : intérêt retenu` });
      const p = Math.min(resteP, e.reste); resteP -= p;
      if (p) ops.push({ ...base, id: `cas_${annee}_${mid}_rbt_${e.id}`, caisse: e.caisse || regle.caisseEpargne, montant: p, sens: 'entree', nature: 'remboursement', empruntId: e.id, motif: `Cassation ${annee} : prêt retenu` });
    }
  }
  return ops;
}

/** Échéance proposée pour un prêt accordé le `dateIso`, après `mois` mois (chaîne vide si aucune durée). */
export function echeanceParDefaut(dateIso, mois) {
  const m = Math.round(Number(mois) || 0);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso || '')) return '';
  const [a, mo, j] = dateIso.split('-').map(Number);
  const fin = new Date(Date.UTC(a, mo - 1 + m, 1));
  const dernier = new Date(Date.UTC(fin.getUTCFullYear(), fin.getUTCMonth() + 1, 0)).getUTCDate();
  fin.setUTCDate(Math.min(j, dernier));
  return fin.toISOString().slice(0, 10);
}
