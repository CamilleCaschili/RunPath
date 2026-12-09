import type { LatLng, RouteResult } from '../types'
import { clamp, pathLength } from './geo'

/**
 * Client OpenRouteService (offre gratuite : 2 000 itinéraires / jour).
 * Profil piéton `foot-walking`, réponse GeoJSON.
 *
 * ⚠️ Depuis le 24/11/2026, l'API est servie par api.heigit.org : l'ancien domaine
 * api.openrouteservice.org répond « 410 Gone » (et sans en-têtes CORS).
 * https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912
 */
const ORS_DIRECTIONS_URL = 'https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson'

/**
 * Points utilisés par ORS pour construire la boucle. Mesuré sur l'API réelle : 4 donne les
 * boucles les plus proches de la cible ; 5 produit plus souvent des détours aberrants.
 */
const ROUND_TRIP_POINTS = 4
/** Écart toléré entre distance cible et distance calculée avant nouvel essai. */
const DISTANCE_TOLERANCE = 0.05
/**
 * Au-delà de ces rapports distance obtenue / cible, le tracé est aberrant (un point de la boucle
 * tombe dans une zone inaccessible → détour de plusieurs km) : on change de graine au lieu de
 * réduire la longueur demandée.
 */
const OUTLIER_HIGH = 1.8
const OUTLIER_LOW = 0.4
/** Nombre maximal d'appels pour approcher la distance cible (préserve le quota gratuit). */
const MAX_ATTEMPTS = 4
/** Seeds 0–90 : plage sûre pour `round_trip.seed`. */
export const SEED_RANGE = 91

export type OrsErrorKind =
  | 'missing-key'
  | 'invalid-key'
  | 'quota'
  | 'not-found'
  | 'bad-request'
  | 'network'
  | 'server'
  | 'aborted'

export class OrsError extends Error {
  readonly kind: OrsErrorKind

  constructor(kind: OrsErrorKind, message: string) {
    super(message)
    this.name = 'OrsError'
    this.kind = kind
  }
}

export const MISSING_KEY_MESSAGE =
  'Clé OpenRouteService absente : ajoutez VITE_ORS_API_KEY dans .env.local (ou dans les variables ' +
  "d'environnement Vercel) puis relancez l'application. Voir le README."

export function getOrsKey(): string | null {
  const key = import.meta.env.VITE_ORS_API_KEY?.trim()
  return key ? key : null
}

export const hasOrsKey = () => getOrsKey() !== null

export const isAbortError = (e: unknown) =>
  (e instanceof OrsError && e.kind === 'aborted') || (e instanceof DOMException && e.name === 'AbortError')

/* ------------------------------------------------------------------ */
/* Appels bas niveau                                                    */
/* ------------------------------------------------------------------ */

interface OrsFeature {
  geometry?: { coordinates?: number[][] }
  properties?: {
    summary?: { distance?: number; duration?: number }
    ascent?: number
    descent?: number
    way_points?: number[]
  }
}

interface OrsErrorBody {
  error?: string | { code?: number; message?: string }
  message?: string
}

async function postDirections(body: object, signal?: AbortSignal): Promise<RouteResult> {
  const key = getOrsKey()
  if (!key) throw new OrsError('missing-key', MISSING_KEY_MESSAGE)

  let res: Response
  try {
    res = await fetch(ORS_DIRECTIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: key,
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/geo+json, application/json',
      },
      body: JSON.stringify(body),
      signal,
    })
  } catch (e) {
    if (isAbortError(e) || signal?.aborted) throw new OrsError('aborted', 'Requête annulée.')
    throw new OrsError(
      'network',
      "Impossible de joindre OpenRouteService. Vérifiez votre connexion (ou qu'un bloqueur de contenu ne filtre pas api.heigit.org).",
    )
  }

  if (!res.ok) throw await toOrsError(res)

  const data = (await res.json()) as { features?: OrsFeature[] }
  return parseRoute(data.features?.[0])
}

