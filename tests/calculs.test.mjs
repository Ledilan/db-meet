import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  soldesCaisses, compteMembre, situationEmprunt, montantEmpruntable, bilanPresences, rapportReunion,
  tableauDeBord, repartir, versCSV, verifierImport, format, CAISSES_PAR_DEFAUT, PARAMETRES_PAR_DEFAUT,
} from '../js/calculs.js';
import { donneesDemo } from '../js/demo.js';

const caisses = CAISSES_PAR_DEFAUT;
const mv = (o) => ({ date: '2026-02-07', reunionId: 'r1', ...o });

test('solde des caisses : entrées moins sorties, plat ramené à zéro', () => {
  const m = [
    mv({ caisse: 'epargne', montant: 10000, sens: 'entree', nature: 'cotisation' }),
    mv({ caisse: 'epargne', montant: 4000, sens: 'sortie', nature: 'pret' }),
    mv({ caisse: 'plat', montant: 3000, sens: 'entree', nature: 'cotisation' }),
    mv({ caisse: 'secours', montant: 500, sens: 'imputation', nature: 'imputation', membreId: 'a' }),
  ];
  const s = Object.fromEntries(soldesCaisses(caisses, m).map(c => [c.id, c]));
  assert.equal(s.epargne.solde, 6000);
  assert.equal(s.plat.solde, 0);
  assert.equal(s.plat.entrees, 3000);
  assert.equal(s.secours.solde, 0, 'une imputation ne déplace pas d’argent');
});

test('compte membre : versé moins imputé', () => {
  const m = [
    mv({ membreId: 'a', caisse: 'secours', montant: 2000, sens: 'entree', nature: 'cotisation' }),
    mv({ membreId: 'a', caisse: 'secours', montant: 5500, sens: 'imputation', nature: 'imputation' }),
    mv({ membreId: 'b', caisse: 'secours', montant: 9999, sens: 'entree', nature: 'cotisation' }),
  ];
  const c = compteMembre('a', caisses, m).parCaisse.find(x => x.caisse === 'secours');
  assert.deepEqual([c.verse, c.impute, c.solde], [2000, 5500, -3500]);
});

test('prêt : reste dû, intérêt, soldé', () => {
  const e = { id: 'p1', membreId: 'a', principal: 50000, interet: 1500, date: '2026-08-30', echeance: '2099-01-01' };
  const m = [
    mv({ empruntId: 'p1', caisse: 'epargne', montant: 35000, sens: 'entree', nature: 'remboursement' }),
    mv({ empruntId: 'p1', caisse: 'interet', montant: 1500, sens: 'entree', nature: 'interet' }),
  ];
  let s = situationEmprunt(e, m);
  assert.equal(s.reste, 15000);
  assert.equal(s.interetDu, 0);
  assert.equal(s.statut, 'en_cours');
  m.push(mv({ empruntId: 'p1', caisse: 'epargne', montant: 15000, sens: 'entree', nature: 'remboursement' }));
  s = situationEmprunt(e, m);
  assert.equal(s.statut, 'solde');
});

test('prêt en retard si échéance passée', () => {
  const s = situationEmprunt({ id: 'p', principal: 1000, echeance: '2000-01-01' }, []);
  assert.equal(s.enRetard, true);
});

test('montant empruntable = ratio × solde de la caisse des prêts', () => {
  const m = [mv({ caisse: 'epargne', montant: 150050, sens: 'entree', nature: 'report' })];
  assert.equal(montantEmpruntable(caisses, m, PARAMETRES_PAR_DEFAUT), 100033);
});

test('présences : enfants et décédés exclus', () => {
  const membres = [{ id: 'a' }, { id: 'b' }, { id: 'c', categorie: 'enfant' }, { id: 'd', statut: 'decede' }];
  const b = bilanPresences({ presences: { a: 'present', b: 'excuse' } }, membres);
  assert.equal(b.total, 2);
  assert.equal(b.venus, 1);
  assert.equal(b.taux, 0.5);
});

test('répartition en parts entières', () => {
  const r = repartir(10000, ['a', 'b', 'c']);
  assert.deepEqual(r.map(x => x.montant), [3334, 3333, 3333]);
  assert.equal(r.reduce((s, x) => s + x.montant, 0), 10000);
});

test('CSV : séparateur point-virgule et guillemets', () => {
  const s = versCSV([{ a: 'x;y', b: 'il dit "oui"' }], [{ titre: 'A', val: 'a' }, { titre: 'B', val: 'b' }]);
  assert.equal(s, '﻿A;B\r\n"x;y";"il dit ""oui"""');
});

test('format FCFA', () => {
  assert.equal(format(1234567, 'FCFA'), '1 234 567 FCFA');
  assert.equal(format(-500, ''), '−500');
});

