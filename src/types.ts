export interface LatLng {
  lat: number
  lng: number
}

/** Point de départ de la boucle (avec un libellé lisible). */
export interface StartPoint extends LatLng {
  label: string
}

/** Point de passage intermédiaire (l'id sert de clé React stable pendant l'édition). */
export interface Waypoint extends LatLng {
  id: string
}

export interface RouteResult {
  /** Géométrie de l'itinéraire, dans l'ordre de parcours. */
  coords: LatLng[]
  /** Altitudes (m) alignées sur `coords`, si fournies par l'API. */
  elevations: number[] | null
  /** Distance réelle calculée par OpenRouteService (m). */
  distance: number
  /** Durée estimée à pied par OpenRouteService (s). */
  duration: number
  ascent: number | null
  descent: number | null
  /** Indices dans `coords` des points demandés (départ, waypoints, arrivée). */
  wayPointIndices: number[]
}

/** `auto` : boucle générée par ORS (round_trip). `manual` : waypoints déplaçables. */
export type EditMode = 'auto' | 'manual'
