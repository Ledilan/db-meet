/* db_meet — données de démonstration ENTIÈREMENT FICTIVES.
   Aucun nom ni montant réel : ce fichier est public. */

import { CAISSES_PAR_DEFAUT, PARAMETRES_PAR_DEFAUT } from './calculs.js';

const MEMBRES = [
  ['m01', 'NGUEMA Paul', 'Papa Paul', 'titulaire', 'Nguema'],
  ['m02', 'NGUEMA Esther', 'Mama Esther', 'titulaire', 'Nguema'],
  ['m03', 'NGUEMA Alain', 'Alain', 'titulaire', 'Alain'],
  ['m04', 'NGUEMA Brigitte', 'Brigitte', 'titulaire', 'Alain'],
  ['m05', 'EKANE Joseph', 'Jojo', 'titulaire', 'Ekane'],
  ['m06', 'EKANE Mireille', 'Mireille', 'titulaire', 'Ekane'],
  ['m07', 'MBARGA Lucie', 'Tata Lucie', 'titulaire', 'Mbarga'],
  ['m08', 'MBARGA Samuel', 'Sam', 'titulaire', 'Mbarga'],
  ['m09', 'NGUEMA Hervé', 'Hervé', 'titulaire', 'Hervé'],
  ['e01', 'NGUEMA Junior', 'Junior', 'enfant', 'Alain'],
  ['e02', 'NGUEMA Grâce', 'Grâce', 'enfant', 'Alain'],
  ['e03', 'EKANE Noé', 'Noé', 'enfant', 'Ekane'],
  ['e04', 'MBARGA Inès', 'Inès', 'enfant', 'Mbarga'],
  ['e05', 'MBARGA Paul-Henri', 'P-H', 'enfant', 'Mbarga'],
];

const DATES = ['2026-01-31', '2026-02-28', '2026-03-28', '2026-04-25', '2026-05-30', '2026-06-27'];
const HOTES = ['Papa Paul', 'Alain', 'Jojo', 'Tata Lucie', 'Hervé', 'Sam'];

