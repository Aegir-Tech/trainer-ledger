import { crc32, deflateSync } from 'node:zlib';
import { expect, type Page } from '@playwright/test';

export const username = 'trainer';
export const password = 'a long enough password';

export async function signIn(page: Page) {
	await page.goto('/login');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/$/);
}

/** Only the start of a picture: accepted as PNG, but no browser can show it. `picture()` makes a real one. */
export const png = (padding = 0) =>
	Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(padding)]);
export const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

const chunk = (type: string, data: Buffer) => {
	const body = Buffer.concat([Buffer.from(type), data]);
	const ends = Buffer.alloc(8);
	ends.writeUInt32BE(data.length, 0);
	ends.writeUInt32BE(crc32(body), 4);
	return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
};
/** A real PNG of one color with a white band across it. */
export function picture(width: number, height: number, color: [number, number, number]) {
	const line = (rgb: number[]) => Buffer.concat([Buffer.of(0), Buffer.alloc(width * 3, Buffer.from(rgb))]);
	const lines = Array.from({ length: height }, (_, y) => line(y > height / 3 && y < height / 2 ? [255, 255, 255] : color));
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2], 8);
	const start = Buffer.from('89504e470d0a1a0a', 'hex');
	return Buffer.concat([start, chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(lines))), chunk('IEND', Buffer.alloc(0))]);
}

const pad = (n: number) => String(n).padStart(2, '0');
/** A local calendar date `days` from today, as YYYY-MM-DD. */
export function dayOffset(days: number) {
	const d = new Date();
	d.setDate(d.getDate() + days);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
