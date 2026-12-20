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
	it('accepts any user name with the shared password', async () => {
		const { hasStagingAccess } = await import('../src/lib/server/staging.js');
		const basic = (s: string) => `Basic ${Buffer.from(s).toString('base64')}`;
		expect(hasStagingAccess(null, '')).toBe(true);
		expect(hasStagingAccess(null, 'pw:1')).toBe(false);
		expect(hasStagingAccess(basic('anna:pw:1'), 'pw:1')).toBe(true);
		expect(hasStagingAccess(basic(':pw:1'), 'pw:1')).toBe(true);
		expect(hasStagingAccess(basic('anna:wrong'), 'pw:1')).toBe(false);
		expect(hasStagingAccess(basic('pw:1'), 'pw:1')).toBe(false);
		expect(hasStagingAccess('Bearer pw:1', 'pw:1')).toBe(false);
	});
});
