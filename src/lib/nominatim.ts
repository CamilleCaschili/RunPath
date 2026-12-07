import type { LatLng } from '../types'

/**
 * Géocodage gratuit via Nominatim (OpenStreetMap).
 * Politique d'usage : 1 requête/seconde max, pas d'autocomplétion, attribution OSM.
 * → recherches uniquement à la validation du formulaire + file d'attente qui espace les appels.
 * https://operations.osmfoundation.org/policies/nominatim/
 */
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org'
const MIN_INTERVAL_MS = 1100

export interface GeocodeResult extends LatLng {
  id: string
  label: string
  detail: string
}

interface NominatimAddress {
  house_number?: string
  road?: string
  pedestrian?: string
  footway?: string
  path?: string
  neighbourhood?: string
  suburb?: string
  village?: string
  town?: string
  city?: string
  municipality?: string
  hamlet?: string
  postcode?: string
}

interface NominatimPlace {
  place_id: number
  lat: string
  lon: string
  name?: string
  display_name: string
  address?: NominatimAddress
}

let queue: Promise<unknown> = Promise.resolve()
let lastCall = 0

/** Sérialise les appels et garantit ≥ 1,1 s entre deux requêtes. */
function scheduled<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastCall = Date.now()
    return task()
  })
  queue = run.catch(() => undefined)
  return run
}

async function getJson<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const url = `${NOMINATIM_URL}${path}?${new URLSearchParams({ format: 'jsonv2', 'accept-language': 'fr', ...params })}`
  return scheduled(async () => {
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`Nominatim ${res.status}`)
    return (await res.json()) as T
  })
}

function shortLabel(place: NominatimPlace): { label: string; detail: string } {
  const a = place.address ?? {}
  const street = [a.house_number, a.road ?? a.pedestrian ?? a.footway ?? a.path].filter(Boolean).join(' ')
  const locality = a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet ?? a.suburb
  const first = place.name || street || place.display_name.split(',')[0]
  const parts = [first, street !== first ? street : '', locality].filter(Boolean) as string[]
  const label = [...new Set(parts)].slice(0, 2).join(', ')
  return { label, detail: place.display_name }
}

export async function searchAddress(
  query: string,
  options: { viewbox?: [number, number, number, number]; signal?: AbortSignal } = {},
): Promise<GeocodeResult[]> {
  const params: Record<string, string> = { q: query, limit: '5', addressdetails: '1' }
  // Favorise (sans l'imposer) les résultats proches de la zone affichée.
  if (options.viewbox) params.viewbox = options.viewbox.map((v) => v.toFixed(5)).join(',')
  const places = await getJson<NominatimPlace[]>('/search', params, options.signal)
  return places.map((p) => ({
    id: String(p.place_id),
    lat: Number(p.lat),
    lng: Number(p.lon),
    ...shortLabel(p),
  }))
}

/** Adresse lisible d'un point (ou null si introuvable / erreur réseau). */
export async function reverseGeocode(p: LatLng, signal?: AbortSignal): Promise<string | null> {
  try {
    const place = await getJson<NominatimPlace & { error?: string }>(
      '/reverse',
      { lat: p.lat.toFixed(6), lon: p.lng.toFixed(6), zoom: '17', addressdetails: '1' },
      signal,
    )
    if (place.error || !place.display_name) return null
    return shortLabel(place).label
  } catch {
    return null
  }
}
