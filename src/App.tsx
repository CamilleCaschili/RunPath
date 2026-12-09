import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type L from 'leaflet'
import type { EditMode } from './types'
import { useLoopPlanner } from './hooks/useLoopPlanner'
import { MapView, type Insets } from './components/MapView'
import { ControlPanel, type GoogleLink } from './components/ControlPanel'
import { EditIcon, FitIcon, MoonIcon, SunIcon } from './components/icons'
import { buildGoogleMapsUrl, googleWaypoints } from './lib/googleMaps'
import { copyText, isMobileLayout } from './lib/browser'
import { downloadGpx } from './lib/gpx'
import { formatMeters } from './lib/format'
import { loadDarkMap, saveDarkMap } from './lib/storage'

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

export default function App() {
  const planner = useLoopPlanner()
  const { start, waypoints, route, googlePlan, checkingGoogle, mode, loading, actions } = planner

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
      stops: points.length,
      fidelity: plan ? plan.fidelity : null,
      checking: checkingGoogle,
    }
  }, [start, waypoints, route, googlePlan, checkingGoogle])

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

  const onCopyLink = async () => {
    if (!google || google.checking) return
    const ok = await copyText(google.url)
    setToast(ok ? 'Lien Google Maps copié ✓' : 'Copie impossible : appui long sur «\u00a0Ouvrir dans Google Maps\u00a0».')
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
        expanded={expanded || !isMobile}
        onToggleExpanded={() => setExpanded((e) => !e)}
        onModeChange={onModeChange}
        onCopyLink={onCopyLink}
        onDownloadGpx={onDownloadGpx}
        getViewbox={getViewbox}
      />

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
