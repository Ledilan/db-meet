import { test } from 'node:test';
import assert from 'node:assert/strict';

import { filtrerMouvements as f, agreger, assiduite, FILTRES_VIDES as V } from '../js/calculs-stats.js';

const membres = [
  { id: 'M1', nom: 'Alain', appellation: 'Alain', categorie: 'titulaire', foyer: 'A' },
  { id: 'M2', nom: 'Béa', appellation: 'Béatrice', categorie: 'titulaire', foyer: 'B' },
  { id: 'E1', nom: 'Chloé', appellation: 'Chloé', categorie: 'enfant', foyer: 'A' },
];
const mv = [
  { id: 1, date: '2026-01-10', reunionId: 'R1', membreId: 'M1', caisse: 'epargne', montant: 5000, sens: 'entree', nature: 'cotisation' },
  { id: 2, date: '2026-02-10', reunionId: 'R2', membreId: 'M2', caisse: 'secours', montant: 2000, sens: 'entree', nature: 'cotisation', mode: 'mtn_momo' },
  { id: 3, date: '2026-02-10', reunionId: 'R2', membreId: 'M2', caisse: 'secours', montant: 10000, sens: 'sortie', nature: 'aide', motif: 'Aide décès' },
  { id: 4, date: '2026-03-01', reunionId: 'R3', membreId: 'E1', caisse: 'epargne', montant: 1000, sens: 'entree', nature: 'cotisation' },
];

test('recherche multicritère et agrégats', () => {
  assert.equal(f(mv, membres, V).length, 4);
  assert.deepEqual(f(mv, membres, { ...V, du: '2026-02-01', au: '2026-02-28' }).map(x => x.id), [2, 3]);
  assert.deepEqual(f(mv, membres, { ...V, foyer: 'A' }).map(x => x.id), [1, 4]);
  assert.deepEqual(f(mv, membres, { ...V, categorie: 'enfant' }).map(x => x.id), [4]);
  assert.deepEqual(f(mv, membres, { ...V, texte: 'deces' }).map(x => x.id), [3]);
  assert.deepEqual(f(mv, membres, { ...V, membres: ['M1', 'E1'], min: '2000' }).map(x => x.id), [1]);
  assert.deepEqual(f(mv, membres, { ...V, mode: 'especes', caisse: 'secours' }).map(x => x.id), [3]);
  const a = agreger(mv);
  assert.equal(a.entrees, 8000); assert.equal(a.sorties, 10000); assert.equal(a.solde, -2000); assert.equal(a.nbMembres, 3);
  assert.equal(a.parCaisse.secours.sorties, 10000); assert.equal(a.parMois['2026-02'].nb, 2);
  const p = assiduite([{ id: 'R1', date: '2026-01-10', presences: { M1: 'present', M2: 'absent' } }, { id: 'R2', date: '2026-02-10', presences: { M1: 'retard', M2: 'excuse' } }], membres, V);
  assert.equal(p.nbReunions, 2); assert.equal(p.lignes[0].membre.id, 'M1'); assert.equal(p.lignes[0].taux, 1); assert.equal(p.lignes[1].taux, 0);
});
