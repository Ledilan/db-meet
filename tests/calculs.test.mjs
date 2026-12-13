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
