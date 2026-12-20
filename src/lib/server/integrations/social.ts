import { config } from '../config.js';

export type SocialEvent = {
	event: 'proposal_created' | 'ballot_opened' | 'adopted' | 'rejected';
	initiativeId: number;
};

/**
 * Social media integration (stub). The legacy app posted to Facebook/LinkedIn.
 * Implement `publish` for a real network and enable with SOCIAL_POSTING_ENABLED=true.
 */
export interface SocialPoster {
	announce(event: SocialEvent): void;
}

class LoggingSocialPoster implements SocialPoster {
	announce(event: SocialEvent) {
		if (!config.social.enabled) return;
		// Fire-and-forget: never block a voting transaction on a third-party API.
		queueMicrotask(() => console.info('[social] would post', event));
	}
}

export const socialPoster: SocialPoster = new LoggingSocialPoster();
