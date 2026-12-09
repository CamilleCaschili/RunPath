import type { Ref } from 'react'
import type { EditMode, LatLng } from '../types'
import type { LoopPlanner } from '../hooks/useLoopPlanner'
import { MISSING_KEY_MESSAGE } from '../lib/ors'
import { StartSection } from './StartSection'
import { DistanceSection } from './DistanceSection'
import { StatsCard } from './StatsCard'
import {
  CloseIcon,
  DownloadIcon,
  ExternalIcon,
  LoopLogo,
  NavigateIcon,
  PhoneIcon,
  QrIcon,
  ShuffleIcon,
} from './icons'

export interface GoogleLink {
  /** Itinéraire complet (toutes les étapes dans un seul lien). */
  url: string
  /** Navigation vers la première étape (début du guidage). */
  firstStepUrl: string
  /** Destinations du guidage : les étapes, puis le départ. */
  destinations: LatLng[]
  /** Lien RunPath de la boucle (QR code pour l'ouvrir sur un téléphone). */
  shareUrl: string
  stops: number
  /** Part de la boucle suivie par le plus court chemin entre les étapes (null = non vérifié). */
  fidelity: number | null
  /** Vérification des étapes en cours : le lien va encore changer. */
  checking: boolean
}

/** Guidage étape par étape en cours. */
export interface GuideView {
  /** Étape vers laquelle Google Maps guide en ce moment (1 = première ; `total` = retour au départ). */
  step: number
  total: number
  currentUrl: string
  /** Lien vers l'étape suivante (`null` pendant le retour au départ). */
  nextUrl: string | null
}

interface ControlPanelProps {
  ref?: Ref<HTMLElement>
  planner: LoopPlanner
  google: GoogleLink | null
  guide: GuideView | null
  onStartGuide: () => void
  onNextStep: () => void
  onStopGuide: () => void
  /** Écran tactile : on court avec (guidage). Sinon (ordi) : on envoie la boucle sur le téléphone. */
  touch: boolean
  onShare: () => void
  expanded: boolean
  onToggleExpanded: () => void
  onModeChange: (mode: EditMode) => void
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

/** Nom d'une destination du guidage. */
const stepName = (step: number, total: number) => (step >= total ? 'le départ' : `l’étape ${step}`)

function GuideControls({
  guide,
  onNextStep,
  onStopGuide,
}: {
  guide: GuideView
  onNextStep: () => void
  onStopGuide: () => void
}) {
  const { step, total, nextUrl } = guide
  const external = { target: '_blank', rel: 'noopener noreferrer' }
  return (
    <section className="guide" aria-label="Guidage étape par étape">
      <p className="guide-status" aria-live="polite">
        <span>
          En route vers <strong>{stepName(step, total)}</strong>
        </span>
        <span className="guide-count">
          {step}/{total}
        </span>
      </p>
      {nextUrl ? (
        <a className="btn btn--primary btn--lg" href={nextUrl} {...external} onClick={onNextStep}>
          <NavigateIcon />
          {step + 1 >= total ? 'Retour au départ' : `Étape suivante · ${step + 1}/${total}`}
        </a>
      ) : (
        <button type="button" className="btn btn--primary btn--lg" onClick={onStopGuide}>
          Terminer la sortie
        </button>
      )}
      <div className="row">
        <a className="btn btn--ghost grow" href={guide.currentUrl} {...external}>
          {step >= total ? 'Relancer le retour' : `Relancer l’étape ${step}`}
        </a>
        <button type="button" className="btn btn--ghost" onClick={onStopGuide}>
          Arrêter
        </button>
      </div>
    </section>
  )
}

export function ControlPanel({
  ref,
  planner,
  google,
  guide,
  onStartGuide,
  onNextStep,
  onStopGuide,
  touch,
  onShare,
  expanded,
  onToggleExpanded,
  onModeChange,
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

        {/* Pendant le guidage, rien ne doit pouvoir changer la boucle d'un tap accidentel. */}
        {!guide && (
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
        )}

        {!guide && <p className={`hint ${mode === 'manual' ? 'hint--edit' : ''}`}>{hintFor(planner)}</p>}

        {guide ? (
          <GuideControls guide={guide} onNextStep={onNextStep} onStopGuide={onStopGuide} />
        ) : (
          <div className="export">
            {google?.checking ? (
              <button type="button" className="btn btn--primary btn--lg" disabled>
                <span className="spinner" />
                Vérification du trajet…
              </button>
            ) : !touch ? (
              <button type="button" className="btn btn--primary btn--lg" onClick={onShare} disabled={!google}>
                <PhoneIcon />
                Envoyer sur mon téléphone
              </button>
            ) : google ? (
              <a
                className="btn btn--primary btn--lg"
                href={google.firstStepUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onStartGuide}
              >
                <NavigateIcon />
                Démarrer le guidage
              </a>
            ) : (
              <button type="button" className="btn btn--primary btn--lg" disabled>
                <NavigateIcon />
                Démarrer le guidage
              </button>
            )}
            <div className="row">
              {google && !google.checking ? (
                <a
                  className="btn btn--ghost grow"
                  href={google.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Ouvrir tout le trajet dans Google Maps (aperçu ; sur Android, « Continuer » à chaque étape)"
                >
                  <ExternalIcon />
                  Tout le trajet
                </a>
              ) : (
                <button type="button" className="btn btn--ghost grow" disabled>
                  <ExternalIcon />
                  Tout le trajet
                </button>
              )}
              <button
                type="button"
                className="btn btn--ghost btn--square"
                onClick={onShare}
                disabled={!google || google.checking}
                aria-label="Partager la boucle"
                title="Partager : QR code pour un téléphone, liens à copier"
              >
                <QrIcon />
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
            {google && !touch && (
              <p className="export-note">
                {'Scannez le QR code avec votre téléphone : la boucle s’y ouvre dans RunPath, prête pour le guidage.'}
              </p>
            )}
            {google && touch && (
              <p className="export-note">
                {'Google Maps vous guide d’une étape à l’autre. À chaque « Vous êtes arrivé », revenez ici (◀ en haut à gauche) et touchez « Étape suivante ».'}
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
