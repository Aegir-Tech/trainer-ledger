import { expect, it } from 'vitest';
import { remoteAction } from './presentation-keys.ts';

const press = (key: string, held = {}) => remoteAction({ key, repeat: false, altKey: false, ctrlKey: false, metaKey: false, ...held });

it('understands arrows, a presentation remote and the letter keys', () => {
	expect(['ArrowRight', 'PageDown', 'ArrowLeft', 'PageUp', 'r', 'R', 'p'].map((k) => press(k))).toEqual([
		'forward', 'forward', 'back', 'back', 'takeaway', 'takeaway', 'pause'
	]);
});

it('ignores other keys, held keys and browser shortcuts', () => {
	expect(press('x')).toBeUndefined();
	for (const held of ['repeat', 'altKey', 'ctrlKey', 'metaKey']) expect(press('r', { [held]: true }), held).toBeUndefined();
});
