/** Calendar-date helpers on `YYYY-MM-DD` strings. Dates have no time zone; "today" is the server's local day. */

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
const utc = (date: string) => {
	const [y, m, d] = parts(date);
	return Date.UTC(y, m - 1, d);
};

export function isIsoDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const [y, m, d] = parts(value);
	const dt = new Date(utc(value));
	return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Adds calendar months, clamping to the last day of a shorter month (Aug 31 + 6 months = Feb 28/29). */
export function addMonths(date: string, months: number): string {
	const [y, m, d] = parts(date);
	const total = y * 12 + (m - 1) + months;
	const year = Math.floor(total / 12);
	const monthIndex = ((total % 12) + 12) % 12;
	return `${year}-${pad(monthIndex + 1)}-${pad(Math.min(d, daysInMonth(year, monthIndex)))}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysUntil = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);

/** The local calendar day of a Date. */
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
