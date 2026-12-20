# Project context: World Parliament Experiment (WPE)

See `.github/copilot-instructions.md` for the full guide. In short:

- Global liquid democracy platform. Delegated votes are public; private votes are strictly secret.
- SvelteKit (Svelte 5 runes, TypeScript), Drizzle ORM on PostgreSQL (PGlite in dev/tests), adapter-node.
- `npm run dev`, `npm run check`, `npm test`, `npm run build`. Maintenance CLI: `npm run wpe -- --help`.
- Scraper: `npm run wpe -- scrape <CC> borchert "<Category>" --delete --update`.
  - Common categories: Australia, Brazil, Canada, France, United Kingdom, Indonesia, Italy, Netherlands, Norway, Poland, Sweden, Thailand, United States, Human rights, Security and Conflict Resolution.
- UI text lives in `src/lib/i18n/*.ts` (7 languages, Arabic is RTL); always add keys to every dictionary.
- Be concise. Prefer readability and idiomatic SvelteKit.
