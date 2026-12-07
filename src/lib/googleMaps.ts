import type { LatLng } from '../types'
import { reduceWaypoints, selectShapePoints } from './geo'

/**
 * Google Maps URLs (gratuit, sans clé API) :
 * https://developers.google.com/maps/documentation/urls/get-started#directions-action
 *
 * L'app Google Maps accepte jusqu'à 9 waypoints ; on se limite à 8 pour garder une marge
 * (URL courte, ouverture fiable sur iPhone). NB : dans un navigateur mobile *sans* l'app,
 * Google n'affiche que les 3 premiers waypoints.
 */
export const GOOGLE_MAX_WAYPOINTS = 8

const fmt = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

export interface GoogleWaypoints {
  points: LatLng[]
  /** true si la boucle a dû être simplifiée pour respecter la limite de Google. */
  simplified: boolean
}

/**
 * Waypoints à transmettre à Google Maps.
 * - ≤ 8 waypoints : on les envoie tels quels (ce sont exactement ceux utilisés par ORS).
 * - au-delà : on choisit 8 points *sur le tracé calculé* qui en conservent la forme
 *   (sommets des virages, bouts des allers-retours), plutôt que de tronquer la liste.
 */
export function googleWaypoints(start: LatLng, waypoints: LatLng[], routeCoords: LatLng[] | null): GoogleWaypoints {
  if (waypoints.length <= GOOGLE_MAX_WAYPOINTS) return { points: waypoints, simplified: false }
  if (routeCoords && routeCoords.length > 2) {
    const points = selectShapePoints(routeCoords, GOOGLE_MAX_WAYPOINTS, { minRatio: 0.25, maxRatio: 2.5 })
    if (points.length === GOOGLE_MAX_WAYPOINTS) return { points, simplified: true }
  }
  return { points: reduceWaypoints(start, waypoints, GOOGLE_MAX_WAYPOINTS), simplified: true }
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
