/* db_meet — fonctions serveur Firebase : comptes utilisateurs (gererComptes, voir comptes.js) et
   paiement en ligne Mobile Money / carte via Notch Pay.

   Modèle : chaque association a SON compte marchand Notch Pay ; l'argent lui est versé directement.
   Le bureau enregistre sa clé publique et son secret de webhook dans associations/{aid}/prive/paiement
   (document illisible depuis l'application, voir firestore.rules) ; seules ces fonctions le lisent.

   • initierPaiement (appel authentifié) : crée le paiement « en_attente » et renvoie la page de paiement Notch Pay.
   • verifierPaiement (appel authentifié) : redemande le statut à Notch Pay (si le webhook n'est pas arrivé).
   • webhookNotchpay (adresse publique, ?aid=…) : Notch Pay y signale la fin du paiement.
   Dans tous les cas, le statut est CONFIRMÉ auprès de l'API Notch Pay avant d'écrire quoi que ce soit en caisse.

   Déploiement (offre Firebase Blaze requise) : firebase deploy --only functions */
'use strict';
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions, logger } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const { signatureValide, verifierDemande, adresseRetour, creerPaiement, lirePaiement } = require('./notchpay');
const { gererComptes, Refus } = require('./comptes');

admin.initializeApp();
const db = admin.firestore();
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });

// Adresses de retour autorisées après le paiement (la première sert par défaut).
const RETOURS = ['https://ledilan.github.io/db-meet/', 'https://meet.dbinformatique.cm/', 'http://localhost:8081/', 'https://localhost/'];
const nouvelId = () => 'y' + require('crypto').randomBytes(9).toString('hex');

async function contexte(aid, uid) {
  if (typeof aid !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(aid)) throw new HttpsError('invalid-argument', 'Association invalide.');
  const [asso, role, prive] = await Promise.all([
    db.doc(`associations/${aid}`).get(), uid ? db.doc(`associations/${aid}/roles/${uid}`).get() : null, db.doc(`associations/${aid}/prive/paiement`).get()]);
  if (!asso.exists) throw new HttpsError('not-found', 'Association introuvable.');
  return { asso: asso.data(), role: role?.exists ? role.data() : null, cfg: prive.exists ? prive.data() : null };
}

