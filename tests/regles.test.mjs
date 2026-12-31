/* Tests des règles Firestore contre l'émulateur : npm run test:regles */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collection, getDocs } from 'firebase/firestore';

let env;
const A = 'asso1';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-dbmeet',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    await setDoc(doc(db, 'associations', A), { nom: 'Test', statut: 'active', creePar: 'pres' });
    for (const [uid, role, membreId] of [['pres', 'president', 'm1'], ['sec', 'secretaire', 'm2'], ['tres', 'tresorier', 'm3'], ['mem', 'membre', 'm4'], ['com', 'commissaire', 'm5']])
      await setDoc(doc(db, 'associations', A, 'roles', uid), { role, membreId });
    await setDoc(doc(db, 'associations', A, 'reunions', 'r1'), { date: '2026-01-01', presences: {}, pv: '' });
    await setDoc(doc(db, 'associations', A, 'invitations', 'secret1'), { role: 'membre', membreId: 'm9', utilisePar: null });
    await setDoc(doc(db, 'plateforme', 'admins', 'liste', 'admin'), { ok: true });
  });
});

const db = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const mvt = { montant: 1000, sens: 'entree', caisse: 'epargne', nature: 'cotisation', membreId: 'm4', reunionId: 'r1' };

test('un inconnu ne voit rien', async () => {
  await assertFails(getDoc(doc(db(null), 'associations', A)));
  await assertFails(getDoc(doc(db('autre'), 'associations', A)));
  await assertFails(getDocs(collection(db('autre'), 'associations', A, 'mouvements')));
});

test('un membre lit mais n’écrit pas les finances', async () => {
  await assertSucceeds(getDoc(doc(db('mem'), 'associations', A)));
  await assertSucceeds(getDocs(collection(db('mem'), 'associations', A, 'mouvements')));
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'mouvements', 'x'), mvt));
  await assertFails(setDoc(doc(db('com'), 'associations', A, 'mouvements', 'x'), mvt));
});

test('le trésorier saisit les cotisations, pas le secrétaire', async () => {
  await assertSucceeds(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'x'), mvt));
  await assertFails(setDoc(doc(db('sec'), 'associations', A, 'mouvements', 'y'), mvt));
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'z'), { ...mvt, sens: 'vol' }));
});

test('le trésorier ne modifie que les présences d’une réunion', async () => {
  await assertSucceeds(updateDoc(doc(db('tres'), 'associations', A, 'reunions', 'r1'), { presences: { m1: 'present' } }));
  await assertFails(updateDoc(doc(db('tres'), 'associations', A, 'reunions', 'r1'), { pv: 'modifié' }));
  await assertSucceeds(updateDoc(doc(db('sec'), 'associations', A, 'reunions', 'r1'), { pv: 'modifié' }));
});

test('un membre déclare seulement ses propres paiements', async () => {
  const p = { membreId: 'm4', montant: 5000, statut: 'declare', declarePar: 'mem', caisse: 'secours' };
  await assertSucceeds(setDoc(doc(db('mem'), 'associations', A, 'paiements', 'p1'), p));
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'paiements', 'p2'), { ...p, membreId: 'm1' }));
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'paiements', 'p3'), { ...p, statut: 'valide' }));
  await assertFails(updateDoc(doc(db('mem'), 'associations', A, 'paiements', 'p1'), { statut: 'valide' }));
  await assertSucceeds(updateDoc(doc(db('tres'), 'associations', A, 'paiements', 'p1'), { statut: 'valide' }));
});

test('seul le président gère les accès et les paramètres', async () => {
  await assertFails(updateDoc(doc(db('sec'), 'associations', A, 'roles', 'mem'), { role: 'tresorier' }));
  await assertFails(updateDoc(doc(db('mem'), 'associations', A, 'roles', 'mem'), { role: 'president' }));
  await assertSucceeds(updateDoc(doc(db('pres'), 'associations', A, 'roles', 'mem'), { role: 'tresorier' }));
  await assertFails(updateDoc(doc(db('pres'), 'associations', A, 'roles', 'pres'), { role: 'membre' }));
  await assertFails(updateDoc(doc(db('tres'), 'associations', A), { nom: 'Piraté' }));
  await assertSucceeds(updateDoc(doc(db('pres'), 'associations', A), { nom: 'Nouveau nom' }));
  await assertFails(updateDoc(doc(db('pres'), 'associations', A), { statut: 'suspendue' }));
});

