import { useState, type FormEvent } from 'react'
import type { LatLng, StartPoint } from '../types'
import { searchAddress, type GeocodeResult } from '../lib/nominatim'
import { samePoint } from '../lib/geo'
import { LocateIcon, SearchIcon, StarIcon } from './icons'

interface StartSectionProps {
  start: StartPoint | null
  favorite: StartPoint | null
  locating: boolean
  getViewbox: () => [number, number, number, number] | undefined
  onSelect: (p: LatLng, label: string) => void
  onLocate: () => void
  onSaveFavorite: () => void
  onRemoveFavorite: () => void
  onGoToFavorite: () => void
}

export function StartSection(props: StartSectionProps) {
  const { start, favorite, locating } = props
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeocodeResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const isFavorite = !!(start && favorite && samePoint(start, favorite, 5))

  const select = (r: GeocodeResult) => {
    props.onSelect(r, r.label)
    setResults(null)
    setQuery('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (q.length < 3) {
      setSearchError('Saisissez au moins 3 caractères.')
      return
    }
    ;(document.activeElement as HTMLElement | null)?.blur() // ferme le clavier iOS
    setSearching(true)
    setSearchError(null)
    try {
      const found = await searchAddress(q, { viewbox: props.getViewbox() })
      if (found.length === 0) {
        setResults(null)
        setSearchError('Aucune adresse trouvée.')
      } else if (found.length === 1) {
        select(found[0])
      } else {
        setResults(found)
      }
    } catch {
      setSearchError('Recherche indisponible (Nominatim). Réessayez dans un instant.')
    } finally {
      setSearching(false)
    }
  }

  return (
    <section className="section" aria-labelledby="start-title">
      <h2 id="start-title" className="section-title">
        Départ
        {start && <span className="section-value" title={start.label}>{start.label}</span>}
      </h2>

      <form className="search" onSubmit={submit} role="search">
        <input
          className="input"
          type="search"
          enterKeyHint="search"
          autoComplete="street-address"
          placeholder="Adresse, lieu, parc…"
          aria-label="Adresse de départ"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setSearchError(null)
          }}
        />
        <button className="btn btn--icon" type="submit" disabled={searching} aria-label="Rechercher l’adresse">
          {searching ? <span className="spinner" /> : <SearchIcon />}
        </button>
      </form>

      {searchError && <p className="field-error">{searchError}</p>}

      {results && (
        <ul className="results" aria-label="Résultats de recherche">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" className="result" onClick={() => select(r)}>
                <span className="result-label">{r.label}</span>
                <span className="result-detail">{r.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="row">
        <button type="button" className="btn btn--secondary grow" onClick={props.onLocate} disabled={locating}>
          {locating ? <span className="spinner" /> : <LocateIcon />}
          Ma position
        </button>
        {favorite && !isFavorite && (
          <button
            type="button"
            className="btn btn--secondary grow"
            onClick={props.onGoToFavorite}
            title={`Favori : ${favorite.label}`}
          >
            <StarIcon filled />
            Favori
          </button>
        )}
        <button
          type="button"
          className={`btn btn--icon ${isFavorite ? 'is-active' : ''}`}
          onClick={isFavorite ? props.onRemoveFavorite : props.onSaveFavorite}
          disabled={!start}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? 'Retirer ce départ des favoris' : 'Enregistrer ce départ comme favori'}
          title={isFavorite ? 'Retirer des favoris' : 'Enregistrer comme favori'}
        >
          <StarIcon filled={isFavorite} />
        </button>
      </div>
    </section>
  )
}
