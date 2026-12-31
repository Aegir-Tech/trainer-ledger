declare global {
	namespace App {
		interface Locals {
			/** Set when the request carries a live owner session. */
			owner: string | null;
		}
		interface PageState {
			/** The document open in the viewer of `DocumentPicker`, so that Back closes it instead of leaving the form. */
			viewing?: string;
		}
	}
}

export {};
