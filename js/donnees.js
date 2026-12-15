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
  async estAdminPlateforme() { return false; }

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
}

/* ─────────────────────────── Moteur Firebase ─────────────────────────── */

/* SDK Firebase 10.14.1 livré avec l'application (js/vendor/firebase, licence Apache 2.0) : plus de
   téléchargement depuis www.gstatic.com au démarrage. Dans l'APK, on prend toujours la copie embarquée
   (https://localhost), même quand le reste de l'application vient de la version en ligne. */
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
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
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
}
