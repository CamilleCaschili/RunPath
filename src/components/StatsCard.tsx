import type { RouteResult } from '../types'
import { deltaTone, formatDelta, formatElevation, formatMeters, formatTargetKm } from '../lib/format'

interface StatsCardProps {
  targetKm: number
  route: RouteResult | null
  busy: boolean
  compact: boolean
  waypointCount: number
  googleStops: number | null
  googleSimplified: boolean
}

export function StatsCard({ targetKm, route, busy, compact, waypointCount, googleStops, googleSimplified }: StatsCardProps) {
  const ratio = route ? route.distance / (targetKm * 1000) - 1 : null
  const tone = ratio === null ? 'none' : deltaTone(ratio)

  if (compact) {
    return (
      <p className={`stats-compact ${busy ? 'is-busy' : ''}`} aria-live="polite">
        <strong>{route ? formatMeters(route.distance) : '—'}</strong>
        <span className="muted"> / cible {formatTargetKm(targetKm)}</span>
        {ratio !== null && <span className={`delta tone-${tone}`}>{formatDelta(ratio)}</span>}
      </p>
    )
  }

  const meta = [
    route?.ascent != null ? `D+ ${formatElevation(route.ascent)}` : null,
    waypointCount ? `${waypointCount} point${waypointCount > 1 ? 's' : ''} de passage` : null,
    googleStops !== null
      ? `Google Maps : ${googleStops} étape${googleStops > 1 ? 's' : ''}${googleSimplified ? ' (forme simplifiée)' : ''}`
      : null,
  ].filter(Boolean)

  return (
    <section className="stats-block" aria-label="Distances" aria-live="polite">
      <div className="stats">
        <div className="stat">
          <span className="stat-label">Cible</span>
          <span className="stat-value">{formatTargetKm(targetKm)}</span>
        </div>
        <div className={`stat stat--main ${busy ? 'is-busy' : ''}`}>
          <span className="stat-label">Calculée</span>
          <span className="stat-value">{route ? formatMeters(route.distance) : '—'}</span>
        </div>
        <div className={`stat tone-${tone}`}>
          <span className="stat-label">Écart</span>
          <span className="stat-value">{ratio !== null ? formatDelta(ratio) : '—'}</span>
        </div>
      </div>
      {meta.length > 0 && <p className="stats-meta">{meta.join(' · ')}</p>}
    </section>
  )
}
