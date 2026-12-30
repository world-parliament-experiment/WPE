# The World Parliament Experiment

The world's first global **liquid democracy** platform. Every human has one vote on every ballot. You can cast it yourself, or delegate it to a representative for everything, for one topic or for one initiative, and take it back at any time.

- **Votes cast on behalf of others are public; delegations are anonymous.** A ballot carrying delegated votes appears in the public record with the delegate's name, choice and the number of votes carried, but never with the people who delegated. Delegates only see how many people trust them, and a delegator only sees their own direct delegate.
- **Your own vote is secret.** It is stored without any link to your account and becomes fully anonymous when the voting closes.
- Principles: subsidiarity, equality, secularity, freedom of speech and human rights.

Live: [world-parliament.org][1] · Supported by [Democracy Without Borders][3] as its [Global Voting Platform][4] · Background essay: [United Humans][6].

---

## Stack

|           |                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App       | [SvelteKit](https://svelte.dev) (Svelte 5, TypeScript, server-side rendering, progressive enhancement)                                                   |
| Database  | PostgreSQL via [Drizzle ORM](https://orm.drizzle.team). Development and tests use embedded [PGlite](https://pglite.dev), so no database server is needed |
| Languages | The six UN languages (English, Français, Español, العربية with right-to-left layout, Русский, 中文) and Deutsch                                          |
| Scrapers  | Python 3 scripts in `python/` (`requests`, `lxml`)                                                                                                       |

The previous Symfony 5.4 application lives on the `develop` branch history.

## Quick start (development)

Requires Node.js ≥ 22.17.

```bash
npm install
npm run wpe -- seed      # creates ./data/pglite with demo topics, people and initiatives
npm run dev              # http://localhost:5173
```

Demo accounts all use the password `test`. `borchert` is a superadmin, `mira` a moderator, `lucia` and the others are regular users.

| Command                           |                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`                     | Development server                                                            |
| `npm run check`                   | Type check (svelte-check)                                                     |
| `npm test`                        | Unit and integration tests (vitest, in-memory database)                       |
| `npm run lint` / `npm run format` | Prettier                                                                      |
| `npm run build` && `npm start`    | Production build (`node build`)                                               |
| `npm run db:generate`             | Create a migration in `drizzle/` after changing `src/lib/server/db/schema.ts` |

Reset the dev database: stop the server, delete `data/pglite`, run `npm run wpe -- seed`.

## Configuration

Copy `.env.example` to `.env`. Every variable is documented there. In production you must set:

- `DATABASE_URL=postgres://…`
- `ORIGIN=https://your.domain`
- `BALLOT_PEPPER` and `ENCRYPTION_KEY`: random strings of at least 32 characters, e.g. `openssl rand -base64 48`
- `SMS_TRANSPORT=twilio` with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM`, so new members receive their verification code

> [!WARNING]
> Back up `ENCRYPTION_KEY`; without it, secret ballots and personal data cannot be decrypted. Never change `BALLOT_PEPPER` while votings are open.

## Registration and eligibility

1. **Sign up** with username, e-mail and password, then confirm the e-mail link. Or use **Continue with Discord** (see below): an e-mail address verified by Discord counts as confirmed.
2. **Verify a mobile number** at `/verify/phone`: the app sends a 6-digit code by SMS (Twilio). It is valid for 10 minutes, with 5 attempts.
3. Only then is the member an **eligible voter**: they can vote, delegate, receive delegations, propose and comment. Signing in, browsing and editing the profile work before.

The phone check applies to every account, including those created with Discord. Each number can belong to one account only (one person, one vote).

- The number is stored AES-GCM encrypted.
- Uniqueness is checked through a keyed hash (blind index), so the database never contains numbers in clear text.
- Sending is rate-limited per account, number, IP address and platform (`SMS_DAILY_LIMIT`).
- In development, `SMS_TRANSPORT=log` prints the code to the server log; `PHONE_VERIFICATION=off` disables the requirement.
- Admins can mark a phone as verified by hand under _Admin › Users_.
- `npm run wpe -- test-sms +4915…` checks the Twilio setup.

## AI drafting assistant

As in the legacy app, _New proposal_ offers an AI drafting assistant: the author types a title (and optionally notes in the text field), picks one of the seven political personas of the legacy app (`src/lib/server/integrations/personas.ts`, taken over from `config/ai_personas.json`) and gets a structured draft of summary and text from Google Gemini. Nothing is published until the author submits the form.

- Switch it on with `AI_PROVIDER=gemini` and the legacy app's `GEMINI_API_KEY`; `GEMINI_MODEL` defaults to `gemini-2.5-flash` like before.
- Proposals are plain text, so the model is asked for numbered sections without Markdown, and leftover Markdown is removed.
- Only verified members can use it, at most 10 drafts per hour and 30 per day each. Failures are logged as `[ai] drafting failed: …`.

## Privacy and account deletion

- **Download my data** (_Settings › Your data_) returns everything stored about the person as JSON (GDPR Art. 15/20). Delegations received are only counted, as the delegators' identities are their data.
- **Delete account** anonymises instead of deleting the row, so proposals, comments and vote records stay consistent: all personal data, delegations (both directions), follows, subscriptions, sessions, tokens and the Discord link are removed, and contributions show "Deleted user". Optionally the text of all comments is erased too. A confirmation goes to the old address.
- Accounts with a password confirm with it; accounts without one (Discord sign-ups) get a single-use link by e-mail (`/delete-account/<token>`, 2 hours).
- Requests by e-mail: _Admin › Users › Delete (anonymise)_ does the same (admins only for accounts below their own rank; recorded in the audit log).
- Deleting a single comment erases its text; a moderator's "delete" only hides it.
- `/privacy` is a **draft** (not in the sitemap, `noindex`): fill in the placeholders in `src/routes/privacy/+page.svelte` and have it reviewed before publishing.

## How voting works

1. **Proposal.** Anyone can propose an initiative in a topic. Global topics are discussed in English; national, regional and local topics use that place's language. A proposal collects support for up to 180 days. It advances as soon as more than the quorum (2 % of eligible voters, `VOTING_QUORUM`) supports it.
2. **Ballot.** A 7-day decision voting. It is adopted if turnout exceeds the quorum and _yes_ outnumbers _no_ plus _abstain_.
3. **Result.** The initiative is either adopted into the programme or rejected.

**Delegation precedence:** initiative, then topic, then platform. If you vote yourself, your vote overrides your delegation for that voting. A delegate's vote counts for everyone who delegated to them (directly or through a chain) and did not vote themselves. Cycles yield no vote.

**Privacy design** (`src/lib/server/voting/`):

- Ballots have no user column. They are found through `HMAC(BALLOT_PEPPER, user:voting)` and the choice is AES-256-GCM encrypted.
- At tally time, the ballots of people who carried delegated votes are written to `public_votes` (delegate, choice, weight). Who delegated to whom is never stored with a result.
- All HMAC keys of the voting are then wiped, so the remaining ballots can no longer be linked to anyone.

## Operations

### Vote evaluation: automatic

There are no cron jobs for votings. A scheduler inside the app runs every minute (`SCHEDULER_INTERVAL_SECONDS`). It:

- opens scheduled votings;
- recounts support every 10 minutes (`VOTING_RECOUNT_MINUTES`) and advances proposals that reach the quorum;
- closes and tallies every voting whose end time has passed, within about a minute;
- purges expired sessions and tokens.

`npm run wpe -- lifecycle` does the same once, by hand or from cron.

### Maintenance CLI

`npm run wpe -- <command>` (run in the app directory; it reads `.env`):

| Command                                                           | Replaces (Symfony)                                             |
| ----------------------------------------------------------------- | -------------------------------------------------------------- |
| `scrape <CC> <user> <category> [--delete] [--update]`             | `wpe:scrape`                                                   |
| `lifecycle`                                                       | `wpe:activate-votings`, `wpe:evaluate-votings` (now automatic) |
| `tally <votingId>`                                                | —                                                              |
| `create-user <username> <email> <password> [--role=…] [--name=…]` | `wpe:create-user`                                              |
| `create-category <name> [--scope=…] [--country=XX]`               | `wpe:create-category`                                          |
| `migrate`, `seed [--force]`, `purge`                              | `doctrine:migrations:migrate`, `doctrine:fixtures:load`        |
| `test-sms <+number>`                                              | `app:test-otp`                                                 |
| `social status\|refresh\|send\|retry`                             | `wpe:tokenrefresh --linkedin` (now automatic)                  |
| `import-legacy <postgres-url> [--secret=…] [--tz=…]`              | one-time migration, see below                                  |

**Scrapers.**

- `scrape` runs `python/scrape_<CC>.py` with `PYTHON_BIN` (default `python3`, needs `pip install -r python/requirements.txt` or the Debian packages `python3-requests python3-lxml python3-bs4`).
- It imports new titles as proposals by `<user>` in `<category>`.
- `--delete` first removes that user's proposals in the category that nobody has voted on yet.
- Schedule it with cron; see [`deploy/crontab.example`](deploy/crontab.example).

### LinkedIn and Facebook announcements

As in the old `SocialmediaPoster`, every new proposal in a **global** topic and every ballot that opens in a global topic is posted to the LinkedIn organisation page and the Facebook page, with the same wording and a link to the initiative. Set `SOCIAL_POSTING_ENABLED=true` and the `LKIN_*` / `FB_*` variables (see `.env.example`).

- The post is queued in the same transaction as the event (`social_posts`). The scheduler sends it within a minute, at most two per network per minute, and retries failures five times (5 min … 2¼ h).
- A proposal with the same title in the same topic is announced only once, so re-imports by the scrapers do not post again. Hidden initiatives are skipped.
- **Token rotation is automatic.** The scheduler checks the LinkedIn token every hour and refreshes it 7 days before it expires; the rotated tokens are stored encrypted in the database. No cron job is needed.
- LinkedIn refresh tokens live 365 days and refreshing does not extend them. Once a year (the log warns 30 days ahead), a page admin must click **Reconnect LinkedIn** under _Admin › Social media_ (superadmins only). Register `https://<your domain>/admin/social/linkedin` as an authorized redirect URL in the LinkedIn app first.
- LinkedIn switches off each API version after a year. `LKIN_API_VERSION` defaults to `202611`; the log and the admin page warn before the sunset.
- Facebook page tokens made from a long-lived user token do not expire. _Admin › Social media_ can check the token.
- The Graph API version is pinned with `FB_GRAPH_VERSION` (default `v25.0`, supported until July 2028). The old app called the unversioned URL, i.e. the app's default version (v21.0, retired on 21 January 2027). When Meta sends an upgrade reminder, raise `FB_GRAPH_VERSION` and restart.
- `npm run wpe -- social status` shows tokens and the queue; `social refresh` forces a rotation; `social send` sends due posts; `social retry` re-queues failed posts.

### Discord

Optional: "Continue with Discord" for sign-in and sign-up, automatic membership of the WPE Discord server with _Member_ and _Verified voter_ roles, one forum channel per topic (created by the bot if missing) and one post per proposal in it (linked from the initiative page as "Discuss on Discord"). Setup, permissions and behaviour: [`deploy/DISCORD.md`](deploy/DISCORD.md).

- Everything runs from the in-process scheduler through Discord's REST API; there is no separate bot process. Each minute it creates missing topic channels (5 at most) and posts (10 at most, pausing when Discord rate-limits), announces stage changes, locks posts of hidden proposals and brings roles in line with each account (10 at most), with retries.
- Discord confirms at most the e-mail address. Voting still needs the SMS-verified mobile number, and the _Verified voter_ role is only given after that check.
- _Admin › Social media_ shows the Discord status and recent errors.

### Share your local version (tunnel)

To let others try your local build without a server:

```bash
npm run share
```

This starts a free [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) and prints a public `https://….trycloudflare.com` URL and a password. No account is needed; on Linux, `cloudflared` is downloaded to `data/bin/` the first time.

- The app runs as a test version (`STAGING=true`): banner, password page (`STAGING_PASSWORD`, random unless set; testers enter it once per browser), not indexed, social media off.
- Demo data lives in `data/share` (accounts with the password `test`, `borchert` is superadmin). Delete that folder to start fresh.
- Ballots last about 72 minutes. E-mails and SMS codes are printed in your terminal, unless `.env` configures SMTP and Twilio.
- The URL changes on each start and works only while your computer is on and the command runs. Ctrl+C stops everything.
- Use the tunnel URL yourself as well: `http://localhost:3001` redirects there, because forms only work on the URL the app was started with.
- The script rebuilds when the sources changed and runs a copy of the build (`data/share-app`), so building again while it runs does not break it; restart it to pick up changes.

### Deployment on a server (systemd + Apache)

The deployment files are in `deploy/`. Moving the existing Symfony server is covered in [`deploy/MIGRATION.md`](deploy/MIGRATION.md). A password-protected test copy for collaborators (`STAGING=true`, e.g. `beta.digitalrepublic.world`) is described in [`deploy/STAGING.md`](deploy/STAGING.md). One-time setup for a new server:

```bash
# Node.js 22 (e.g. from NodeSource), python3-requests, python3-lxml, python3-bs4, PostgreSQL
git clone --branch wpe_revamp_2026 https://github.com/world-parliament-experiment/WPE.git /srv/html/wpe   # or develop once merged
cd /srv/html/wpe
cp .env.example .env && $EDITOR .env
npm ci && npm run build
sudo cp deploy/wpe.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now wpe
# Apache: proxy to 127.0.0.1:3000, see deploy/apache-wpe.conf (a2enmod proxy proxy_http headers ssl rewrite)
```

Each later deploy (`.github/workflows/deploy.yml` does this on push to `develop`):

```bash
git pull && npm ci && npm run build && npm run db:migrate && sudo systemctl restart wpe
```

Migrations are also applied automatically at startup.

> [!IMPORTANT]
> Use PostgreSQL in production. PGlite allows only one process, so the app and the CLI (cron scrapers) cannot share it.

### Docker

```bash
cp .env.example .env   # set the secrets and ORIGIN
docker compose up -d --build
docker compose exec web npm run wpe -- create-user admin admin@example.org 'a-long-password' --role=superadmin
```

The image contains Python and the scraper dependencies. Run `docker compose exec web npm run wpe -- scrape …` for scrapers.

## Migrating from the Symfony database

The step-by-step server guide is [`deploy/MIGRATION.md`](deploy/MIGRATION.md). It covers backup, the new database, the import, systemd, Apache, cron and rollback.

`import-legacy` copies the old PostgreSQL database into a new, empty one. The old database is only read.

```bash
npm run wpe -- migrate
npm run wpe -- import-legacy postgres://user:pass@localhost/olddb \
  --secret="$USER_ENCRYPT_SECRET_OF_OLD_APP" --tz=Europe/Berlin --fresh
```

- **`--fresh`** (planned for the 2026 relaunch) copies only users and topics. Users keep their passwords; bcrypt hashes are upgraded at their next login. The platform starts without initiatives, votes or delegations.
- **Without `--fresh`**, the importer also copies initiatives, votings and results, active delegations, comments and follows:
  - open votings: their votes become secret ballots;
  - closed votings: only the totals and the public delegate votes are kept.
- `--secret` is the old `USER_ENCRYPT_SECRET`; it decrypts the e-mail addresses and votes.
- `--tz` is the time zone of the old server (its timestamps have no zone).
- Members who completed the old SMS check stay verified. Their mobile number is re-encrypted with the new key.
- **Never migrated:** gender, birthday, OTP codes, avatars, friends and topic subscriptions.

## Contributing

See [contributing.md](contributing.md). Branch from `develop` as `feature/…` or `bug/…`.

## Image credits

All photographs are public domain, courtesy of NASA:

- _The Blue Marble_ (Apollo 17, 1972)
- _Earthrise_ (Apollo 8, 1968)
- _Earth at Night / Black Marble_ (NASA Earth Observatory)

The WPE logo is the project's own.

[1]: https://www.world-parliament.org
[3]: https://www.democracywithoutborders.org/
[4]: https://www.democracywithoutborders.org/gdve-it/
[6]: https://www.democracywithoutborders.org/files/DWBDPRT2018.pdf
