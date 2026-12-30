# Migrating the server from Symfony to WPE 2026

This guide puts the new Node.js app live at **`https://world-parliament.org`**. It is installed in **`/srv/html/wpe`**, next to the Symfony app, and the switch happens in Apache:

| Address                                                   | Serves                                                    | Directory                                |
| --------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------- |
| `world-parliament.org`                                    | the new app (port 3000)                                   | `/srv/html/wpe`                          |
| `www.world-parliament.org`, `(www.)digitalrepublic.world` | redirect to `https://world-parliament.org`                |                                          |
| `beta.digitalrepublic.world`                              | staging for testers (port 3001, [STAGING.md](STAGING.md)) | `/data/httpd/beta.digitalrepublic.world` |
| `demo.tgde.org`                                           | the old Symfony app, unchanged, with its own database     | `/data/httpd/demo.tgde.org`              |

The app has one public address (`ORIGIN`); its forms only work there, so the other names redirect to it. All of these names already point to the server (157.90.165.69); only `beta` still needs a DNS record.

The new app is a **fresh start**:

- **Kept:** user accounts (with their passwords, roles and verified e-mail status) and topics.
- **Left behind:** initiatives, votings, votes, ballots, delegations, comments and favourites. They stay in the old database, which is not modified.

Expect about an hour, including a short downtime (steps 7–8). All commands run on the server; `sudo` is only needed where shown.

## 0. Prerequisites (one time)

```bash
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs python3-requests python3-lxml python3-bs4
node -v                                     # v22.x
sudo -u www-data python3 -c "import bs4, lxml, requests; print('ok')"   # scraper dependencies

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
sudo apachectl -S                                   # which vhost files serve world-parliament.org and demo.tgde.org
sudo cp /etc/apache2/sites-available/<that vhost>.conf ~/
```

## 3. Create the new database

The old database stays untouched, so you can roll back at any time.

```bash
sudo -u postgres createuser --pwprompt wpe
sudo -u postgres createdb --owner=wpe wpe2026
```

## 4. Install the new app next to the old one

The branch must be on GitHub first (`git push -u origin wpe_revamp_2026` from your machine). The directory belongs to the user that deploys (the GitHub `SERVER_USER`); the service only reads it, as `www-data`.

```bash
sudo mkdir -p /srv/html/wpe
sudo chown <deploy-user>:www-data /srv/html/wpe
git clone --branch wpe_revamp_2026 https://github.com/world-parliament-experiment/WPE.git /srv/html/wpe
cd /srv/html/wpe
cp .env.example .env
chmod 640 .env && sudo chgrp www-data .env
```

Edit `.env`:

```ini
DATABASE_URL=postgres://wpe:<password>@localhost:5432/wpe2026
ORIGIN=https://world-parliament.org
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
npm run wpe -- social status                    # Facebook: { ok: true, page: '…' }
```

Keep `SOCIAL_POSTING_ENABLED=false` until the final start (step 7). With `false` the app neither posts nor rotates the LinkedIn token, so a rehearsal cannot interfere with the old app. Do **not** run `npm run wpe -- social refresh` before step 7: it rotates the token by hand.

> [!NOTE]
> A LinkedIn refresh keeps the refresh token and only issues a new access token, so a rotation by the new app does not lock out the old app. If you want both apps on the newest token anyway, `npm run wpe -- social tokens` prints the values to put into the old app's vault (step 7.2 shows how).

In the LinkedIn developer portal (app › _Auth_), add `https://world-parliament.org/admin/social/linkedin` to the _Authorized redirect URLs_. You need it for **Reconnect LinkedIn** (_Admin › Social media_) once a year, when the 365-day refresh token runs out.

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
ORIGIN=http://localhost:3002 PORT=3002 node build      # Ctrl+C to stop (3001 is staging)
```

From your computer, open a tunnel (`ssh -L 3002:localhost:3002 <server>`) and browse `http://localhost:3002`. Log in with your existing account and password.

To let other people test before the switch, set up the password-protected test copy described in [STAGING.md](STAGING.md).

## 6. Prepare the certificates and the old site (no downtime)

