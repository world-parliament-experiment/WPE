# Staging: test the revamp with other people before the switch

> [!TIP]
> No server access or DNS yet? `npm run share` on your own computer gives testers a temporary public URL (see the README, "Share your local version").

This sets up a test copy of the new app at **`https://beta.digitalrepublic.world`**, next to the live Symfony site. Testers open it in any browser after entering a shared password. The live site, its database and its cron jobs are not touched.

The test copy runs with `STAGING=true`, which:

- shows a yellow "Test version" banner on every page;
- adds `[TEST]` to the subject of every e-mail;
- keeps the site out of search engines (`X-Robots-Tag: noindex`);
- **ignores all LinkedIn and Facebook settings.** Nothing is posted, and the LinkedIn token is not rotated. A rotation on staging would invalidate the token of the live site.

Real e-mails and real Twilio SMS work as on the live site, so registration can be tested end to end.

## 1. Prerequisites

- Node.js 22 on the server (see [MIGRATION.md, step 0](MIGRATION.md#0-prerequisites-one-time)).
- A DNS record for `beta.digitalrepublic.world` pointing to this server, set where `digitalrepublic.world` is managed. The live domains are not involved.
  1. Find the server's address: `dig +short demo.tgde.org` (or `curl -4 ifconfig.me` on the server; `curl -6 ifconfig.me` for IPv6).
  2. Add an **A** record with host `beta` and that IPv4 address, plus an **AAAA** record if the server has IPv6. A **CNAME** `beta` → `demo.tgde.org.` works too and follows the server if its address changes.
  3. Wait until `dig +short beta.digitalrepublic.world` shows the address before running certbot in step 6.
- The branch on GitHub. From your computer: `git push -u origin wpe_revamp_2026`.

## 2. Database

```bash
sudo -u postgres createuser --pwprompt wpe      # skip if the user already exists
sudo -u postgres createdb --owner=wpe wpe_staging
```

## 3. Install

```bash
cd /data/httpd
git clone --branch wpe_revamp_2026 https://github.com/world-parliament-experiment/WPE.git beta.digitalrepublic.world
cd beta.digitalrepublic.world
cp .env.example .env
chmod 640 .env && sudo chgrp www-data .env
```

Edit `.env`. Use **new** secrets, not the ones of the live site:

```ini
STAGING=true
PORT=3001
ORIGIN=https://beta.digitalrepublic.world
DATABASE_URL=postgres://wpe:<password>@localhost:5432/wpe_staging
# openssl rand -base64 48 (each)
BALLOT_PEPPER=…
ENCRYPTION_KEY=…

# Same mail and Twilio settings as the live site (see MIGRATION.md, step 1)
MAIL_TRANSPORT=smtps://…
MAIL_FROM="World Parliament Experiment <noreply@…>"
PHONE_VERIFICATION=required
SMS_TRANSPORT=twilio
TWILIO_ACCOUNT_SID=…
TWILIO_AUTH_TOKEN=…
TWILIO_FROM=…
SMS_DAILY_LIMIT=50

# Faster voting cycle, so testers can go from proposal to result in an afternoon
VOTING_QUORUM=0.001
VOTING_SUPPORT_DAYS=2
VOTING_BALLOT_DAYS=0.05
VOTING_RECOUNT_MINUTES=2

# Only for the import in step 4; remove it afterwards
LEGACY_USER_ENCRYPT_SECRET=<old USER_ENCRYPT_SECRET>
```

With these values a proposal advances as soon as **one** eligible member supports it, and a ballot runs for about **72 minutes**. Leave out `LKIN_*` and `FB_*`; they would be ignored anyway.

```bash
npm ci
npm run build
npm run db:migrate
npm run wpe -- test-sms +<your mobile number>
```

## 4. Fill it with data

Choose one.

**A. Real accounts (recommended).** This also tests the migration. Everyone can log in with their existing username and password, and members who verified their number before stay verified. Initiatives start empty.

```bash
npm run wpe -- import-legacy "postgres://<old_user>:<old_password>@localhost:5432/<old_db_name>" \
  --fresh --tz=Europe/Berlin
```

Then delete `LEGACY_USER_ENCRYPT_SECRET` from `.env`.

**B. Demo data, no personal data.** Example topics, initiatives in every stage, delegations, and demo accounts with the password `test` (`borchert` is superadmin). New registrations still need a real SMS.

```bash
NODE_ENV=production npm run wpe -- seed --force
```

## 5. Start the service

```bash
sudo cp deploy/wpe-staging.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wpe-staging
curl -sI http://127.0.0.1:3001 | head -1      # HTTP/1.1 200 OK
```

## 6. Apache, HTTPS and the shared password

```bash
sudo a2enmod proxy proxy_http headers ssl auth_basic authn_file
sudo htpasswd -c /etc/apache2/wpe-staging.htpasswd tester     # the password you give to testers
sudo cp deploy/apache-wpe-staging.conf /etc/apache2/sites-available/beta.digitalrepublic.world.conf
sudo a2ensite beta.digitalrepublic.world
sudo apachectl configtest && sudo systemctl reload apache2
sudo certbot --apache -d beta.digitalrepublic.world                   # choose "redirect to HTTPS"
```

Add more testers with `sudo htpasswd /etc/apache2/wpe-staging.htpasswd <name>` (without `-c`).

## 7. Automatic updates (optional)

Pushes to `wpe_revamp_2026` are deployed automatically to `/srv/html/wpe` (the `wpe` service) by `.github/workflows/deploy-revamp.yml`, not to this test copy. To update staging automatically as well, add a second job to that workflow with the commands below. It uses the same repository secrets as the live deployment. Allow the SSH user to restart the services (`sudo visudo -f /etc/sudoers.d/wpe`):

```
<deploy-user> ALL=(root) NOPASSWD: /usr/bin/systemctl restart wpe, /usr/bin/systemctl restart wpe-staging
```

The SSH user also needs write access to `/data/httpd/beta.digitalrepublic.world`. By hand, the same update is:

```bash
cd /data/httpd/beta.digitalrepublic.world && git pull && npm ci && npm run build && npm run db:migrate && sudo systemctl restart wpe-staging
```

## 8. Invite the testers

Send them the URL, the shared password, and the checklist below. Collect feedback as GitHub issues, for example with a `staging` label: one issue per problem, with steps, the expected and the actual result, browser and device, and a screenshot.

Checklist:

1. **Registration.** Sign up, confirm the e-mail (subject starts with `[TEST]`), verify the mobile number with the SMS code. Try a wrong code, "resend", and a number already in use.
2. **Existing account** (option A only). Log in with your old username and password; reset a forgotten password.
3. **Proposal.** Propose an initiative in a global topic and in a national one.
4. **Support.** Support someone else's proposal; it should move to the ballot within a few minutes.
5. **Delegation.** Delegate your vote to another tester: for everything, for one topic, and for one initiative. Then take it back. Check that a direct vote overrides the delegation.
6. **Ballot.** Vote yes, no or abstain; change and withdraw the vote while the ballot is open.
7. **Result** (after about 72 minutes). Delegates' votes (name, choice and number of votes carried) are public in the result; who delegated to them is not shown anywhere. The choice of everyone who voted for themselves only appears in the totals.
8. **Languages and devices.** Switch between the 7 languages (Arabic right-to-left), use a phone, use the keyboard only.
9. **Profile and settings.** Change display name, language, password; delete the account.
10. **Admin** (admins only). Moderate a comment, hide an initiative, look at the audit log.

## 9. Start again

To reset staging, for example before a second test round:

```bash
sudo systemctl stop wpe-staging
sudo -u postgres dropdb wpe_staging && sudo -u postgres createdb --owner=wpe wpe_staging
cd /data/httpd/beta.digitalrepublic.world && npm run db:migrate
# step 4 again, then:
sudo systemctl start wpe-staging
```

## 10. After the switch

Staging does not replace the switchover: [MIGRATION.md](MIGRATION.md) still installs a separate production copy in `/srv/html/wpe` (steps 4–8) with its own secrets and database. Once the new live site runs, either keep staging for future changes (point it at `develop` and reload demo data with option B), or remove it. If it holds real accounts (option A), remove or reseed it within a few weeks:

```bash
sudo systemctl disable --now wpe-staging
sudo a2dissite beta.digitalrepublic.world && sudo systemctl reload apache2
sudo -u postgres dropdb wpe_staging
sudo rm -rf /data/httpd/beta.digitalrepublic.world /etc/systemd/system/wpe-staging.service
```