test('vérification d’un import', () => {
  assert.deepEqual(verifierImport({ membres: [{ id: 'a' }], reunions: [{ id: 'r' }], mouvements: [{ membreId: 'a', reunionId: 'r', sens: 'entree', montant: 5 }] }), []);
  const e = verifierImport({ membres: [], reunions: [], mouvements: [{ membreId: 'z', sens: 'x', montant: 'a' }] });
  assert.equal(e.length, 3);
});

test('la démonstration est cohérente et le tableau de bord se calcule', () => {
  const d = donneesDemo();
  const ctx = {
    caisses: d.asso.caisses, parametres: d.asso.parametres,
    membres: Object.values(d.membres), reunions: Object.values(d.reunions), mouvements: Object.values(d.mouvements),
    emprunts: Object.values(d.emprunts), resolutions: Object.values(d.resolutions),
  };
  assert.deepEqual(verifierImport(ctx), []);
  const tb = tableauDeBord(ctx, { depuis: '2026-01-01', jusquau: '2026-12-31' });
  assert.equal(tb.nbReunions, 6);
  assert.ok(tb.collecte > 0);
  assert.equal(tb.encours, 30000 + 25000);
  const r = rapportReunion(ctx.reunions.find(x => x.id === 'r2'), ctx);
  assert.ok(r.entreeDuJour > 0);
});

import { calculCassation, operationsCassation, epargneMembre } from '../js/calculs.js';

test('cassation pondérée mois par mois (règle 2/3 – 1/3)', () => {
  // A épargne 3 000 dès janvier ; B épargne 3 000 seulement en juillet.
  // 600 d'intérêts en mars → tout pour A ; 600 en août → partagé 50/50.
  const mvts = [
    { date: '2026-01-10', membreId: 'A', caisse: 'epargne', montant: 3000, sens: 'entree', nature: 'cotisation' },
    { date: '2026-07-10', membreId: 'B', caisse: 'epargne', montant: 3000, sens: 'entree', nature: 'cotisation' },
    { date: '2026-03-10', membreId: 'C', caisse: 'interet', montant: 600, sens: 'entree', nature: 'interet' },
    { date: '2026-08-10', membreId: 'C', caisse: 'interet', montant: 600, sens: 'entree', nature: 'interet' },
  ];
  const ctx = { membres: [{ id: 'A' }, { id: 'B' }, { id: 'C' }], mouvements: mvts, emprunts: [] };
  const c = calculCassation(ctx, '2026', { partRemise: 2 / 3, repartition: 'ponderee_mensuelle', deduireDettes: true });
  const L = Object.fromEntries(c.lignes.map(l => [l.membre.id, l]));
  assert.equal(L.A.remise, 2000);
  assert.equal(L.A.reconduit, 1000);
  assert.equal(L.A.benefice, 900);
  assert.equal(L.B.benefice, 300);
  assert.equal(c.totaux.benefice, 1200);
  // Après enregistrement, il reste 1/3 comme base de l'année suivante.
  const ops = operationsCassation(c);
  assert.equal(epargneMembre('A', [...mvts, ...ops]), 1000);
});

test('cassation : la dette est retenue sur ce qui est remis', () => {
  const mvts = [
    { date: '2026-01-10', membreId: 'A', caisse: 'epargne', montant: 9000, sens: 'entree', nature: 'cotisation' },
    { id: 'pr', date: '2026-02-10', membreId: 'A', caisse: 'epargne', montant: 5000, sens: 'sortie', nature: 'pret', empruntId: 'p' },
  ];
  const ctx = { membres: [{ id: 'A' }], mouvements: mvts, emprunts: [{ id: 'p', membreId: 'A', principal: 5000, interet: 150, date: '2026-02-10' }] };
  const c = calculCassation(ctx, '2026', { partRemise: 2 / 3, repartition: 'ponderee_mensuelle', deduireDettes: true, partagerInteretsRetenus: true });
  const l = c.lignes[0];
  assert.equal(calculCassation(ctx, '2026', { partRemise: 2 / 3, deduireDettes: true }).lignes[0].benefice, 0, 'par défaut, l’intérêt retenu n’est pas partagé');
  assert.equal(l.remise, 6000);
  assert.equal(l.interetRetenu, 150);
  assert.equal(l.benefice, 150, 'l’intérêt retenu est partagé (ici à lui seul)');
  assert.equal(l.pretRetenu, 5000);
  assert.equal(l.net, 6000 + 150 - 150 - 5000);
  const ops = operationsCassation(c);
  assert.equal(situationEmprunt(ctx.emprunts[0], [...mvts, ...ops]).statut, 'solde');
});

test('échéance par défaut selon la durée des prêts', async () => {
  const { echeanceParDefaut } = await import('../js/calculs.js');
  assert.equal(echeanceParDefaut('2026-03-28', 3), '2026-06-28');
  assert.equal(echeanceParDefaut('2026-11-30', 3), '2027-02-28');
  assert.equal(echeanceParDefaut('2026-03-28', 0), '');
});
