import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type L from 'leaflet'
import type { EditMode } from './types'
import { useLoopPlanner } from './hooks/useLoopPlanner'
import { useGuide } from './hooks/useGuide'
import { MapView, type Insets } from './components/MapView'
import { ControlPanel, type GoogleLink, type GuideView } from './components/ControlPanel'
import { ShareSheet } from './components/ShareSheet'
import { QrScanner } from './components/QrScanner'
import { EditIcon, FitIcon, MoonIcon, ScanIcon, SunIcon } from './components/icons'
import { buildGoogleMapsUrl, buildGoogleStepUrl, googleWaypoints } from './lib/googleMaps'
import { copyText, isMobileLayout } from './lib/browser'
import { downloadGpx } from './lib/gpx'
import { formatMeters } from './lib/format'
import { loadDarkMap, saveDarkMap } from './lib/storage'
import { buildShareUrl } from './lib/share'

function useIsMobile() {
  const [mobile, setMobile] = useState(isMobileLayout)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)')
    const onChange = () => setMobile(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return mobile
}

/** Écran tactile (téléphone, tablette) : on y court avec le guidage ; sinon on prépare sur l'ordi. */
function useIsTouch() {
  const query = '(pointer: coarse)'
  const [touch, setTouch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setTouch(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return touch
}

export default function App() {
  const planner = useLoopPlanner()
  const { start, waypoints, route, googlePlan, checkingGoogle, mode, loading, targetKm, actions } = planner
  const guide = useGuide(route)
  const touch = useIsTouch()
  const [overlay, setOverlay] = useState<'share' | 'scan' | null>(null)

  const [darkMap, setDarkMap] = useState(loadDarkMap)
  const [expanded, setExpanded] = useState(true)
  const isMobile = useIsMobile()
  const [toast, setToast] = useState<string | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const mapRef = useRef<L.Map | null>(null)

  /* Lien Google Maps : étapes vérifiées si disponibles, sinon repli immédiat (≤ 9 étapes) */
  const google = useMemo<GoogleLink | null>(() => {
    if (!start || waypoints.length === 0) return null
    const plan = googlePlan && googlePlan.route === route ? googlePlan : null
    const points = plan ? plan.points : googleWaypoints(start, waypoints, route?.coords ?? null)
    return {
      url: buildGoogleMapsUrl(start, points),
      firstStepUrl: buildGoogleStepUrl(points[0] ?? start),
      stops: points.length,
      fidelity: plan ? plan.fidelity : null,
      checking: checkingGoogle,
      // Guidage étape par étape : les étapes, puis le retour au départ.
      destinations: [...points, start],
      shareUrl: buildShareUrl(window.location.href, { targetKm, start, stops: points }),
    }
  }, [start, waypoints, route, googlePlan, checkingGoogle, targetKm])

  const guideView = useMemo<GuideView | null>(() => {
    const g = guide.guide
    if (!g) return null
    const next = g.current + 1 < g.stops.length ? g.current + 1 : null
    return {
      step: g.current + 1,
      total: g.stops.length,
      currentUrl: buildGoogleStepUrl(g.stops[g.current]),
      nextUrl: next === null ? null : buildGoogleStepUrl(g.stops[next]),
    }
  }, [guide.guide])

  // Sur mobile, on replie le panneau dès qu'une boucle est prête pour dégager la carte.
  useEffect(() => {
    if (planner.fitRequest && isMobileLayout()) setExpanded(false)
  }, [planner.fitRequest])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  const getInsets = useCallback((): Insets => {
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return { top: 40, right: 0, bottom: 0, left: 0 }
    return isMobileLayout()
      ? { top: 40, right: 0, bottom: Math.max(0, window.innerHeight - rect.top), left: 0 }
      : { top: 20, right: 56, bottom: 0, left: rect.right }
  }, [])

  const getViewbox = useCallback((): [number, number, number, number] | undefined => {
    const b = mapRef.current?.getBounds()
    return b ? [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()] : undefined
  }, [])

  const onMapReady = useCallback((map: L.Map) => {
    mapRef.current = map
  }, [])

  const onModeChange = (m: EditMode) => {
    if (m === mode) return
    actions.setMode(m)
    // Sur mobile, on libère la carte pour éditer les points au doigt, puis on recadre la boucle
    // (la taille du panneau change avec le mode).
    if (m === 'manual' && isMobileLayout()) setExpanded(false)
    if (route) actions.requestFit()
  }

  const copy = useCallback(async (text: string, done: string) => {
    const ok = await copyText(text)
    setToast(ok ? done : 'Copie impossible depuis ce navigateur.')
  }, [])

  const closeOverlay = useCallback(() => setOverlay(null), [])

  const onScanResult = useCallback(
    (text: string) => {
      const ok = actions.importLink(text)
      if (ok) {
        setOverlay(null)
        setToast('Boucle reçue ✓')
      }
      return ok
    },
    [actions],
  )

  const onStartGuide = () => {
    if (!google) return
    // Les étapes du guidage remplacent les points éditables sur la carte : plus d'édition au doigt.
    if (mode === 'manual') actions.setMode('auto')
    guide.start(google.destinations)
  }

  const onDownloadGpx = () => {
    if (route) downloadGpx(route, `RunPath boucle ${formatMeters(route.distance)}`)
  }

  const toggleDark = () => {
    setDarkMap((d) => {
      saveDarkMap(!d)
      return !d
    })
  }

  return (
    <div className="app">
      <MapView
        start={start}
        waypoints={waypoints}
        route={route}
        mode={mode}
        guide={guide.guide}
        busy={loading !== null}
        darkMap={darkMap}
        fitRequest={planner.fitRequest}
        centerRequest={planner.centerRequest}
        getInsets={getInsets}
        onMapReady={onMapReady}
        onPickStart={(p) => actions.setStartPoint(p)}
        onMoveStart={actions.moveStart}
        onAddWaypoint={actions.addWaypoint}
        onMoveWaypoint={actions.moveWaypoint}
        onRemoveWaypoint={actions.removeWaypoint}
      />

      {loading ? (
        <div className="map-status" role="status">
          <span className="spinner" />
          {loading}
        </div>
      ) : (
        mode === 'manual' && (
          <div className="map-status map-status--edit">
            <EditIcon size={16} />
            Mode ajustement
          </div>
        )
      )}

      <div className="map-tools">
        <button
          type="button"
          className="map-tool"
          onClick={toggleDark}
          aria-label={darkMap ? 'Carte claire' : 'Carte sombre'}
          title={darkMap ? 'Carte claire (plein soleil)' : 'Carte sombre'}
        >
          {darkMap ? <SunIcon /> : <MoonIcon />}
        </button>
        {touch && !guide.guide && (
          <button
            type="button"
            className="map-tool"
            onClick={() => setOverlay('scan')}
            aria-label="Scanner une boucle (QR code)"
            title="Scanner le QR code d’une boucle préparée sur l’ordinateur"
          >
            <ScanIcon />
          </button>
        )}
        {route && (
          <button
            type="button"
            className="map-tool"
            onClick={actions.requestFit}
            aria-label="Recentrer sur la boucle"
            title="Recentrer sur la boucle"
          >
            <FitIcon />
          </button>
        )}
      </div>

      <ControlPanel
        ref={panelRef}
        planner={planner}
        google={google}
        guide={guideView}
        onStartGuide={onStartGuide}
        onNextStep={() => guide.guide && guide.goTo(guide.guide.current + 1)}
        onStopGuide={guide.stop}
        expanded={expanded || !isMobile}
        onToggleExpanded={() => setExpanded((e) => !e)}
        onModeChange={onModeChange}
        touch={touch}
        onShare={() => setOverlay('share')}
        onDownloadGpx={onDownloadGpx}
        getViewbox={getViewbox}
      />

      {overlay === 'share' && google && (
        <ShareSheet url={google.shareUrl} googleUrl={google.url} onCopy={copy} onClose={closeOverlay} />
      )}
      {overlay === 'scan' && <QrScanner onResult={onScanResult} onClose={closeOverlay} />}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
