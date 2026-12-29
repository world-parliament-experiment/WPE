import { enhance, type SubmitFunction } from '$app/forms';
import { fromAction } from 'svelte/attachments';

/** Progressive enhancement for forms as an attachment: `<form {@attach enhanced(submit)}>`. */
export const enhanced = (submit?: SubmitFunction) =>
	fromAction(enhance as (el: HTMLFormElement, arg: SubmitFunction | undefined) => void, () => submit);

/** Submit handler that tracks a busy flag and keeps form values on failure. */
export function busySubmit(set: (busy: boolean) => void): SubmitFunction {
	return () => {
		set(true);
		return async ({ result, update }) => {
			await update({ reset: result.type === 'success' });
			set(false);
		};
	};
}
