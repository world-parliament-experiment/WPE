import { afterEach, describe, expect, it, vi } from 'vitest';

const ENV = {
	STAGING: 'true',
	SOCIAL_POSTING_ENABLED: 'true',
	LKIN_ORGANIZATION: '1234',
	LKIN_ACCESS_TOKEN: 'live-access',
	LKIN_REFRESH_TOKEN: 'live-refresh',
	LKIN_CLIENT_ID: 'client',
	LKIN_CLIENT_SECRET: 'secret',
	FB_PAGE_ID: '999',
	FB_PAGE_TOKEN: 'page-token'
};

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	vi.resetModules();
});

describe('STAGING=true', () => {
	it('never uses the live LinkedIn and Facebook accounts', async () => {
		for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
		vi.resetModules();
		const { config } = await import('../src/lib/server/config.js');
		const { configuredNetworks } = await import('../src/lib/server/integrations/social.js');

		expect(config.staging).toBe(true);
		expect(config.social.enabled).toBe(false);
		expect(config.social.linkedin).toMatchObject({ organization: '', accessToken: '', refreshToken: '', clientId: '' });
		expect(config.social.facebook).toMatchObject({ pageId: '', pageToken: '' });
		expect(configuredNetworks()).toEqual([]);
	});

	it('marks e-mails as test mails', async () => {
		vi.stubEnv('STAGING', 'true');
		vi.stubEnv('MAIL_TRANSPORT', 'log');
		vi.resetModules();
		const { sendMail } = await import('../src/lib/server/integrations/mailer.js');
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		await sendMail({ to: 'a@example.org', subject: 'Confirm your e-mail', text: 'Hi' });
		expect(String(info.mock.calls[0][0])).toContain('subject="[TEST] Confirm your e-mail"');
	});

	it('is off by default', async () => {
		vi.stubEnv('LKIN_ORGANIZATION', '1234');
		vi.resetModules();
		const { config } = await import('../src/lib/server/config.js');
		expect(config.staging).toBe(false);
		expect(config.social.linkedin.organization).toBe('1234');
	});
});

describe('STAGING_PASSWORD', () => {
	const event = (path: string, init: RequestInit = {}, cookie?: string) => {
		const url = new URL(`https://wpe.test${path}`);
		const request = new Request(url, init);
		return {
			url,
			request,
			getClientAddress: () => '203.0.113.9',
			cookies: {
				get: () => cookie,
				serialize: (name: string, value: string) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax`
			}
		} as unknown as import('@sveltejs/kit').RequestEvent;
	};
	const post = (password: string, next = '/initiatives?x=1') =>
		event('/__staging', { method: 'POST', body: new URLSearchParams({ password, next }) });

	it('shows a password page, then lets the visitor in with a cookie', async () => {
		const { stagingGate } = await import('../src/lib/server/staging.js');
		expect(await stagingGate(event('/'), '')).toBeNull();

		const gate = (await stagingGate(event('/initiatives?x=1'), 'pw-1'))!;
		expect(gate.status).toBe(401);
		const html = await gate.text();
		expect(html).toContain('<form method="post" action="/__staging">');
		expect(html).toContain('value="/initiatives?x=1"');

		const wrong = (await stagingGate(post('nope'), 'pw-1'))!;
		expect(wrong.status).toBe(401);
		expect(await wrong.text()).toContain('Wrong password');

		const ok = (await stagingGate(post('pw-1'), 'pw-1'))!;
		expect(ok.status).toBe(303);
		expect(ok.headers.get('location')).toBe('/initiatives?x=1');
		const token = /wpe_staging=([^;]+)/.exec(ok.headers.get('set-cookie')!)![1];

		expect(await stagingGate(event('/dashboard', {}, token), 'pw-1')).toBeNull();
		expect(await stagingGate(event('/dashboard', {}, token), 'other-password')).not.toBeNull();
		expect((await stagingGate(post('pw-1', 'https://evil.example'), 'pw-1'))!.headers.get('location')).toBe('/');
	});

	it('accepts the password as JSON (the page submits with fetch)', async () => {
		const { stagingGate } = await import('../src/lib/server/staging.js');
		const postJson = (password: string, next = '/dashboard') =>
			event('/__staging', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password, next })
			});

		const wrong = (await stagingGate(postJson('nope'), 'pw-2'))!;
		expect(wrong.status).toBe(401);
		expect(await wrong.json()).toEqual({ ok: false });

		const ok = (await stagingGate(postJson('pw-2'), 'pw-2'))!;
		expect(ok.status).toBe(200);
		expect(await ok.json()).toEqual({ ok: true, next: '/dashboard' });
		const token = /wpe_staging=([^;]+)/.exec(ok.headers.get('set-cookie')!)![1];
		expect(await stagingGate(event('/dashboard', {}, token), 'pw-2')).toBeNull();
		expect(await (await stagingGate(postJson('pw-2', '//evil.example'), 'pw-2'))!.json()).toMatchObject({ next: '/' });
	});

	it('also accepts HTTP Basic with any user name', async () => {
		const { hasStagingAccess } = await import('../src/lib/server/staging.js');
		const basic = (s: string) => `Basic ${Buffer.from(s).toString('base64')}`;
		expect(hasStagingAccess(basic('anna:pw:1'), 'pw:1')).toBe(true);
		expect(hasStagingAccess(basic('anna:wrong'), 'pw:1')).toBe(false);
		expect(hasStagingAccess('Bearer pw:1', 'pw:1')).toBe(false);
	});
});
