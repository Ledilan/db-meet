/* db_meet — accès aux données.
   Deux moteurs offrant la même interface :
     • MoteurFirebase : comptes Firebase Authentication + base Cloud Firestore (production) ;
     • MoteurDemo     : tout reste dans le navigateur (localStorage), avec des données fictives,
                        pour essayer l'application sans compte ni réseau.

   Organisation de Firestore (voir aussi firestore.rules) :
     associations/{aid}                    nom, parametres, caisses, statut, creePar
       roles/{uid}                         role, membreId, nom, email
       membres|reunions|mouvements|emprunts|resolutions|paiements/{id}
       messages/{id}                       discussion et remarques sur les informations
       invitations/{secret}                nomAsso, role, membreId, utilisePar (code partagé : « aid.secret »)
     utilisateurs/{uid}                    associations: { aid: { nom } } (index personnel)
     plateforme/admins/liste/{uid}         administrateurs de la plateforme
*/

import { CAISSES_PAR_DEFAUT, PARAMETRES_PAR_DEFAUT } from './calculs.js';
import { donneesDemo } from './demo.js';

export const COLLECTIONS = ['membres', 'reunions', 'mouvements', 'emprunts', 'resolutions', 'paiements', 'roles', 'messages'];

export function nouvelId(prefixe = '') {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  return prefixe + Array.from(a, b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
}

/* Enlève les champs undefined (Firestore les refuse). */
function propre(o) {
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) r[k] = v;
  return r;
}

/* ─────────────────────────── Moteur de démonstration ─────────────────────────── */

const CLE_DEMO = 'dbmeet-demo-v1';

export class MoteurDemo {
  constructor() {
    this.mode = 'demo';
    this.ecouteurs = new Set();
    this.utilisateur = null;
    this.etat = null;
  }
  charger() {
    try { this.etat = JSON.parse(localStorage.getItem(CLE_DEMO)); } catch { this.etat = null; }
    if (!this.etat) this.reinitialiserDemo();
  }
  sauver() { localStorage.setItem(CLE_DEMO, JSON.stringify(this.etat)); this.notifier(); }
  reinitialiserDemo() { this.etat = donneesDemo(); localStorage.setItem(CLE_DEMO, JSON.stringify(this.etat)); }
  notifier() { for (const f of this.ecouteurs) f(this.instantane()); }
  instantane() {
    const e = this.etat;
    return { asso: e.asso, ...Object.fromEntries(COLLECTIONS.map(c => [c, Object.values(e[c] || {})])), invitations: Object.values(e.invitations || {}) };
  }

