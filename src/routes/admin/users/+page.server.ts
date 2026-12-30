import { fail } from '@sveltejs/kit';
import { sendAccountDeletedMail } from '#lib/server/account.js';
import { audit, getUserBrief, listUsers, ROLES, updateUser, type Role } from '#lib/server/admin.js';
import { hasRole, invalidateUserSessions, type SessionUser } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireRole, str } from '#lib/server/forms.js';
import { deleteAccount, isDeletedAccount } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

const rank = (role: Role) => ROLES.indexOf(role);

/** Admins may only manage people below their own rank, and never themselves. */
const canManage = (actor: SessionUser, target: { id: number; role: Role }) =>
	actor.id !== target.id && (actor.role === 'superadmin' || rank(target.role) < rank(actor.role));

export const load: PageServerLoad = async (event) => {
	const actor = requireRole(event, 'admin');
	const q = (event.url.searchParams.get('q') ?? '').slice(0, 100);
	const page = Math.max(1, Number(event.url.searchParams.get('page')) || 1);
	const result = await listUsers({ q, page });
	return {
		...result,
		q,
		rows: result.rows.map((r) => ({ ...r, manageable: canManage(actor, r), deleted: isDeletedAccount(r) })),
		assignableRoles: ROLES.filter((r) => actor.role === 'superadmin' || rank(r) < rank(actor.role))
	};
};

async function target(event: Parameters<Actions[string]>[0]) {
	const actor = requireRole(event, 'admin');
	const form = await event.request.formData();
	const user = await getUserBrief(int(form, 'userId') ?? 0);
	if (!user || !canManage(actor, user)) return { actor, form, user: null };
	return { actor, form, user };
}

export const actions: Actions = {
	role: async (event) => {
		const { actor, form, user } = await target(event);
		const role = str(form, 'role', 20) as Role;
		if (!user || !ROLES.includes(role) || (actor.role !== 'superadmin' && rank(role) >= rank(actor.role))) {
			return fail(403, { error: 'admin.notAllowed' });
		}
		await updateUser(user.id, { role });
		await audit(actor.id, 'user.role', 'user', user.id, { from: user.role, to: role });
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	},
	disable: async (event) => {
		const { actor, form, user } = await target(event);
		if (!user) return fail(403, { error: 'admin.notAllowed' });
		const disabled = form.get('disabled') === '1';
		await updateUser(user.id, { disabled });
		if (disabled) await invalidateUserSessions(user.id);
		await audit(actor.id, disabled ? 'user.disabled' : 'user.enabled', 'user', user.id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	},
	verify: async (event) => {
		const { actor, user } = await target(event);
		if (!user || !hasRole(actor, 'admin')) return fail(403, { error: 'admin.notAllowed' });
		await updateUser(user.id, { emailVerifiedAt: new Date() });
		await audit(actor.id, 'user.verified', 'user', user.id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	},
	/** Right to erasure for requests that arrive by e-mail: the same anonymisation as in the settings. */
	anonymize: async (event) => {
		const { actor, form, user } = await target(event);
		if (!user || form.get('confirm') !== 'on') return fail(403, { error: 'admin.notAllowed' });
		const contact = await deleteAccount(user.id, {
			removeComments: form.get('removeComments') === 'on',
			actorId: actor.id
		});
		if (contact) await sendAccountDeletedMail(contact);
		setFlash(event.cookies, { type: 'success', key: 'admin.anonymized' });
		return { ok: true };
	},
	/** Manual override, e.g. for people verified in person who cannot receive SMS. */
	verifyPhone: async (event) => {
		const { actor, user } = await target(event);
		if (!user || !hasRole(actor, 'admin')) return fail(403, { error: 'admin.notAllowed' });
		await updateUser(user.id, { phoneVerifiedAt: new Date() });
		await audit(actor.id, 'user.phone_verified', 'user', user.id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	}
};
