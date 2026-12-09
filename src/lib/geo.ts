import type { LatLng } from '../types'

const EARTH_RADIUS_M = 6_371_008.8
const toRad = (deg: number) => (deg * Math.PI) / 180

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** Distance orthodromique en mètres. */
export function haversine(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Distances cumulées (m) le long d'une polyligne. */
export function cumulativeDistances(coords: LatLng[]): number[] {
  const cum = new Array<number>(coords.length)
  cum[0] = 0
  for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1] + haversine(coords[i - 1], coords[i])
  return cum
}

export function pathLength(coords: LatLng[]): number {
  if (coords.length < 2) return 0
  const cum = cumulativeDistances(coords)
  return cum[cum.length - 1]
}

const lerp = (a: LatLng, b: LatLng, t: number): LatLng => ({
  lat: a.lat + (b.lat - a.lat) * t,
  lng: a.lng + (b.lng - a.lng) * t,
})

/**
 * Ré-échantillonne une polyligne en `segments` tronçons de même longueur.
 * Renvoie `segments + 1` points (le premier et le dernier sont les extrémités)
 * avec leur abscisse curviligne.
 */
export function resample(coords: LatLng[], segments: number): { points: LatLng[]; dist: number[] } {
  const cum = cumulativeDistances(coords)
  const total = cum[cum.length - 1]
  const points: LatLng[] = []
  const dist: number[] = []
  let j = 0
  for (let i = 0; i <= segments; i++) {
    const d = (total * i) / segments
    while (j < cum.length - 2 && cum[j + 1] < d) j++
    const segLen = cum[j + 1] - cum[j]
    const t = segLen > 0 ? clamp((d - cum[j]) / segLen, 0, 1) : 0
    points.push(lerp(coords[j], coords[j + 1], t))
    dist.push(d)
  }
  return { points, dist }
}

/** Point situé à l'abscisse `d` (m) le long de la polyligne (`cum` = distances cumulées). */
export function pointAtDistance(coords: LatLng[], cum: number[], d: number): LatLng {
  if (d <= 0) return coords[0]
  const last = coords.length - 1
  if (d >= cum[last]) return coords[last]
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= d) lo = mid
    else hi = mid
  }
  const segLen = cum[hi] - cum[lo]
  return lerp(coords[lo], coords[hi], segLen > 0 ? (d - cum[lo]) / segLen : 0)
}

/** Nombre de waypoints intermédiaires (4 à 7) selon la distance de la boucle. */
export function waypointCountForDistance(km: number): number {
  return clamp(Math.round(3 + km * 0.4), 4, 7)
}

interface ShapeOptions {
  /** Tronçon minimal entre deux points, en fraction de l'espacement moyen. */
  minRatio?: number
  /** Tronçon maximal entre deux points, en fraction de l'espacement moyen. */
  maxRatio?: number
}

/**
 * Choisit `count` points sur une boucle fermée (le 1er et le dernier point de `coords`
 * étant le départ) qui en conservent au mieux la forme.
 *
 * Programmation dynamique : on maximise la somme des cordes (lignes droites) entre points
 * consécutifs départ → p1 → … → pN → départ. Comme la longueur de l'itinéraire est fixe,
 * cela revient à minimiser l'écart entre le tracé réel et le polygone des waypoints :
 * les sommets des virages et le bout des allers-retours sont capturés, ce qui empêche
 * Google Maps de « couper » la boucle. Des contraintes d'espacement (en distance le long du
 * tracé) garantissent des points bien répartis.
 */
export function selectShapePoints(coords: LatLng[], count: number, options: ShapeOptions = {}): LatLng[] {
  const shape = shapeIndices(coords, count, options)
  return shape ? shape.indices.map((i) => shape.points[i]) : []
}

/** Comme `selectShapePoints`, mais renvoie l'abscisse (m, le long du tracé) de chaque point. */
export function selectShapeDistances(coords: LatLng[], count: number, options: ShapeOptions = {}): number[] {
  const shape = shapeIndices(coords, count, options)
  return shape ? shape.indices.map((i) => shape.dist[i]) : []
}

