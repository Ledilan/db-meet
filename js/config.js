/* db_meet — configuration du projet Firebase.
   Ces valeurs se trouvent dans la console Firebase → Paramètres du projet → Vos applications (Web).
   Elles ne sont PAS secrètes : elles identifient le projet, et la sécurité repose sur
   l'authentification et les règles Firestore (firestore.rules).
   Tant que apiKey est vide, seule la démonstration est disponible. */
export const FIREBASE = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

export const APPLICATION = {
  nom: 'db_meet',
  editeur: 'D&B Informatique',
  version: '1.1.1',
  support: 'https://dbinformatique.cm',
};
