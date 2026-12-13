# Paiements Mobile Money

## Aujourd'hui : paiement déclaré

1. Le bureau indique ses numéros MTN MoMo / Orange Money dans **Paramètres**.
2. Le membre paie depuis son téléphone, puis **Paiements → Déclarer un paiement** avec la référence du SMS.
3. Le trésorier vérifie la réception et **valide** : l'application crée l'entrée dans la caisse choisie, rattachée à la séance.

Aucun frais, aucun contrat, aucune clé secrète. Les règles Firestore empêchent un membre de déclarer un paiement pour quelqu'un d'autre ou de le valider lui-même.

## Plus tard : paiement direct (non activé)

Le paiement automatique demande :

- un **compte marchand** chez l'opérateur (MTN MoMo API « Collection », Orange Money « Web Payment ») ou un agrégateur camerounais (par exemple CinetPay, Campay, NotchPay) — avec contrat, frais par transaction et pièces de l'entreprise ;
- une **petite fonction serveur** (Netlify Functions ou Firebase Cloud Functions, cette dernière exigeant l'offre payante « Blaze ») qui garde la clé secrète, lance la demande de paiement et reçoit la notification de l'opérateur ;
- la notification écrit alors le paiement avec le statut `valide` et le mouvement de caisse, à la place du trésorier.

Rien de cela ne doit être placé dans ce dépôt public : les clés vont dans les variables d'environnement de l'hébergeur. Le choix de l'opérateur ou de l'agrégateur engage des frais : il revient à D&B Informatique.
