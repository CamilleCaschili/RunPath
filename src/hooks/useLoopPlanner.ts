import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditMode, LatLng, RouteResult, StartPoint, Waypoint } from '../types'
import {
  bestInsertionIndex,
  clamp,
  cumulativeDistances,
  haversine,
  pointAtDistance,
  samePoint,
  selectShapeDistances,
  waypointCountForDistance,
} from '../lib/geo'
import { fetchRouteThrough, generateLoop, hasOrsKey, isAbortError, LARGE_DEVIATION, SEED_RANGE } from '../lib/ors'
import { GOOGLE_MAX_WAYPOINTS, GOOGLE_SHAPE_OPTIONS } from '../lib/googleMaps'
import { planGoogleWaypoints, type RouteThrough } from '../lib/googlePlan'
import { reverseGeocode } from '../lib/nominatim'
import { clearShareFromLocation, parseShareUrl, type SharedLoop } from '../lib/share'
import { getCurrentPosition } from '../lib/browser'
import * as storage from '../lib/storage'

export const MIN_KM = 0.5
export const MAX_KM = 42
export const DEFAULT_KM = 5
export const MAX_MANUAL_WAYPOINTS = 25
/** Délai avant recalcul après une modification (regroupe les éditions rapides, ménage le quota ORS). */
const RECALC_DELAY_MS = 400
/** Au-delà, on abandonne la vérification des étapes Google (lien de repli, jamais bloqué). */
const GOOGLE_CHECK_TIMEOUT_MS = 15_000

let uid = 0
const newId = () => `wp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${++uid}`
const toWaypoint = (p: LatLng): Waypoint => ({ id: newId(), lat: p.lat, lng: p.lng })
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inattendue.')
const routeThrough: RouteThrough = async (points, signal) =>
  (await fetchRouteThrough(points, signal, { elevation: false })).coords

/** Étapes transmises à Google Maps pour une boucle donnée. */
export interface GooglePlanState {
  /** Boucle pour laquelle ces étapes ont été choisies (comparée par identité). */
  route: RouteResult
  points: LatLng[]
  /** Part de la boucle suivie par le plus court chemin entre les étapes (null = non vérifié). */
  fidelity: number | null
}

interface StartOptions {
  /** Libellé affiché (sinon un libellé provisoire, remplacé par l'adresse via Nominatim). */
  label?: string
  /** Centrer la carte sur le nouveau départ. */
  recenter?: boolean
}

/**
 * État et logique métier de l'application : point de départ, distance cible, génération
 * automatique (round_trip ORS), édition manuelle des waypoints avec recalcul automatique.
 */