  async demarrer(surUtilisateur) {
    this.charger();
    this.utilisateur = { uid: 'demo-' + (this.etat.profil || 'president'), email: 'demo@exemple.cm', nom: 'Démonstration' };
    surUtilisateur(this.utilisateur);
  }
  async changerProfilDemo(role) {
    this.etat.profil = role;
    const uid = 'demo-' + role;
    this.etat.roles[uid] = this.etat.roles[uid] || { id: uid, role, nom: 'Profil ' + role, membreId: this.etat.profilsMembres?.[role] || null };
    this.utilisateur = { ...this.utilisateur, uid };
    this.sauver();
    return this.utilisateur;
  }
  async deconnecter() { location.hash = ''; location.reload(); }
  async mesAssociations() { return [{ id: this.etat.asso.id, nom: this.etat.asso.nom }]; }
  /* Console d'administration : en démonstration, on simule une petite plateforme. */
  async estAdminPlateforme() { return true; }
  plateforme() {
    const e = this.etat;
    if (!e.plateforme) {
      const j = n => new Date(Date.now() - n * 864e5).toISOString();
      e.plateforme = {
        assos: {
          demo: { id: 'demo', nom: e.asso.nom, statut: 'active', creeLe: j(120), offre: { plan: 'essai', fin: j(-20).slice(0, 10) } },
          a2: { id: 'a2', nom: 'Tontine des Bamiléké de Bonamoussadi', statut: 'active', creeLe: j(60), offre: { plan: 'pro', fin: j(-200).slice(0, 10) } },
          a3: { id: 'a3', nom: 'Association des anciens du lycée Joss', statut: 'suspendue', creeLe: j(30), offre: { plan: 'gratuit' }, noteAdmin: 'Impayé' },
          a4: { id: 'a4', nom: 'Njangi des femmes de Bépanda', statut: 'active', creeLe: j(4), offre: { plan: 'essai', fin: j(-26).slice(0, 10) } },
        },
        stats: { demo: null, a2: { membres: 42, comptes: 18, reunions: 11, presidents: [{ nom: 'Mme Ngo', email: 'ngo@exemple.cm' }] },
          a3: { membres: 15, comptes: 3, reunions: 2, presidents: [{ nom: 'M. Tchinda', email: 'tchinda@exemple.cm' }] },
          a4: { membres: 9, comptes: 2, reunions: 0, presidents: [{ nom: 'Mme Ebodé', email: 'ebode@exemple.cm' }] } },
        config: null, annonces: {}, admins: { [this.utilisateur.uid]: { id: this.utilisateur.uid, nom: 'Vous (démonstration)', ajouteLe: j(200) } }, journal: [],
      };
    }
    return e.plateforme;
  }
  async toutesAssociations() { const p = this.plateforme(); p.assos.demo = { ...p.assos.demo, nom: this.etat.asso.nom, statut: this.etat.asso.statut || 'active' }; return Object.values(p.assos); }
  async statsAssociation(aid) {
    const p = this.plateforme();
    if (aid === 'demo') {
      const e = this.etat;
      return { membres: Object.keys(e.membres || {}).length, comptes: Object.keys(e.roles || {}).length, reunions: Object.keys(e.reunions || {}).length,
        presidents: Object.values(e.roles || {}).filter(r => r.role === 'president').map(r => ({ nom: r.nom, email: 'demo@exemple.cm' })) };
    }
    return p.stats[aid] || { membres: 0, comptes: 0, reunions: 0, presidents: [] };
  }
  async motDePasseOublie() {}
  async comptesAssociation(aid) {
    if (aid === 'demo') return Object.values(this.etat.roles || {}).map(r => ({ uid: r.id, nom: r.nom || '', email: r.id + '@exemple.cm', role: r.role }));
    return (this.plateforme().stats[aid]?.presidents || []).map((p, i) => ({ uid: aid + '-' + i, ...p, role: 'president' }));
  }
  async majAssociationAdmin(aid, champs) {
    const p = this.plateforme();
    p.assos[aid] = { ...p.assos[aid], ...champs };
    if (aid === 'demo' && champs.statut) this.etat.asso.statut = champs.statut;
    this.sauver();
  }
  async lireConfig() { return this.plateforme().config; }
  async ecrireConfig(cfg) { this.plateforme().config = cfg; this.sauver(); }
  async annonces() { return Object.values(this.etat.plateforme?.annonces || {}).sort((a, b) => String(b.creeLe).localeCompare(String(a.creeLe))); }
  async creerAnnonce(a) { const id = nouvelId('n'); this.plateforme().annonces[id] = { ...a, id, creeLe: new Date().toISOString(), par: this.utilisateur.uid }; this.sauver(); return id; }
  async supprimerAnnonce(id) { delete this.plateforme().annonces[id]; this.sauver(); }
  async admins() { return Object.values(this.plateforme().admins); }
  async ajouterAdmin(uid, nom) { this.plateforme().admins[uid] = { id: uid, nom, ajouteLe: new Date().toISOString(), par: this.utilisateur.uid }; this.sauver(); }
  async retirerAdmin(uid) { delete this.plateforme().admins[uid]; this.sauver(); }
  async journal() { return this.plateforme().journal.slice(-100).reverse(); }
  async noterJournal(action, cible, detail) { this.plateforme().journal.push({ id: nouvelId('j'), action, cible, detail: detail || '', par: this.utilisateur.uid, parNom: 'Vous', le: new Date().toISOString() }); this.sauver(); }

