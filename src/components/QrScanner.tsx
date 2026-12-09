import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CloseIcon } from './icons'

interface QrScannerProps {
  /** Texte lu dans un QR code ; `false` s'il n'est pas utilisable (on continue de scanner). */
  onResult: (text: string) => boolean
  onClose: () => void
}

/** Intervalle entre deux analyses d'image (ms) : assez réactif, sans vider la batterie. */
const SCAN_INTERVAL_MS = 150
/** Taille maximale de l'image analysée (px) : un QR code à l'écran reste largement lisible. */
const SCAN_SIZE = 720

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Accès à la caméra refusé. Autorisez la caméra pour RunPath (réglages du navigateur), puis réessayez.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Aucune caméra disponible.'
  return 'Impossible d’ouvrir la caméra.'
}

/**
 * Lecture d'un QR code avec la caméra, dans RunPath même : utile quand RunPath est installé
 * sur l'écran d'accueil (l'appareil photo de l'iPhone ouvrirait le lien dans Safari).
 * Le décodeur (jsQR) n'est chargé qu'à l'ouverture du scanner.
 */
export function QrScanner({ onResult, onClose }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)
  const latest = useRef(onResult)
  useLayoutEffect(() => {
    latest.current = onResult
  })

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    let raf = 0
    let last = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Caméra indisponible dans ce navigateur.')
        return
      }
      try {
        const [{ default: jsQR }, media] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }),
        ])
        stream = media
        const video = videoRef.current
        if (stopped || !video || !ctx) {
          media.getTracks().forEach((t) => t.stop())
          return
        }
        video.srcObject = media
        await video.play().catch(() => {})

        const tick = (t: number) => {
          if (stopped) return
          raf = requestAnimationFrame(tick)
          if (t - last < SCAN_INTERVAL_MS || video.readyState < 2) return
          last = t
          const scale = Math.min(1, SCAN_SIZE / Math.max(video.videoWidth, video.videoHeight))
          const w = Math.round(video.videoWidth * scale)
          const h = Math.round(video.videoHeight * scale)
          if (!w || !h) return
          canvas.width = w
          canvas.height = h
          ctx.drawImage(video, 0, 0, w, h)
          const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
          if (!code?.data) return
          if (latest.current(code.data)) stopped = true
          else setRejected(true)
        }
        raf = requestAnimationFrame(tick)
      } catch (e) {
        if (!stopped) setError(cameraError(e))
      }
    }
    void run()

    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="scanner" role="dialog" aria-modal="true" aria-label="Scanner un QR code">
      <video ref={videoRef} className="scanner-video" playsInline muted autoPlay />
      <div className="scanner-frame" aria-hidden="true" />
      <p className="scanner-text" aria-live="polite">
        {error ??
          (rejected
            ? 'Ce QR code n’est pas une boucle RunPath. Visez celui affiché par RunPath sur l’ordinateur.'
            : 'Visez le QR code affiché par RunPath sur l’ordinateur.')}
      </p>
      <button type="button" className="btn btn--secondary scanner-close" onClick={onClose}>
        <CloseIcon />
        Annuler
      </button>
    </div>
  )
}
