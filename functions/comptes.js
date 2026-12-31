/* db_meet — gestion des comptes de connexion par l'administrateur de la plateforme.

   Le navigateur ne peut ni lister les comptes Firebase Authentication, ni en bloquer un, ni fabriquer un lien
   de réinitialisation pour quelqu'un d'autre : seul le serveur en a le droit (SDK Admin).

   • lister      : tous les comptes (adresse, dernière connexion, bloqué ou non) ;
   • lien        : lien de réinitialisation à transmettre soi-même (WhatsApp) quand la personne n'a plus sa boîte mail ;
   • bloquer / debloquer : interdit ou rétablit la connexion, sans toucher aux données.

   L'administrateur ne voit ni ne choisit jamais le mot de passe de quelqu'un. Le lien et le blocage sont refusés sur
   le compte d'un autre administrateur, et chaque action est inscrite au journal AVANT de rendre le résultat. */
'use strict';

class Refus extends Error { constructor(code, message) { super(message); this.code = code; } }

async function gererComptes({ auth, db }, appelant, demande) {
  const uid = appelant?.uid;
  if (!uid) throw new Refus('unauthenticated', 'Connectez-vous.');
  const estAdmin = async id => (await db.doc(`plateforme/admins/liste/${id}`).get()).exists;
  if (!(await estAdmin(uid))) throw new Refus('permission-denied', 'Réservé aux administrateurs de la plateforme.');
  // Un administrateur bloqué garde un jeton valable jusqu'à une heure : on le refuse tout de suite.
  if ((await auth.getUser(uid)).disabled) throw new Refus('permission-denied', 'Compte bloqué.');
  const { action, uid: cible } = demande || {};

  if (action === 'lister') {
    const comptes = [];
    let page;
    do {
      const r = await auth.listUsers(1000, page);
      for (const u of r.users) comptes.push({ uid: u.uid, email: u.email || '', nom: u.displayName || '', bloque: !!u.disabled,
        verifie: !!u.emailVerified, creeLe: iso(u.metadata?.creationTime), derniereConnexion: iso(u.metadata?.lastSignInTime) });
      page = r.pageToken;
    } while (page && comptes.length < 10000);
    return { comptes };
  }

  if (!['lien', 'bloquer', 'debloquer'].includes(action)) throw new Refus('invalid-argument', 'Action inconnue.');
  if (typeof cible !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(cible)) throw new Refus('invalid-argument', 'Compte invalide.');
  if (cible === uid) throw new Refus('failed-precondition', 'Impossible sur votre propre compte.');
  if (await estAdmin(cible)) throw new Refus('failed-precondition', 'Ce compte est administrateur : retirez-le d’abord des administrateurs.');
  let u;
  try { u = await auth.getUser(cible); } catch (e) {
    if (e.code === 'auth/user-not-found') throw new Refus('not-found', 'Ce compte n’existe plus.');
    throw e;
  }
  const noter = libelle => db.collection('journalAdmin').add({ action: libelle, cible: u.displayName || u.email || cible, detail: u.email || cible,
    par: uid, parNom: appelant.nom || '', le: new Date().toISOString() });

  if (action === 'lien') {
    if (!u.email) throw new Refus('failed-precondition', 'Ce compte n’a pas d’adresse e-mail.');
    if (u.disabled) throw new Refus('failed-precondition', 'Ce compte est bloqué : débloquez-le d’abord.');
    const lien = new URL(await auth.generatePasswordResetLink(u.email));
    lien.searchParams.set('lang', 'fr');
    await noter('Lien de réinitialisation créé');
    return { lien: lien.href };
  }
  const bloque = action === 'bloquer';
  await noter(bloque ? 'Compte bloqué' : 'Compte débloqué');
  await auth.updateUser(cible, { disabled: bloque });
  if (bloque) await auth.revokeRefreshTokens(cible);
  return { bloque };
}
const iso = d => (d ? new Date(d).toISOString() : null);

module.exports = { gererComptes, Refus };