  ouvrir(aid, cb) {
    this.ecouteurs.add(cb);
    cb(this.instantane());
    return () => this.ecouteurs.delete(cb);
  }
  async ecrire(aid, col, doc) {
    const id = doc.id || nouvelId();
    this.etat[col] = this.etat[col] || {};
    this.etat[col][id] = propre({ ...this.etat[col][id], ...doc, id, majPar: this.utilisateur.uid, majLe: new Date().toISOString() });
    this.sauver();
    return id;
  }
  async supprimer(aid, col, id) { delete this.etat[col][id]; this.sauver(); }
  async lot(aid, ops) {
    for (const o of ops) {
      if (o.supprimer) delete this.etat[o.col][o.id];
      else {
        const id = o.doc.id || nouvelId();
        this.etat[o.col] = this.etat[o.col] || {};
        this.etat[o.col][id] = propre({ ...o.doc, id, majPar: this.utilisateur.uid, majLe: new Date().toISOString() });
      }
    }
    this.sauver();
  }
  async majAssociation(aid, champs) { this.etat.asso = { ...this.etat.asso, ...champs }; this.sauver(); }
  async creerInvitation(aid, nomAsso, role, membreId) {
    const code = aid + '.' + nouvelId();
    this.etat.invitations = this.etat.invitations || {};
    this.etat.invitations[code] = { id: code, aid, nomAsso, role, membreId: membreId || null, utilisePar: null, creeLe: new Date().toISOString() };
    this.sauver();
    return code;
  }
  async annulerInvitation(aid, code) { delete this.etat.invitations[code]; this.sauver(); }

  /* Paiement en ligne simulé : pas d'argent réel, le paiement est confirmé au bout de quelques secondes. */
  async enregistrerClesPaiement(aid, cles) { this.etat.prive = { paiement: { ...cles, majLe: new Date().toISOString() } }; this.sauver(); }
  async effacerClesPaiement() { delete this.etat.prive; this.sauver(); }
  async appelServeur(nom, data) {
    if (nom === 'initierPaiement') {
      const id = nouvelId('y');
      const moi = this.etat.roles?.[this.utilisateur.uid];
      await this.ecrire(aid0(this), 'paiements', { id, membreId: data.membreId || moi?.membreId || null, montant: Math.round(data.montant), caisse: data.caisse,
        operateur: 'en_ligne', fournisseur: 'notchpay', telephone: data.telephone || '', reference: 'dbm-demo-' + id, statut: 'en_attente',
        creeLe: new Date().toISOString(), declarePar: this.utilisateur.uid });
      setTimeout(() => this.confirmerDemo(id), 4000);
      return { id, demo: true };
    }
    if (nom === 'verifierPaiement') { this.confirmerDemo(data.id); return { statut: this.etat.paiements?.[data.id]?.statut }; }
    if (nom === 'gererComptes') {
      const p = this.plateforme(), bloques = (p.bloques = p.bloques || {});
      if (data.action === 'lister') {
        const l = (await Promise.all(Object.keys(p.assos).map(a => this.comptesAssociation(a)))).flat();
        l.push({ uid: 'sans-asso', nom: 'Compte sans association', email: 'nouveau@exemple.cm' });
        return { comptes: l.map(c => ({ uid: c.uid, nom: c.nom, email: c.email, bloque: !!bloques[c.uid], derniereConnexion: new Date().toISOString() })) };
      }
      if (data.action === 'lien') return { lien: 'https://exemple.cm/lien-de-demonstration' };
      bloques[data.uid] = data.action === 'bloquer'; this.sauver();
      return { bloque: bloques[data.uid] };
    }
    throw new Error('Fonction inconnue');
  }
  confirmerDemo(id) {
    const p = this.etat.paiements?.[id];
    if (!p || p.statut !== 'en_attente') return;
    p.statut = 'valide'; p.mouvementId = 'mp_' + id;
    const r = Object.values(this.etat.reunions || {}).find(x => x.statut === 'en_cours');
    this.etat.mouvements['mp_' + id] = { id: 'mp_' + id, reunionId: r?.id || null, date: r ? r.date : new Date().toISOString().slice(0, 10), membreId: p.membreId,
      caisse: p.caisse, montant: p.montant, sens: 'entree', nature: 'cotisation', mode: 'en_ligne', motif: 'Paiement en ligne (démonstration) réf. ' + p.reference };
    this.sauver();
  }
}
const aid0 = m => m.etat.asso?.id || 'demo';

/* ─────────────────────────── Moteur Firebase ─────────────────────────── */

/* SDK Firebase 10.14.1 livré avec l'application (js/vendor/firebase, licence Apache 2.0) : plus de
   téléchargement depuis www.gstatic.com au démarrage. Dans l'APK, on prend toujours la copie embarquée
   (https://localhost), même quand le reste de l'application vient de la version en ligne. */