function shapeIndices(
  coords: LatLng[],
  count: number,
  { minRatio = 0.4, maxRatio = 1.8 }: ShapeOptions,
): { points: LatLng[]; dist: number[]; indices: number[] } | null {
  if (count <= 0 || coords.length < 2) return null
  const total = pathLength(coords)
  if (total < 1) return null

  const segments = clamp(Math.ceil(total / 15), 40, 240)
  const { points, dist } = resample(coords, segments)
  const last = points.length - 1
  const avg = total / (count + 1)
  const minSeg = avg * minRatio
  const maxSeg = avg * maxRatio
  const valid = (from: number, to: number) => {
    const seg = dist[to] - dist[from]
    return seg >= minSeg && seg <= maxSeg
  }

  const NEG = Number.NEGATIVE_INFINITY
  let prev = new Float64Array(last + 1).fill(NEG)
  prev[0] = 0
  const parents: Int32Array[] = []

  for (let i = 1; i <= count; i++) {
    const cur = new Float64Array(last + 1).fill(NEG)
    const par = new Int32Array(last + 1).fill(-1)
    for (let k = 1; k < last; k++) {
      for (let j = 0; j < k; j++) {
        if (prev[j] === NEG || !valid(j, k)) continue
        const score = prev[j] + haversine(points[j], points[k])
        if (score > cur[k]) {
          cur[k] = score
          par[k] = j
        }
      }
    }
    parents.push(par)
    prev = cur
  }

  let bestK = -1
  let bestScore = NEG
  for (let k = 1; k < last; k++) {
    if (prev[k] === NEG || !valid(k, last)) continue
    const score = prev[k] + haversine(points[k], points[last])
    if (score > bestScore) {
      bestScore = score
      bestK = k
    }
  }

  if (bestK < 0) {
    // Ne devrait pas arriver (la répartition uniforme est toujours admissible) : repli simple.
    const indices = Array.from({ length: count }, (_, i) => Math.round(((i + 1) * last) / (count + 1)))
    return { points, dist, indices }
  }

  const indices: number[] = []
  let k = bestK
  for (let i = count; i >= 1; i--) {
    indices.push(k)
    k = parents[i - 1][k]
  }
  return { points, dist, indices: indices.reverse() }
}

/**
 * Position d'insertion d'un nouveau point dans la boucle départ → waypoints → départ
 * qui allonge le moins le circuit (heuristique d'insertion la moins coûteuse).
 * Renvoie l'index où insérer dans le tableau `waypoints`.
 */
export function bestInsertionIndex(start: LatLng, waypoints: LatLng[], p: LatLng): number {
  const nodes = [start, ...waypoints, start]
  let best = 0
  let bestCost = Number.POSITIVE_INFINITY
  for (let i = 0; i < nodes.length - 1; i++) {
    const cost = haversine(nodes[i], p) + haversine(p, nodes[i + 1]) - haversine(nodes[i], nodes[i + 1])
    if (cost < bestCost) {
      bestCost = cost
      best = i
    }
  }
  return best
}

/**
 * Réduit une liste de waypoints à `max` points en retirant itérativement celui dont la
 * suppression raccourcit le moins le polygone (= le moins utile à la forme).
 */
export function reduceWaypoints(start: LatLng, waypoints: LatLng[], max: number): LatLng[] {
  const pts = [...waypoints]
  while (pts.length > max) {
    let worst = 0
    let worstGain = Number.POSITIVE_INFINITY
    for (let i = 0; i < pts.length; i++) {
      const prev = i === 0 ? start : pts[i - 1]
      const next = i === pts.length - 1 ? start : pts[i + 1]
      const gain = haversine(prev, pts[i]) + haversine(pts[i], next) - haversine(prev, next)
      if (gain < worstGain) {
        worstGain = gain
        worst = i
      }
    }
    pts.splice(worst, 1)
  }
  return pts
}

export const samePoint = (a: LatLng, b: LatLng, toleranceM = 1) => haversine(a, b) <= toleranceM
