import type { RouteResult } from '../types'

const escapeXml = (s: string) =>
  s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] ?? c)

/** Trace GPX 1.1 (compatible montres GPS, Strava, Komoot…). */
export function routeToGpx(route: RouteResult, name: string): string {
  const points = route.coords
    .map((p, i) => {
      const ele = route.elevations?.[i]
      const eleTag = typeof ele === 'number' ? `<ele>${ele.toFixed(1)}</ele>` : ''
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${eleTag}</trkpt>`
    })
    .join('\n')
  const safeName = escapeXml(name)
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RunPath" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeName}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${safeName}</name>
    <type>running</type>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>
`
}

export function downloadGpx(route: RouteResult, name: string) {
  const blob = new Blob([routeToGpx(route, name)], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${name.replace(/[^\w\-,. ]+/g, '').trim().replace(/\s+/g, '-') || 'boucle'}.gpx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