**Certificates.** One certificate for the new site and its redirect names, one for `demo.tgde.org` (today it has none). Certbot answers the checks through the running Apache, so nothing changes for visitors yet.

```bash
sudo a2enmod proxy proxy_http headers ssl rewrite
sudo certbot certonly --apache --cert-name wpe -d world-parliament.org -d www.world-parliament.org \
  -d digitalrepublic.world -d www.digitalrepublic.world
sudo certbot certonly --apache -d demo.tgde.org
```

> [!NOTE]
> `digitalrepublic.world` and `www` also have an IPv6 (AAAA) record, `2a01:4f8:1c1c:2b59::1`, which Let's Encrypt tries first. If `ip -6 addr | grep 2a01:4f8:1c1c:2b59` shows nothing on the server, delete those AAAA records (or correct them) before running certbot.

**Old vhost.** Prepare the new version of your current vhost (the one `apachectl -S` showed), but do not reload Apache yet. [`apache-legacy.conf`](apache-legacy.conf) shows the result:

- `ServerName demo.tgde.org`, with **no** `ServerAlias` for `world-parliament.org` or `digitalrepublic.world` any more (they move to the new vhost);
- the `demo.tgde.org` certificate;
- the PHP part (`DocumentRoot /data/httpd/demo.tgde.org/public` …) unchanged;
- `X-Robots-Tag: noindex`, and optionally a password if the old site should only be an archive for the team.

**New vhost**, not yet enabled:

```bash
sudo cp /srv/html/wpe/deploy/apache-wpe.conf /etc/apache2/sites-available/wpe.conf
```

## 7. Switch over (downtime starts)

1. **Old cron jobs off.** Run `crontab -e` (as the user that has them) and comment out the `wpe:scrape`, `evaluatevoting` and `wpe:tokenrefresh` lines. From now on only the new app may rotate the LinkedIn token: a refresh by the old app would invalidate the new app's token. The scrapers move to the new app in step 9.
2. **Old app stops posting.** It keeps running at `demo.tgde.org`, so take away its social media access; otherwise publishing or scraping there would post to LinkedIn and Facebook, and its token refresh would lock out the new app. In `/data/httpd/demo.tgde.org`, for every `LKIN_*`/`FB_*` token shown in step 1:

   ```bash
   cd /data/httpd/demo.tgde.org          # as the user that owns these files
   echo -n disabled | php bin/console secrets:set LKIN_ACCESS_TOKEN - --env=prod
   echo -n disabled | php bin/console secrets:set LKIN_REFRESH_TOKEN - --env=prod
   # the same for FB_PAGE_TOKEN if secrets:list showed it; values that came from .env files
   # instead: set them to "disabled" in .env.local
   php bin/console cache:clear --env=prod
   ```

   Secrets in the vault take precedence over `.env` files, so changing only `.env.local` is not enough for the vault values.

3. **Final import.** Stop the rehearsal server if it is still running. Reset the database and import again, as in step 5. This picks up users who registered since the rehearsal.
4. Remove `LEGACY_USER_ENCRYPT_SECRET` from `/srv/html/wpe/.env`, and set `SOCIAL_POSTING_ENABLED=true`. Then check LinkedIn: `npm run wpe -- social refresh` must print status `'refreshed'`.

## 8. Start the service and switch Apache

```bash
sudo cp /srv/html/wpe/deploy/wpe.service /etc/systemd/system/wpe.service
sudo systemctl daemon-reload
sudo systemctl enable --now wpe
systemctl status wpe
curl -sI http://127.0.0.1:3000 | head -1      # HTTP/1.1 200 OK (401: STAGING_PASSWORD is set; add -u x:<password>)
```

The service runs `node build` from `/srv/html/wpe` as `www-data`. It applies pending migrations on start, and its built-in scheduler evaluates votings every minute.

Now activate both vhosts at once (the edited old one from step 6 and the new one):

```bash
sudo a2ensite wpe
sudo apachectl configtest && sudo systemctl reload apache2
```

Check:

