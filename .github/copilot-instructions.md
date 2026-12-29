# World Parliament Experiment (WPE) — Copilot instructions

A global liquid democracy platform. Every human has one vote per ballot. They cast it directly or delegate it, wholly, per topic or per initiative, and can revoke it at any time.

**Invariant:** votes cast on behalf of others are public; private votes stay strictly secret. Never add a user reference, timestamp or ordering column to `ballots`.

## Stack

- SvelteKit (Svelte 5 runes, TypeScript, SSR, form actions with progressive enhancement) built with `@sveltejs/adapter-node`.
- Drizzle ORM on PostgreSQL. `DATABASE_URL=pglite://./data/pglite` (default in dev) or `memory://` (tests) uses embedded PGlite.
- No PHP, no Docker needed for development. Python 3 only for `python/scrape_<CC>.py`.

## Commands

```bash
npm install
npm run wpe -- seed          # demo data; password "test", borchert = superadmin
npm run dev                  # http://localhost:5173
npm run check                # svelte-check (must stay 0 errors / 0 warnings)
npm test                     # vitest; single file: npx vitest run tests/voting.test.ts
npm run build
npm run db:generate          # after editing src/lib/server/db/schema.ts
npm run wpe -- --help          # CLI: scrape, lifecycle, tally, create-user, create-category, import-legacy …
```

Scraper: `npm run wpe -- scrape <CC> borchert "<Category>" --delete --update`.

## Layout

- `src/routes/` — pages and form actions (`+page.server.ts`). Admin and moderation live under `admin/`.
- `src/lib/server/` — server-only code:
  - `db/schema.ts` — the schema.
  - `voting/engine.ts` — pure tally and delegation resolution.
  - `voting/service.ts` — ballots, tallies and `runLifecycle`.
  - `scheduler.ts` — in-process scheduler that replaces cron evaluation.
  - `config.ts` — all environment variables. `STAGING=true` (test copy, `deploy/STAGING.md`) blanks all LKIN__/FB__ settings so staging never rotates the live LinkedIn token.
  - `legacy/import.ts` — Symfony database importer.
  - `phone.ts` — SMS phone verification (codes, rate limits, one number per account).
  - `integrations/` — mailer, SMS (Twilio), scraper, AI stub, LinkedIn/Facebook posting (`social.ts` outbox `social_posts`, sent and LinkedIn token rotated by the scheduler; tokens encrypted in `integration_tokens`).
- `src/lib/components/` — UI components. `src/app.css` holds the design tokens and global styles.
- `src/lib/i18n/` — `en.ts` is the source of `MessageKey`; also fr, es, ar (RTL), ru, zh, de.
- `tests/` — vitest against in-memory PGlite.

## Conventions

- **Svelte 5:**
  - Use `$props`, `$state`, `$derived` and `class={[...]}`; don't use `class:`.
  - Use `{@attach enhanced(...)}` for forms.
  - Wrap initial state taken from props in `untrack`.
- **App module:** in this SvelteKit version it is `$app/env` (not `$app/environment`).
- **Imports:** `#lib/...` imports need `.js` extensions. Server code must not import `svelte`: the CLI runs it with `tsx`. Use `#lib/i18n/core.js` there.
- **UI text:** all text goes through i18n keys.
  - Add every key to **all 7** dictionaries; `tests/i18n.test.ts` checks parity, placeholders and plural forms.
  - Plurals use ICU syntax: `{count, plural, one {# vote} other {# votes}}`.
- **CSS:** use logical properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`) so Arabic RTL works.
- **Roles:** user < moderator < admin < superadmin (`hasRole` in `src/lib/server/auth.ts`).
- **Eligibility:** voting, delegating, proposing and commenting need a verified e-mail and phone. Check it with `isVerified(user)` or `eligibleUserWhere()` in `auth.ts`. Tests run with `PHONE_VERIFICATION=off`.
- Format with Prettier (tabs, single quotes): `npm run format`.
- Branch from `develop`: `feature/…` or `bug/…`.