test('rejoindre avec une invitation valide, une seule fois', async () => {
  const rejoindre = (uid, extra = {}) => {
    const d = db(uid);
    const b = writeBatch(d);
    b.update(doc(d, 'associations', A, 'invitations', 'secret1'), { utilisePar: uid });
    b.set(doc(d, 'associations', A, 'roles', uid), { role: 'membre', membreId: 'm9', code: 'secret1', ...extra });
    return b.commit();
  };
  await assertFails(rejoindre('nouveau', { role: 'president' }));
  await assertSucceeds(rejoindre('nouveau'));
  await assertFails(rejoindre('second'));
  await assertSucceeds(getDoc(doc(db('nouveau'), 'associations', A)));
});

test('on ne peut pas s’attribuer un rôle sans invitation', async () => {
  await assertFails(setDoc(doc(db('pirate'), 'associations', A, 'roles', 'pirate'), { role: 'president' }));
});

test('créer une association fait de soi le président', async () => {
  const d = db('fondateur');
  const b = writeBatch(d);
  b.set(doc(d, 'associations', 'neuve'), { nom: 'Neuve', statut: 'active', creePar: 'fondateur' });
  b.set(doc(d, 'associations', 'neuve', 'roles', 'fondateur'), { role: 'president' });
  b.set(doc(d, 'utilisateurs', 'fondateur'), { associations: { neuve: { nom: 'Neuve' } } }, { merge: true });
  await assertSucceeds(b.commit());
  // impossible de s'ajouter président d'une association existante
  const d2 = db('intrus');
  await assertFails(setDoc(doc(d2, 'associations', A, 'roles', 'intrus'), { role: 'president' }));
});

test('association suspendue : lecture seule ; seul l’admin change le statut', async () => {
  await assertSucceeds(updateDoc(doc(db('admin'), 'associations', A), { statut: 'suspendue' }));
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'x'), mvt));
  await assertSucceeds(getDoc(doc(db('mem'), 'associations', A)));
  await assertSucceeds(getDoc(doc(db('admin'), 'associations', A)));
});

test('personne ne supprime une association', async () => {
  await assertFails(deleteDoc(doc(db('pres'), 'associations', A)));
});

test('chacun modifie son nom et son téléphone, pas son rôle ni sa fiche', async () => {
  const r = uid => doc(db(uid), 'associations', A, 'roles', uid);
  await assertSucceeds(updateDoc(r('mem'), { nom: 'Moi', telephone: '690000000' }));
  await assertFails(updateDoc(r('mem'), { role: 'president' }));
  await assertFails(updateDoc(r('mem'), { membreId: 'm1' }));
  await assertSucceeds(updateDoc(r('pres'), { membreId: 'm7', nom: 'Président' }));
  await assertFails(updateDoc(r('pres'), { role: 'membre' }));
  await assertSucceeds(updateDoc(doc(db('pres'), 'associations', A, 'roles', 'sec'), { role: 'tresorier' }));
});

test('seul le président modifie la charte graphique', async () => {
  const charte = { sigle: 'T', couleur: '#112233', logo: 'data:image/png;base64,AAAA' };
  await assertSucceeds(updateDoc(doc(db('pres'), 'associations', A), { charte }));
  await assertFails(updateDoc(doc(db('sec'), 'associations', A), { charte }));
  await assertFails(updateDoc(doc(db('pres'), 'associations', A), { charte: { logo: 'x'.repeat(300001) } }));
});

test('photo de membre : taille limitée', async () => {
  const m = doc(db('sec'), 'associations', A, 'membres', 'm9');
  await assertSucceeds(setDoc(m, { nom: 'X', photo: 'data:image/jpeg;base64,AAAA', profession: 'Enseignant' }));
  await assertFails(setDoc(m, { nom: 'X', photo: 'x'.repeat(250001) }));
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'membres', 'm9'), { nom: 'Y' }));
});