```bash
curl -sI https://world-parliament.org | grep -i -E '^HTTP|x-robots'          # 200, no X-Robots-Tag
curl -sI https://digitalrepublic.world | grep -i '^location'                 # https://world-parliament.org/
curl -sI https://www.world-parliament.org | grep -i '^location'              # https://world-parliament.org/
curl -sI https://demo.tgde.org | grep -i -E '^HTTP|x-robots'                 # 200 (or 401 with a password), noindex
journalctl -u wpe -f                                                         # logs
```

The site is live again; downtime ends here.

## 9. Scrapers via cron

Replace the old Symfony lines with the new command:

| Old                                                                  | New                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `php bin/console wpe:scrape AU borchert Australia --delete --update` | `npm run --silent wpe -- scrape AU borchert Australia --delete --update` |
| `php bin/console …evaluatevoting…`                                   | _(remove: the app does this itself)_                                     |
| `php bin/console wpe:tokenrefresh --linkedin`                        | _(remove: the app rotates the token itself)_                             |

See [`crontab.example`](crontab.example). The new commands must run with `cd /srv/html/wpe` first, so the CLI finds `.env` and `python/`.

```bash
sudo mkdir -p /var/log/wpe && sudo chown www-data /var/log/wpe
sudo crontab -u www-data -e
```

## 10. Deployments from GitHub

`.github/workflows/deploy.yml` now does, in `/srv/html/wpe`: `git pull`, `npm ci` (when the lock file changed), `npm run build`, `npm run db:migrate` and `sudo systemctl restart wpe`.

The SSH user (`SERVER_USER`) needs:

- write access to `/srv/html/wpe` (step 4 made it the owner);
- this sudoers rule (`sudo visudo -f /etc/sudoers.d/wpe`):

```
<deploy-user> ALL=(root) NOPASSWD: /usr/bin/systemctl restart wpe
```

The workflow pulls `develop`. Until `wpe_revamp_2026` is merged into `develop`, `.github/workflows/deploy-revamp.yml` does the same on every push to `wpe_revamp_2026`. After the merge, switch the server checkout (`git checkout develop`) and delete `deploy-revamp.yml`, so only one workflow deploys to `/srv/html/wpe`.

## 11. Tell the users

- Accounts and passwords are unchanged. Members who verified their mobile number before do not need to do it again.
- Earlier initiatives, votes and **delegations** were not carried over. Everyone who wants to delegate must do so again.
- Old links to initiatives no longer work on `world-parliament.org`; the old platform stays readable at `https://demo.tgde.org`.
- Accounts created or votes cast on `demo.tgde.org` from now on stay there; they do not reach the new site. Protect it with a password (see `apache-legacy.conf`) if that could confuse people.

## Parallel run: new app at digitalrepublic.world, old app stays at world-parliament.org

Instead of switching right away (steps 6–8), both apps can run side by side for a while, each with its own database:

| Address                                                             | Serves                     | Database   |
| ------------------------------------------------------------------- | -------------------------- | ---------- |
| `world-parliament.org`, `www.world-parliament.org`, `demo.tgde.org` | the Symfony app, unchanged | `wpe_main` |
| `digitalrepublic.world` (`www.` redirects)                          | the new app (port 3000)    | `wpe2026`  |

Do steps 0–5, then instead of 6–8:

