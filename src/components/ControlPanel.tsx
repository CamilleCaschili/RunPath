import type { Ref } from 'react'
import type { EditMode, LatLng } from '../types'
import type { LoopPlanner } from '../hooks/useLoopPlanner'
import { MISSING_KEY_MESSAGE } from '../lib/ors'
import { StartSection } from './StartSection'
import { DistanceSection } from './DistanceSection'
import { StatsCard } from './StatsCard'
import {
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExternalIcon,
  LoopLogo,
  ShuffleIcon,
} from './icons'

export interface GoogleLink {
  url: string
  stops: number
  /** Part de la boucle suivie par le plus court chemin entre les étapes (null = non vérifié). */
  fidelity: number | null
  /** Vérification des étapes en cours : le lien va encore changer. */
  checking: boolean
}

interface ControlPanelProps {
  ref?: Ref<HTMLElement>
  planner: LoopPlanner
  google: GoogleLink | null
  expanded: boolean
  onToggleExpanded: () => void
  onModeChange: (mode: EditMode) => void
  onCopyLink: () => void
  onDownloadGpx: () => void
  getViewbox: () => [number, number, number, number] | undefined
}

function hintFor(planner: LoopPlanner): string {
  if (!planner.start) return 'Choisissez un départ : «\u00a0Ma position\u00a0», une adresse, ou touchez la carte.'
  if (planner.mode === 'auto') {
    return 'Touchez la carte pour changer de départ · «\u00a0Ajuster\u00a0» pour modifier le tracé à la main.'
  }
  if (planner.waypoints.length === 0) return 'Touchez la carte pour ajouter au moins un point de passage.'
  return 'Glissez un point pour le déplacer · touchez la carte pour en ajouter · touchez un point pour le supprimer.'
}

export function ControlPanel({
  ref,
  planner,
  google,
  expanded,
  onToggleExpanded,
  onModeChange,
  onCopyLink,
  onDownloadGpx,
  getViewbox,
}: ControlPanelProps) {
  const { start, favorite, targetKm, route, mode, loading, locating, error, hasKey, actions } = planner
  // Sans départ, le panneau reste ouvert (sinon rien n'est utilisable).
  const open = expanded || !start
  const busy = loading !== null

  const selectStart = (p: LatLng, label: string) => actions.setStartPoint(p, { label, recenter: true })

  return (
    <aside ref={ref} className={`panel ${open ? 'is-open' : 'is-collapsed'}`} aria-label="Paramètres de la boucle">
      <button
        type="button"
        className="panel-handle"
        onClick={onToggleExpanded}
        aria-expanded={open}
        aria-label={open ? 'Réduire le panneau' : 'Afficher tous les réglages'}
        disabled={!start}
      >
        <span className="handle-bar" />
      </button>

      <div className="panel-body">
        <header className="panel-header">
          <LoopLogo size={26} className="logo" />
          <div>
            <h1>RunPath</h1>
            <p className="tagline">Boucles de course · ouverture Google Maps</p>
          </div>
        </header>

        {!hasKey && (
          <div className="banner banner--error" role="alert">
            <strong>Configuration requise.</strong> {MISSING_KEY_MESSAGE}
          </div>
        )}
        {error && (
          <div className="banner banner--error" role="alert">
            <span>{error}</span>
            <button type="button" className="banner-close" onClick={actions.clearError} aria-label="Fermer le message">
              <CloseIcon size={18} />
            </button>
          </div>
        )}

        <div className="collapsible">
          <StartSection
            start={start}
            favorite={favorite}
            locating={locating}
            getViewbox={getViewbox}
            onSelect={selectStart}
            onLocate={actions.locate}
            onSaveFavorite={actions.saveAsFavorite}
            onRemoveFavorite={actions.removeFavorite}
            onGoToFavorite={actions.goToFavorite}
          />
          <DistanceSection targetKm={targetKm} disabled={!start || !hasKey} onChange={actions.changeTarget} />
        </div>

        <StatsCard
          compact={!open}
          targetKm={targetKm}
          route={route}
          busy={busy}
          waypointCount={planner.waypoints.length}
          google={google}
        />

        <div className="row">
          <button
            type="button"
            className="btn btn--secondary grow btn-variant"
            onClick={actions.newVariant}
            disabled={!start || !hasKey}
          >
            <ShuffleIcon />
            Nouvelle variante
          </button>
          <div className="segmented" role="radiogroup" aria-label="Mode d’édition">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'auto'}
              className={mode === 'auto' ? 'is-active' : ''}
              onClick={() => onModeChange('auto')}
            >
              Auto
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'manual'}
              className={mode === 'manual' ? 'is-active' : ''}
              onClick={() => onModeChange('manual')}
              disabled={!start || !hasKey}
            >
              Ajuster
            </button>
          </div>
        </div>

        <p className={`hint ${mode === 'manual' ? 'hint--edit' : ''}`}>{hintFor(planner)}</p>

        <div className="export">
          {google?.checking ? (
            <button type="button" className="btn btn--primary btn--lg" disabled>
              <span className="spinner" />
              Vérification du trajet…
            </button>
          ) : google ? (
            <a className="btn btn--primary btn--lg" href={google.url} target="_blank" rel="noopener noreferrer">
              <ExternalIcon />
              Ouvrir dans Google Maps
            </a>
          ) : (
            <button type="button" className="btn btn--primary btn--lg" disabled>
              <ExternalIcon />
              Ouvrir dans Google Maps
            </button>
          )}
          <div className="row">
            <button
              type="button"
              className="btn btn--ghost grow"
              onClick={onCopyLink}
              disabled={!google || google.checking}
            >
              <CopyIcon />
              Copier le lien
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={onDownloadGpx}
              disabled={!route || busy}
              title="Télécharger la trace GPX (montre GPS, Strava…)"
            >
              <DownloadIcon />
              GPX
            </button>
          </div>
          {google && (
            <p className="export-note">
              {'Google Maps : touchez «\u00a0Continuer\u00a0» à chaque étape.'}
            </p>
          )}
        </div>
      </div>
    </aside>
  )
}
