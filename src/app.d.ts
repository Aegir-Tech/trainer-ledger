declare global {
	namespace App {
		interface Locals {
			/** Set when the request carries a live owner session. */
			owner: string | null;
		}
	}
}

export {};