async function toOrsError(res: Response): Promise<OrsError> {
  let code: number | undefined
  let detail = ''
  try {
    const body = (await res.json()) as OrsErrorBody
    if (typeof body.error === 'string') detail = body.error
    else if (body.error) {
      code = body.error.code
      detail = body.error.message ?? ''
    } else if (body.message) detail = body.message
  } catch {
    /* corps non JSON */
  }

  if (res.status === 401) {
    return new OrsError('invalid-key', 'Clé OpenRouteService invalide. Vérifiez la valeur de VITE_ORS_API_KEY.')
  }
  if (res.status === 429 || /quota|rate limit/i.test(detail)) {
    return new OrsError(
      'quota',
      'Limite gratuite OpenRouteService atteinte (2 000 itinéraires/jour, nombre limité par minute). Patientez une minute puis réessayez.',
    )
  }
  if (res.status === 403) {
    return new OrsError(
      'invalid-key',
      'Clé OpenRouteService refusée (invalide ou désactivée). Vérifiez VITE_ORS_API_KEY dans votre tableau de bord ORS.',
    )
  }
  if (code === 2010) {
    return new OrsError(
      'not-found',
      "Aucun chemin piéton à moins de 350 m d'un des points. Placez le départ ou le point sur une rue ou un chemin.",
    )
  }
  if (code === 2009) {
    return new OrsError(
      'not-found',
      "Aucun itinéraire piéton trouvé. Essayez une autre variante, une autre distance ou déplacez le point de départ.",
    )
  }
  if (code === 2004) {
    return new OrsError('bad-request', 'Distance demandée trop grande pour OpenRouteService. Réduisez la distance.')
  }
  if (res.status >= 500) {
    return new OrsError('server', `OpenRouteService est momentanément indisponible (${res.status}). Réessayez.`)
  }
  return new OrsError(
    'bad-request',
    `Requête refusée par OpenRouteService (${res.status}${code ? `, code ${code}` : ''})${detail ? ` : ${detail}` : '.'}`,
  )
}

function parseRoute(feature: OrsFeature | undefined): RouteResult {
  const raw = feature?.geometry?.coordinates
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new OrsError('not-found', 'OpenRouteService n’a renvoyé aucun itinéraire.')
  }
  const coords = raw.map(([lng, lat]) => ({ lat, lng }))
  const elevations = raw.every((c) => c.length > 2) ? raw.map((c) => c[2]) : null
  const props = feature?.properties ?? {}
  const summary = props.summary ?? {}
  return {
    coords,
    elevations,
    distance: typeof summary.distance === 'number' ? summary.distance : pathLength(coords),
    duration: summary.duration ?? 0,
    ascent: typeof props.ascent === 'number' ? props.ascent : null,
    descent: typeof props.descent === 'number' ? props.descent : null,
    wayPointIndices: props.way_points ?? [],
  }
}

const toLngLat = (p: LatLng) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]

/* ------------------------------------------------------------------ */
/* API publique                                                         */
/* ------------------------------------------------------------------ */

/** Boucle générée automatiquement par ORS (`options.round_trip`). */
export function fetchRoundTrip(start: LatLng, lengthM: number, seed: number, signal?: AbortSignal) {
  return postDirections(
    {
      coordinates: [toLngLat(start)],
      options: {
        round_trip: { length: Math.round(lengthM), points: ROUND_TRIP_POINTS, seed },
      },
      elevation: true,
      instructions: false,
    },
    signal,
  )
}

/** Itinéraire piéton passant par les points donnés, dans l'ordre (boucle fermée si le dernier = le premier). */
export function fetchRouteThrough(points: LatLng[], signal?: AbortSignal, { elevation = true } = {}) {
  return postDirections(
    {
      coordinates: points.map(toLngLat),
      elevation,
      instructions: false,
    },
    signal,
  )
}

export interface LoopResult {
  route: RouteResult
  /** Graine réellement utilisée (peut différer de celle demandée si un tracé aberrant a été écarté). */
  seed: number
}

/**
 * Génère une boucle proche de la distance cible (au plus `MAX_ATTEMPTS` appels) :
 * - ORS renvoie en général 10 à 20 % de moins que `length` → on corrige la longueur demandée ;
 * - un tracé aberrant (×2 à ×10) dépend de la graine → on passe à la graine suivante.
 * Le meilleur résultat obtenu est conservé.
 */
export async function generateLoop(
  start: LatLng,
  targetM: number,
  seed: number,
  signal?: AbortSignal,
  onAttempt?: (attempt: number, max: number) => void,
): Promise<LoopResult> {
  let requested = targetM
  let currentSeed = seed
  let best: LoopResult | null = null
  let bestError = Number.POSITIVE_INFINITY

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onAttempt?.(attempt, MAX_ATTEMPTS)
    let route: RouteResult
    try {
      route = await fetchRoundTrip(start, requested, currentSeed, signal)
    } catch (e) {
      // Si un essai de correction échoue (quota…), on garde le meilleur résultat déjà obtenu.
      if (best && !isAbortError(e)) break
      throw e
    }
    const ratio = route.distance / targetM
    const error = Math.abs(ratio - 1)
    if (error < bestError) {
      best = { route, seed: currentSeed }
      bestError = error
    }
    if (error <= DISTANCE_TOLERANCE || route.distance <= 0) break
    if (ratio > OUTLIER_HIGH || ratio < OUTLIER_LOW) {
      currentSeed = (currentSeed + 1) % SEED_RANGE
    } else {
      requested = clamp(requested / clamp(ratio, 0.6, 1.6), 300, targetM * 2)
    }
  }

  return best as LoopResult
}

/** Écart relatif au-delà duquel on prévient l'utilisateur que la boucle est loin de la cible. */
export const LARGE_DEVIATION = 0.5
