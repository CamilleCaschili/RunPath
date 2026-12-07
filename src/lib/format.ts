const nf = (min: number, max: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max })

const km1 = nf(0, 1)
const km2 = nf(2, 2)
const pct = nf(1, 1)

/** 5 → « 5 km », 7.5 → « 7,5 km » */
export const formatTargetKm = (km: number) => `${km1.format(km)} km`

/** 5234 m → « 5,23 km » */
export const formatMeters = (m: number) => `${km2.format(m / 1000)} km`

/** 0.046 → « +4,6 % » */
export const formatDelta = (ratio: number) => {
  const r = Math.round(ratio * 1000) / 1000 // arrondi au dixième de % avant de choisir le signe
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${pct.format(Math.abs(r) * 100)} %`
}

export const formatElevation = (m: number) => `${Math.round(m)} m`

/** Niveau de précision de la distance calculée par rapport à la cible. */
export const deltaTone = (ratio: number): 'good' | 'warn' | 'bad' => {
  const a = Math.abs(ratio)
  return a <= 0.05 ? 'good' : a <= 0.15 ? 'warn' : 'bad'
}

export const parseKm = (input: string): number | null => {
  const v = Number(input.replace(',', '.').trim())
  return Number.isFinite(v) && v > 0 ? v : null
}
