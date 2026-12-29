import type { Transporter } from 'nodemailer';
import { config } from '../config.js';

export interface Mail {
	to: string;
	subject: string;
	text: string;
}

let transporter: Promise<Transporter> | null = null;

function smtp(): Promise<Transporter> {
	transporter ??= import('nodemailer').then((m) => m.default.createTransport(config.mail.transport));
	return transporter;
}

/**
 * Mail integration.
 * - `MAIL_TRANSPORT=log` (default) prints mails to the server log – ideal for development.
 * - `MAIL_TRANSPORT=smtp://user:pass@host:587` (or `smtps://…`) delivers via SMTP.
 */
export async function sendMail(mail: Mail): Promise<void> {
	if (config.staging) mail = { ...mail, subject: `[TEST] ${mail.subject}` };
	if (config.mail.transport === 'log') {
		console.info(`\n[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}\n`);
		return;
	}
	if (/^smtps?:\/\//.test(config.mail.transport)) {
		await (await smtp()).sendMail({ from: config.mail.from, ...mail });
		return;
	}
	throw new Error(`Unsupported MAIL_TRANSPORT "${config.mail.transport}" (use "log" or an smtp:// URL)`);
}

export const mailLogsOnly = () => config.mail.transport === 'log';
