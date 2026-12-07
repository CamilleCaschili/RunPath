interface ImportMetaEnv {
  /** Clé API OpenRouteService (gratuite) — voir `.env.example`. */
  readonly VITE_ORS_API_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
