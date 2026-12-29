/** Client-safe helpers shared by voting components. */

export type Stage = 'proposal' | 'ballot' | 'adopted' | 'rejected';
export type ChoiceValue = 1 | 0 | -1;
export const CHOICES: ChoiceValue[] = [1, -1, 0];

export interface VotingView {
	id: number;
	kind: 'support' | 'decision';
	state: 'scheduled' | 'open' | 'closed';
	opensAt: Date | string;
	closesAt: Date | string;
	quorum: number;
	outcome: 'pending' | 'accepted' | 'rejected' | 'no_quorum';
	eligible: number;
	countedAt: Date | string | null;
	talliedAt: Date | string | null;
	results: {
		yes: number;
		no: number;
		abstain: number;
		yesDelegated: number;
		noDelegated: number;
		abstainDelegated: number;
	} | null;
}

/** Supporters needed so that support / eligible exceeds the quorum. */
export const supportNeeded = (v: Pick<VotingView, 'eligible' | 'quorum'>) =>
	Math.max(1, Math.floor(v.quorum * v.eligible) + 1);

export const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

export const isOpenView = (v: Pick<VotingView, 'state' | 'closesAt'> | null | undefined) =>
	!!v && v.state === 'open' && new Date(v.closesAt).getTime() > Date.now();
