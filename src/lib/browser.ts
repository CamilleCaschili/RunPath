import type { LatLng } from '../types'

/** Copie dans le presse-papiers, avec repli pour les contextes non sécurisés / vieux Safari. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* on tente le repli */
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  ta.setSelectionRange(0, text.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}

/** Position GPS du navigateur, avec messages d'erreur explicites (en particulier sur iPhone). */
export function getCurrentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error("La géolocalisation n'est pas disponible sur ce navigateur."))
      return
    }
    if (!window.isSecureContext) {
      reject(new Error('La géolocalisation exige une connexion HTTPS (ou localhost).'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        const messages: Record<number, string> = {
          1: 'Localisation refusée. Sur iPhone : Réglages › Confidentialité › Service de localisation › Safari › « Lorsque l’app est active ».',
          2: 'Position indisponible. Vérifiez que le GPS est activé.',
          3: 'La localisation a pris trop de temps. Réessayez à l’extérieur ou saisissez une adresse.',
        }
        reject(new Error(messages[err.code] ?? 'Impossible d’obtenir votre position.'))
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    )
  })
}

export const isMobileLayout = () => window.matchMedia('(max-width: 767px)').matches