/* Générateur pseudo-aléatoire déterministe : la démo est la même à chaque fois. */
function alea(graine) {
  let s = graine;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

export function donneesDemo() {
  const r = alea(7);
  const aid = 'demo';
  const membres = {}, reunions = {}, mouvements = {}, emprunts = {}, resolutions = {}, paiements = {}, messages = {};
  MEMBRES.forEach(([id, nom, appellation, categorie, foyer]) =>
    (membres[id] = { id, nom, appellation, categorie, foyer, statut: 'actif', telephone: '' }));

  let k = 0;
  const mv = o => { const id = 'mv' + String(++k).padStart(4, '0'); mouvements[id] = { id, mode: 'especes', ...o }; };

  /* Situation de départ : soldes reportés de l'année précédente. */
  /* Épargne reconduite de l'année précédente (le tiers laissé à la cassation), membre par membre. */
  MEMBRES.forEach(([id, , , cat], i) => mv({ reunionId: 'r1', date: DATES[0], membreId: id, caisse: 'epargne', montant: cat === 'titulaire' ? 12000 + (i % 4) * 3000 : 2000, sens: 'entree', nature: 'report', motif: 'Épargne reconduite (1/3 de la cassation 2025)' }));
  mv({ reunionId: 'r1', date: DATES[0], caisse: 'secours', montant: 45000, sens: 'entree', nature: 'report', motif: 'Report du solde au 31/12/2025' });
  ['m03', 'm05', 'm08', 'm09'].forEach((m, i) =>
    mv({ reunionId: 'r1', date: DATES[0], membreId: m, caisse: 'secours', montant: [6000, 9500, 4000, 12000][i], sens: 'imputation', nature: 'report', motif: 'Arriéré de secours reporté' }));

  DATES.forEach((date, i) => {
    const rid = 'r' + (i + 1);
    const presences = {};
    MEMBRES.filter(m => m[3] === 'titulaire').forEach(([id]) => {
      const x = r();
      presences[id] = x < 0.72 ? 'present' : x < 0.82 ? 'retard' : x < 0.92 ? 'excuse' : 'absent';
    });
    const passee = i < DATES.length - 1;
    reunions[rid] = {
      id: rid, date, hote: HOTES[i], lieu: 'Domicile de ' + HOTES[i], debut: '17:00', fin: passee ? '19:30' : '',
      statut: passee ? 'cloturee' : 'en_cours', presences, visio: '',
      ordreDuJour: ['Prière et chant', 'Annonces et nouvelles des familles', 'Lecture du compte rendu', 'Rappel des résolutions', 'Finances', 'Divers']
        .map(texte => ({ texte, fait: passee })),
      annonces: passee ? { m01: 'Santé correcte, remercie la famille.', m05: 'Nouveau travail depuis le début du mois.' } : {},
      pv: passee ? 'La séance s’est ouverte par une prière. Les finances ont été présentées par le trésorier.' : '',
    };
    if (!passee) return;
    MEMBRES.forEach(([id, , , cat]) => {
      if (cat === 'titulaire') {
        if (presences[id] === 'absent' && r() < 0.6) return;
        mv({ reunionId: rid, date, membreId: id, caisse: 'plat', montant: 1000, sens: 'entree', nature: 'cotisation' });
        mv({ reunionId: rid, date, membreId: id, caisse: 'secours', montant: [1000, 1500, 2000, 3000][Math.floor(r() * 4)], sens: 'entree', nature: 'cotisation' });
        if (r() < 0.4) mv({ reunionId: rid, date, membreId: id, caisse: 'projet', montant: [500, 1000][Math.floor(r() * 2)], sens: 'entree', nature: 'cotisation' });
        mv({ reunionId: rid, date, membreId: id, caisse: 'epargne', montant: [500, 1000, 2000][Math.floor(r() * 3)], sens: 'entree', nature: 'cotisation' });
      } else if (r() < 0.85) {
        mv({ reunionId: rid, date, membreId: id, caisse: 'epargne', montant: 500, sens: 'entree', nature: 'cotisation' });
      }
    });
    const platDuJour = Object.values(mouvements).filter(m => m.reunionId === rid && m.caisse === 'plat').reduce((s, m) => s + m.montant, 0);
    mv({ reunionId: rid, date, caisse: 'plat', montant: platDuJour, sens: 'sortie', nature: 'depense', motif: 'Agape remise à l’hôte' });
  });

  /* Aides et parts imputées. */
  mv({ reunionId: 'r2', date: DATES[1], membreId: 'm07', caisse: 'secours', montant: 20000, sens: 'sortie', nature: 'aide', motif: 'Naissance (voir bébé)' });
  mv({ reunionId: 'r4', date: DATES[3], membreId: 'm01', caisse: 'secours', montant: 50000, sens: 'sortie', nature: 'aide', motif: 'Soins de santé' });
  ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09'].forEach(m =>
    mv({ reunionId: 'r4', date: DATES[3], membreId: m, caisse: 'secours', montant: 3000, sens: 'imputation', nature: 'imputation', motif: 'Part de l’aide pour soins' }));

  /* Prêts. */
  const pret = (id, membreId, rid, principal, interet, echeance, rbts) => {
    const date = reunions[rid].date;
    emprunts[id] = { id, membreId, reunionId: rid, date, principal, interet, echeance, avaliste: '', statut: 'en_cours', caisse: 'epargne' };
    mv({ reunionId: rid, date, membreId, caisse: 'epargne', montant: principal, sens: 'sortie', nature: 'pret', empruntId: id, motif: 'Prêt accordé' });
    if (interet) mv({ reunionId: rid, date, membreId, caisse: 'interet', montant: interet, sens: 'entree', nature: 'interet', empruntId: id });
    rbts.forEach(([r2, m]) => mv({ reunionId: r2, date: reunions[r2].date, membreId, caisse: 'epargne', montant: m, sens: 'entree', nature: 'remboursement', empruntId: id }));
  };
  pret('p1', 'm03', 'r1', 40000, 1200, '2026-04-30', [['r2', 20000], ['r3', 20000]]);
  pret('p2', 'm08', 'r2', 50000, 1500, '2026-05-31', [['r4', 15000], ['r5', 10000]]);
  pret('p3', 'm05', 'r4', 30000, 900, '2026-08-31', []);

  resolutions.s1 = { id: 's1', reunionId: 'r1', texte: 'Le plat est fixé à 1 000 FCFA par titulaire et remis à l’hôte.', categorie: 'regle', statut: 'adoptee' };
  resolutions.s2 = { id: 's2', reunionId: 'r2', texte: 'Tout retard de remboursement de prêt entraîne une pénalité de 500 FCFA par mois.', categorie: 'regle', statut: 'adoptee' };
  resolutions.s3 = { id: 's3', reunionId: 'r3', texte: 'Préparer la fête de fin d’année : devis à présenter.', categorie: 'action', statut: 'en_suivi', responsable: 'Alain', echeance: '2026-09-30' };
  resolutions.s4 = { id: 's4', reunionId: 'r5', texte: 'Les arriérés de secours doivent être soldés avant décembre.', categorie: 'regle', statut: 'en_suivi', responsable: 'Trésorier' };

  paiements.y1 = { id: 'y1', membreId: 'm09', montant: 5000, caisse: 'secours', operateur: 'mtn_momo', telephone: '6XXXXXXXX', reference: 'DEMO-0001', statut: 'declare', creeLe: '2026-06-20T10:00:00Z' };

  messages.d1 = { id: 'd1', type: 'message', texte: 'Bonsoir la famille, la prochaine réunion se tiendra chez Alain. Merci de confirmer votre présence.', auteur: 'demo-secretaire', auteurNom: 'Secrétaire (démo)', creeLe: '2026-06-18T19:02:00Z' };
  messages.d2 = { id: 'd2', type: 'remarque', texte: 'Mon versement de secours du 20 juin n’apparaît pas sur ma fiche.', auteur: 'demo-membre', auteurNom: 'Membre (démo)', membreId: 'm09', creeLe: '2026-06-21T08:15:00Z', statut: 'ouverte', cible: { lien: '#/membre/m09', libelle: 'Fiche membre' } };

  return {
    profil: 'president',
    profilsMembres: { president: 'm03', secretaire: 'm04', tresorier: 'm05', commissaire: 'm08', membre: 'm09' },
    asso: { id: aid, nom: 'Famille Exemple (démonstration)', statut: 'active', parametres: { ...PARAMETRES_PAR_DEFAUT, cassation: { ...PARAMETRES_PAR_DEFAUT.cassation, active: true } }, caisses: CAISSES_PAR_DEFAUT },
    membres, reunions, mouvements, emprunts, resolutions, paiements, messages,
    roles: { 'demo-president': { id: 'demo-president', role: 'president', nom: 'Profil président', membreId: 'm03' } },
    invitations: {},
  };
}
