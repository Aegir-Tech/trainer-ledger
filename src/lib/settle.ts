/** Longer than the gap in a double click. */
export const SETTLE_MS = 700;

/** Keeps a button that has just appeared from being pressed at once: a double click on the one it replaced would land on it. */
export function settle(button: HTMLButtonElement) {
	button.disabled = true;
	const timer = setTimeout(() => (button.disabled = false), SETTLE_MS);
	return () => clearTimeout(timer);
}
