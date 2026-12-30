import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { getEnrollment, listEnrollments } from '#lib/server/courses/enrollments.ts';
import { SERIES } from '#lib/server/presentations/content.ts';
import { attendees, getSession, listSessions } from '#lib/server/presentations/sessions.ts';
import { TRACKS, TRACK_LABELS, isTrack } from '#lib/server/standards/pack.ts';
import { PHASES, hoursText, type LogKind } from '#lib/server/standards/training.ts';
import { logContext, packFor } from '#lib/server/training/context.ts';
import { KINDS, KINDS_FOR, LogError, PHASES_FOR, addEntries, creditLimit, getEntry, listEntries } from '#lib/server/training/log.ts';
import { zoned } from '#lib/server/training/time.ts';
import { formChoices, fromPresentation, nextPart, readForm, usualProfessional, type FormValues } from '#lib/server/training/view.ts';
import type { Actions, PageServerLoad } from './$types';

const singlePerson = (kind: LogKind) => kind === 'external_total' || kind === 'credit';
const COUNTED = ['academic', 'confined', 'open'] as const;

export const load: PageServerLoad = ({ url, locals }) => {
	const { db } = app();
	const { now, timeZone } = logContext(locals.owner!);
	const open = listEnrollments(db).filter((e) => e.status === 'preparing' || e.status === 'in_training');
	const course = open.find((e) => e.id === url.searchParams.get('course'));
	const presentation = getSession(db, url.searchParams.get('presentation') ?? '');
	const after = getEntry(db, url.searchParams.get('after') ?? '');
	const wanted = course?.track ?? presentation?.track ?? after?.track ?? url.searchParams.get('track') ?? '';
	const track = isTrack(wanted) ? wanted : (TRACKS.find((t) => open.some((e) => e.track === t)) ?? 'dmc');
	const kinds = KINDS_FOR[track];
	const kind = kinds.find((k) => k === url.searchParams.get('kind')) ?? 'session';

	let values: FormValues = usualProfessional(db);
	let people = course ? [course.id] : [];
	if (kind === 'session' && presentation) {
		values = { ...values, ...fromPresentation(presentation, SERIES[presentation.series], timeZone) };
		people = attendees(db, presentation.id).map((e) => e.id);
	} else if (kind === 'session' && after) {
		values = nextPart(after);
		people = listEntries(db).filter((e) => e.groupId === after.groupId && e.state !== 'void').map((e) => e.enrollmentId);
	} else if (singlePerson(kind)) values = {};

	const pack = course && packFor(course.id);
	const limit = pack && creditLimit(pack, track);
	return {
		track,
		trackLabel: TRACK_LABELS[track],
		tracks: TRACKS.filter((t) => open.some((e) => e.track === t)).map((value) => ({ value, label: TRACK_LABELS[value] })),
		course: course ? { id: course.id, name: course.fullName } : null,
		kind,
		kinds: kinds.map((value) => ({ value, label: KINDS[value] })),
		single: singlePerson(kind),
		phases: PHASES_FOR[track].map((value) => ({ value, label: PHASES[value] })),
		choices: formChoices,
		creditLimit: kind === 'credit' && limit ? hoursText(limit) : null,
		enrolled: open.filter((e) => e.track === track).map((e) => ({ id: e.id, name: e.fullName })),
		values,
		people,
		source: presentation && kind === 'session' ? SERIES[presentation.series] : null,
		presentations:
			kind === 'session'
				? listSessions(db)
						.filter((s) => s.track === track && s.endedAt)
						.slice(0, 10)
						.map((s) => ({ id: s.id, title: SERIES[s.series], date: zoned(Date.parse(s.startedAt), timeZone).date, people: s.attendees.join(', ') }))
				: [],
		today: zoned(now.getTime(), timeZone).date,
		timeZone
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const input = readForm(data);
		const people = data.getAll('people').map(String).filter(Boolean);
		const rows = Object.fromEntries(
			COUNTED.map((c) => [c, { hours: String(data.get(`hours-${c}`) ?? '').trim(), direct: String(data.get(`direct-${c}`) ?? '').trim() }])
		);
		const inputs =
			input.kind === 'external_total'
				? COUNTED.filter((c) => rows[c].hours || rows[c].direct).map((c) => ({ ...input, category: c, hours: rows[c].hours, directHours: rows[c].direct }))
				: [input];
		let ids: string[];
		try {
			ids = addEntries(app().db, people, inputs, packFor, logContext(locals.owner!));
		} catch (err) {
			if (err instanceof LogError) return fail(400, { error: err.message, values: input as FormValues, people, rows });
			throw err;
		}
		const course = people.length === 1 && getEnrollment(app().db, people[0]) ? `&course=${people[0]}` : '';
		redirect(303, `/training?added=${ids.length}&last=${ids[0]}${course}`);
	}
};

