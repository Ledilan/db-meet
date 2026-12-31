# Mise en ligne de db_meet

Durée : environ 30 minutes. Coût : 0 FCFA au départ (offres gratuites de Firebase « Spark » et de Netlify).

## 1. Firebase (comptes et base de données)

1. Ouvrir https://console.firebase.google.com avec le compte Google de D&B Informatique → **Ajouter un projet** → nom `db-meet` (Google Analytics inutile).
2. **Authentication** → Commencer → **E-mail/Mot de passe** → activer.
   Dans *Paramètres → Domaines autorisés*, ajouter `meet.dbinformatique.cm`.
3. **Firestore Database** → Créer → mode production → région `europe-west1` (la plus proche du Cameroun parmi les régions courantes).
4. **Règles** : coller le contenu de `firestore.rules` → **Publier**.
5. **Paramètres du projet → Vos applications → Web (</>)** → nom `db_meet` → copier l'objet `firebaseConfig` dans `js/config.js` (champ par champ). Ces valeurs ne sont pas secrètes.
6. Créer votre propre compte dans l'application (une fois en ligne), puis vous déclarer administrateur de la plateforme : Firestore → *Démarrer une collection* `plateforme` → document `admins` → sous-collection `liste` → document dont l'ID est votre **UID** (visible dans Authentication) avec un champ quelconque, par exemple `nom: "D&B"`.

## 2. Netlify (hébergement)

1. https://app.netlify.com → **Add new site → Import an existing project → GitHub** → dépôt `dbinformatique/db-meet`, branche `main`.
2. Build command : *(vide)* — Publish directory : `.`
3. Chaque fusion dans `main` publie automatiquement.
4. Les fichiers `_headers` (sécurité) et `_redirects` (masque les fichiers techniques) sont pris en compte sans réglage.

## 3. Sous-domaine

Dans Netlify : *Domain management → Add a domain* → `meet.dbinformatique.cm`.
Chez le gestionnaire DNS de `dbinformatique.cm`, ajouter :

| Type | Nom | Valeur |
|---|---|---|
| CNAME | `meet` | `<nom-du-site>.netlify.app` |

Le certificat HTTPS est fourni automatiquement par Netlify (quelques minutes à quelques heures).
Le tiret bas n'est pas autorisé dans un nom d'hôte : `db_meet.dbinformatique.cm` est impossible ; `meet`, `dbmeet` ou `db-meet` conviennent.

## 4. Démarrer une association

1. Ouvrir `https://meet.dbinformatique.cm`, créer son compte, puis **Créer une nouvelle association** : vous en êtes le président.
2. **Paramètres** : plat, taux d'intérêt, part prêtable, numéros Mobile Money, ordre du jour par défaut.
3. **Importer** l'historique si vous en avez un (fichier JSON produit par `outils/convertir_cahier.py`, conservé hors du dépôt).
4. **Paramètres → Inviter un membre** : choisir le profil et la fiche, puis envoyer le lien par WhatsApp. Chaque lien ne sert qu'une fois.

## 5. Mises à jour

- Modifier `VERSION` dans `sw.js` à chaque publication pour que les téléphones prennent la nouvelle version.
- Toute modification de `firestore.rules` doit être recopiée dans la console Firebase (ou `npx firebase deploy --only firestore:rules`).

## 6. Sauvegardes

Paramètres → **Télécharger une sauvegarde** produit un fichier JSON complet. À faire après chaque réunion par le président ou le trésorier, et à ranger dans un dossier privé.

## 7. Comptes utilisateurs (console → Comptes)

Sans rien activer : liste des comptes de chaque association et envoi de l'e-mail de réinitialisation du mot de passe.

Avec la fonction serveur `gererComptes` : lien de réinitialisation à envoyer par WhatsApp, blocage / déblocage d'un compte, comptes sans association, dernière connexion. Elle demande l'offre Firebase **Blaze** (paiement à l'usage, carte bancaire requise) :

1. Console Firebase → roue dentée → *Utilisation et facturation* → passer à **Blaze**, et fixer une alerte de budget.
2. Dans le dossier du projet : `npm install --prefix functions`, puis `npx firebase-tools@latest login` et `npx firebase-tools@latest deploy --only functions:gererComptes`.
3. Console db_meet → Comptes → **Actualiser** : le bouton « Bloquer » apparaît.
