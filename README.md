# RunPath — boucles de course à pied

Application web mobile-first (React + Vite + TypeScript) qui génère une **boucle de course** autour d'un point de départ, permet de l'**ajuster à la main** sur la carte, puis de la **courir guidé par Google Maps** (mode piéton, étape par étape) ou de l'exporter en **GPX**.

## Fonctionnalités

- **Départ** : « Ma position » (GPS), recherche d'adresse (Nominatim), ou tap sur la carte → « Partir d'ici ». Départ **favori** enregistré dans le navigateur (`localStorage`).
- **Distance cible** : boutons rapides 2 / 3 / 4 / 5 / 6 / 10 km ou valeur libre (0,5 à 42 km). La distance demandée à OpenRouteService est recalibrée automatiquement (≤ 4 appels) pour coller à la cible, et les tracés aberrants (détour de plusieurs km) sont écartés.
- **Nouvelle variante** : autre tracé autour du même départ (`seed` différent).
- **Mode Ajuster** : waypoints numérotés déplaçables, ajout par tap sur la carte, suppression par tap sur un point ; l'itinéraire piéton départ → waypoints → départ est recalculé automatiquement avec la distance réelle.
- **Guidage Google Maps étape par étape** : « Démarrer le guidage » ouvre la navigation piétonne vers la première étape ; à chaque « Vous êtes arrivé », on revient sur RunPath et « Étape suivante » relance Google Maps vers la suivante, jusqu'au retour au départ. Les étapes sont choisies pour que Google suive vraiment la boucle, et le moins nombreuses possible (voir ci-dessous) ; « trajet vérifié ✓ » le confirme. « Tout le trajet » ouvre aussi toute la boucle dans un seul lien (9 étapes au maximum).
- **De l'ordi au téléphone** : sur ordinateur, « Envoyer sur mon téléphone » affiche un **QR code**. Scanné avec l'appareil photo du téléphone, il ouvre RunPath avec la même boucle et les mêmes étapes, prête pour le guidage. Si RunPath est installé sur l'écran d'accueil, le bouton **Scanner** (en haut à droite de la carte) lit le QR code avec la caméra, directement dans l'app. Le lien peut aussi être copié et envoyé par message.
- **Comparatif** distance cible / distance calculée / écart, dénivelé positif, export **GPX**, carte sombre ou claire.
- La dernière boucle et l'étape en cours du guidage sont conservées : en revenant de Google Maps, tout est restauré sans nouvel appel API, même si Safari a rechargé la page.

## 100 % gratuit

