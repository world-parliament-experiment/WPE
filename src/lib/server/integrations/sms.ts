import { config } from '../config.js';

export class SmsError extends Error {
	constructor(
		message: string,
		/** `invalid_number`: Twilio rejected the recipient; anything else is a delivery problem. */
		public reason: 'invalid_number' | 'failed'
	) {
		super(message);
	}
}

// Twilio error codes meaning "this number cannot receive SMS".
const INVALID_NUMBER_CODES = new Set([21211, 21214, 21265, 21407, 21408, 21610, 21612, 21614]);

/**
 * SMS integration.
 * - `SMS_TRANSPORT=log` (default) prints messages to the server log – ideal for development.
 * - `SMS_TRANSPORT=twilio` sends via Twilio Programmable Messaging (the same API the Symfony app used).
 */
export async function sendSms(to: string, body: string): Promise<void> {
	const { sms } = config;
	if (sms.transport === 'log') {
		console.info(`\n[sms] to=${to}\n${body}\n`);
		return;
	}
	if (sms.transport !== 'twilio')
		throw new Error(`Unsupported SMS_TRANSPORT "${sms.transport}" (use "log" or "twilio")`);

	const form = new URLSearchParams({ To: to, Body: body });
	form.set(sms.twilioFrom.startsWith('MG') ? 'MessagingServiceSid' : 'From', sms.twilioFrom);
	const auth = Buffer.from(`${sms.twilioAccountSid}:${sms.twilioAuthToken}`).toString('base64');
	const res = await fetch(
		`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sms.twilioAccountSid)}/Messages.json`,
		{
			method: 'POST',
			headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
			body: form,
			signal: AbortSignal.timeout(15_000)
		}
	);
	if (res.ok) return;
	const error = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
	const message = `Twilio ${res.status}${error.code ? ` (${error.code})` : ''}: ${error.message ?? res.statusText}`;
	throw new SmsError(message, error.code && INVALID_NUMBER_CODES.has(error.code) ? 'invalid_number' : 'failed');
}
