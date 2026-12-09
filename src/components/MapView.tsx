import { memo, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import {
  AttributionControl,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import type { EditMode, LatLng, RouteResult, StartPoint, Waypoint } from '../types'

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

interface MapViewProps {
  start: StartPoint | null
  waypoints: Waypoint[]
  route: RouteResult | null
  mode: EditMode
  /** Guidage en cours : ses étapes remplacent les points de passage sur la carte. */
  guide: { stops: LatLng[]; current: number } | null
  busy: boolean
  darkMap: boolean
  fitRequest: number
  centerRequest: number
  /** Zones de l'écran masquées par le panneau (pour cadrer la boucle dans la partie visible). */
  getInsets: () => Insets
  onMapReady: (map: L.Map) => void
  onPickStart: (p: LatLng) => void
  onMoveStart: (p: LatLng) => void
  onAddWaypoint: (p: LatLng) => void
  onMoveWaypoint: (id: string, p: LatLng) => void
  onRemoveWaypoint: (id: string) => void
}

const DEFAULT_CENTER: LatLng = { lat: 48.8566, lng: 2.3522 } // Paris
const START_ID = '__start__'
const ROUTE_COLOR = '#3ee08f'
const ROUTE_CASING = '#05170d'

/* ------------------------------------------------------------------ */
/* Icônes (mises en cache : recréer une icône pendant un drag le casse) */
/* ------------------------------------------------------------------ */

const iconCache = new Map<string, L.DivIcon>()

function waypointIcon(n: number, editable: boolean): L.DivIcon {
  const key = `wp-${n}-${editable}`
  let icon = iconCache.get(key)
  if (!icon) {
    const size = editable ? 34 : 28
    icon = L.divIcon({
      className: `wp-marker${editable ? ' wp-marker--edit' : ''}`,
      html: `<span>${n}</span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2],
    })
    iconCache.set(key, icon)
  }
  return icon
}

function guideIcon(n: number, status: 'done' | 'target' | 'todo'): L.DivIcon {
  const key = `guide-${n}-${status}`
  let icon = iconCache.get(key)
  if (!icon) {
    const size = status === 'target' ? 34 : 28
    icon = L.divIcon({
      className: `wp-marker${status === 'todo' ? '' : ` wp-marker--${status}`}`,
      html: `<span>${n}</span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    })
    iconCache.set(key, icon)
  }
  return icon
}

function startIcon(editable: boolean): L.DivIcon {
  const key = `start-${editable}`
  let icon = iconCache.get(key)
  if (!icon) {
    icon = L.divIcon({
      className: `start-marker${editable ? ' start-marker--edit' : ''}`,
      html: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 21V4h11l-2.2 4L17 12H6" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
      iconSize: [40, 40],
      iconAnchor: [20, 20],
      popupAnchor: [0, -20],
    })
    iconCache.set(key, icon)
  }
  return icon
}

/* ------------------------------------------------------------------ */
/* Sous-composants                                                      */
/* ------------------------------------------------------------------ */

function MapController({
  route,
  start,
  fitRequest,
  centerRequest,
  getInsets,
  onMapReady,
}: Pick<MapViewProps, 'route' | 'start' | 'fitRequest' | 'centerRequest' | 'getInsets' | 'onMapReady'>) {
  const map = useMap()
  const latest = useRef({ route, start })
  useEffect(() => {
    latest.current = { route, start }
  })

  useEffect(() => onMapReady(map), [map, onMapReady])

  const padding = () => {
    const size = map.getSize()
    const ins = getInsets()
    // Évite un padding plus grand que la carte (Leaflet dézoomerait au maximum).
    const bottom = Math.min(ins.bottom, size.y * 0.62)
    const left = Math.min(ins.left, size.x * 0.6)
    return {
      paddingTopLeft: L.point(left + 28, ins.top + 28),
      paddingBottomRight: L.point(ins.right + 28, bottom + 28),
    }
  }

  // Cadre la boucle après génération (léger délai : laisse le panneau se mettre en page).
  useEffect(() => {
    if (!fitRequest) return
    const t = window.setTimeout(() => {
      const r = latest.current.route
      if (!r || r.coords.length < 2) return
      map.fitBounds(L.latLngBounds(r.coords), { ...padding(), maxZoom: 17 })
    }, 80)
    return () => window.clearTimeout(t)
  }, [fitRequest, map])

  // Centre sur le nouveau départ (Ma position, recherche, favori).
  useEffect(() => {
    if (!centerRequest) return
    const s = latest.current.start
    if (!s) return
    map.fitBounds(L.latLng(s.lat, s.lng).toBounds(1200), { ...padding(), maxZoom: 16 })
  }, [centerRequest, map])

  return null
}

function MapTapHandler({ onTap }: { onTap: (p: LatLng) => void }) {
  useMapEvents({
    click: (e) => {
      // Un clic sur un bouton de bulle qui vient d'être retiré du DOM par React (ex. « Supprimer »)
      // remonte jusqu'à la carte avec une cible détachée : ce n'est pas un tap sur la carte.
      const target = e.originalEvent?.target
      if (target instanceof Node && !target.isConnected) return
      onTap({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

interface DraggableHandlers {
  onDrag: (id: string, p: LatLng) => void
  onDragEnd: (id: string, p: LatLng) => void
}

/** eventHandlers stables : react-leaflet ré-attache les handlers si l'objet change. */
function useDragHandlers(id: string, handlers: DraggableHandlers) {
  const ref = useRef(handlers)
  useEffect(() => {
    ref.current = handlers
  })
  return useMemo<L.LeafletEventHandlerFnMap>(
    () => ({
      drag: (e) => {
        const ll = (e.target as L.Marker).getLatLng()
        ref.current.onDrag(id, { lat: ll.lat, lng: ll.lng })
      },
      dragend: (e) => {
        const ll = (e.target as L.Marker).getLatLng()
        ref.current.onDragEnd(id, { lat: ll.lat, lng: ll.lng })
      },
    }),
    [id],
  )
}

const WaypointMarker = memo(function WaypointMarker({
  waypoint,
  index,
  editable,
  onDrag,
  onDragEnd,
  onRemove,
}: DraggableHandlers & { waypoint: Waypoint; index: number; editable: boolean; onRemove: (id: string) => void }) {
  const eventHandlers = useDragHandlers(waypoint.id, { onDrag, onDragEnd })
  return (
    <Marker
      // L'objet waypoint est stable entre deux rendus : react-leaflet ne repositionne pas le marqueur pendant le drag.
      position={waypoint}
      icon={waypointIcon(index + 1, editable)}
      draggable={editable}
      autoPan
      keyboard={false}
      zIndexOffset={editable ? 500 : 0}
      eventHandlers={eventHandlers}
    >
      {editable && (
        <Popup closeButton={false} className="dark-popup">
          <div className="popup-body">
            <strong>Point {index + 1}</strong>
            <button
              type="button"
              className="btn btn--danger btn--sm"
              onClick={(e) => {
                e.stopPropagation() // ne pas transformer ce clic en ajout de point sur la carte
                onRemove(waypoint.id)
              }}
            >
              Supprimer
            </button>
          </div>
        </Popup>
      )}
    </Marker>
  )
})

const StartMarker = memo(function StartMarker({
  start,
  editable,
  onDrag,
  onDragEnd,
}: DraggableHandlers & { start: StartPoint; editable: boolean }) {
  const eventHandlers = useDragHandlers(START_ID, { onDrag, onDragEnd })
  return (
    <Marker
      position={start}
      icon={startIcon(editable)}
      draggable={editable}
      autoPan
      keyboard={false}
      zIndexOffset={1000}
      eventHandlers={eventHandlers}
      title={`Départ : ${start.label}`}
    />
  )
})

/* ------------------------------------------------------------------ */
/* Carte                                                                */
/* ------------------------------------------------------------------ */

export function MapView(props: MapViewProps) {
  const { start, waypoints, route, mode, guide, busy, darkMap } = props
  const editable = mode === 'manual'
  const [pending, setPending] = useState<LatLng | null>(null)
  const [drag, setDrag] = useState<{ id: string; pos: LatLng } | null>(null)
  const popupClosedAt = useRef(0)
  const [initialView] = useState(() => ({ center: start ?? DEFAULT_CENTER, zoom: start ? 15 : 12 }))

  const handleTap = (p: LatLng) => {
    if (editable) {
      if (start) props.onAddWaypoint(p)
      return
    }
    // Pendant le guidage, un tap accidentel ne doit pas proposer de changer de départ.
    if (guide) return
    // Un tap qui ferme la bulle « Partir d'ici » ne doit pas en rouvrir une autre.
    if (Date.now() - popupClosedAt.current < 350) return
    setPending(p)
  }

  const onDrag = (id: string, pos: LatLng) => setDrag({ id, pos })
  const onDragEnd = (id: string, pos: LatLng) => {
    setDrag(null)
    if (id === START_ID) props.onMoveStart(pos)
    else props.onMoveWaypoint(id, pos)
  }

  // Aperçu en pointillés pendant le déplacement d'un point.
  const preview = useMemo<LatLng[] | null>(() => {
    if (!drag || !start) return null
    if (drag.id === START_ID) {
      return waypoints.length ? [waypoints[waypoints.length - 1], drag.pos, waypoints[0]] : null
    }
    const nodes = [start, ...waypoints, start]
    const i = waypoints.findIndex((w) => w.id === drag.id)
    return i < 0 ? null : [nodes[i], drag.pos, nodes[i + 2]]
  }, [drag, start, waypoints])

  return (
    <MapContainer
      center={initialView.center}
      zoom={initialView.zoom}
      zoomControl={false}
      attributionControl={false}
      className={`map ${darkMap ? 'map--dark' : ''} ${editable ? 'map--edit' : ''}`}
      worldCopyJump
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://openrouteservice.org" target="_blank" rel="noopener">ORS</a>'
        maxZoom={19}
      />
      <AttributionControl position="topright" prefix={false} />
      <ZoomControl position="bottomright" />

      <MapController
        route={route}
        start={start}
        fitRequest={props.fitRequest}
        centerRequest={props.centerRequest}
        getInsets={props.getInsets}
        onMapReady={props.onMapReady}
      />
      <MapTapHandler onTap={handleTap} />

      {route && (
        <>
          <Polyline
            positions={route.coords}
            pathOptions={{ color: ROUTE_CASING, weight: 9, opacity: busy ? 0.35 : 0.85, interactive: false }}
          />
          <Polyline
            positions={route.coords}
            pathOptions={{ color: ROUTE_COLOR, weight: 5, opacity: busy ? 0.45 : 1, interactive: false }}
          />
        </>
      )}

      {preview && (
        <Polyline
          positions={preview}
          pathOptions={{ color: '#ffffff', weight: 3, dashArray: '6 8', opacity: 0.9, interactive: false }}
        />
      )}

      {guide
        ? // La dernière destination du guidage est le départ, déjà marqué.
          guide.stops.slice(0, -1).map((p, i) => (
            <Marker
              key={`guide-${i}`}
              position={p}
              icon={guideIcon(i + 1, i < guide.current ? 'done' : i === guide.current ? 'target' : 'todo')}
              interactive={false}
              keyboard={false}
              zIndexOffset={i === guide.current ? 600 : 0}
            />
          ))
        : waypoints.map((w, i) => (
            <WaypointMarker
              key={w.id}
              waypoint={w}
              index={i}
              editable={editable}
              onDrag={onDrag}
              onDragEnd={onDragEnd}
              onRemove={props.onRemoveWaypoint}
            />
          ))}

      {start && <StartMarker start={start} editable={editable} onDrag={onDrag} onDragEnd={onDragEnd} />}

      {pending && !editable && (
        <Popup
          key={`${pending.lat},${pending.lng}`}
          position={pending}
          className="dark-popup"
          eventHandlers={{
            remove: () => {
              popupClosedAt.current = Date.now()
              setPending(null)
            },
          }}
        >
          <div className="popup-body">
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={(e) => {
                e.stopPropagation()
                props.onPickStart(pending)
                setPending(null)
              }}
            >
              Partir d’ici
            </button>
          </div>
        </Popup>
      )}
    </MapContainer>
  )
}
