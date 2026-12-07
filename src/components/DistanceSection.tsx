import { useEffect, useState, type FormEvent } from 'react'
import { formatTargetKm, parseKm } from '../lib/format'
import { MAX_KM, MIN_KM } from '../hooks/useLoopPlanner'

const QUICK_KM = [2, 3, 4, 5, 6, 10]

interface DistanceSectionProps {
  targetKm: number
  disabled: boolean
  onChange: (km: number) => void
}

export function DistanceSection({ targetKm, disabled, onChange }: DistanceSectionProps) {
  const [draft, setDraft] = useState(String(targetKm).replace('.', ','))
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    setDraft(String(targetKm).replace('.', ','))
    setInvalid(false)
  }, [targetKm])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const km = parseKm(draft)
    if (km === null || km < MIN_KM || km > MAX_KM) {
      setInvalid(true)
      return
    }
    ;(document.activeElement as HTMLElement | null)?.blur()
    onChange(km)
  }

  return (
    <section className="section" aria-labelledby="distance-title">
      <h2 id="distance-title" className="section-title">
        Distance cible
        <span className="section-value">{formatTargetKm(targetKm)}</span>
      </h2>

      <div className="chips" role="group" aria-label="Distances rapides">
        {QUICK_KM.map((km) => (
          <button
            key={km}
            type="button"
            className={`chip ${km === targetKm ? 'is-active' : ''}`}
            aria-pressed={km === targetKm}
            onClick={() => onChange(km)}
            disabled={disabled}
          >
            {km} km
          </button>
        ))}
      </div>

      <form className="row" onSubmit={submit}>
        <label className={`input-unit grow ${invalid ? 'is-invalid' : ''}`}>
          <span className="sr-only">Distance libre en kilomètres</span>
          <input
            className="input"
            type="text"
            inputMode="decimal"
            enterKeyHint="go"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setInvalid(false)
            }}
            aria-invalid={invalid}
          />
          <span className="unit">km</span>
        </label>
        <button type="submit" className="btn btn--secondary" disabled={disabled}>
          Générer
        </button>
      </form>
      {invalid && (
        <p className="field-error">
          Entrez une distance entre {formatTargetKm(MIN_KM)} et {formatTargetKm(MAX_KM)}.
        </p>
      )}
    </section>
  )
}
