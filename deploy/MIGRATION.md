# Migrating the server from Symfony to WPE 2026

This guide replaces the Symfony app at `/data/httpd/demo.tgde.org` with the new Node.js app. It is a **fresh start**:

- **Kept:** user accounts (with their passwords, roles and verified e-mail status) and topics.
- **Left behind:** initiatives, votings, votes, ballots, delegations, comments and favourites. They stay in the old database, which is not modified.

Expect about an hour, including a short downtime (steps 6–9). All commands run on the server; `sudo` is only needed where shown.

## 0. Prerequisites (one time)

```bash
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs python3-requests python3-lxml
node -v                                     # v22.x

sudo a2enmod proxy proxy_http headers       # Apache reverse proxy
```

PostgreSQL is already installed (the old app uses it). PHP can stay installed until you are confident about the switch.

## 1. Collect the old settings

```bash
cd /data/httpd/demo.tgde.org
grep -E '^(DATABASE_URL|USER_ENCRYPT_SECRET|MAILER_DSN|SENDER_EMAIL|SMS_[A-Z]+|GEMINI_API_KEY|LKIN_[A-Z_]+|FB_[A-Z_]+)=' .env .env.local .env.prod.local 2>/dev/null
php bin/console secrets:list --reveal --env=prod     # the current LinkedIn tokens (wpe:tokenrefresh stored them here)
php -r 'echo date_default_timezone_get(), PHP_EOL;'   # time zone of the old timestamps, e.g. Europe/Berlin
crontab -l                                            # note the wpe:scrape / evaluate lines
```

You need:

- the old `DATABASE_URL`;
- `USER_ENCRYPT_SECRET`. Without it, the e-mail addresses cannot be decrypted and the import stops;
- the mail settings;
- the Twilio settings `SMS_ACCOUNTID`, `SMS_AUTHORIZATION` and `SMS_SENDER`. New members need them to verify their mobile number.
- the social media settings `LKIN_ORGANIZATION`, `LKIN_CLIENT_ID`, `LKIN_CLIENT_SECRET`, `FB_PAGE_ID`, `FB_PAGE_TOKEN`, `FB_APP` and `FB_SECRET`. Take `LKIN_ACCESS_TOKEN` and `LKIN_REFRESH_TOKEN` from the **secrets vault** output: the token refresh cron job rotated them there, so the values in `.env` are probably outdated.

## 2. Back up

```bash
sudo -u postgres pg_dump -Fc <old_db_name> > ~/wpe-legacy-$(date +%F).dump
sudo tar czf ~/wpe-legacy-app-$(date +%F).tgz -C /data/httpd demo.tgde.org
sudo cp /etc/apache2/sites-available/<demo vhost>.conf ~/
```

## 3. Create the new database

The old database stays untouched, so you can roll back at any time.

```bash
sudo -u postgres createuser --pwprompt wpe
sudo -u postgres createdb --owner=wpe wpe2026
```

## 4. Install the new app next to the old one

The branch must be on GitHub first (`git push -u origin wpe_revamp_2026` from your machine).

```bash
cd /data/httpd
git clone --branch wpe_revamp_2026 https://github.com/world-parliament-experiment/WPE.git demo.tgde.org-2026
cd demo.tgde.org-2026
cp .env.example .env
chmod 640 .env && sudo chgrp www-data .env
```

Edit `.env`:

```ini
DATABASE_URL=postgres://wpe:<password>@localhost:5432/wpe2026
ORIGIN=https://demo.tgde.org
# Generate each value with: openssl rand -base64 48
BALLOT_PEPPER=<random>
ENCRYPTION_KEY=<random>
# smtp:// or smtps:// URL, e.g. built from the old MAILER_DSN
MAIL_TRANSPORT=smtps://user:password@mail.example.org:465
MAIL_FROM="World Parliament Experiment <noreply@world-parliament.org>"
# SMS verification codes via Twilio (old name in brackets)
SMS_TRANSPORT=twilio
TWILIO_ACCOUNT_SID=<SMS_ACCOUNTID>
TWILIO_AUTH_TOKEN=<SMS_AUTHORIZATION>
TWILIO_FROM=<SMS_SENDER>
# LinkedIn/Facebook announcements: same names and values as before
SOCIAL_POSTING_ENABLED=true
LKIN_ORGANIZATION=…
LKIN_CLIENT_ID=…
LKIN_CLIENT_SECRET=…
LKIN_ACCESS_TOKEN=<from secrets:list>
LKIN_REFRESH_TOKEN=<from secrets:list>
FB_PAGE_ID=…
FB_PAGE_TOKEN=…
FB_APP=…
FB_SECRET=…
# Only for step 5; remove it afterwards
LEGACY_USER_ENCRYPT_SECRET=<old USER_ENCRYPT_SECRET>
```

> [!WARNING]
> Store `ENCRYPTION_KEY` and `BALLOT_PEPPER` in your password manager. Losing `ENCRYPTION_KEY` makes secret ballots and stored real names unreadable.

Build the app and create the schema:

```bash
npm ci
npm run build
npm run db:migrate
npm run wpe -- test-sms +<your mobile number>   # must arrive on your phone
npm run wpe -- social refresh                   # rotates the LinkedIn token: must print status 'refreshed'
npm run wpe -- social status                    # Facebook: { ok: true, page: '…' }
```

Keep `SOCIAL_POSTING_ENABLED=false` while rehearsing (step 5), so the rehearsal does not post anything; set it to `true` for the final start. The token rotation works either way.

In the LinkedIn developer portal (app › _Auth_), add `https://demo.tgde.org/admin/social/linkedin` to the _Authorized redirect URLs_. You need it for **Reconnect LinkedIn** (_Admin › Social media_) once a year, when the 365-day refresh token runs out.

> [!NOTE]
> Both APIs of the old app expire in January 2027: it sends `LinkedIn-Version: 202601` (switched off by LinkedIn in January 2027) and calls the unversioned Facebook Graph API, which uses the app's default version v21.0 (retired by Meta on 21 January 2027). The new app uses LinkedIn `202611` (`LKIN_API_VERSION`) and Graph API `v25.0` (`FB_GRAPH_VERSION`). You can also raise the default version under _App settings › Advanced_ in the Meta developer portal; the new app does not depend on it.

The old `API_URL` and `SMS_MESSAGE` settings are no longer needed: the app builds the Twilio URL and writes the SMS text in the member's language.

## 5. Rehearse the import (no downtime)

Run the import against the live old database. It only reads from it.

- Remove any query string (`?serverVersion=…&charset=…`) from the old URL.
- `--fresh` copies only users and topics.

```bash
npm run wpe -- import-legacy "postgres://<old_user>:<old_password>@localhost:5432/<old_db_name>" \
  --fresh --tz=Europe/Berlin
```

The import prints a summary and any warnings. For example:

- users with a missing, invalid or duplicate e-mail get a placeholder address that an admin must fix;
- members who completed the old SMS check stay verified, and their mobile number is copied (encrypted). If a number is unreadable or shared by two accounts, the member stays verified but the number is not copied, and the import warns about it.

The import refuses to run into a non-empty database. To repeat the rehearsal, reset the target first:

```bash
sudo -u postgres dropdb wpe2026 && sudo -u postgres createdb --owner=wpe wpe2026 && npm run db:migrate
```

Test the result before switching:

```bash
ORIGIN=http://localhost:3001 PORT=3001 node build      # Ctrl+C to stop
```

From your computer, open a tunnel (`ssh -L 3001:localhost:3001 <server>`) and browse `http://localhost:3001`. Log in with your existing account and password.

To let other people test before the switch, set up the password-protected test copy described in [STAGING.md](STAGING.md).

## 6. Switch over (downtime starts)

