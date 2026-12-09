import type { LatLng } from '../types'
import { cumulativeDistances, pointAtDistance, resample } from './geo'
import { GOOGLE_MAX_WAYPOINTS } from './googleMaps'

/*
 * Choix des étapes envoyées à Google Maps.
 *
 * Google Maps ne sait pas suivre un tracé : il relie les étapes par le chemin le plus court.
 * On cherche donc des étapes telles que le plus court chemin départ → étapes → départ
 * retombe sur la boucle de RunPath. On le vérifie avec OpenRouteService (même logique de
 * plus court chemin piéton) et, là où le chemin « coupe », on ajoute une étape au milieu
 * du tronçon manqué.
 */

/** Au-delà de cette distance (m) du tracé, un point est considéré hors tracé. */
const TOLERANCE_M = 25
/** Pas d'échantillonnage pour la comparaison (m). */
const STEP_M = 10
/** Écarts plus courts ignorés (traversée de place, trottoir d'en face…). */
const MIN_STRETCH_M = 60
/** Distance minimale entre deux étapes (ou avec le départ), en m le long du tracé. */
const MIN_GAP_M = 40

const M_PER_DEG = (6_371_008.8 * Math.PI) / 180

type XY = [number, number]

/** Projection plane locale (m), largement assez précise à l'échelle d'une boucle de course. */
function projection(origin: LatLng) {
  const kx = M_PER_DEG * Math.cos((origin.lat * Math.PI) / 180)
  return (p: LatLng): XY => [(p.lng - origin.lng) * kx, (p.lat - origin.lat) * M_PER_DEG]
}

/** Index spatial des segments d'une polyligne : « ce point est-il à moins de `tol` m ? ». */
class SegmentGrid {
  private readonly cells = new Map<number, number[]>()
  private readonly pts: XY[]
  private readonly size: number

  constructor(pts: XY[], size: number) {
    this.pts = pts
    this.size = size
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const x0 = Math.floor(Math.min(ax, bx) / size)
      const x1 = Math.floor(Math.max(ax, bx) / size)
      const y0 = Math.floor(Math.min(ay, by) / size)
      const y1 = Math.floor(Math.max(ay, by) / size)
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const key = this.key(cx, cy)
          const list = this.cells.get(key)
          if (list) list.push(i)
          else this.cells.set(key, [i])
        }
      }
    }
  }

  private key(cx: number, cy: number) {
    return (cx + 1_000_000) * 2_000_000 + (cy + 1_000_000)
  }

  /** Vrai si un segment passe à moins de `tol` (≤ taille de cellule) du point. */
  near([x, y]: XY, tol: number): boolean {
    const cx = Math.floor(x / this.size)
    const cy = Math.floor(y / this.size)
    const tol2 = tol * tol
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(cx + dx, cy + dy))
        if (!list) continue
        for (const i of list) {
          if (segmentDist2(x, y, this.pts[i], this.pts[i + 1]) <= tol2) return true
        }
      }
    }
    return false
  }
}

function segmentDist2(x: number, y: number, [ax, ay]: XY, [bx, by]: XY): number {
  const vx = bx - ax
  const vy = by - ay
  const len2 = vx * vx + vy * vy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2)) : 0
  const dx = ax + t * vx - x
  const dy = ay + t * vy - y
  return dx * dx + dy * dy
}

export interface Stretch {
  /** Abscisses (m) de début et de fin du tronçon, le long du tracé de référence. */
  from: number
  to: number
}

export interface RouteComparison {
  /** Tronçons de la boucle que l'autre itinéraire ne suit pas. */
  missed: Stretch[]
  missedLength: number
  /** Longueur de l'autre itinéraire en dehors de la boucle (raccourcis, détours). */
  extraLength: number
  /** Longueur de la boucle de référence (m). */
  total: number
}

/** Tronçons de `a` situés à plus de `TOLERANCE_M` de `b`. */
function offStretches(a: LatLng[], b: LatLng[], project: (p: LatLng) => XY): { stretches: Stretch[]; total: number } {
  const cum = cumulativeDistances(a)
  const total = cum[cum.length - 1]
  if (total < 1 || b.length < 2) return { stretches: [], total }
  const grid = new SegmentGrid(b.map(project), Math.max(TOLERANCE_M, 50))
  const segments = Math.min(6000, Math.max(2, Math.ceil(total / STEP_M)))
  const { points, dist } = resample(a, segments)
  const step = total / segments

  const stretches: Stretch[] = []
  let runStart = -1
  const close = (endIdx: number) => {
    const from = Math.max(0, dist[runStart] - step / 2)
    const to = Math.min(total, dist[endIdx] + step / 2)
    if (to - from >= MIN_STRETCH_M) stretches.push({ from, to })
    runStart = -1
  }
  for (let i = 0; i < points.length; i++) {
    const off = !grid.near(project(points[i]), TOLERANCE_M)
    if (off && runStart < 0) runStart = i
    else if (!off && runStart >= 0) close(i - 1)
  }
  if (runStart >= 0) close(points.length - 1)
  return { stretches, total }
}

