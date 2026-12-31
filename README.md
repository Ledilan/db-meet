# db_meet

Application web installable (PWA) pour tenir les **réunions d'associations et de familles** : ordre du jour, présences, annonces, cotisations par caisse, aides, prêts et remboursements, résolutions, paiements Mobile Money déclarés, et **rapports instantanés**. Plusieurs associations peuvent utiliser la même installation (mode SaaS), chacune isolée des autres.

Éditeur : D&B Informatique. Adresse prévue : `meet.dbinformatique.cm`.

> **Ce dépôt est public. Il ne contient et ne doit contenir aucune donnée réelle** (noms, montants, cahiers transcrits, fichiers d'import) ni aucun secret. Les données vivent dans Firestore, protégées par la connexion et par `firestore.rules`. La démonstration utilise des personnes et des montants fictifs.

## Essayer

```bash
npx serve -l 8080 .     # puis ouvrir http://localhost:8080 et « Essayer avec des données fictives »
```

Aucune compilation : les fichiers sont servis tels quels. Tant que `js/config.js` est vide, seule la démonstration est disponible ; elle permet de changer de profil (« Voir comme ») pour voir ce que chacun peut faire.

## Profils

| Profil | Peut faire |
|---|---|
| Président(e) | tout : paramètres, caisses, invitations et profils, réunions, finances, prêts |
| Secrétaire | réunions, ordre du jour, présences, annonces, compte rendu, résolutions, fiches membres |
| Trésorier(ère) | cotisations, aides, prêts et remboursements, validation des paiements, présences |
| Commissaire aux comptes | lecture de tout |
| Membre | lecture, « Mon compte », déclaration de ses paiements |
| Administrateur plateforme | liste des associations, suspension / réactivation ; comptes utilisateurs : réinitialisation du mot de passe, blocage |

Les mêmes droits sont appliqués par le serveur dans `firestore.rules` (testés dans `tests/regles.test.mjs`).

## Organisation

| Fichier | Rôle |
|---|---|
| `index.html`, `css/app.css` | coquille et style (aucun script en ligne : CSP stricte) |
| `js/app.js` | démarrage, connexion, routage, mise en page |
| `js/vues.js` | écrans : tableau de bord, réunions, membres, caisses, prêts, résolutions, paiements, rapports, paramètres |
| `js/calculs.js` | calculs purs (soldes, comptes membres, prêts, rapports) — testés |
| `js/donnees.js` | accès aux données : Firebase (production) ou navigateur (démonstration) |
| `js/demo.js` | données fictives |
| `sw.js`, `manifest.webmanifest` | fonctionnement hors ligne et installation |
| `firestore.rules` | sécurité côté serveur |
| `outils/convertir_cahier.py` | transforme un cahier transcrit en fichier d'import (à garder hors du dépôt) |
| `docs/` | mise en ligne, paiements Mobile Money |

## Modèle comptable

La **cassation de fin d'année** est un réglage de chaque association (Paramètres) : part de l'épargne remise (ex. 2/3, le reste reconduit), partage des intérêts (pondéré mois par mois selon l'épargne cumulée, au prorata du solde final, à parts égales, ou aucun) et retenue des dettes. L'écran Cassation simule le calcul toute l'année et l'enregistre au 31/12 ; l'opération peut être annulée.

Chaque opération est un **mouvement** : `entree` (argent reçu), `sortie` (argent remis : aide, prêt, dépense) ou `imputation` (somme due par un membre sans circulation d'argent, par exemple sa part d'une aide). Le solde d'une caisse est la somme des entrées moins les sorties ; le compte d'un membre dans une caisse est ce qu'il a versé moins ce qui lui a été imputé. Un prêt est suivi par ses remboursements et intérêts rattachés.

## Tests

```bash
npm install
npm test               # calculs
npm run test:regles    # règles Firestore sur l'émulateur (Java requis)
```

## Mise en ligne

Voir [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

## Lancer en local avec Docker

```bash
git clone https://github.com/Ledilan/db-meet.git
cd db-meet
docker compose up -d --build
```

Ouvrir ensuite http://localhost:8080. Pour arrêter : `docker compose down`. Pour mettre à jour : `git pull` puis relancer `docker compose up -d --build`.

L'image (nginx) ne sert que l'application ; les données restent dans Firebase. `localhost` est autorisé par défaut dans Firebase Authentication. Pour un accès depuis un autre appareil du réseau (http://IP-du-PC:8080), ajouter cette adresse IP dans *Authentication → Settings → Authorized domains* ; sans HTTPS, l'installation en PWA et le mode hors ligne ne sont pas disponibles sur ces appareils.
