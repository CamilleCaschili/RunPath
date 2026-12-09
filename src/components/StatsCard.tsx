import type { RouteResult } from '../types'
import type { GoogleLink } from './ControlPanel'
import { deltaTone, formatDelta, formatElevation, formatMeters, formatTargetKm } from '../lib/format'

interface StatsCardProps {
  targetKm: number
  route: RouteResult | null
  busy: boolean
  compact: boolean
  waypointCount: number
  google: GoogleLink | null
}

function googleSummary(google: GoogleLink): string {
  if (google.checking) return 'Google Maps : vérification du trajet…'
  const stops = `Google Maps : ${google.stops} étape${google.stops > 1 ? 's' : ''}`
  if (google.fidelity === null) return stops
  // Mesuré avec OpenRouteService : plus court chemin entre les étapes vs boucle affichée.
  if (google.fidelity >= 0.99) return `${stops} · trajet vérifié ✓`
  return `${stops} · ${Math.floor(google.fidelity * 100)} % du tracé suivi`
}

export function StatsCard({ targetKm, route, busy, compact, waypointCount, google }: StatsCardProps) {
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
    // En mode auto, les points de passage sont les étapes Google : inutile de les compter deux fois.
    waypointCount && waypointCount !== google?.stops
      ? `${waypointCount} point${waypointCount > 1 ? 's' : ''} de passage`
      : null,
    google ? googleSummary(google) : null,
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