/* Adresse des fonctions serveur (functions/index.js, région europe-west1). */
export const FONCTIONS = 'https://europe-west1-db-meet-2fdd1.cloudfunctions.net';

const SDK = (window.Capacitor?.isNativePlatform?.() ? 'https://localhost/js/' : new URL('./', import.meta.url).href) + 'vendor/firebase/';

export class MoteurFirebase {
  constructor(config) {
    this.mode = 'firebase';
    this.config = config;
  }

  async demarrer(surUtilisateur) {
    const delai = new Promise((_, non) => setTimeout(() => non(new Error('Le service Firebase ne répond pas.')), 20000));
    const [appM, authM, fsM] = await Promise.race([delai, Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')])]);
    this.A = authM; this.F = fsM;
    const app = appM.initializeApp(this.config);
    this.auth = authM.getAuth(app);
    this.auth.languageCode = 'fr'; // e-mails (réinitialisation, vérification) en français
    authM.setPersistence(this.auth, authM.browserLocalPersistence).catch(() => {});
    try {
      this.db = fsM.initializeFirestore(app, {
        localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }),
      });
    } catch {
      this.db = fsM.getFirestore(app);
    }
    authM.onAuthStateChanged(this.auth, u => {
      this.utilisateur = u ? { uid: u.uid, email: u.email, nom: u.displayName || u.email, verifie: u.emailVerified } : null;
      surUtilisateur(this.utilisateur);
    });
  }

  /* — comptes — */
  async inscrire(email, motDePasse, nom) {
    const { user } = await this.A.createUserWithEmailAndPassword(this.auth, email, motDePasse);
    if (nom) await this.A.updateProfile(user, { displayName: nom });
    await this.F.setDoc(this.F.doc(this.db, 'utilisateurs', user.uid), { nom: nom || '', email, associations: {} }, { merge: true });
    this.A.sendEmailVerification(user).catch(() => {});
  }
  connecter(email, motDePasse) { return this.A.signInWithEmailAndPassword(this.auth, email, motDePasse); }
  motDePasseOublie(email) { return this.A.sendPasswordResetEmail(this.auth, email); }
  deconnecter() { return this.A.signOut(this.auth); }

  async mesAssociations() {
    const s = await this.F.getDoc(this.F.doc(this.db, 'utilisateurs', this.utilisateur.uid));
    const a = s.exists() ? s.data().associations || {} : {};
    return Object.entries(a).map(([id, v]) => ({ id, nom: v.nom }));
  }
  async estAdminPlateforme() {
    try {
      const s = await this.F.getDoc(this.F.doc(this.db, 'plateforme', 'admins', 'liste', this.utilisateur.uid));
      return s.exists();
    } catch { return false; }
  }
  async toutesAssociations() {
    const s = await this.F.getDocs(this.F.collection(this.db, 'associations'));
    return s.docs.map(d => { const v = d.data(); return { id: d.id, nom: v.nom, statut: v.statut, creeLe: v.creeLe?.toDate?.().toISOString() || null, offre: v.offre || null, noteAdmin: v.noteAdmin || '' }; });
  }