/* Inscrit un paiement confirmé en caisse (une seule fois, même si le webhook arrive plusieurs fois). */
async function confirmer(aid, paiementId, infos) {
  const refP = db.doc(`associations/${aid}/paiements/${paiementId}`);
  await db.runTransaction(async tx => {
    const s = await tx.get(refP);
    if (!s.exists) return;
    const p = s.data();
    if (p.statut === 'valide' || p.statut === 'echoue') return; // déjà traité
    if (infos.statut === 'echoue') { tx.update(refP, { statut: 'echoue', majLe: admin.firestore.FieldValue.serverTimestamp() }); return; }
    if (infos.statut !== 'valide') return;
    if (infos.montant && Math.round(infos.montant) !== Math.round(p.montant)) {
      tx.update(refP, { statut: 'a_verifier', anomalie: `Montant reçu ${infos.montant} ≠ ${p.montant}` }); return;
    }
    const enCours = await tx.get(db.collection(`associations/${aid}/reunions`).where('statut', '==', 'en_cours').limit(1));
    const r = enCours.docs[0];
    const jour = new Date().toISOString().slice(0, 10);
    tx.update(refP, { statut: 'valide', mouvementId: 'mp_' + paiementId, canal: infos.canal || null, confirmeLe: admin.firestore.FieldValue.serverTimestamp() });
    tx.set(db.doc(`associations/${aid}/mouvements/mp_${paiementId}`), {
      reunionId: r ? r.id : null, date: r ? r.data().date : jour, membreId: p.membreId, caisse: p.caisse, montant: p.montant,
      sens: 'entree', nature: 'cotisation', mode: 'en_ligne', motif: `Paiement en ligne Notch Pay réf. ${p.reference}`,
      majPar: 'serveur', majLe: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

/* Console d'administration → Comptes. */
exports.gererComptes = onCall(async req => {
  const appelant = req.auth && { uid: req.auth.uid, nom: req.auth.token.name || req.auth.token.email || '' };
  try { return await gererComptes({ auth: admin.auth(), db }, appelant, req.data); } catch (e) {
    if (e instanceof Refus) throw new HttpsError(e.code, e.message);
    logger.error('gererComptes', e);
    throw new HttpsError('internal', 'La gestion des comptes a échoué : ' + (e.code || e.message));
  }
});

exports.initierPaiement = onCall(async req => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connectez-vous.');
  const d = req.data || {};
  const { asso, role, cfg } = await contexte(d.aid, uid);
  if (!role) throw new HttpsError('permission-denied', 'Vous n’êtes pas membre de cette association.');
  if (asso.statut === 'suspendue') throw new HttpsError('failed-precondition', 'Association suspendue.');
  if (!asso.parametres?.paiementEnLigne?.actif || !cfg?.clePublique) throw new HttpsError('failed-precondition', 'Le paiement en ligne n’est pas activé pour cette association.');
  const caisses = (asso.caisses?.length ? asso.caisses : [{ id: 'plat' }, { id: 'secours' }, { id: 'projet' }, { id: 'epargne' }]).map(c => c.id);
  const err = verifierDemande(d, caisses);
  if (err) throw new HttpsError('invalid-argument', err);
  // Un trésorier/président peut payer pour un autre membre ; sinon on paie pour sa propre fiche.
  const pourAutrui = ['president', 'tresorier'].includes(role.role) && d.membreId;
  const membreId = pourAutrui ? String(d.membreId) : role.membreId;
  if (!membreId) throw new HttpsError('failed-precondition', 'Votre compte n’est relié à aucune fiche de membre (demandez au président).');

  const id = nouvelId();
  const reference = `dbm-${d.aid}-${id}`.slice(0, 60);
  const montant = Math.round(Number(d.montant));
  const retour = adresseRetour(String(d.retour || ''), RETOURS).replace(/#.*$/, '') + '#/paiements';
  const refP = db.doc(`associations/${d.aid}/paiements/${id}`);
  await refP.set({ membreId, montant, caisse: d.caisse, operateur: 'en_ligne', fournisseur: 'notchpay', telephone: d.telephone || '', reference,
    statut: 'en_attente', creeLe: new Date().toISOString(), declarePar: uid, majPar: uid });
  try {
    const { url, refFournisseur } = await creerPaiement(cfg.clePublique, {
      amount: montant, currency: 'XAF', reference, callback: retour,
      description: `${asso.nom} — cotisation (${d.caisse})`.slice(0, 120),
      customer: { name: role.nom || undefined, email: req.auth.token.email || undefined, phone: d.telephone || undefined },
    });
    await refP.update({ refFournisseur, lienPaiement: url });
    return { id, url };
  } catch (e) {
    logger.warn('Notch Pay', e.message);
    await refP.update({ statut: 'echoue', anomalie: String(e.message).slice(0, 300) });
    throw new HttpsError('unavailable', 'Le service de paiement n’a pas accepté la demande : ' + e.message);
  }
});

exports.verifierPaiement = onCall(async req => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connectez-vous.');
  const { aid, id } = req.data || {};
  const { role, cfg } = await contexte(aid, uid);
  if (!role) throw new HttpsError('permission-denied', 'Accès refusé.');
  const s = await db.doc(`associations/${aid}/paiements/${String(id)}`).get();
  if (!s.exists) throw new HttpsError('not-found', 'Paiement introuvable.');
  const p = s.data();
  if (p.declarePar !== uid && !['president', 'tresorier'].includes(role.role)) throw new HttpsError('permission-denied', 'Accès refusé.');
  if (p.statut !== 'en_attente') return { statut: p.statut };
  const infos = await lirePaiement(cfg.clePublique, p.refFournisseur || p.reference);
  await confirmer(aid, s.id, infos);
  return { statut: infos.statut };
});

exports.webhookNotchpay = onRequest(async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('POST attendu'); return; }
  try {
    const aid = String(req.query.aid || '');
    const { cfg } = await contexte(aid, null);
    if (!cfg?.clePublique) { res.status(404).send('Association non configurée'); return; }
    // Signature : vérifiée si le bureau a enregistré le secret du webhook (recommandé).
    if (cfg.secretWebhook && !signatureValide(req.rawBody.toString('utf8'), req.get('x-notch-signature'), cfg.secretWebhook)) {
      res.status(400).send('Signature invalide'); return;
    }
    const ev = req.body || {};
    const data = ev.data || {};
    const refs = [data.merchant_reference, data.reference, data.trxref].filter(x => typeof x === 'string');
    let doc = null;
    for (const r of refs) {
      for (const champ of ['reference', 'refFournisseur']) {
        const q = await db.collection(`associations/${aid}/paiements`).where(champ, '==', r).limit(1).get();
        if (!q.empty) { doc = q.docs[0]; break; }
      }
      if (doc) break;
    }
    if (!doc) { res.status(200).send('Paiement inconnu (ignoré)'); return; }
    // Source de vérité : l'API Notch Pay, jamais le contenu du webhook seul.
    const p = doc.data();
    const infos = await lirePaiement(cfg.clePublique, p.refFournisseur || p.reference);
    await confirmer(aid, doc.id, infos);
    res.status(200).send('OK');
  } catch (e) {
    logger.error('webhook', e.message);
    res.status(500).send('Erreur');
  }
});
