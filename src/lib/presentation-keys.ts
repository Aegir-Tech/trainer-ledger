export type RemoteAction = 'forward' | 'back' | 'takeaway' | 'pause';

const KEYS: Record<string, RemoteAction> = {
	arrowright: 'forward',
	pagedown: 'forward',
	arrowleft: 'back',
	pageup: 'back',
	r: 'takeaway',
	p: 'pause'
};

/** What a key press, or a presentation remote, asks for. Repeats and browser shortcuts ask for nothing. */
export function remoteAction(e: Pick<KeyboardEvent, 'key' | 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey'>): RemoteAction | undefined {
	if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return undefined;
	return KEYS[e.key.toLowerCase()];
}
