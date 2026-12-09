import { useCallback, useEffect, useRef, useState } from 'react'
import type { LatLng, RouteResult } from '../types'
import * as storage from '../lib/storage'

export type Guide = storage.SavedGuide

/**
 * Guidage étape par étape : Google Maps est ouvert vers une seule étape à la fois, et le
 * coureur revient sur RunPath à chaque « Vous êtes arrivé » pour lancer la suivante.
 * L'état est enregistré avant chaque ouverture de Google Maps : Safari peut recharger la page
 * entre-temps. Toute nouvelle boucle (autre départ, variante, édition…) arrête le guidage.
 */
export function useGuide(route: RouteResult | null) {
  const [guide, setGuide] = useState<Guide | null>(storage.loadGuide)

  const update = useCallback((next: Guide | null) => {
    storage.saveGuide(next) // tout de suite : la page peut être suspendue juste après le tap
    setGuide(next)
  }, [])

  const lastRoute = useRef(route)
  useEffect(() => {
    if (lastRoute.current === route) return
    lastRoute.current = route
    update(null)
  }, [route, update])

  const start = useCallback(
    (stops: LatLng[]) =>
      update({ stops: stops.map((p) => ({ lat: p.lat, lng: p.lng })), current: 0, startedAt: Date.now() }),
    [update],
  )

  const goTo = useCallback(
    (index: number) => {
      if (guide && index >= 0 && index < guide.stops.length) update({ ...guide, current: index })
    },
    [guide, update],
  )

  const stop = useCallback(() => update(null), [update])

  return { guide, start, goTo, stop }
}
