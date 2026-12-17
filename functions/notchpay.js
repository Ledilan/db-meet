/* db_meet — fonctions pures autour de Notch Pay (testables sans réseau ni Firebase). */
'use strict';
const crypto = require('crypto');

const API = 'https://api.notchpay.co';

/* Vérifie la signature X-Notch-Signature (HMAC-SHA256 du corps brut, en hexadécimal). */
function signatureValide(corpsBrut, signature, secret) {
  if (!secret || !signature || typeof signature !== 'string') return false;
  const attendu = crypto.createHmac('sha256', secret).update(corpsBrut).digest('hex');
  if (attendu.length !== signature.length || !/^[0-9a-f]+$/i.test(signature)) return false;
  return crypto.timingSafeEqual(Buffer.from(attendu, 'hex'), Buffer.from(signature, 'hex'));
}

/* Traduit le statut Notch Pay en statut db_meet. */
function statutDbMeet(statutNotch) {
  const s = String(statutNotch || '').toLowerCase();
  if (s === 'complete' || s === 'completed' || s === 'success') return 'valide';
  if (['failed', 'canceled', 'cancelled', 'expired', 'rejected'].includes(s)) return 'echoue';
  return 'en_attente';
}

/* Contrôle des données envoyées par l'application avant de lancer un paiement. */
function verifierDemande(d, caissesConnues) {
  const montant = Math.round(Number(d?.montant));
  if (!Number.isFinite(montant) || montant < 100 || montant > 5000000) return 'Montant invalide (entre 100 et 5 000 000 FCFA).';
  if (typeof d.caisse !== 'string' || !caissesConnues.includes(d.caisse)) return 'Caisse inconnue.';
  if (d.telephone && !/^\+?[0-9 ]{8,15}$/.test(String(d.telephone))) return 'Numéro de téléphone invalide.';
  return null;
}

/* Adresse de retour : seulement l'application elle-même (jamais un site choisi par l'appelant). */
function adresseRetour(demandee, autorisees) {
  try {
    const u = new URL(demandee);
    if (autorisees.some(a => u.href.startsWith(a))) return u.href;
  } catch { /* adresse invalide */ }
  return autorisees[0];
}

/* Appels à l'API Notch Pay (clé publique du compte marchand de l'association). */
async function creerPaiement(clePublique, corps) {
  const r = await fetch(`${API}/payments`, {
    method: 'POST',
    headers: { Authorization: clePublique, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(corps),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.authorization_url) throw new Error(j.message || `Notch Pay a refusé la demande (${r.status}).`);
  return { url: j.authorization_url, refFournisseur: j.transaction?.reference || null };
}
async function lirePaiement(clePublique, reference) {
  const r = await fetch(`${API}/payments/${encodeURIComponent(reference)}`, { headers: { Authorization: clePublique, Accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `Notch Pay : paiement introuvable (${r.status}).`);
  const t = j.transaction || j.data?.transaction || j.data || {};
  return { statut: statutDbMeet(t.status), montant: Number(t.amount), devise: t.currency, refFournisseur: t.reference || null, canal: t.channel || null };
}

module.exports = { signatureValide, statutDbMeet, verifierDemande, adresseRetour, creerPaiement, lirePaiement };
