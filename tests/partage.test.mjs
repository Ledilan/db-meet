import test from 'node:test';
import assert from 'node:assert/strict';
import { decouper, ecrirePDF, nomFichier } from '../js/partage.js';

test('découpe : aucune ligne coupée, tout le contenu présent, en-tête répété', () => {
  const lignes = Array.from({ length: 100 }, (_, i) => [i * 30, (i + 1) * 30]);
  const tete = { haut: 0, bas: 30, fin: 3000 };
  const pages = decouper(3000, 1000, lignes, [tete]);
  assert.equal(pages[0].de, 0);
  assert.equal(pages.at(-1).a, 3000);
  pages.forEach((p, i) => {
    if (i) { assert.equal(p.de, pages[i - 1].a); assert.equal(p.tete, tete); }
    assert.equal(p.a % 30, 0);
    assert.ok(p.a - p.de + (p.tete ? 30 : 0) <= 1000);
  });
});

test('découpe : un élément plus haut qu’une page ne bloque pas', () => {
  const pages = decouper(5000, 1000, [[100, 4900]], []);
  assert.equal(pages.length, 5);
});

test('PDF : la table des objets pointe sur les bons objets', async () => {
  const im = { octets: new Uint8Array([255, 216, 255, 217]), w: 10, h: 10 };
  const t = Buffer.from(await ecrirePDF([im, im], 595, 842, 20).arrayBuffer()).toString('latin1');
  assert.match(t, /\/Count 2/);
  const debut = +t.match(/startxref\n(\d+)/)[1];
  assert.ok(t.slice(debut).startsWith('xref'));
  [...t.slice(debut).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(t.slice(+m[1]).startsWith(`${i + 1} 0 obj`)));
});

test('nom de fichier sans accents ni espaces', () => assert.equal(nomFichier('Cassation de l’épargne 2026', 'pdf'), 'Cassation-de-l-epargne-2026.pdf'));