1. Stop the old cron jobs: run `crontab -e` and comment out the `wpe:scrape`, `evaluatevoting` and `wpe:tokenrefresh` lines. From now on only the new app may rotate the LinkedIn token: a refresh by the old app would not reach the new one.
2. Put the old site into maintenance mode, or just accept a few minutes of downtime.
3. Stop the rehearsal server if it is still running. Then reset the database and run the final import, as in step 5. This picks up users who registered since the rehearsal.
4. Remove `LEGACY_USER_ENCRYPT_SECRET` from `.env`.

## 7. Swap the directories

Swapping keeps the path that the deploy workflow and Apache already use:

```bash
cd /data/httpd
sudo mv demo.tgde.org demo.tgde.org-legacy
sudo mv demo.tgde.org-2026 demo.tgde.org
```

## 8. Start the service

```bash
sudo cp /data/httpd/demo.tgde.org/deploy/wpe.service /etc/systemd/system/wpe.service
sudo systemctl daemon-reload
sudo systemctl enable --now wpe
systemctl status wpe
curl -sI http://127.0.0.1:3000 | head -1      # HTTP/1.1 200 OK
journalctl -u wpe -f                         # logs
```

The service runs `node build` as `www-data`. It applies pending migrations on start, and its built-in scheduler evaluates votings every minute.

## 9. Point Apache at the app

In the existing `demo.tgde.org` vhost:

1. Replace the PHP parts (`DocumentRoot …/public`, `<Directory>`, `FallbackResource`/rewrite rules, PHP-FPM handler) with the proxy block from [`apache-wpe.conf`](apache-wpe.conf).
2. Keep your SSL lines.
3. Apply it:

```bash
sudo apachectl configtest && sudo systemctl reload apache2
```

The site is live again; downtime ends here.

## 10. Scrapers via cron

Replace the old Symfony lines with the new command:

| Old                                                                  | New                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `php bin/console wpe:scrape AU borchert Australia --delete --update` | `npm run --silent wpe -- scrape AU borchert Australia --delete --update` |
| `php bin/console …evaluatevoting…`                                   | _(remove: the app does this itself)_                                     |
| `php bin/console wpe:tokenrefresh --linkedin`                        | _(remove: the app rotates the token itself)_                             |

See [`crontab.example`](crontab.example). The new commands must run with `cd /data/httpd/demo.tgde.org` first, so the CLI finds `.env` and `python/`.

```bash
sudo mkdir -p /var/log/wpe && sudo chown www-data /var/log/wpe
sudo crontab -u www-data -e
```

## 11. Deployments from GitHub

`.github/workflows/deploy.yml` now does: `git pull`, `npm ci` (when the lock file changed), `npm run build`, `npm run db:migrate` and `sudo systemctl restart wpe`.

The SSH user (`SERVER_USER`) needs:

- write access to `/data/httpd/demo.tgde.org`;
- this sudoers rule (`sudo visudo -f /etc/sudoers.d/wpe`):

```
<deploy-user> ALL=(root) NOPASSWD: /usr/bin/systemctl restart wpe
```

The workflow pulls `develop`. Until `wpe_revamp_2026` is merged into `develop`, either merge it first or change the branch in the workflow and on the server (`git checkout develop` after the merge).

## 12. Tell the users

- Accounts and passwords are unchanged. Members who verified their mobile number before do not need to do it again.
- Earlier initiatives, votes and **delegations** were not carried over. Everyone who wants to delegate must do so again.
- Old links to initiatives no longer work.

## Rollback

```bash
sudo systemctl disable --now wpe
cd /data/httpd && sudo mv demo.tgde.org demo.tgde.org-2026 && sudo mv demo.tgde.org-legacy demo.tgde.org
sudo cp ~/<demo vhost>.conf /etc/apache2/sites-available/ && sudo systemctl reload apache2
crontab -e        # re-enable the old lines
```

The old database was never written to, so the old site works exactly as before.

## Cleanup (after a few weeks)

Archive and remove `/data/httpd/demo.tgde.org-legacy` and the old database. Keep the `pg_dump` file as an archive of the historical initiatives and results.
