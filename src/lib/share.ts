import type { LatLng } from '../types'

/*
 * Lien de partage d'une boucle (ordi → téléphone par QR code, ou message).
 * Tout tient dans le fragment de l'URL, sans serveur :
 *   https://…/#boucle=5;48.8566,2.3522;48.85524,2.366;…
 *   distance cible (km) ; départ ; étapes Google Maps (vérifiées).
 * Le téléphone recalcule l'itinéraire passant par ces étapes (1 appel ORS) : c'est
 * exactement le trajet que Google Maps suivra.
 */

const KEY = 'boucle'
/** Au-delà, ce n'est pas un lien produit par RunPath. */
const MAX_STOPS = 25

export interface SharedLoop {
  targetKm: number
  start: LatLng
  stops: LatLng[]
}

/** 5 décimales ≈ 1 m, zéros inutiles retirés pour un QR code plus simple. */
const num = (v: number) => String(Number(v.toFixed(5)))
const fmt = (p: LatLng) => `${num(p.lat)},${num(p.lng)}`

export function buildShareUrl(base: string, loop: SharedLoop): string {
  const parts = [num(loop.targetKm), fmt(loop.start), ...loop.stops.map(fmt)]
  return `${base.split('#')[0]}#${KEY}=${parts.join(';')}`
}

function parsePoint(s: string): LatLng | null {
  const m = s.split(',')
  if (m.length !== 2) return null
  const lat = Number(m[0])
  const lng = Number(m[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

/** Lit une boucle partagée dans un lien complet ou un fragment (`#boucle=…`). `null` sinon. */
export function parseShareUrl(text: string): SharedLoop | null {
  const hash = text.includes('#') ? text.slice(text.indexOf('#') + 1) : ''
  let value: string | null
  try {
    value = new URLSearchParams(hash).get(KEY)
  } catch {
    return null
  }
  if (!value) return null
  const parts = value.split(';')
  if (parts.length < 3 || parts.length > MAX_STOPS + 2) return null
  const targetKm = Number(parts[0])
  if (!Number.isFinite(targetKm) || targetKm <= 0) return null
  const points = parts.slice(1).map(parsePoint)
  if (points.some((p) => p === null)) return null
  const [start, ...stops] = points as LatLng[]
  return { targetKm, start, stops }
}

/** Retire la boucle partagée de l'adresse (un rechargement ne doit pas la réimporter). */
export function clearShareFromLocation() {
  if (!window.location.hash) return
  history.replaceState(history.state, '', window.location.pathname + window.location.search)
}
