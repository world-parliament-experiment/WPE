/** Small in-memory fixed-window rate limiter (per process). */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
	const now = Date.now();
	const bucket = buckets.get(key);
	if (!bucket || bucket.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		if (buckets.size > 50_000) {
			for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
		}
		return true;
	}
	bucket.count++;
	return bucket.count <= limit;
}