test('discussion : chacun écrit en son nom, le bureau traite les remarques', async () => {
  const msg = id => doc(db('mem'), 'associations', A, 'messages', id);
  await assertSucceeds(setDoc(msg('x1'), { type: 'message', texte: 'Bonjour', auteur: 'mem' }));
  await assertSucceeds(setDoc(msg('x2'), { type: 'remarque', statut: 'ouverte', texte: 'Solde faux', auteur: 'mem', cible: { lien: '#/membre/m4', libelle: 'Fiche' } }));
  await assertFails(setDoc(msg('x3'), { type: 'message', texte: 'Usurpation', auteur: 'pres' }));
  await assertFails(setDoc(msg('x4'), { type: 'remarque', statut: 'corrigee', texte: 'Déjà traitée', auteur: 'mem' }));
  await assertFails(setDoc(doc(db('autre'), 'associations', A, 'messages', 'x5'), { type: 'message', texte: 'Intrus', auteur: 'autre' }));
  await assertSucceeds(getDoc(doc(db('com'), 'associations', A, 'messages', 'x1')));
  // le membre ne peut pas clore sa propre remarque, le trésorier si
  await assertFails(updateDoc(msg('x2'), { statut: 'corrigee' }));
  await assertFails(updateDoc(doc(db('tres'), 'associations', A, 'messages', 'x2'), { texte: 'modifié' }));
  await assertSucceeds(updateDoc(doc(db('tres'), 'associations', A, 'messages', 'x2'), { statut: 'corrigee', reponse: 'Corrigé', traitePar: 'tres' }));
  await assertFails(updateDoc(doc(db('com'), 'associations', A, 'messages', 'x1'), { statut: 'corrigee' }));
  // suppression : l'auteur ou le président, pas un autre membre
  await assertFails(deleteDoc(doc(db('sec'), 'associations', A, 'messages', 'x1')));
  await assertSucceeds(deleteDoc(msg('x1')));
  await assertSucceeds(deleteDoc(doc(db('pres'), 'associations', A, 'messages', 'x2')));
});

test('sécurité : pas d’usurpation de signature, liens de remarque internes, montants bornés', async () => {
  const m = uid => doc(db(uid), 'associations', A, 'messages', 'z' + uid);
  await assertFails(setDoc(m('mem'), { type: 'message', texte: 'x', auteur: 'mem', majPar: 'pres' }));
  await assertSucceeds(setDoc(m('mem'), { type: 'message', texte: 'x', auteur: 'mem', majPar: 'mem' }));
  const rq = lien => ({ type: 'remarque', statut: 'ouverte', texte: 'x', auteur: 'sec', cible: { lien, libelle: 'Page' } });
  await assertFails(setDoc(doc(db('sec'), 'associations', A, 'messages', 'l1'), rq('javascript:alert(1)')));
  await assertFails(setDoc(doc(db('sec'), 'associations', A, 'messages', 'l2'), rq('https://exemple.com')));
  await assertSucceeds(setDoc(doc(db('sec'), 'associations', A, 'messages', 'l3'), rq('#/membre/m4')));
  // le bureau ne peut pas faire croire qu'un autre a traité la remarque
  await assertFails(updateDoc(doc(db('tres'), 'associations', A, 'messages', 'l3'), { statut: 'corrigee', traitePar: 'pres' }));
  await assertSucceeds(updateDoc(doc(db('tres'), 'associations', A, 'messages', 'l3'), { statut: 'corrigee', traitePar: 'tres' }));
  // montants absurdes refusés, signature imposée sur les finances
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'g1'), { ...mvt, montant: 5e9 }));
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'g2'), { ...mvt, majPar: 'pres' }));
  await assertSucceeds(setDoc(doc(db('tres'), 'associations', A, 'mouvements', 'g3'), { ...mvt, majPar: 'tres' }));
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'paiements', 'y9'), { statut: 'declare', declarePar: 'mem', membreId: 'm4', montant: 5e9 }));
});

