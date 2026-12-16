// Configuration du projet Firebase « Travel Share ».
// Tant que apiKey est vide, l'application fonctionne en « mode démo » (données sur l'appareil).
const apiKey = 'AIzaSyC-6FyBI_h8_8Gj3xnRsheyVWx3xe-35uM';
export const firebaseConfig = apiKey ? {
  apiKey,
  authDomain: 'travel-share-31ce5.firebaseapp.com',
  projectId: 'travel-share-31ce5',
  storageBucket: 'travel-share-31ce5.firebasestorage.app',
  messagingSenderId: '956979201659',
  appId: '1:956979201659:web:9a45ce9bae0deeaf4384de',
  databaseId: 'travel-share-31ce5-edffd',
} : null;