/** Compare une boucle de référence à un autre itinéraire (dans les deux sens). */
export function compareRoutes(reference: LatLng[], other: LatLng[]): RouteComparison {
  const project = projection(reference[0])
  const { stretches: missed, total } = offStretches(reference, other, project)
  const extra = offStretches(other, reference, project).stretches
  const len = (list: Stretch[]) => list.reduce((s, x) => s + x.to - x.from, 0)
  return { missed, missedLength: len(missed), extraLength: len(extra), total }
}

export interface GooglePlan {
  /** Étapes à transmettre à Google Maps, dans l'ordre. */
  points: LatLng[]
  /**
   * Part de la boucle (0–1) suivie par le plus court chemin entre les étapes,
   * mesurée avec OpenRouteService. `null` si la vérification n'a pas pu être faite.
   */
  fidelity: number | null
}

/** Itinéraire piéton passant par les points donnés (coordonnées seules). */
export type RouteThrough = (points: LatLng[], signal?: AbortSignal) => Promise<LatLng[]>

interface PlanOptions {
  max?: number
  /** Nombre maximal d'appels pour compléter les étapes (quota gratuit ORS). */
  maxChecks?: number
  /** Nombre maximal d'appels pour retirer les étapes superflues (0 = on n'en retire pas). */
  pruneChecks?: number
  signal?: AbortSignal
}

const isAbort = (e: unknown, signal?: AbortSignal) =>
  signal?.aborted || (e instanceof Error && (e.name === 'AbortError' || (e as { kind?: string }).kind === 'aborted'))

/** Vérification d'un ensemble d'étapes ; `null` si elle n'a pas pu être faite (quota, réseau…). */
type Check = (set: number[]) => Promise<RouteComparison | null>

const isExact = (cmp: RouteComparison) => cmp.missedLength === 0 && cmp.extraLength === 0

/**
 * Cherche des étapes (≤ `max`) dont le plus court chemin reproduit la boucle `route`
 * (départ = premier et dernier point). Part des abscisses `initial` (m le long du tracé),
 * vérifie avec `routeThrough`, ajoute une étape au milieu de chaque tronçon manqué et,
 * au-delà de `max`, retire l'étape dont l'absence crée le plus court tronçon.
 * Si la boucle est reproduite exactement, retire ensuite les étapes superflues : chacune
 * est un arrêt pour le coureur dans Google Maps.
 * Renvoie la meilleure solution vérifiée (ou les étapes initiales si la vérification échoue).
 */
export async function planGoogleWaypoints(
  route: LatLng[],
  initial: number[],
  routeThrough: RouteThrough,
  { max = GOOGLE_MAX_WAYPOINTS, maxChecks = 4, pruneChecks = 3, signal }: PlanOptions = {},
): Promise<GooglePlan> {
  const cum = cumulativeDistances(route)
  const total = cum[cum.length - 1]
  const start = route[0]
  const at = (d: number) => pointAtDistance(route, cum, d)

  const check: Check = async (set) => {
    try {
      return compareRoutes(route, await routeThrough([start, ...set.map(at), start], signal))
    } catch (e) {
      if (isAbort(e, signal)) throw e
      return null
    }
  }

  let set = normalize(initial, total).slice(0, max)
  let best: { set: number[]; score: number; fidelity: number } | null = null

  for (let i = 0; i < maxChecks; i++) {
    const cmp = await check(set)
    if (!cmp) break // on garde le meilleur résultat obtenu
    const score = cmp.missedLength + cmp.extraLength
    const fidelity = Math.max(0, Math.min(1, 1 - cmp.missedLength / Math.max(1, cmp.total)))
    if (!best || score < best.score - 1 || (Math.abs(score - best.score) <= 1 && set.length < best.set.length)) {
      best = { set, score, fidelity }
    }
    if (score === 0 || i === maxChecks - 1) break

    const next = refine(set, cmp.missed, total, max)
    if (next.length === set.length && next.every((d, j) => d === set[j])) break
    set = next
  }

  if (!best) return { points: set.map(at), fidelity: null }
  const chosen = best.score === 0 ? await prune(best.set, total, pruneChecks, check) : best.set
  return { points: chosen.map(at), fidelity: best.fidelity }
}