| Brique | Service | Coût / limites |
| --- | --- | --- |
| Itinéraires piétons | [OpenRouteService](https://openrouteservice.org) (API `api.heigit.org`) | Clé gratuite, sans carte bancaire : 2 000 itinéraires/jour |
| Recherche d'adresse | [Nominatim](https://nominatim.org) (OpenStreetMap) | Gratuit, sans clé — 1 requête/s (respecté par l'app) |
| Fond de carte | Tuiles [OpenStreetMap](https://www.openstreetmap.org) + Leaflet | Gratuit, attribution affichée |
| Ouverture Google Maps | [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) | Gratuit, **aucune clé Google** |
| QR codes | [uqr](https://github.com/unjs/uqr) (création), [jsQR](https://github.com/cozmo/jsQR) (lecture) | Bibliothèques libres, tout se passe dans le navigateur |
| Hébergement | [Vercel](https://vercel.com) plan Hobby | Gratuit |

Aucune API payante, aucune carte bancaire nécessaire.

## Démarrage en local

Prérequis : Node.js ≥ 20.19.

1. **Obtenir une clé OpenRouteService** : créez un compte sur <https://account.heigit.org> (compte HeiGIT, qui gère désormais les clés ORS), générez une clé de l'offre gratuite et copiez-la.
2. **Configurer la clé** :
   ```bash
   cp .env.example .env.local
   ```
   puis éditez `.env.local` :
   ```
   VITE_ORS_API_KEY=votre_cle_ici
   ```
3. **Lancer** :
   ```bash
   npm install && npm run dev
   ```
   Ouvrez <http://localhost:5173>. Après toute modification de `.env.local`, relancez `npm run dev`.

Sans clé (ou avec une clé invalide), l'application s'affiche quand même avec un message explicite.

> **Tester sur iPhone en local** : `npm run dev -- --host` expose le serveur sur le réseau, mais le GPS du navigateur exige HTTPS : utilisez la recherche d'adresse ou le tap sur la carte, ou testez la version déployée sur Vercel.

## Déploiement sur Vercel

1. Poussez le projet sur GitHub, puis sur <https://vercel.com/new> importez le dépôt. Vercel détecte **Vite** automatiquement (build `npm run build`, dossier `dist`).
2. Dans **Settings → Environment Variables**, ajoutez `VITE_ORS_API_KEY` avec votre clé (environnements *Production* et *Preview*).
3. **Redéployez** (Deployments → ⋯ → *Redeploy*) : la variable est intégrée **au moment du build**, un simple redémarrage ne suffit pas.

En ligne de commande (alternative) :

```bash
npx vercel env add VITE_ORS_API_KEY
```

```bash
npx vercel --prod
```

Sur iPhone, ouvrez l'URL Vercel dans Safari → Partager → **Sur l'écran d'accueil** pour l'utiliser comme une app.

## Bon à savoir

- **Nouvelle adresse de l'API** : depuis le 24/11/2026, OpenRouteService est servi par `api.heigit.org/openrouteservice/…`. L'ancien domaine `api.openrouteservice.org` répond « 410 Gone », ce qui apparaît dans le navigateur comme « Impossible de joindre OpenRouteService ». Les clés existantes fonctionnent sur la nouvelle adresse.
- **La clé ORS est visible** dans le JavaScript publié (toute variable `VITE_*` l'est dans une app 100 % front-end). Utilisez uniquement une clé ORS gratuite : au pire, quelqu'un consommerait votre quota journalier, et vous pouvez la régénérer à tout moment sur account.heigit.org.
- **Google Maps ne suit pas un tracé** : il relie les étapes par le chemin le plus court. Si une étape est mal placée, il « coupe » par une autre rue. Après chaque boucle, RunPath vérifie donc avec OpenRouteService que le plus court chemin entre les étapes retombe bien sur le tracé, et ajoute une étape au milieu de chaque tronçon manqué. Sur 16 boucles réelles de 3 à 16 km, ça a fait passer le tracé suivi de 78–100 % à 100 %. Comme chaque étape est un arrêt pendant la course, RunPath retire ensuite celles dont Google n'a pas besoin, plusieurs à la fois, et ne garde que des étapes vérifiées : sur 8 boucles réelles, 37 étapes au lieu de 58 (3 à 6 par boucle), toujours 100 % suivies. En tout, 1 à 7 appels ORS de plus, quelques secondes. La vérification se fait avec les données OpenStreetMap : Google peut encore différer là où ses cartes ne connaissent pas un chemin (parc, sentier).
- **Pourquoi étape par étape** : sur iPhone, Google Maps en mode piéton s'arrête à la première étape d'un itinéraire à plusieurs étapes (« Vous êtes arrivé », sans bouton pour continuer). RunPath ouvre donc une seule destination à la fois (`dir_action=navigate`, depuis la position actuelle). Pour revenir sur RunPath, touchez « ◀ » en haut à gauche de l'écran. Activez le son dans Google Maps (icône haut-parleur) : en mode marche, les consignes sont discrètes. Pendant le guidage, un tap sur la carte ne propose plus de changer de départ et « Nouvelle variante » / « Ajuster » sont masqués ; « Arrêter » les rétablit.
- **Lien de partage** : tout tient dans l'adresse (`…/#boucle=5;départ;étape1;…`), sans compte ni serveur. Le téléphone recalcule l'itinéraire passant par ces étapes (1 appel ORS) : c'est exactement le trajet que Google Maps suivra. Sur iPhone, un lien ouvert depuis l'appareil photo s'ouvre en général dans Safari, pas dans l'app de l'écran d'accueil (iOS sépare les deux) : d'où le bouton Scanner dans l'app. Le décodeur de QR code (jsQR) n'est chargé qu'à l'ouverture du scanner.
- **« Tout le trajet »** : l'app Google Maps accepte 9 étapes au maximum (3 dans un navigateur mobile *sans* l'app). Utile pour un aperçu, ou sur Android si Google y propose « Continuer » à chaque étape ; sur iPhone en mode piéton, préférez le guidage étape par étape. Pour un guidage qui suit la trace exactement (avec alerte de sortie de tracé), utilisez le **GPX** sur une montre GPS ou dans une app comme OsmAnd.
- **Usage raisonnable** : Nominatim et les tuiles OpenStreetMap sont des services communautaires prévus pour un usage modéré (parfait pour un usage perso). Pour un trafic important, passez à un fournisseur de tuiles/géocodage dédié.

## Structure

```
├── index.html
├── .env.example              # VITE_ORS_API_KEY=
├── public/                   # favicon, icône iPhone, manifest
└── src/
    ├── App.tsx               # assemblage carte + panneau, lien Google, GPX
    ├── hooks/useLoopPlanner.ts  # état : départ, distance, génération, édition, recalcul
    ├── hooks/useGuide.ts     # guidage étape par étape (étape en cours conservée)
    ├── components/
    │   ├── MapView.tsx       # Leaflet : tracé, départ, waypoints déplaçables
    │   ├── ControlPanel.tsx  # panneau (bottom sheet mobile / colonne desktop)
    │   ├── StartSection.tsx  # position GPS, recherche, favori
    │   ├── DistanceSection.tsx
    │   ├── StatsCard.tsx     # cible / calculée / écart
    │   ├── ShareSheet.tsx    # QR code et liens à copier
    │   └── QrScanner.tsx     # lecture d'un QR code avec la caméra
    └── lib/
        ├── ors.ts            # client OpenRouteService + erreurs explicites
        ├── nominatim.ts      # géocodage (file d'attente 1 req/s)
        ├── googleMaps.ts     # liens Google Maps : une étape (guidage) ou tout le trajet (9 étapes max.)
        ├── googlePlan.ts     # étapes Google vérifiées avec ORS, superflues retirées
        ├── geo.ts            # distances, sélection des waypoints qui gardent la forme
        ├── share.ts          # lien de partage d'une boucle (départ + étapes)
        ├── gpx.ts, storage.ts, browser.ts, format.ts
```

Scripts : `npm run dev`, `npm run build` (vérification TypeScript + build), `npm run preview`.
