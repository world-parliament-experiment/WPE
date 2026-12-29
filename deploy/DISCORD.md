# Discord: sign-in, server membership and proposal discussions

The app can use Discord in three ways. All of them are optional and run from the app itself, without a separate bot process:

1. **"Continue with Discord"** on the sign-in and sign-up pages. New members still choose a username and country and confirm the three pledges; they get no password (they can set one later under _Settings_). Existing members connect Discord under _Settings_.
2. **Server membership and roles.** Whoever signs in with Discord is added to the WPE server. The bot gives everyone a _Member_ role, and a _Verified voter_ role once they may vote. Roles follow the account (verification, disabling, deletion, disconnecting) within a minute and are re-checked daily.
3. **One forum post per proposal.** Every open, visible proposal gets a post in a forum channel with its title, summary, topic and a link. The post announces when voting starts and the result, is locked while moderators hide the proposal, and is linked from the initiative page ("Discuss on Discord").

> [!IMPORTANT]
> Discord never replaces the phone check. Signing up with Discord can confirm the e-mail address (if Discord verified it), but **voting, delegating, proposing and commenting still require a mobile number verified by SMS**, exactly as for every other account. The _Verified voter_ role is only given after that check.

Use a **separate Discord application and test server for staging** (`beta.digitalrepublic.world`). Otherwise the test copy would open posts on the real server.

## 1. Create the Discord application

1. Open <https://discord.com/developers/applications> → **New Application**, name it e.g. "World Parliament Experiment".
2. **OAuth2** page:
   - Copy **Client ID** → `DISCORD_CLIENT_ID` and **Client Secret** (Reset Secret) → `DISCORD_CLIENT_SECRET`.
   - Under **Redirects**, add `https://<your domain>/auth/discord/callback`, e.g. `https://digitalrepublic.world/auth/discord/callback`. Add one line per domain the app is served under. It must match `PUBLIC_URL` (or `ORIGIN`) exactly.
3. **Bot** page:
   - **Reset Token** → `DISCORD_BOT_TOKEN`. Keep it secret; anyone with it controls the bot.
   - Turn **Public Bot** off. No privileged gateway intents are needed.
4. **Installation** page: set the install link to **None** (the bot is only for your server).

With only steps 1–2, "Continue with Discord" works but nobody is added to a server. Steps 3–5 enable membership, roles and forum posts.

## 2. Prepare the server

1. Turn on **Developer Mode** in your Discord client (User Settings → Advanced) so you can copy IDs with right-click → **Copy ID**.
2. Right-click the server icon → **Copy Server ID** → `DISCORD_GUILD_ID`.
3. **Server Settings → Roles**: create **Member** and **Verified voter** (names are up to you). Copy their IDs → `DISCORD_MEMBER_ROLE_ID`, `DISCORD_VERIFIED_ROLE_ID`.
4. Create a **Forum** channel, e.g. `#proposals`. Copy its ID → `DISCORD_FORUM_CHANNEL_ID`.
   - Suggested permissions: `@everyone` may view and reply (**Send Messages in Posts**) but not **Create Posts**, so every post belongs to a proposal. You can limit replies to the _Member_ role instead.
   - Optional **tags**: a forum tag whose name equals a topic (e.g. "Climate") or a scope (`global`, `national`, …) is added to new posts automatically (at most 5).
5. **Server Settings → Invites** (or right-click a channel → Invite People): create an invite that never expires → `DISCORD_INVITE_URL`. It is shown to people who aren't on the server yet.

## 3. Add the bot to the server

Open this link (replace `CLIENT_ID`), pick your server and confirm:

```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot&permissions=326685969409
```

The permissions are: Create Invite, Manage Roles, View Channels, Send Messages, Embed Links, Manage Threads, Create Public Threads, Send Messages in Threads.

Then, under **Server Settings → Roles**, drag the bot's role **above** _Member_ and _Verified voter_. Discord only lets a bot assign roles below its own.

## 4. Configure and restart

Add to the app's environment (`.env` or the systemd unit), then restart (`sudo systemctl restart wpe`):

```bash
DISCORD_CLIENT_ID=…
DISCORD_CLIENT_SECRET=…
DISCORD_BOT_TOKEN=…
DISCORD_GUILD_ID=…
DISCORD_FORUM_CHANNEL_ID=…
DISCORD_MEMBER_ROLE_ID=…
DISCORD_VERIFIED_ROLE_ID=…
DISCORD_INVITE_URL=https://discord.gg/…
```

_Admin › Social media_ shows what is switched on, how many accounts are linked, how many forum posts exist and the latest errors. It also shows the exact redirect URL to register in step 1.

## How it behaves

- **Backlog:** after the first start, posts for existing open proposals are created gradually (3 per minute) to stay within Discord's rate limits. Decided proposals don't get a post.
- **Retries:** failed requests are retried with growing pauses (2 min … 24 h). The error is shown in the admin area and the server log (`[discord]`).
- **Deleted posts:** if a moderator deletes a post on Discord, the app leaves it deleted and does not recreate it.
- **Leaving the server:** roles can't be given to someone who left. Signing in with Discord again adds them back; the invite link works too, and the daily re-check restores their roles.
- **Accounts with the same e-mail:** if someone signs in with a Discord account whose e-mail already belongs to a WPE account, they are asked to sign in with their password and connect Discord under _Settings_. Accounts are never merged automatically.
- **Disconnecting** removes the WPE roles on Discord. An account without password must set one first, so it can still sign in.
- **Deleting an account** removes the roles and the link.
- **Privacy:** the app stores the Discord user ID and username only. Access tokens are used once for joining the server and not kept.
