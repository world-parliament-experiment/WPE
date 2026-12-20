/**
 * `npm run share` – show your local build to other people through a free Cloudflare quick tunnel.
 * Starts cloudflared, then the built app with the public tunnel URL as ORIGIN, protected by a
 * shared password and marked as a test version (STAGING=true). Demo data lives in ./data/share.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { arch, homedir, platform } from 'node:os';
import { join, resolve } from 'node:path';

const port = process.env.SHARE_PORT || '3001';
const databaseUrl = process.env.SHARE_DATABASE_URL || 'pglite://./data/share';
const password = process.env.STAGING_PASSWORD || randomBytes(6).toString('base64url');
const children: ChildProcess[] = [];
let stopping = false;

function stop(code = 0) {
	if (stopping) return;
	stopping = true;
	// SIGINT lets the app close its embedded database cleanly.
	for (const child of children) if (child.exitCode === null) child.kill('SIGINT');
	setTimeout(() => process.exit(code), 4000).unref();
	Promise.all(children.map((c) => (c.exitCode === null ? new Promise((r) => c.once('exit', r)) : null))).then(() =>
		process.exit(code)
	);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
	const result = spawnSync(cmd, args, { stdio: 'inherit', env, shell: platform() === 'win32' });
	if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

function findCloudflared(): string | null {
	const candidates = [
		process.env.CLOUDFLARED,
		join(homedir(), '.local/bin/cloudflared'),
		resolve('data/bin/cloudflared'),
		'/usr/local/bin/cloudflared',
		'/usr/bin/cloudflared',
		'/opt/homebrew/bin/cloudflared'
	].filter(Boolean) as string[];
	const found = candidates.find((p) => existsSync(p));
	if (found) return found;
	const which = spawnSync(platform() === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8' });
	return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : null;
}

async function installCloudflared(): Promise<string> {
	const cpu = { x64: 'amd64', arm64: 'arm64' }[arch() as string];
	if (platform() !== 'linux' || !cpu) {
		throw new Error(
			'cloudflared is not installed. macOS: `brew install cloudflared`; Windows: `winget install Cloudflare.cloudflared`.'
		);
	}
	const target = resolve('data/bin/cloudflared');
	console.info(`Downloading cloudflared (linux-${cpu}) to ${target} …`);
	const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${cpu}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
	mkdirSync(resolve('data/bin'), { recursive: true });
	const { writeFile } = await import('node:fs/promises');
	await writeFile(target, Buffer.from(await res.arrayBuffer()));
	chmodSync(target, 0o755);
	return target;
}

function startTunnel(bin: string): Promise<string> {
	return new Promise((resolveUrl, reject) => {
		const tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], {
			stdio: ['ignore', 'pipe', 'pipe']
		});
		children.push(tunnel);
		let log = '';
		const timer = setTimeout(() => reject(new Error(`No tunnel URL after 60 s:\n${log}`)), 60_000);
		const onData = (chunk: Buffer) => {
			log += chunk;
			const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(log)?.[0];
			if (url) {
				clearTimeout(timer);
				resolveUrl(url);
			}
		};
		tunnel.stdout.on('data', onData);
		tunnel.stderr.on('data', onData);
		tunnel.on('exit', (code) => {
			clearTimeout(timer);
			reject(new Error(`cloudflared exited (${code}):\n${log}`));
			if (!stopping) {
				console.error('\nThe tunnel closed. Run `npm run share` again (the URL will change).');
				stop(1);
			}
		});
	});
}

async function main() {
	if (!existsSync('build/index.js')) run('npm', ['run', 'build']);

	const env: NodeJS.ProcessEnv = {
		...process.env,
		DATABASE_URL: databaseUrl,
		STAGING: 'true',
		STAGING_PASSWORD: password,
		PORT: port,
		// Every request arrives from cloudflared on localhost; the real visitor is in this header.
		ADDRESS_HEADER: 'cf-connecting-ip',
		// A full proposal → ballot → result cycle within an afternoon (override in the environment).
		VOTING_BALLOT_DAYS: process.env.VOTING_BALLOT_DAYS || '0.05',
		VOTING_RECOUNT_MINUTES: process.env.VOTING_RECOUNT_MINUTES || '2'
	};
	const dataDir = databaseUrl.startsWith('pglite://') ? resolve(databaseUrl.slice('pglite://'.length)) : null;
	if (dataDir && !existsSync(dataDir)) {
		console.info('Creating demo data …');
		run('npm', ['run', '--silent', 'wpe', '--', 'seed'], env);
	}

	const url = await startTunnel(findCloudflared() ?? (await installCloudflared()));
	const app = spawn(process.execPath, ['build'], { stdio: 'inherit', env: { ...env, ORIGIN: url } });
	children.push(app);
	app.on('exit', (code) => {
		if (!stopping) {
			console.error(`The app stopped (${code}).`);
			stop(1);
		}
	});

	const line = '─'.repeat(64);
	console.info(`
${line}
  Share this with your testers:

  URL:       ${url}
  Password:  ${password}   (any user name)

  Demo accounts (password "test"): borchert (superadmin), mira,
  lucia, priya, kenji, lars, amina, sofia, david, olga, mei …
  Ballots last ~72 min here; e-mails and SMS codes appear below
  unless .env configures SMTP/Twilio. Ctrl+C stops everything.
${line}
`);
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : err);
	stop(1);
});
