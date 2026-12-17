/* db_meet — configuration du projet Firebase.
   Ces valeurs se trouvent dans la console Firebase → Paramètres du projet → Vos applications (Web).
   Elles ne sont PAS secrètes : elles identifient le projet, et la sécurité repose sur
   l'authentification et les règles Firestore (firestore.rules).
   Tant que apiKey est vide, seule la démonstration est disponible. */
export const FIREBASE = {
  apiKey: 'AIzaSyDkssnbdY5l7j7lVCJ9oQ270BRZ3M4UFQ0',
  authDomain: 'db-meet-2fdd1.firebaseapp.com',
  projectId: 'db-meet-2fdd1',
  storageBucket: 'db-meet-2fdd1.firebasestorage.app',
  messagingSenderId: '37270213205',
  appId: '1:37270213205:web:104105eaea00cacdcb7adc',
};

export const APPLICATION = {
  nom: 'db_meet',
  editeur: 'D&B Informatique',
  version: '1.10.0',
  support: 'https://dbinformatique.cm',
  // Lien de téléchargement de l'application Android (APK publié par GitHub Actions).
  apk: 'https://github.com/Ledilan/db-meet/releases/download/apk/db-meet.apk',
  // Adresse web publique de l'application, une fois en ligne (ex. https://meet.dbinformatique.cm). Vide = pas de lien web.
  web: '',
  // Dépôt GitHub : la version publiée sur main sert à détecter les mises à jour.
  depot: 'Ledilan/db-meet',
  // Adresse de la version hébergée sur GitHub Pages (chargée par l'APK quand elle est disponible).
  pages: 'https://ledilan.github.io/db-meet/',
};
