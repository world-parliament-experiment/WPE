import { purgeExpired } from './auth.js';
import { config } from './config.js';
import { maintainDiscord } from './integrations/discord.js';
import { maintainSocial } from './integrations/social.js';
import { runLifecycle } from './voting/service.js';

let timer: ReturnType<typeof setInterval> | undefined;
let running: Promise<void> | undefined;

async function tick() {
	try {
		const report = await runLifecycle();
		if (report.opened || report.closed) console.info('[scheduler]', report);
		await purgeExpired();
	} catch (err) {
		console.error('[scheduler] lifecycle failed', err);
	}
	try {
		await maintainSocial();
	} catch (err) {
		console.error('[scheduler] social media failed', err);
	}
	try {
		await maintainDiscord();
	} catch (err) {
		console.error('[scheduler] discord failed', err);
	}
}

/** In-process scheduler replacing the legacy cron commands (activate/evaluate votings). */
export function startScheduler() {
	if (timer || !config.scheduler.enabled) return;
	const run = () => {
		running ??= tick().finally(() => (running = undefined));
	};
	timer = setInterval(run, config.scheduler.intervalSeconds * 1000);
	timer.unref?.();
	run();
}

/** Stop scheduling and wait for a running tick, so the database can be closed safely. */
export async function stopScheduler() {
	clearInterval(timer);
	timer = undefined;
	await running;
}
