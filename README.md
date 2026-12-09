# RunPath — boucles de course à pied

Application web mobile-first (React + Vite + TypeScript) qui génère une **boucle de course** autour d'un point de départ, permet de l'**ajuster à la main** sur la carte, puis de l'**ouvrir directement dans Google Maps** (mode piéton) ou de l'exporter en **GPX**.

## Fonctionnalités

- **Départ** : « Ma position » (GPS), recherche d'adresse (Nominatim), ou tap sur la carte → « Partir d'ici ». Départ **favori** enregistré dans le navigateur (`localStorage`).
- **Distance cible** : boutons rapides 2 / 3 / 4 / 5 / 6 / 10 km ou valeur libre (0,5 à 42 km). La distance demandée à OpenRouteService est recalibrée automatiquement (≤ 4 appels) pour coller à la cible, et les tracés aberrants (détour de plusieurs km) sont écartés.
- **Nouvelle variante** : autre tracé autour du même départ (`seed` différent).
- **Mode Ajuster** : waypoints numérotés déplaçables, ajout par tap sur la carte, suppression par tap sur un point ; l'itinéraire piéton départ → waypoints → départ est recalculé automatiquement avec la distance réelle.
- **Google Maps** : lien `maps/dir/?api=1…&travelmode=walking` avec **9 étapes au maximum**, choisies pour que Google suive vraiment la boucle (voir ci-dessous). L'indication « trajet vérifié ✓ » confirme le choix des étapes.
- **Comparatif** distance cible / distance calculée / écart, dénivelé positif, export **GPX**, carte sombre ou claire.
- La dernière boucle est conservée : en revenant de Google Maps, tout est restauré sans nouvel appel API.

## 100 % gratuit

| Brique | Service | Coût / limites |
| --- | --- | --- |
| Itinéraires piétons | [OpenRouteService](https://openrouteservice.org) (API `api.heigit.org`) | Clé gratuite, sans carte bancaire : 2 000 itinéraires/jour |
| Recherche d'adresse | [Nominatim](https://nominatim.org) (OpenStreetMap) | Gratuit, sans clé — 1 requête/s (respecté par l'app) |
| Fond de carte | Tuiles [OpenStreetMap](https://www.openstreetmap.org) + Leaflet | Gratuit, attribution affichée |
| Ouverture Google Maps | [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) | Gratuit, **aucune clé Google** |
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
- **Google Maps ne suit pas un tracé** : il relie les étapes par le chemin le plus court. Si une étape est mal placée, il « coupe » par une autre rue. Après chaque boucle, RunPath vérifie donc avec OpenRouteService que le plus court chemin entre les étapes retombe bien sur le tracé, et ajoute une étape au milieu de chaque tronçon manqué (1 à 3 appels ORS de plus, moins d'une seconde). Sur 16 boucles réelles de 3 à 16 km, ça a fait passer le tracé suivi de 78–100 % à 100 %. La vérification se fait avec les données OpenStreetMap : Google peut encore différer là où ses cartes ne connaissent pas un chemin (parc, sentier).
- **Dans l'app Google Maps** : chaque étape est un arrêt. Touchez « Continuer » pour repartir vers la suivante. Si vous en manquez une, Google voudra vous y ramener : retirez-la de la liste des arrêts. Activez le son (icône haut-parleur) : en mode marche, les consignes sont discrètes.
- **Limites Google** : l'app accepte 9 étapes au maximum. Dans un navigateur mobile *sans* l'app installée, Google n'en affiche que 3 : installez l'app Google Maps. Pour un guidage qui suit la trace exactement (avec alerte de sortie de tracé), utilisez le **GPX** sur une montre GPS ou dans une app comme OsmAnd.
- **Usage raisonnable** : Nominatim et les tuiles OpenStreetMap sont des services communautaires prévus pour un usage modéré (parfait pour un usage perso). Pour un trafic important, passez à un fournisseur de tuiles/géocodage dédié.

## Structure

```
├── index.html
├── .env.example              # VITE_ORS_API_KEY=
├── public/                   # favicon, icône iPhone, manifest
└── src/
    ├── App.tsx               # assemblage carte + panneau, lien Google, GPX
    ├── hooks/useLoopPlanner.ts  # état : départ, distance, génération, édition, recalcul
    ├── components/
    │   ├── MapView.tsx       # Leaflet : tracé, départ, waypoints déplaçables
    │   ├── ControlPanel.tsx  # panneau (bottom sheet mobile / colonne desktop)
    │   ├── StartSection.tsx  # position GPS, recherche, favori
    │   ├── DistanceSection.tsx
    │   └── StatsCard.tsx     # cible / calculée / écart
    └── lib/
        ├── ors.ts            # client OpenRouteService + erreurs explicites
        ├── nominatim.ts      # géocodage (file d'attente 1 req/s)
        ├── googleMaps.ts     # lien Google Maps (9 étapes max.)
        ├── googlePlan.ts     # choix des étapes Google vérifié avec ORS (comparaison de tracés)
        ├── geo.ts            # distances, sélection des waypoints qui gardent la forme
        ├── gpx.ts, storage.ts, browser.ts, format.ts
```

Scripts : `npm run dev`, `npm run build` (vérification TypeScript + build), `npm run preview`.