1. In `/srv/html/wpe/.env`: `ORIGIN=https://digitalrepublic.world` and `SOCIAL_POSTING_ENABLED=false`. Only one app may use the LinkedIn/Facebook accounts, and during the parallel run that is the old one. With `false` the new app neither posts nor rotates the LinkedIn token. To be completely sure, leave the `LKIN_*`/`FB_*` lines empty.
2. Leave the old vhost and the old cron jobs (including `wpe:tokenrefresh`) as they are.
3. Certificate and vhost for the new app (see the AAAA note in step 6 first).

   Check with `sudo apachectl -S` that no old vhost still has `digitalrepublic.world` as `ServerAlias`; remove it there if so. Otherwise the old site answers the domain and certbot fails with a 404.

   If `apachectl -S` lists the old vhosts with an address (`157.90.165.69:80`) instead of `*:80`, Apache only considers vhosts with that same address for IPv4 requests. That is why the vhosts below and `apache-wpe-parallel.conf` use `<VirtualHost 157.90.165.69:80 *:80>`; adjust the IP if yours differs. In this setup certbot's `--apache` plugin fails, so get the certificate through a temporary challenge vhost:

   ```bash
   sudo a2enmod proxy proxy_http headers ssl rewrite
   sudo mkdir -p /var/www/letsencrypt/.well-known/acme-challenge
   sudo tee /etc/apache2/sites-available/digitalrepublic-acme.conf >/dev/null <<'CONF'
   <VirtualHost 157.90.165.69:80 *:80>
       ServerName digitalrepublic.world
       ServerAlias www.digitalrepublic.world
       DocumentRoot /var/www/letsencrypt
       <Directory /var/www/letsencrypt>
           Require all granted
           Options None
           AllowOverride None
       </Directory>
   </VirtualHost>
   CONF
   sudo a2ensite digitalrepublic-acme && sudo apachectl configtest && sudo systemctl reload apache2
   echo ok | sudo tee /var/www/letsencrypt/.well-known/acme-challenge/test
   curl -4 http://digitalrepublic.world/.well-known/acme-challenge/test   # ok
   curl -6 http://digitalrepublic.world/.well-known/acme-challenge/test   # ok
   sudo certbot certonly --webroot -w /var/www/letsencrypt --cert-name digitalrepublic \
     -d digitalrepublic.world -d www.digitalrepublic.world
   sudo a2dissite digitalrepublic-acme
   sudo cp /srv/html/wpe/deploy/apache-wpe-parallel.conf /etc/apache2/sites-available/wpe.conf
   ```

   Renewals use the same webroot: the port-80 vhost in `wpe.conf` serves `/.well-known/acme-challenge/` from `/var/www/letsencrypt`. Check with `sudo certbot renew --dry-run`.

   Enable `wpe` only after certbot succeeded: a vhost that points to a missing certificate makes `apachectl configtest` (and every later certbot run) fail with `SSLCertificateFile: file … does not exist`. If that happens, `sudo a2dissite wpe`, run certbot, then `sudo a2ensite wpe`.

4. Start the service (step 8, first block), then `sudo a2ensite wpe && sudo apachectl configtest && sudo systemctl reload apache2`.
5. Scrapers (step 9): keep running them in the old app only, or in both apps (each imports into its own database).

What to keep in mind while both run:

- **Two separate user bases.** People who register on the old site after your import do not exist on the new one, and the other way round.
- **Final switch.** Reset `wpe2026` and import again with `--fresh` (step 5), which also removes everything created on the new site during the parallel run. Then follow steps 6–11 with `apache-wpe.conf`, `ORIGIN=https://world-parliament.org` and the LinkedIn/Facebook values; `digitalrepublic.world` then redirects to `world-parliament.org`.
- **Browsers that visited `digitalrepublic.world` before** may still jump to `world-parliament.org`: the old site answered it with a permanent redirect, which browsers cache. A private window or clearing the browser cache fixes it; new visitors are not affected.
- **`.env` changes** (for example emptying `STAGING_PASSWORD`) only take effect after `sudo systemctl restart wpe`.
- **Search engines** see the same content twice. If that matters, protect the new site with a password ([STAGING.md](STAGING.md) shows `STAGING_PASSWORD`).

## Rollback

The old app never stopped and its database was never written to by the new one, so rolling back only moves the domains:

```bash
sudo a2dissite wpe
sudo cp ~/<that vhost>.conf /etc/apache2/sites-available/ && sudo systemctl reload apache2
sudo systemctl disable --now wpe
crontab -e        # re-enable the old lines
```

Restore the old app's LinkedIn/Facebook values (step 7.2, with the values from step 1) and run `cache:clear`.

## Later

- Keep the old database as long as `demo.tgde.org` runs; keep the `pg_dump` file from step 2 as an archive of the historical initiatives and results in any case.
- To retire the old site: `sudo a2dissite <that vhost>`, archive `/data/httpd/demo.tgde.org`, drop the old database, and let `demo.tgde.org` redirect to `https://world-parliament.org` (add it to the `ServerAlias` lines of the redirect vhosts in `wpe.conf` and to the `wpe` certificate).
