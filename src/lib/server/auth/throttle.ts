/** Counts failed sign-ins per client and blocks a client for a window after too many. */
export class LoginThrottle {
	private readonly failures = new Map<string, { count: number; first: number }>();
	private readonly limit: number;
	private readonly windowMs: number;

	constructor(limit = 5, windowMs = 15 * 60 * 1000) {
		this.limit = limit;
		this.windowMs = windowMs;
	}

	/** Milliseconds the client must wait, or 0. */
	blockedFor(client: string, now: number): number {
		const entry = this.failures.get(client);
		if (!entry) return 0;
		const remaining = entry.first + this.windowMs - now;
		if (remaining <= 0) {
			this.failures.delete(client);
			return 0;
		}
		return entry.count >= this.limit ? remaining : 0;
	}

	fail(client: string, now: number): void {
		const entry = this.failures.get(client);
		if (entry) entry.count += 1;
		else this.failures.set(client, { count: 1, first: now });
	}

	succeed(client: string): void {
		this.failures.delete(client);
	}
}
