import type { LatLng, RouteResult, StartPoint, Waypoint } from '../types'

/** Accès localStorage tolérant (navigation privée Safari, quota plein…). */
const KEYS = {
  favorite: 'runpath:favorite',
  targetKm: 'runpath:targetKm',
  darkMap: 'runpath:darkMap',
  session: 'runpath:session',
  guide: 'runpath:guide',
} as const

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* stockage indisponible : on ignore */
  }
}

const isLatLng = (v: unknown): v is LatLng =>
  typeof v === 'object' &&
  v !== null &&
  Number.isFinite((v as LatLng).lat) &&
  Number.isFinite((v as LatLng).lng) &&
  Math.abs((v as LatLng).lat) <= 90 &&
  Math.abs((v as LatLng).lng) <= 180

const isStartPoint = (v: unknown): v is StartPoint => isLatLng(v) && typeof (v as StartPoint).label === 'string'

/* Point de départ favori */
export const loadFavorite = (): StartPoint | null => {
  const v = read<unknown>(KEYS.favorite)
  return isStartPoint(v) ? v : null
}
export const saveFavorite = (p: StartPoint | null) => write(KEYS.favorite, p)

/* Distance cible */
export const loadTargetKm = (fallback: number): number => {
  const v = read<unknown>(KEYS.targetKm)
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback
}
export const saveTargetKm = (km: number) => write(KEYS.targetKm, km)

/* Thème de carte */
export const loadDarkMap = (): boolean => read<boolean>(KEYS.darkMap) ?? true
export const saveDarkMap = (dark: boolean) => write(KEYS.darkMap, dark)

/* Dernière boucle (restaurée au retour depuis Google Maps / rechargement) */
export interface SavedSession {
  start: StartPoint
  waypoints: Waypoint[]
  route: RouteResult | null
  seed: number
}

export function loadSession(): SavedSession | null {
  const v = read<SavedSession>(KEYS.session)
  if (!v || !isStartPoint(v.start) || !Array.isArray(v.waypoints) || !v.waypoints.every(isLatLng)) return null
  if (v.route && (!Array.isArray(v.route.coords) || !v.route.coords.every(isLatLng))) return null
  return { ...v, seed: Number.isInteger(v.seed) ? v.seed : 0 }
}
export const saveSession = (s: SavedSession | null) => write(KEYS.session, s)

/* Guidage étape par étape en cours (survit au retour depuis Google Maps) */
export interface SavedGuide {
  /** Destinations successives : les étapes, puis le départ. */
  stops: LatLng[]
  /** Index de l'étape vers laquelle Google Maps guide en ce moment. */
  current: number
  startedAt: number
}

/** Au-delà, un guidage resté ouvert est oublié (sortie terminée depuis longtemps). */
const GUIDE_TTL_MS = 8 * 3600_000

export function loadGuide(): SavedGuide | null {
  const v = read<SavedGuide>(KEYS.guide)
  if (!v || !Array.isArray(v.stops) || v.stops.length < 2 || !v.stops.every(isLatLng)) return null
  if (!Number.isInteger(v.current) || v.current < 0 || v.current >= v.stops.length) return null
  if (typeof v.startedAt !== 'number' || !(Date.now() - v.startedAt < GUIDE_TTL_MS)) return null
  return v
}
export const saveGuide = (g: SavedGuide | null) => write(KEYS.guide, g)
