import { eq } from 'drizzle-orm';
import { createI18n, isLocale } from '../i18n/core.js';
import { issueToken } from './auth.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { users } from './db/schema.js';
import { sendMail } from './integrations/mailer.js';

const mailI18n = (locale: string) => createI18n(isLocale(locale) ? locale : 'en');

/** Delivery problems must never break sign-up or reveal whether an account exists. */
async function deliver(mail: Parameters<typeof sendMail>[0]): Promise<boolean> {
	try {
		await sendMail(mail);
		return true;
	} catch (err) {
		console.error('[mail] delivery failed:', err instanceof Error ? err.message : err);
		return false;
	}
}

export async function sendVerificationMail(user: { id: number; email: string; displayName: string; locale: string }) {
	const token = await issueToken(user.id, 'verify_email');
	const { t } = mailI18n(user.locale);
	return deliver({
		to: user.email,
		subject: t('mail.verifySubject'),
		text: t('mail.verifyBody', { name: user.displayName, link: `${config.publicUrl}/verify/${token}` })
	});
}

export async function sendResetMail(user: { id: number; email: string; displayName: string; locale: string }) {
	const token = await issueToken(user.id, 'reset_password');
	const { t } = mailI18n(user.locale);
	return deliver({
		to: user.email,
		subject: t('mail.resetSubject'),
		text: t('mail.resetBody', { name: user.displayName, link: `${config.publicUrl}/reset/${token}` })
	});
}

/** For accounts without a password: deleting them is confirmed through a link sent by e-mail. */
export async function sendDeleteConfirmationMail(user: {
	id: number;
	email: string;
	displayName: string;
	locale: string;
}) {
	const token = await issueToken(user.id, 'delete_account');
	const { t } = mailI18n(user.locale);
	return deliver({
		to: user.email,
		subject: t('mail.deleteSubject'),
		text: t('mail.deleteBody', { name: user.displayName, link: `${config.publicUrl}/delete-account/${token}` })
	});
}

/** Sent to the old address right after deleting, so a deletion by someone else would not go unnoticed. */
export async function sendAccountDeletedMail(contact: { email: string; displayName: string; locale: string }) {
	const { t } = mailI18n(contact.locale);
	return deliver({
		to: contact.email,
		subject: t('mail.deletedSubject'),
		text: t('mail.deletedBody', { name: contact.displayName })
	});
}

export async function markVerified(userId: number) {
	await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
}
