import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// scrypt from Node's crypto module (OpenSSL); parameters per OWASP's password storage guidance.
const N = 2 ** 17;
const r = 8;
const p = 1;
const KEY_LEN = 64;
const MAXMEM = 256 * 1024 * 1024;

const derive = (password: string, salt: Buffer, options: ScryptOptions, keyLen: number) =>
	new Promise<Buffer>((resolve, reject) =>
		scrypt(password.normalize('NFKC'), salt, keyLen, options, (err, key) => (err ? reject(err) : resolve(key)))
	);

export function passwordProblem(password: string): string | null {
	if (password.length < 12) return 'Use at least 12 characters.';
	if (password.length > 256) return 'Use at most 256 characters.';
	return null;
}

/** Returns `scrypt$N$r$p$salt$key` with base64 salt and key. */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await derive(password, salt, { N, r, p, maxmem: MAXMEM }, KEY_LEN);
	return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
	const [cost, blockSize, parallel] = parts.slice(1, 4).map(Number);
	const salt = Buffer.from(parts[4], 'base64');
	const expected = Buffer.from(parts[5], 'base64');
	if (![cost, blockSize, parallel].every(Number.isInteger) || salt.length === 0 || expected.length === 0) return false;
	const key = await derive(password, salt, { N: cost, r: blockSize, p: parallel, maxmem: MAXMEM }, expected.length);
	return timingSafeEqual(key, expected);
}