/**
 * Retire les étapes sans lesquelles le plus court chemin suit encore exactement la boucle.
 *
 * Les étapes retirées ensemble ne sont jamais voisines : chaque retrait fusionne deux tronçons
 * qui lui sont propres, et le plus court chemin d'un tronçon ne dépend que de ses extrémités.
 * Un seul appel juge donc plusieurs retraits à la fois ; ceux dont le tronçon fusionné manque
 * la boucle sont annulés. Seuls des ensembles vérifiés en entier sont renvoyés.
 */
async function prune(verified: number[], total: number, budget: number, check: Check): Promise<number[]> {
  let best = verified
  let set = verified
  let confirmed = true
  const keep = new Set<number>()

  for (let i = 0; i < budget; i++) {
    const last = i === budget - 1
    const candidates = last && !confirmed ? [] : removalCandidates(set, keep, total)
    if (candidates.length === 0 && confirmed) break

    const trial = set.filter((d) => !candidates.includes(d))
    const cmp = await check(trial)
    if (!cmp) break
    if (isExact(cmp)) {
      best = set = trial
      confirmed = true
      continue
    }
    if (candidates.length === 0) break // confirmation ratée : on garde le dernier ensemble vérifié

    const failed = candidates.filter((d) => {
      const j = set.indexOf(d)
      const from = j === 0 ? 0 : set[j - 1]
      const to = j === set.length - 1 ? total : set[j + 1]
      return cmp.missed.some((m) => m.to > from && m.from < to)
    })
    if (failed.length === 0) {
      // Écart qu'on ne sait pas attribuer (détour sans tronçon manqué) : on n'insiste pas.
      for (const d of candidates) keep.add(d)
      continue
    }
    for (const d of failed) keep.add(d)
    if (failed.length < candidates.length) {
      set = set.filter((d) => !candidates.includes(d) || failed.includes(d))
      confirmed = false
    }
  }
  return best
}

/** Étapes à tenter de retirer ensemble : jamais deux voisines, au moins une étape conservée. */
function removalCandidates(set: number[], keep: Set<number>, total: number): number[] {
  const order = set
    .map((d, i) => ({ d, i, leg: (i === set.length - 1 ? total : set[i + 1]) - (i === 0 ? 0 : set[i - 1]) }))
    .filter((c) => !keep.has(c.d))
    // Les plus courts tronçons fusionnés sont les plus susceptibles d'être déjà le plus court chemin.
    .sort((a, b) => a.leg - b.leg)
  const taken = new Set<number>()
  const out: number[] = []
  for (const c of order) {
    if (out.length >= set.length - 1) break
    if (taken.has(c.i - 1) || taken.has(c.i + 1)) continue
    taken.add(c.i)
    out.push(c.d)
  }
  return out
}

/** Trie, borne et dédoublonne des abscisses (écart minimal entre étapes et avec le départ). */
function normalize(dists: number[], total: number): number[] {
  const sorted = dists.filter((d) => d > MIN_GAP_M && d < total - MIN_GAP_M).sort((a, b) => a - b)
  const out: number[] = []
  for (const d of sorted) if (out.length === 0 || d - out[out.length - 1] >= MIN_GAP_M) out.push(d)
  return out
}

/** Ajoute une étape au milieu des tronçons manqués, puis retire les moins utiles au-delà de `max`. */
function refine(set: number[], missed: Stretch[], total: number, max: number): number[] {
  const added = [...missed]
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, max)
    .map((m) => (m.from + m.to) / 2)
  const next = normalize([...set, ...added], total)
  const isNew = (d: number) => added.includes(d)
  const legMissed = (from: number, to: number) => missed.some((m) => m.to > from && m.from < to)

  while (next.length > max) {
    let worst = -1
    let worstCost = Number.POSITIVE_INFINITY
    for (let i = 0; i < next.length; i++) {
      if (isNew(next[i])) continue
      const prev = i === 0 ? 0 : next[i - 1]
      const after = i === next.length - 1 ? total : next[i + 1]
      // On retire de préférence une étape entourée de tronçons déjà bien suivis,
      // et dont l'absence crée le tronçon le plus court (le moins ambigu).
      const cost = after - prev + (legMissed(prev, after) ? total : 0)
      if (cost < worstCost) {
        worstCost = cost
        worst = i
      }
    }
    if (worst < 0) worst = next.length - 1
    next.splice(worst, 1)
  }
  return next
}