  /* ── Console d'administration (réservée aux administrateurs de la plateforme, voir firestore.rules) ──
     On compte sans télécharger les données des associations (requêtes d'agrégation). */
  async statsAssociation(aid) {
    const F = this.F, col = c => F.collection(this.db, 'associations', aid, c);
    const compte = async c => { try { return (await F.getCountFromServer(col(c))).data().count; } catch { return null; } };
    const [membres, comptes, reunions, pres] = await Promise.all([compte('membres'), compte('roles'), compte('reunions'),
      F.getDocs(F.query(col('roles'), F.where('role', '==', 'president'))).catch(() => null)]);
    return { membres, comptes, reunions, presidents: pres ? pres.docs.map(d => ({ nom: d.data().nom || '', email: d.data().email || '' })) : [] };
  }
  /* Comptes ayant accès à une association (nom, e-mail, profil). */
  async comptesAssociation(aid) {
    const s = await this.F.getDocs(this.F.collection(this.db, 'associations', aid, 'roles'));
    return s.docs.map(d => { const v = d.data(); return { uid: d.id, nom: v.nom || '', email: v.email || '', role: v.role }; });
  }
  async majAssociationAdmin(aid, champs) { await this.F.updateDoc(this.F.doc(this.db, 'associations', aid), champs); }
  async lireConfig() { const s = await this.F.getDoc(this.F.doc(this.db, 'plateforme', 'config')); return s.exists() ? s.data() : null; }
  async ecrireConfig(cfg) { await this.F.setDoc(this.F.doc(this.db, 'plateforme', 'config'), { ...cfg, majPar: this.utilisateur.uid, majLe: this.F.serverTimestamp() }); }
  async annonces() {
    const F = this.F;
    const s = await F.getDocs(F.query(F.collection(this.db, 'annonces'), F.orderBy('creeLe', 'desc'), F.limit(20)));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async creerAnnonce(a) {
    const r = await this.F.addDoc(this.F.collection(this.db, 'annonces'), { ...a, creeLe: new Date().toISOString(), par: this.utilisateur.uid });
    return r.id;
  }
  async supprimerAnnonce(id) { await this.F.deleteDoc(this.F.doc(this.db, 'annonces', id)); }
  async admins() {
    const s = await this.F.getDocs(this.F.collection(this.db, 'plateforme', 'admins', 'liste'));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async ajouterAdmin(uid, nom) {
    await this.F.setDoc(this.F.doc(this.db, 'plateforme', 'admins', 'liste', uid), { nom, ajouteLe: new Date().toISOString(), par: this.utilisateur.uid });
  }
  async retirerAdmin(uid) { await this.F.deleteDoc(this.F.doc(this.db, 'plateforme', 'admins', 'liste', uid)); }
  async journal() {
    const F = this.F;
    const s = await F.getDocs(F.query(F.collection(this.db, 'journalAdmin'), F.orderBy('le', 'desc'), F.limit(100)));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async noterJournal(action, cible, detail) {
    await this.F.addDoc(this.F.collection(this.db, 'journalAdmin'), {
      action, cible, detail: String(detail || '').slice(0, 500), par: this.utilisateur.uid, parNom: this.utilisateur.nom || this.utilisateur.email || '', le: new Date().toISOString(),
    });
  }

  /* Crée une association : le créateur en devient président(e). */
  async creerAssociation(nom) {
    const F = this.F, uid = this.utilisateur.uid;
    const aid = nouvelId('a');
    const b = F.writeBatch(this.db);
    b.set(F.doc(this.db, 'associations', aid), {
      nom, statut: 'active', creePar: uid, creeLe: F.serverTimestamp(),
      parametres: PARAMETRES_PAR_DEFAUT, caisses: CAISSES_PAR_DEFAUT,
    });
    b.set(F.doc(this.db, 'associations', aid, 'roles', uid), {
      role: 'president', membreId: null, nom: this.utilisateur.nom || '', email: this.utilisateur.email || '', creation: true,
    });
    b.set(F.doc(this.db, 'utilisateurs', uid), { associations: { [aid]: { nom } } }, { merge: true });
    await b.commit();
    return aid;
  }

  /* Rejoint une association avec un code d'invitation « aid.secret » (usage unique). */
  async rejoindre(code) {
    const F = this.F, uid = this.utilisateur.uid;
    const [aid, secret] = String(code).trim().split('.');
    if (!aid || !secret) throw new Error('Code d’invitation invalide.');
    const ref = F.doc(this.db, 'associations', aid, 'invitations', secret);
    let s;
    try { s = await F.getDoc(ref); } catch { throw new Error('Code inconnu.'); }
    if (!s.exists()) throw new Error('Code inconnu.');
    const inv = s.data();
    if (inv.utilisePar) throw new Error('Ce code a déjà servi.');
    const b = F.writeBatch(this.db);
    b.update(ref, { utilisePar: uid, utiliseLe: F.serverTimestamp() });
    b.set(F.doc(this.db, 'associations', aid, 'roles', uid), {
      role: inv.role, membreId: inv.membreId || null, nom: this.utilisateur.nom || '', email: this.utilisateur.email || '', code: secret,
    });
    b.set(F.doc(this.db, 'utilisateurs', uid), { associations: { [aid]: { nom: inv.nomAsso || '' } } }, { merge: true });
    await b.commit();
    return aid;
  }

  async creerInvitation(aid, nomAsso, role, membreId) {
    const secret = nouvelId();
    await this.F.setDoc(this.F.doc(this.db, 'associations', aid, 'invitations', secret), {
      nomAsso, role, membreId: membreId || null, utilisePar: null,
      creePar: this.utilisateur.uid, creeLe: this.F.serverTimestamp(),
    });
    return aid + '.' + secret;
  }
  async annulerInvitation(aid, code) { await this.F.deleteDoc(this.F.doc(this.db, 'associations', aid, 'invitations', String(code).split('.').pop())); }

  /* Écoute en temps réel l'association et toutes ses collections. */
  ouvrir(aid, cb) {
    const F = this.F;
    const etat = { asso: null, invitations: [] };
    COLLECTIONS.forEach(c => (etat[c] = []));
    let pret = new Set();
    const attendu = 1 + COLLECTIONS.length;
    const emettre = () => { if (pret.size >= attendu) cb({ ...etat }); };
    const erreur = e => cb({ erreur: e.message || String(e) });
    const desab = [];
    desab.push(F.onSnapshot(F.doc(this.db, 'associations', aid), s => {
      etat.asso = s.exists() ? { id: aid, ...s.data() } : null; pret.add('asso'); emettre();
    }, erreur));
    for (const c of COLLECTIONS) {
      desab.push(F.onSnapshot(F.collection(this.db, 'associations', aid, c), s => {
        etat[c] = s.docs.map(d => ({ ...d.data(), id: d.id })); pret.add(c); emettre();
      }, e => { if (c === 'roles' || c === 'messages') { /* messages : règles peut-être pas encore publiées */ pret.add(c); emettre(); } else erreur(e); }));
    }
    /* Les invitations ne sont lisibles que par le bureau : une erreur ici est normale pour un membre. */
    desab.push(F.onSnapshot(F.collection(this.db, 'associations', aid, 'invitations'), s => {
      etat.invitations = s.docs.map(d => ({ ...d.data(), id: aid + '.' + d.id })); emettre();
    }, () => {}));
    return () => desab.forEach(f => f());
  }

  async ecrire(aid, col, doc) {
    const F = this.F;
    const id = doc.id || nouvelId();
    const { id: _, ...donnees } = doc;
    await F.setDoc(F.doc(this.db, 'associations', aid, col, id),
      propre({ ...donnees, majPar: this.utilisateur.uid, majLe: F.serverTimestamp() }), { merge: true });
    return id;
  }
  async supprimer(aid, col, id) { await this.F.deleteDoc(this.F.doc(this.db, 'associations', aid, col, id)); }

  /* Écritures groupées (tout ou rien), découpées par 400 pour rester sous la limite de Firestore. */
  async lot(aid, ops) {
    const F = this.F;
    for (let i = 0; i < ops.length; i += 400) {
      const b = F.writeBatch(this.db);
      for (const o of ops.slice(i, i + 400)) {
        if (o.supprimer) { b.delete(F.doc(this.db, 'associations', aid, o.col, o.id)); continue; }
        const id = o.doc.id || nouvelId();
        const { id: _, ...donnees } = o.doc;
        b.set(F.doc(this.db, 'associations', aid, o.col, id), propre({ ...donnees, majPar: this.utilisateur.uid, majLe: F.serverTimestamp() }));
      }
      await b.commit();
    }
  }
  async majAssociation(aid, champs) { await this.F.updateDoc(this.F.doc(this.db, 'associations', aid), champs); }

  /* — paiement en ligne — */
  /* Clés du compte marchand Notch Pay : écrites ici, jamais relues par l'application (voir firestore.rules). */
  async enregistrerClesPaiement(aid, cles) {
    await this.F.setDoc(this.F.doc(this.db, 'associations', aid, 'prive', 'paiement'), { ...cles, majPar: this.utilisateur.uid, majLe: this.F.serverTimestamp() });
  }
  async effacerClesPaiement(aid) { await this.F.deleteDoc(this.F.doc(this.db, 'associations', aid, 'prive', 'paiement')); }
  /* Appel d'une fonction serveur « callable » par HTTPS (protocole des Cloud Functions, jeton de connexion Firebase). */
  async appelServeur(nom, data) {
    const jeton = await this.auth.currentUser.getIdToken();
    let r;
    try {
      r = await fetch(`${FONCTIONS}/${nom}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify({ data }) });
    } catch { throw new Error('Le serveur est injoignable (fonctions serveur non déployées ou pas de réseau).'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error?.message || `Le serveur a répondu ${r.status}.`);
    return j.result;
  }
}