export function useLoopPlanner() {
  const hasKey = hasOrsKey()

  const [initial] = useState(() => ({
    /** Boucle reçue par lien (QR code scanné avec l'appareil photo, message…). */
    shared: parseShareUrl(window.location.href),
    session: storage.loadSession(),
    favorite: storage.loadFavorite(),
    targetKm: clamp(storage.loadTargetKm(DEFAULT_KM), MIN_KM, MAX_KM),
  }))

  const [start, setStart] = useState<StartPoint | null>(initial.session?.start ?? initial.favorite)
  const [favorite, setFavorite] = useState<StartPoint | null>(initial.favorite)
  const [targetKm, setTargetKm] = useState(initial.targetKm)
  const [seed, setSeed] = useState(() => initial.session?.seed ?? Math.floor(Math.random() * SEED_RANGE))
  const [waypoints, setWaypoints] = useState<Waypoint[]>(initial.session?.waypoints ?? [])
  const [route, setRoute] = useState<RouteResult | null>(initial.session?.route ?? null)
  const [mode, setModeState] = useState<EditMode>('auto')
  const [loading, setLoading] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Incrémenté quand la carte doit cadrer la boucle / centrer le départ. */
  const [fitRequest, setFitRequest] = useState(initial.session?.route ? 1 : 0)
  const [centerRequest, setCenterRequest] = useState(0)
  const [googlePlan, setGooglePlan] = useState<GooglePlanState | null>(null)
  const [checkingGoogle, setCheckingGoogle] = useState(false)

  // Valeurs courantes accessibles depuis les callbacks (évite les closures périmées pendant les drags).
  const live = useRef({ start, waypoints, targetKm, seed, mode })
  useLayoutEffect(() => {
    live.current = { start, waypoints, targetKm, seed, mode }
  })

  /* ---------------- Gestion des requêtes (annulation des réponses périmées) ---------------- */

  const request = useRef<{ id: number; ctrl: AbortController | null }>({ id: 0, ctrl: null })
  const timer = useRef<number | undefined>(undefined)

  const invalidate = useCallback(() => {
    window.clearTimeout(timer.current)
    request.current.ctrl?.abort()
    request.current = { id: request.current.id + 1, ctrl: null }
    setCheckingGoogle(false)
    return request.current.id
  }, [])

  const begin = useCallback(() => {
    const id = invalidate()
    const ctrl = new AbortController()
    request.current.ctrl = ctrl
    return { signal: ctrl.signal, isCurrent: () => request.current.id === id }
  }, [invalidate])

  type Request = ReturnType<typeof begin>

  /* ---------------- Étapes Google Maps vérifiées ---------------- */

  /**
   * Choisit les étapes Google Maps de `result` et vérifie avec ORS que le plus court chemin
   * entre elles suit la boucle (voir googlePlan.ts). En mode auto, ces étapes deviennent les
   * points de passage affichés (et éditables avec « Ajuster »).
   */
  const verifyGoogle = useCallback(
    async (req: Request, result: RouteResult, initialDists: number[], adoptAsWaypoints: boolean) => {
      const ctrl = new AbortController()
      const abort = () => ctrl.abort()
      req.signal.addEventListener('abort', abort)
      const timeout = window.setTimeout(abort, GOOGLE_CHECK_TIMEOUT_MS)
      setCheckingGoogle(true)
      try {
        const plan = await planGoogleWaypoints(result.coords, initialDists, routeThrough, { signal: ctrl.signal })
        if (!req.isCurrent()) return
        if (adoptAsWaypoints) {
          const pts = plan.points.map(toWaypoint)
          live.current.waypoints = pts
          setWaypoints(pts)
        }
        setGooglePlan({ route: result, points: plan.points, fidelity: plan.fidelity })
      } catch {
        // Annulation (nouvelle boucle) ou délai dépassé : le lien de repli reste utilisable.
      } finally {
        window.clearTimeout(timeout)
        req.signal.removeEventListener('abort', abort)
        if (req.isCurrent()) setCheckingGoogle(false)
      }
    },
    [],
  )

  /* ---------------- Génération automatique ---------------- */

  const generate = useCallback(
    async (s: StartPoint, km: number, sd: number) => {
      if (!hasKey) return // bandeau permanent affiché par l'UI
      const req = begin()
      setError(null)
      setLoading('Calcul de la boucle…')
      try {
        const { route: result, seed: usedSeed } = await generateLoop(s, km * 1000, sd, req.signal, (attempt, max) => {
          if (attempt > 1 && req.isCurrent()) setLoading(`Ajustement de la distance… (${attempt}/${max})`)
        })
        if (!req.isCurrent()) return
        const dists = selectShapeDistances(result.coords, waypointCountForDistance(km))
        const cum = cumulativeDistances(result.coords)
        const pts = dists.map((d) => toWaypoint(pointAtDistance(result.coords, cum, d)))
        live.current.waypoints = pts
        if (usedSeed !== live.current.seed) {
          live.current.seed = usedSeed
          setSeed(usedSeed)
        }
        setRoute(result)
        setWaypoints(pts)
        setFitRequest((n) => n + 1)
        if (Math.abs(result.distance / (km * 1000) - 1) > LARGE_DEVIATION) {
          setError(
            'La boucle obtenue s’écarte fortement de la distance cible. Essayez «\u00a0Nouvelle variante\u00a0» ou déplacez légèrement le départ.',
          )
        }
        // La boucle s'affiche tout de suite ; les étapes Google sont vérifiées ensuite.
        setLoading(null)
        await verifyGoogle(req, result, dists, true)
      } catch (e) {
        if (!req.isCurrent() || isAbortError(e)) return
        setError(errorMessage(e))
      } finally {
        if (req.isCurrent()) setLoading(null)
      }
    },
    [begin, hasKey, verifyGoogle],
  )

  /* ---------------- Recalcul via les waypoints (mode manuel) ---------------- */

  const recalc = useCallback(
    async (s: StartPoint, wps: Waypoint[], { fit = false } = {}) => {
      const req = begin()
      setError(null)
      setLoading('Recalcul de l’itinéraire…')
      try {
        const result = await fetchRouteThrough([s, ...wps, s], req.signal)
        if (!req.isCurrent()) return
        setRoute(result)
        if (fit) setFitRequest((n) => n + 1)

        // Recale chaque marqueur sur le chemin réellement emprunté (point « accroché » par ORS),
        // pour que Google Maps reçoive des points situés sur des voies praticables.
        const idx = result.wayPointIndices
        const current = live.current.waypoints
        const unchanged = current.length === wps.length && current.every((w, i) => w.id === wps[i].id)
        if (unchanged && idx.length === wps.length + 2) {
          let moved = false
          const snapped = current.map((w, i) => {
            const p = result.coords[idx[i + 1]]
            if (!p || haversine(w, p) < 2) return w
            moved = true
            return { ...w, lat: p.lat, lng: p.lng }
          })
          if (moved) {
            live.current.waypoints = snapped
            setWaypoints(snapped)
          }
        }

        // ≤ 9 points : Google reçoit exactement les points qui ont servi au calcul (suivi garanti
        // côté ORS). Au-delà, il faut choisir 9 étapes et vérifier qu'elles suffisent.
        const finalWps = live.current.waypoints
        if (finalWps.length <= GOOGLE_MAX_WAYPOINTS) {
          setGooglePlan({ route: result, points: finalWps, fidelity: 1 })
        } else {
          setLoading(null)
          const dists = selectShapeDistances(result.coords, GOOGLE_MAX_WAYPOINTS, GOOGLE_SHAPE_OPTIONS)
          await verifyGoogle(req, result, dists, false)
        }
      } catch (e) {
        if (!req.isCurrent() || isAbortError(e)) return
        setError(errorMessage(e))
      } finally {
        if (req.isCurrent()) setLoading(null)
      }
    },
    [begin, verifyGoogle],
  )

  const scheduleRecalc = useCallback(
    (s: StartPoint, wps: Waypoint[]) => {
      invalidate()
      if (!hasKey) return
      if (wps.length === 0) {
        setRoute(null)
        setLoading(null)
        return
      }
      setLoading('Recalcul de l’itinéraire…')
      timer.current = window.setTimeout(() => void recalc(s, wps), RECALC_DELAY_MS)
    },
    [hasKey, invalidate, recalc],
  )

  /* ---------------- Point de départ ---------------- */

  const resolveLabel = useCallback(async (p: LatLng) => {
    const label = await reverseGeocode(p)
    if (label) setStart((cur) => (cur && samePoint(cur, p, 0.5) ? { ...cur, label } : cur))
  }, [])

  const setStartPoint = useCallback(
    (p: LatLng, { label, recenter }: StartOptions = {}) => {
      const s: StartPoint = { lat: p.lat, lng: p.lng, label: label ?? 'Point sélectionné' }
      live.current.start = s
      live.current.waypoints = []
      setStart(s)
      setWaypoints([])
      setRoute(null)
      if (recenter) setCenterRequest((n) => n + 1)
      void generate(s, live.current.targetKm, live.current.seed)
      if (!label) void resolveLabel(s)
    },
    [generate, resolveLabel],
  )

  /** Déplacement du marqueur de départ (mode manuel) : on garde les waypoints et on recalcule. */
  const moveStart = useCallback(
    (p: LatLng) => {
      const { waypoints: wps } = live.current
      if (wps.length === 0) {
        setStartPoint(p)
        return
      }
      const s: StartPoint = { lat: p.lat, lng: p.lng, label: 'Point sélectionné' }
      live.current.start = s
      setStart(s)
      scheduleRecalc(s, wps)
      void resolveLabel(s)
    },
    [resolveLabel, scheduleRecalc, setStartPoint],
  )

  const locate = useCallback(async () => {
    setLocating(true)
    setError(null)
    try {
      const p = await getCurrentPosition()
      setStartPoint(p, { recenter: true })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLocating(false)
    }
  }, [setStartPoint])

  /* ---------------- Favori ---------------- */

  const saveAsFavorite = useCallback(() => {
    const s = live.current.start
    if (!s) return
    storage.saveFavorite(s)
    setFavorite(s)
  }, [])

  const removeFavorite = useCallback(() => {
    storage.saveFavorite(null)
    setFavorite(null)
  }, [])

  const goToFavorite = useCallback(() => {
    if (favorite) setStartPoint(favorite, { label: favorite.label, recenter: true })
  }, [favorite, setStartPoint])

  /* ---------------- Distance & variantes ---------------- */

  const changeTarget = useCallback(
    (km: number) => {
      const value = Math.round(clamp(km, MIN_KM, MAX_KM) * 10) / 10
      live.current.targetKm = value
      setTargetKm(value)
      storage.saveTargetKm(value)
      const s = live.current.start
      if (s) void generate(s, value, live.current.seed)
    },
    [generate],
  )

  const newVariant = useCallback(() => {
    const s = live.current.start
    if (!s) return
    const next = (live.current.seed + 1) % SEED_RANGE
    live.current.seed = next
    setSeed(next)
    void generate(s, live.current.targetKm, next)
  }, [generate])

  /* ---------------- Édition manuelle ---------------- */

  const setMode = useCallback((m: EditMode) => {
    live.current.mode = m
    setModeState(m)
  }, [])

  const commitWaypoints = useCallback(
    (next: Waypoint[]) => {
      const s = live.current.start
      if (!s) return
      live.current.waypoints = next
      setWaypoints(next)
      scheduleRecalc(s, next)
    },
    [scheduleRecalc],
  )

  const addWaypoint = useCallback(
    (p: LatLng) => {
      const { start: s, waypoints: wps } = live.current
      if (!s) return
      if (wps.length >= MAX_MANUAL_WAYPOINTS) {
        setError(`Maximum ${MAX_MANUAL_WAYPOINTS} points de passage.`)
        return
      }
      const i = bestInsertionIndex(s, wps, p)
      commitWaypoints([...wps.slice(0, i), toWaypoint(p), ...wps.slice(i)])
    },
    [commitWaypoints],
  )

  const moveWaypoint = useCallback(
    (id: string, p: LatLng) => {
      commitWaypoints(live.current.waypoints.map((w) => (w.id === id ? { ...w, lat: p.lat, lng: p.lng } : w)))
    },
    [commitWaypoints],
  )

  const removeWaypoint = useCallback(
    (id: string) => {
      commitWaypoints(live.current.waypoints.filter((w) => w.id !== id))
    },
    [commitWaypoints],
  )

  /* ---------------- Boucle partagée ---------------- */

  /**
   * Ouvre une boucle reçue d'un autre appareil : mêmes départ et étapes. L'itinéraire passant
   * par ces étapes est recalculé (1 appel ORS) ; ce sont aussi les étapes du guidage.
   */
  const importLoop = useCallback(
    (shared: SharedLoop) => {
      const s: StartPoint = { ...shared.start, label: 'Départ partagé' }
      const km = Math.round(clamp(shared.targetKm, MIN_KM, MAX_KM) * 10) / 10
      const wps = shared.stops.slice(0, MAX_MANUAL_WAYPOINTS).map(toWaypoint)
      live.current = { ...live.current, start: s, waypoints: wps, targetKm: km, mode: 'auto' }
      setStart(s)
      setTargetKm(km)
      storage.saveTargetKm(km)
      setWaypoints(wps)
      setRoute(null)
      setModeState('auto')
      setCenterRequest((n) => n + 1)
      invalidate()
      if (hasKey) void recalc(s, wps, { fit: true })
      void resolveLabel(s)
    },
    [hasKey, invalidate, recalc, resolveLabel],
  )

  /** Lien ou texte d'un QR code : `false` si ce n'est pas une boucle RunPath. */
  const importLink = useCallback(
    (text: string) => {
      const shared = parseShareUrl(text)
      if (shared) importLoop(shared)
      return shared !== null
    },
    [importLoop],
  )

  // Lien ouvert dans un onglet RunPath déjà ouvert : seul le fragment change.
  useEffect(() => {
    const onHashChange = () => {
      if (importLink(window.location.href)) clearShareFromLocation()
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [importLink])

  /* ---------------- Effets ---------------- */

  // Sauvegarde de la dernière boucle (retour depuis Google Maps, rechargement de page…).
  const pendingSave = useRef<(() => void) | null>(null)
  useEffect(() => {
    const save = () => {
      pendingSave.current = null
      storage.saveSession(start ? { start, waypoints, route, seed } : null)
    }
    pendingSave.current = save
    const t = window.setTimeout(save, 400)
    return () => window.clearTimeout(t)
  }, [start, waypoints, route, seed])

  // Départ vers Google Maps (ou rechargement) juste après un changement : on enregistre tout de
  // suite, iOS peut suspendre la page avant la fin du délai.
  useEffect(() => {
    const flush = () => pendingSave.current?.()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  // Au premier affichage : boucle partagée par lien, sinon boucle automatique autour du favori
  // s'il n'y a pas de session.
  useEffect(() => {
    if (initial.shared) {
      importLoop(initial.shared)
      clearShareFromLocation()
      return
    }
    const s = live.current.start
    if (s && !initial.session?.route && hasKey) void generate(s, live.current.targetKm, live.current.seed)
  }, [generate, hasKey, importLoop, initial])

  useEffect(() => () => void invalidate(), [invalidate])

  return {
    hasKey,
    start,
    favorite,
    targetKm,
    waypoints,
    route,
    googlePlan,
    checkingGoogle,
    mode,
    loading,
    locating,
    error,
    fitRequest,
    centerRequest,
    actions: {
      setStartPoint,
      moveStart,
      locate,
      saveAsFavorite,
      removeFavorite,
      goToFavorite,
      changeTarget,
      newVariant,
      setMode,
      addWaypoint,
      moveWaypoint,
      removeWaypoint,
      importLink,
      requestFit: () => setFitRequest((n) => n + 1),
      clearError: () => setError(null),
    },
  }
}

export type LoopPlanner = ReturnType<typeof useLoopPlanner>
