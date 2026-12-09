import { useEffect, useMemo, useRef } from 'react'
import { encode } from 'uqr'
import { CloseIcon, CopyIcon, ScanIcon } from './icons'

interface ShareSheetProps {
  /** Lien RunPath de la boucle (départ + étapes). */
  url: string
  /** Lien Google Maps de tout le trajet. */
  googleUrl: string
  onCopy: (text: string, done: string) => void
  onClose: () => void
}

/** QR code en SVG (modules noirs sur fond blanc, lisible par l'appareil photo d'un téléphone). */
function QrCode({ text }: { text: string }) {
  const { d, size } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 2 })
    let path = ''
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) path += `M${x} ${y}h1v1h-1z`
      }),
    )
    return { d: path, size: qr.size }
  }, [text])
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code du lien de la boucle"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

/** Envoi de la boucle vers un téléphone : QR code et liens à copier. */
export function ShareSheet({ url, googleUrl, onCopy, onClose }: ShareSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-header">
          <h2 id="share-title">Ouvrir sur un téléphone</h2>
          <button ref={closeRef} type="button" className="banner-close" onClick={onClose} aria-label="Fermer">
            <CloseIcon size={20} />
          </button>
        </header>
        <QrCode text={url} />
        <p className="sheet-text">
          {'Scannez ce code avec l’appareil photo du téléphone : RunPath s’ouvre avec cette boucle et ses étapes, prête pour le guidage.'}
        </p>
        <p className="sheet-text sheet-text--tip">
          <ScanIcon size={18} />
          <span>
            {'RunPath est sur l’écran d’accueil ? Ouvrez-le et touchez ce bouton, en haut à droite de la carte, pour y scanner le code directement.'}
          </span>
        </p>
        <button type="button" className="btn btn--secondary" onClick={() => onCopy(url, 'Lien RunPath copié ✓')}>
          <CopyIcon />
          Copier le lien RunPath
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => onCopy(googleUrl, 'Lien Google Maps copié ✓')}
          title="Tout le trajet dans un seul lien Google Maps"
        >
          <CopyIcon />
          Copier le lien Google Maps
        </button>
      </div>
    </div>
  )
}
