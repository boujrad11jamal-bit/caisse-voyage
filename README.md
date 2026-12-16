# Caisse Voyage

Web app installable (iPhone et Android) pour gérer les dépenses d'un groupe en voyage, avec une base commune en ligne (Firebase Firestore). Elle fonctionne aussi hors ligne : les saisies se synchronisent au retour du réseau.

## Mise en place (une seule fois)

1. Aller sur https://console.firebase.google.com et créer un projet (Google Analytics inutile).
2. Menu **Build > Firestore Database > Créer une base de données**, choisir un emplacement proche (ex. `eur3`), démarrer en mode production.
3. Onglet **Règles** de Firestore : coller le contenu de `firestore.rules`, puis **Publier**.
4. **Paramètres du projet (roue dentée) > Vos applications > icône Web `</>`**, donner un nom, ne pas cocher Hosting. Copier le bloc `firebaseConfig`.
5. Coller ce bloc dans `config.js` à la place de `null`.
6. Publier le dossier sur un hébergement statique en HTTPS (GitHub Pages, Firebase Hosting, Netlify…).

## Utilisation

- Créer un voyage, ajouter les personnes payantes puis leurs rattachés, saisir la cotisation X.
- Bouton **Inviter** : envoie le lien du voyage (WhatsApp, SMS…).
- Chacun ouvre le lien, choisit « Je suis… » et saisit ses dépenses sur sa feuille.
- iPhone : Safari > Partager > « Sur l'écran d'accueil ». Android : Chrome > ⋮ > « Installer l'application ».

## Règles de calcul

1. Total des dépenses ÷ nombre de participants = part par personne.
2. Part d'un groupe = part par personne × nombre de membres (payeur + rattachés).
3. Déjà mis = cotisation + achats payés de sa poche + versements à la caisse − retraits de la caisse.
4. Solde = déjà mis − part. Positif : le groupe reçoit ; négatif : le payeur paie.
5. La caisse rend d'abord ce qui lui reste, puis les payeurs en négatif paient ceux en positif.

Sans `firebaseConfig`, l'app tourne en « mode démo » (données sur l'appareil uniquement).

## Apps natives (Capacitor)

Le dossier `www/` contient l'app web. Les dossiers `android/` et `ios/` sont les projets natifs générés par Capacitor.

- Après une modification de `www/` : `npx cap sync`
- Android : `cd android && ./gradlew assembleRelease` (signature via `android/keystore.properties` ou la variable `KEYSTORE_PROPERTIES`)
- iPhone : sur un Mac avec Xcode, `npx cap open ios`, choisir l'équipe Apple Developer, puis Product > Archive pour envoyer sur TestFlight / App Store.