test('console d’administration : réservée aux administrateurs, journal inaltérable', async () => {
  const adm = db('admin'), mem = db('mem');
  // statut et abonnement : l'administrateur seulement, et rien d'autre
  await assertSucceeds(updateDoc(doc(adm, 'associations', A), { offre: { plan: 'pro', fin: '2027-12-31' }, noteAdmin: 'ok' }));
  await assertFails(updateDoc(doc(adm, 'associations', A), { nom: 'Piraté' }));
  await assertFails(updateDoc(doc(db('pres'), 'associations', A), { offre: { plan: 'pro' } }));
  // annonces
  await assertSucceeds(setDoc(doc(adm, 'annonces', 'n1'), { titre: 'Info', texte: 'Maintenance', niveau: 'info', par: 'admin' }));
  await assertFails(setDoc(doc(mem, 'annonces', 'n2'), { titre: 'Faux', texte: 'x', niveau: 'info', par: 'mem' }));
  await assertSucceeds(getDoc(doc(mem, 'annonces', 'n1')));
  // configuration des offres
  await assertSucceeds(setDoc(doc(adm, 'plateforme', 'config'), { offres: [], majPar: 'admin' }));
  await assertFails(setDoc(doc(mem, 'plateforme', 'config'), { offres: [] }));
  // administrateurs : ajout par un admin, pas d'auto-retrait, pas d'auto-promotion
  await assertFails(setDoc(doc(mem, 'plateforme', 'admins', 'liste', 'mem'), { nom: 'Moi', par: 'mem' }));
  await assertSucceeds(setDoc(doc(adm, 'plateforme', 'admins', 'liste', 'sec'), { nom: 'Secrétaire', par: 'admin' }));
  await assertFails(deleteDoc(doc(adm, 'plateforme', 'admins', 'liste', 'admin')));
  await assertSucceeds(deleteDoc(doc(adm, 'plateforme', 'admins', 'liste', 'sec')));
  // journal : ajout seulement
  await assertSucceeds(setDoc(doc(adm, 'journalAdmin', 'j1'), { action: 'Test', par: 'admin', le: 'x' }));
  await assertFails(updateDoc(doc(adm, 'journalAdmin', 'j1'), { action: 'Modifié' }));
  await assertFails(deleteDoc(doc(adm, 'journalAdmin', 'j1')));
  await assertFails(getDocs(collection(mem, 'journalAdmin')));
});

test('paiement en ligne : clés illisibles, paiements confirmés par le serveur seulement', async () => {
  const cle = { clePublique: 'pk_test.abc123', secretWebhook: 'chut', mode: 'test' };
  // clés Notch Pay : écrites par le président, lues par personne côté application
  await assertSucceeds(setDoc(doc(db('pres'), 'associations', A, 'prive', 'paiement'), cle));
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'prive', 'paiement'), cle));
  await assertFails(getDoc(doc(db('pres'), 'associations', A, 'prive', 'paiement')));
  await assertFails(getDoc(doc(db('admin'), 'associations', A, 'prive', 'paiement')));
  await assertFails(setDoc(doc(db('pres'), 'associations', A, 'prive', 'autre'), cle));
  await assertFails(setDoc(doc(db('pres'), 'associations', A, 'prive', 'paiement'), { ...cle, clePublique: 'sk_secret' }));
  // personne ne fabrique un paiement en ligne depuis l'application
  const enLigne = { membreId: 'm4', montant: 5000, statut: 'en_attente', declarePar: 'mem', caisse: 'secours', fournisseur: 'notchpay' };
  await assertFails(setDoc(doc(db('mem'), 'associations', A, 'paiements', 'e1'), enLigne));
  await assertFails(setDoc(doc(db('tres'), 'associations', A, 'paiements', 'e1'), { ...enLigne, statut: 'valide' }));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'associations', A, 'paiements', 'e2'), enLigne));
  // le trésorier peut trancher un paiement resté en attente, mais pas réécrire le montant ni le supprimer
  await assertFails(updateDoc(doc(db('tres'), 'associations', A, 'paiements', 'e2'), { statut: 'valide', montant: 1 }));
  await assertFails(deleteDoc(doc(db('tres'), 'associations', A, 'paiements', 'e2')));
  await assertSucceeds(updateDoc(doc(db('tres'), 'associations', A, 'paiements', 'e2'), { statut: 'rejete', validePar: 'tres' }));
});

test('console → Comptes : l’administrateur lit les accès d’une association, pas un inconnu', async () => {
  await assertSucceeds(getDocs(collection(db('admin'), 'associations', A, 'roles')));
  await assertFails(getDocs(collection(db('autre'), 'associations', A, 'roles')));
  await assertFails(updateDoc(doc(db('admin'), 'associations', A, 'roles', 'mem'), { role: 'president' }));
});
