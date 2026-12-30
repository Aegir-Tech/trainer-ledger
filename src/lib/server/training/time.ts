/** Clock times in a named time zone, turned into real moments so that midnight and clock changes are counted correctly. */

const formats = new Map<string, Intl.DateTimeFormat>();
const formatFor = (timeZone: string) => {
	let format = formats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-US', {
			timeZone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		});
		formats.set(timeZone, format);
	}
	return format;
};

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/** The calendar date and clock time of a moment in a time zone. */
export function zoned(ms: number, timeZone: string): { date: string; time: string } {
	const p = Object.fromEntries(formatFor(timeZone).formatToParts(ms).map((x) => [x.type, x.value]));
	return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const asUtc = (date: string, time: string) => Date.parse(`${date}T${time}:00Z`);

/** Every moment a clock showed this date and time: none when the clocks skipped it, two when they went back over it. */
export function moments(date: string, time: string, timeZone: string): number[] {
	const wanted = asUtc(date, time);
	const offset = (ms: number) => {
		const z = zoned(ms, timeZone);
		return asUtc(z.date, z.time) - Math.floor(ms / MINUTE) * MINUTE;
	};
	const offsets = new Set([offset(wanted - DAY), offset(wanted), offset(wanted + DAY)]);
	return [...offsets]
		.map((o) => wanted - o)
		.filter((ms) => asUtc(zoned(ms, timeZone).date, zoned(ms, timeZone).time) === wanted)
		.sort((a, b) => a - b);
}

export const nextDate = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

export const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** The time zone this server runs in; set the TZ environment variable to change it. */
export const serverTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export interface Interval {
	startsAt: number;
	endsAt: number;
	minutes: number;
}

export type IntervalResult = Interval | { problem: 'skipped'; time: string } | { problem: 'order' } | { problem: 'ambiguous'; minutes: number[] } | { problem: 'mismatch'; minutes: number };

/**
 * The real length of a session from its start and end. Where the clocks went back and more than one length fits,
 * `minutes` must say which; it is never guessed.
 */
export function interval(date: string, start: string, end: string, nextDay: boolean, minutes: number | null, timeZone: string): IntervalResult {
	const starts = moments(date, start, timeZone);
	const ends = moments(nextDay ? nextDate(date) : date, end, timeZone);
	if (starts.length === 0) return { problem: 'skipped', time: start };
	if (ends.length === 0) return { problem: 'skipped', time: end };
	if (!nextDay && end <= start) {
		// Only an hour repeated by the clocks can end at an earlier clock time on the same date.
		if (starts.length === 1 && ends.length === 1) return { problem: 'order' };
	}
	const options = starts
		.flatMap((s) => ends.map((e) => ({ startsAt: s, endsAt: e, minutes: (e - s) / MINUTE })))
		.filter((o) => o.minutes > 0);
	if (options.length === 0) return { problem: 'order' };
	const lengths = [...new Set(options.map((o) => o.minutes))].sort((a, b) => a - b);
	if (minutes === null) return lengths.length === 1 ? options[0] : { problem: 'ambiguous', minutes: lengths };
	const match = options.find((o) => o.minutes === minutes);
	if (match) return match;
	return lengths.length === 1 ? { problem: 'mismatch', minutes: lengths[0] } : { problem: 'ambiguous', minutes: lengths };
}
