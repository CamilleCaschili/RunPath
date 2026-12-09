import type { LatLng } from '../types'
import { reduceWaypoints, selectShapePoints } from './geo'

/**
 * Google Maps URLs (gratuit, sans clé API) :
 * https://developers.google.com/maps/documentation/urls/get-started#directions-action
 *
 * L'app Google Maps accepte jusqu'à 9 waypoints. NB : dans un navigateur mobile *sans* l'app,
 * Google n'affiche que les 3 premiers waypoints.
 *
 * Le choix des étapes vérifiées (qui forcent Google à suivre la boucle) est fait dans
 * `googlePlan.ts` ; `googleWaypoints` n'est qu'un repli immédiat, sans appel réseau.
 */
export const GOOGLE_MAX_WAYPOINTS = 9

/** Répartition plus souple que pour l'affichage : on privilégie la forme de la boucle. */
export const GOOGLE_SHAPE_OPTIONS = { minRatio: 0.25, maxRatio: 2.5 }

const fmt = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

/**
 * Étapes de repli (sans vérification) :
 * - ≤ 9 waypoints : on les envoie tels quels (ce sont exactement ceux utilisés par ORS) ;
 * - au-delà : 9 points *sur le tracé calculé* qui en conservent la forme
 *   (sommets des virages, bouts des allers-retours), plutôt que de tronquer la liste.
 */
export function googleWaypoints(start: LatLng, waypoints: LatLng[], routeCoords: LatLng[] | null): LatLng[] {
  if (waypoints.length <= GOOGLE_MAX_WAYPOINTS) return waypoints
  if (routeCoords && routeCoords.length > 2) {
    const points = selectShapePoints(routeCoords, GOOGLE_MAX_WAYPOINTS, GOOGLE_SHAPE_OPTIONS)
    if (points.length === GOOGLE_MAX_WAYPOINTS) return points
  }
  return reduceWaypoints(start, waypoints, GOOGLE_MAX_WAYPOINTS)
}

/**
 * Lien de navigation piétonne vers une seule étape, depuis la position actuelle.
 * Sur iPhone, Google Maps en mode piéton s'arrête à la première étape d'un itinéraire à
 * plusieurs étapes (« Vous êtes arrivé », sans bouton pour continuer) : le guidage de RunPath
 * ouvre donc les étapes une par une. Sans `origin`, `dir_action=navigate` lance directement
 * la navigation.
 */
export function buildGoogleStepUrl(destination: LatLng): string {
  const params = new URLSearchParams()
  params.set('api', '1')
  params.set('destination', fmt(destination))
  params.set('travelmode', 'walking')
  params.set('dir_action', 'navigate')
  return `https://www.google.com/maps/dir/?${params.toString()}`
}

/** Lien d'itinéraire piéton en boucle : départ → waypoints → départ. */
export function buildGoogleMapsUrl(start: LatLng, waypoints: LatLng[]): string {
  const params = new URLSearchParams()
  params.set('api', '1')
  params.set('origin', fmt(start))
  params.set('destination', fmt(start))
  if (waypoints.length > 0) params.set('waypoints', waypoints.map(fmt).join('|'))
  params.set('travelmode', 'walking')
  return `https://www.google.com/maps/dir/?${params.toString()}`
}
