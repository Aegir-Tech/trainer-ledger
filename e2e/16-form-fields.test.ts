import { spawn, type ChildProcess } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { KINDS } from '../src/lib/server/training/log.ts';
import { password, png, username } from './helpers.ts';

/*
 * Every field of every form: what is entered is stored in its own place and shown again, and a rejected form gives it
 * back. The last test compares the fields found on the pages with the ones checked here, so a new field needs a check.
 * A field counts as checked only by comparing what was entered with what the database or the page then holds.
 */
test.describe.configure({ mode: 'serial' });
const origin = 'http://127.0.0.1:4174';
const data = 'test-results/e2e-fields-data';
const custom = `${data}/custom`;

let server: ChildProcess;
let db: DatabaseSync;
/** One signed-in window with scripts and one without, where a rejected form can keep only what the server sends back. */
let page: Page;
let plain: Page;

type File = { name: string; mimeType: string; buffer: Buffer };
type Value = string | string[] | boolean | File[];
type Values = Record<string, Value>;

const found = new Map<string, Set<string>>();
const stored = new Map<string, Set<string>>();
const kept = new Map<string, Set<string>>();
const visited = new Set<string>();
const mark = (list: typeof found, key: string, name: string) => list.set(key, (list.get(key) ?? new Set()).add(name));

/** Fields the app fills in itself, buttons that carry a value, and what a browser never gives back. */
const notTyped = new Set<string>();
const isFile = (name: string) => ['file', 'files', 'filesName'].includes(name);
const isSecret = (name: string) => ['password', 'confirm'].includes(name);

const routeOf = (path: string) => path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]');

/** Notes every form on the page with its fields. A form is named by its page, its action and, in the training log, the kind of record. */
async function scan(p: Page) {
	const path = routeOf(new URL(p.url()).pathname);
	visited.add(path);
	const forms = await p.locator('form').evaluateAll((all) =>
		(all as HTMLFormElement[]).map((form) => {
			const controls = [...form.elements].filter((c) => c instanceof HTMLInputElement || c instanceof HTMLSelectElement || c instanceof HTMLTextAreaElement || (c instanceof HTMLButtonElement && c.name));
			const kind = form.querySelector<HTMLInputElement>('input[type=hidden][name=kind]')?.value ?? '';
			return {
				action: (form.getAttribute('action') ?? '').replace(/#.*/, ''),
				kind,
				fields: (controls as HTMLInputElement[]).map((c) => ({
					name: c.name.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]') || `(${c.labels?.[0]?.querySelector('span')?.textContent ?? 'no label'})`,
					typed: !['hidden', 'submit'].includes(c.type)
				}))
			};
		})
	);
	for (const { action, kind, fields } of forms) {
		const key = [path, action, kind].filter(Boolean).join(' ');
		for (const { name, typed } of fields) {
			mark(found, key, name);
			if (!typed) notTyped.add(`${key} ${name}`);
		}
	}
}

async function open(p: Page, path: string) {
	await p.goto(origin + path);
	await scan(p);
}

const keyOf = (form: Locator) =>
	form.evaluate((f: HTMLFormElement) => ({ path: location.pathname, action: (f.getAttribute('action') ?? '').replace(/#.*/, ''), kind: f.querySelector<HTMLInputElement>('input[type=hidden][name=kind]')?.value ?? '' })).then(({ path, action, kind }) => [routeOf(path), action, kind].filter(Boolean).join(' '));

const control = (form: Locator, name: string) => (name.startsWith('(') ? form.locator(`label:has(> span:text-is("${name.slice(1, -1)}")) select`) : form.locator(`[name="${name}"]`));
const formOf = (p: Page, action: string, index = 0) => p.locator(action ? `main form[action^="${action}"]` : 'main form:not([action])').nth(index);
const fieldName = (name: string) => routeOf(name);

/** Values as lists of text, so that every kind of control compares the same way. */
const asList = (value: unknown): string[] => {
	if (value === null || value === undefined || value === false || value === '') return [];
	if (value === true) return ['on'];
	return (Array.isArray(value) ? value : [value]).map((v) => (typeof v === 'object' ? (v as File).name : String(v))).sort();
};
const read = (form: Locator, name: string) =>
	control(form, name).evaluateAll((all) =>
		(all as HTMLInputElement[])
			.filter((c) => !['checkbox', 'radio'].includes(c.type) || c.checked)
			.map((c) => c.value)
			.filter(Boolean)
			.sort()
	);

/** Fills the form. Each value must differ from what was there and from the others, so that none can pass for another. */
async function enter(form: Locator, values: Values, same: string[] = []) {
	const typed: string[] = [];
	for (const [name, value] of Object.entries(values)) {
		const before = isFile(name) ? [] : await read(form, name);
		const first = control(form, name).first();
		const type = await first.evaluate((c: HTMLInputElement) => (c instanceof HTMLSelectElement ? 'select' : c.type));
		if (type === 'file') await first.setInputFiles(value as File[]);
		else if (type === 'select') await first.selectOption(value as string);
		else if (type === 'radio') await form.locator(`[name="${name}"][value="${value}"]`).check();
		else if (type === 'checkbox') {
			for (const box of await control(form, name).all()) await box.setChecked(typeof value === 'boolean' ? value : (value as string[]).includes(await box.inputValue()));
		} else {
			const list = Array.isArray(value) ? (value as string[]) : [value as string];
			for (const [i, text] of list.entries()) await control(form, name).nth(i).fill(text);
			typed.push(...list);
		}
		if (!same.includes(name)) expect(asList(value), `${name} is given something new`).not.toEqual(before);
	}
	expect(new Set(typed).size, 'every typed value is different').toBe(typed.length);
	await scan(form.page());
}

/** The form holds the values: again after saving (`stored`), or still after being rejected (`kept`). */
async function expectHolds(form: Locator, values: Values, list: typeof found) {
	const key = await keyOf(form);
	for (const [name, value] of Object.entries(values)) {
		if (isFile(name)) continue;
		await expect.poll(() => read(form, name), { message: `${key} ${name}` }).toEqual(asList(value));
		mark(list, key, fieldName(name));
	}
}

/** The database, or another page, holds the values. */
function expectStored(key: string, values: Values, actual: Record<string, unknown>) {
	for (const [name, value] of Object.entries(actual)) {
		expect(name in values, `${name} was entered`).toBe(true);
		expect(asList(value), `${key} ${name}`).toEqual(asList(values[name]));
		mark(stored, key, fieldName(name));
	}
}

/** Lets a form be sent as another client might, so that the server is what rejects it. */
const unchecked = (form: Locator) =>
	form.evaluate((f: HTMLFormElement) => {
		f.noValidate = true;
		for (const c of f.querySelectorAll('[maxlength]')) c.removeAttribute('maxlength');
	});

/** Fills the form without scripts, has it rejected, and expects every value back. */
async function expectKept(path: string, action: string, values: Values, button: string, same: string[] = []) {
	await open(plain, path);
	const form = formOf(plain, action);
	await unchecked(form);
	await enter(form, values, same);
	const answer = plain.waitForResponse((r) => r.request().method() === 'POST');
	await form.locator('button', { hasText: button }).click();
	expect((await answer).status(), 'the form is rejected').toBe(400);
	await expect(plain.getByRole('alert').first()).toBeVisible();
	await scan(plain);
	await expectHolds(formOf(plain, action), values, kept);
}

/** Presses a button whose form carries only values the app put there, and expects them in the database. */
async function press(button: Locator, actual: () => Record<string, unknown>) {
	const form = button.locator('xpath=ancestor::form');
	const key = await keyOf(form);
	const names = await form.locator('input[type=hidden]').evaluateAll((all) => (all as HTMLInputElement[]).map((c) => [c.name, c.value]));
	const values = Object.fromEntries(names) as Values;
	await scan(button.page());
	await button.click();
	await expect(() => {
		const now = actual();
		for (const name of Object.keys(values)) expect(asList(now[name]), name).toEqual(asList(values[name]));
	}).toPass({ timeout: 5000 });
	expectStored(key, values, actual());
}

/** What every field on the page holds, by form and name. */
const starting = (p: Page) =>
	p.locator('form').evaluateAll((all) => {
		const values: Record<string, (string | boolean)[]> = {};
		for (const [i, form] of (all as HTMLFormElement[]).entries()) {
			for (const c of [...form.elements] as HTMLInputElement[]) {
				if (!c.name || ['file', 'submit', 'button'].includes(c.type)) continue;
				(values[`${i} ${form.getAttribute('action') ?? ''} ${c.name}`] ??= []).push(['checkbox', 'radio'].includes(c.type) ? c.checked : c.value);
			}
		}
		return values;
	});

/** The page the server sends starts every kind of field with the same value as the page after its scripts ran. */
async function expectSameStart(paths: string[]) {
	const queue = [...paths];
	const compare = async () => {
		const [scripted, sent] = await Promise.all([page.context().newPage(), plain.context().newPage()]);
		for (let path = queue.pop(); path; path = queue.pop()) {
			await Promise.all([scripted.goto(origin + path, { waitUntil: 'networkidle' }), sent.goto(origin + path)]);
			expect(await starting(sent), path).toEqual(await starting(scripted));
		}
		await Promise.all([scripted.close(), sent.close()]);
	};
	await Promise.all(Array.from({ length: 6 }, compare));
}

/** Without scripts the saved values are all there, and the form saves them again as they are. */
async function expectShownWithoutScripts(path: string, action: string, values: Values, list = stored) {
	await open(plain, path);
	await expectHolds(formOf(plain, action), values, list);
	return formOf(plain, action);
}

type Row = Record<string, string | number | null>;
const row = (sql: string, ...args: string[]) => db.prepare(sql).get(...args) as Row;
const rows = (sql: string, ...args: string[]) => db.prepare(sql).all(...args) as Row[];
const pick = (sql: string, ...args: string[]) => rows(sql, ...args).map((r) => Object.values(r)[0]);
const LONG = 'x'.repeat(2001);
let files = 0;
const file = (name: string): File => ({ name, mimeType: 'image/png', buffer: png(++files) });

const people: Record<string, { person: string; course: string }> = {};
/** A document each person already has, for citing. */
const papers: Record<string, string> = {};

test.beforeAll(async ({ browser, request }) => {
	rmSync(data, { recursive: true, force: true });
	server = spawn('node', ['server.js'], {
		env: { ...process.env, PORT: '4174', HOST: '127.0.0.1', ORIGIN: origin, TRAINER_LEDGER_DATA_DIR: data, TRAINER_LEDGER_CUSTOM_CONTENT_DIR: custom },
		stdio: 'ignore'
	});
	await expect(async () => expect((await request.get(`${origin}/health`)).ok()).toBe(true)).toPass({ timeout: 10_000 });
	db = new DatabaseSync(`${data}/trainer-ledger.sqlite`, { readOnly: true });
	page = await (await browser.newContext()).newPage();
	plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
});
test.afterAll(() => {
	db?.close();
	server?.kill();
});

test('setup and sign-in', async () => {
	const owner = { username, password, confirm: password };
	await open(plain, '/setup');
	let form = formOf(plain, '');
	for (const [name, value] of Object.entries({ ...owner, confirm: 'another long password' })) await control(form, name).fill(value);
	await form.locator('button').click();
	await expect(plain.getByRole('alert')).toContainText('do not match');
	await expectHolds(formOf(plain, ''), { username }, kept);
	for (const secret of ['password', 'confirm']) await expect(control(formOf(plain, ''), secret)).toHaveValue('');
	expect(pick('SELECT username FROM owner')).toEqual([]);

	await open(page, '/setup');
	form = formOf(page, '');
	for (const [name, value] of Object.entries(owner)) await control(form, name).fill(value);
	await form.locator('button').click();
	await expect(page).toHaveURL(`${origin}/`);
	const saved = row('SELECT username, password_hash FROM owner');
	expect(String(saved.password_hash)).not.toContain(password);

	await open(plain, '/login');
	form = formOf(plain, '?/password');
	await control(form, 'username').fill('someone');
	await control(form, 'password').fill('not the password');
	await form.locator('button').click();
	await expect(plain.getByRole('alert')).toContainText('Wrong username or password');
	await expectHolds(formOf(plain, '?/password'), { username: 'someone' }, kept);
	await expect(control(formOf(plain, '?/password'), 'password')).toHaveValue('');
	// Only the name and password from setup open the app, so both forms used them as entered.
	await control(formOf(plain, '?/password'), 'username').fill(username);
	await control(formOf(plain, '?/password'), 'password').fill(password);
	await formOf(plain, '?/password').locator('button').click();
	await expect(plain).toHaveURL(`${origin}/`);
	expectStored('/setup', owner, { ...owner, username: saved.username });
	expectStored('/login ?/password', owner, { username: saved.username, password });
});

const person = (id: string) => {
	const p = row('SELECT * FROM people WHERE id = ?', id);
	return { fullName: p.full_name, email: p.email, phone: p.phone, memberNumber: p.member_number, notes: p.notes };
};
const packOf = (course: string) => pick("SELECT pack_id || '@' || pack_version FROM enrollment_standards WHERE enrollment_id = ? ORDER BY id DESC", course)[0];

test('people: adding, changing, enrolling and searching', async () => {
	const details = { fullName: 'Alex One', email: 'alex@example.com', phone: '555 0101', memberNumber: 'M-101', notes: 'First note' };
	await expectKept('/people/new', '', { ...details, track: 'idc', pack: 'sdi-part4@0127', notes: `\n\nStarts with blank lines\n${LONG}` }, 'Add person');

	await open(page, '/people/new');
	await enter(formOf(page, ''), { ...details, track: 'dmc', pack: 'sdi-part4@0127' });
	await formOf(page, '').getByRole('button', { name: 'Add person' }).click();
	await expect(page).toHaveURL(/\/courses\/[0-9a-f-]{36}$/);
	let course = page.url().split('/').at(-1)!;
	let id = String(pick('SELECT person_id FROM enrollments WHERE id = ?', course)[0]);
	expectStored('/people/new', { ...details, track: 'dmc', pack: 'sdi-part4@0127' }, { ...person(id), track: pick('SELECT track FROM enrollments WHERE id = ?', course)[0], pack: packOf(course) });

	people.Alex = { person: id, course };

	const path = `/people/${id}`;
	const changed = { fullName: 'Alex Two', email: 'two@example.com', phone: '555 0202', memberNumber: 'M-202', notes: 'Second note\n\nafter a blank line' };
	await expectKept(path, '?/update', { ...changed, notes: LONG }, 'Save details');
	await open(page, path);
	await expectHolds(formOf(page, '?/update'), details, stored);
	await enter(formOf(page, '?/update'), changed);
	await page.getByRole('button', { name: 'Save details' }).click();
	await expect(page.getByText('Saved.')).toBeVisible();
	expectStored('/people/[id] ?/update', changed, person(id));
	await open(page, path);
	await expectHolds(formOf(page, '?/update'), changed, stored);

	await (await expectShownWithoutScripts(path, '?/update', changed)).locator('button').click();
	await expect(plain.getByText('Saved.')).toBeVisible();
	expectStored('/people/[id] ?/update', changed, person(id));

	// Already in this course.
	await expectKept(path, '?/enroll', { track: 'dmc', pack: 'sdi-part4@0127' }, 'Start course');
	await open(page, path);
	await enter(formOf(page, '?/enroll'), { track: 'idc', pack: 'sdi-part4@0127' });
	await page.getByRole('button', { name: 'Start course' }).click();
	await expect(page).toHaveURL(/\/courses\//);
	course = page.url().split('/').at(-1)!;
	expectStored('/people/[id] ?/enroll', { track: 'idc', pack: 'sdi-part4@0127' }, { track: pick('SELECT track FROM enrollments WHERE id = ?', course)[0], pack: packOf(course) });

	for (const [name, track] of [['Dana Dmc', 'dmc'], ['Ira Idc', 'idc'], ['Ivy Idc', 'idc'], ['Eli Iec', 'iec']]) {
		await page.goto(`${origin}/people/new`);
		await control(formOf(page, ''), 'fullName').fill(name);
		await control(formOf(page, ''), 'track').selectOption(track);
		await page.getByRole('button', { name: 'Add person' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
		course = page.url().split('/').at(-1)!;
		id = String(pick('SELECT person_id FROM enrollments WHERE id = ?', course)[0]);
		people[name.split(' ')[0]] = { person: id, course };
	}
});

test('searches and filters come back as chosen', async () => {
	const filters: [string, Values][] = [
		['/people', { q: 'Dana' }],
		['/courses', { q: 'Ira', track: 'idc', status: 'preparing', attention: true }],
		['/training', { course: people.Ira.course, state: 'verified', kind: 'credit' }]
	];
	for (const [path, values] of filters) {
		await open(page, path);
		await enter(formOf(page, ''), values);
		await formOf(page, '').locator('button').click();
		await expect(page).toHaveURL(/\?/);
		const sent = new URL(page.url()).searchParams;
		expectStored(path, values, Object.fromEntries(Object.keys(values).map((k) => [k, sent.get(k)])));
		await expectHolds(formOf(page, ''), values, stored);
	}
});

test('settings and starting a presentation', async () => {
	// Without a name in Settings a presentation does not start, whatever else is right.
	const start = { '(Course)': 'idc', presentation: 'idc/s2', attendee: [people.Ira.course, people.Ivy.course], mode: 'single' };
	await open(page, '/presentations');
	await enter(formOf(page, ''), start);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Add your name in Settings first');
	await expectHolds(formOf(page, ''), start, kept);

	// Again without scripts, where the address chooses the course and the page must arrive with its first choices made.
	const at = `/presentations?course=${people.Ira.course}`;
	await open(plain, at);
	await expect.poll(() => read(formOf(plain, ''), '(Course)')).toEqual(['idc']);
	await expect.poll(() => read(formOf(plain, ''), 'attendee')).toEqual([people.Ira.course]);
	await expect.poll(() => read(formOf(plain, ''), 'mode')).toEqual(['presentation']);
	await expectKept(at, '', { presentation: 'idc/s2', attendee: [people.Ivy.course], mode: 'single' }, 'Start');

	const identity = { trainerName: 'Pat Trainer', trainerMember: 'T-303', warnDays: '45' };
	await expectKept('/settings', '?/identity', { ...identity, warnDays: '999' }, 'Save');
	await open(page, '/settings');
	await enter(formOf(page, '?/identity'), identity);
	await formOf(page, '?/identity').locator('button').click();
	await expect(page.getByText('Saved.')).toBeVisible();
	await open(page, '/settings');
	await expectHolds(formOf(page, '?/identity'), identity, stored);
	await (await expectShownWithoutScripts('/settings', '?/identity', identity)).locator('button').click();
	await expect(plain.getByText('Saved.')).toBeVisible();
	const saved = JSON.stringify(pick('SELECT value FROM app_settings'));
	for (const value of Object.values(identity)) expect(saved).toContain(value);

	await page.getByRole('button', { name: 'Back up now' }).click();
	const said = page.getByRole('status');
	await expect(said).toContainText('Backup created');
	await scan(page);
	const name = await control(formOf(page, '?/verify'), 'name').inputValue();
	await formOf(page, '?/verify').locator('button').click();
	await expect(said).toContainText('passed verification');
	expectStored('/settings ?/verify', { name }, { name: (await said.textContent())!.replace(' passed verification.', '') });

	await open(page, '/presentations');
	await enter(formOf(page, ''), { ...start, attendee: [people.Ira.course] });
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page).toHaveURL(/\/screen$/);
	const id = page.url().split('/').at(-2)!;
	const session = row('SELECT * FROM presentation_sessions WHERE id = ?', id);
	expectStored('/presentations', { ...start, attendee: [people.Ira.course] }, {
		'(Course)': session.track,
		presentation: `${session.track}/${session.series}`,
		attendee: pick('SELECT enrollment_id FROM presentation_attendance WHERE session_id = ?', id),
		mode: new URL(page.url()).pathname.endsWith('/screen') ? 'single' : 'presentation'
	});
	expect(session.presenter).toBe(identity.trainerName);
	expect(session.presenter_member).toBe(identity.trainerMember);
});

test('running a presentation: moving, marking, correcting and joining', async () => {
	// The divemaster's series, whose topics have several slides.
	const { Dana: first, Alex: joining } = people;
	await open(page, `/presentations?course=${first.course}`);
	await enter(formOf(page, ''), { presentation: 'dmc/s1' }, ['presentation']);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page).toHaveURL(/\/presentations\/[0-9a-f-]{36}$/);
	const id = page.url().split('/').at(-1)!;
	const flag = (v: unknown) => (v === undefined ? undefined : String(v === 1));
	const now = () => {
		const s = row('SELECT * FROM presentation_sessions WHERE id = ?', id);
		return { slide: s.presenter_slide, revealed: flag(s.revealed), paused: flag(s.paused), follow: flag(s.follow), show: s.audience_slide };
	};
	const only = (...names: (keyof ReturnType<typeof now>)[]) => () => Object.fromEntries(names.map((n) => [n, now()[n]]));
	const button = (name: string) => page.getByRole('button', { name, exact: true });

	await open(page, `/presentations/${id}/screen`);
	while (!(await button('Show takeaway').count())) {
		const position = page.getByText(/^\d+ of \d+$/);
		const before = (await position.textContent())!;
		await press(button('Next'), only('slide'));
		// Stored is not yet shown: looking for the takeaway on the slide before would step past it.
		await expect(position).not.toHaveText(before);
	}
	await press(button('Show takeaway'), only('slide', 'revealed'));
	await press(button('Hide takeaway'), only('slide', 'revealed'));
	await press(page.getByRole('button', { name: /^Pause/ }), only('slide', 'paused'));
	await press(page.getByRole('button', { name: /^Continue/ }), only('slide', 'paused'));

	await open(page, `/presentations/${id}`);
	await press(button('Show takeaway'), only('revealed'));
	await press(button('Pause screen'), only('paused'));
	await press(button('Continue'), only('paused'));
	await press(page.getByRole('navigation', { name: 'Topics' }).getByRole('button').first(), only('slide'));
	await press(button('Look ahead without the audience'), only('follow'));
	await expect(button('Move the audience with me')).toBeVisible();
	await press(button('Next'), only('slide'));
	expect(now().show).not.toBe(now().slide);
	await press(button('Show this slide'), only('show'));

	await page.getByText('Add someone who joined').click();
	const join = formOf(page, '?/join');
	await enter(join, { attendee: [joining.course] });
	await join.locator('button').click();
	await expect(page.getByRole('status')).toHaveText('Added.');
	const attending = pick('SELECT enrollment_id FROM presentation_attendance WHERE session_id = ?', id);
	expectStored('/presentations/[id] ?/join', { attendee: [joining.course] }, { attendee: attending.filter((a) => a !== first.course) });

	const notes = { [`note-${first.course}`]: 'Dana asked about fees', [`note-${joining.course}`]: 'Alex led the talk' };
	await expectKept(`/presentations/${id}`, '?/cover', { present: [], ...notes }, 'Mark slide covered');
	const marks = () => rows("SELECT * FROM presentation_coverage WHERE state = 'covered' ORDER BY rowid");
	await open(page, `/presentations/${id}`);
	const cover = formOf(page, '?/cover');
	const values = { present: [joining.course], ...notes, scope: 'slide', topicId: await control(cover, 'topicId').inputValue(), slideId: await control(cover, 'slideId').inputValue() };
	await enter(cover, { present: values.present, ...notes });
	await cover.getByRole('button', { name: 'Mark slide covered' }).click();
	await expect.poll(() => marks().length).toBe(1);
	const [one] = marks();
	expectStored('/presentations/[id] ?/cover', values, { present: one.enrollment_id, [`note-${joining.course}`]: one.notes, topicId: one.topic_id, slideId: one.slide_id });
	const { topicId } = values;
	const covered = () => new Set(marks().map((m) => `${m.topic_id} ${m.enrollment_id} ${m.slide_id}`)).size;
	expectStored('/presentations/[id] ?/cover', { scope: 'slide' }, { scope: covered() === 1 ? 'slide' : 'topic' });
	for (const box of await control(cover, 'present').all()) await box.check();
	await cover.getByRole('button', { name: 'Mark whole topic covered' }).click();
	// Two people and the topic's two slides.
	await expect.poll(covered).toBe(4);
	expectStored('/presentations/[id] ?/cover', { scope: 'topic' }, { scope: covered() === 4 ? 'topic' : 'slide' });

	// Nothing is marked for this topic, so there is nothing to correct.
	const topics = await formOf(page, '?/undo').locator('[name=topicId] option').evaluateAll((all) => (all as HTMLOptionElement[]).map((o) => o.value));
	await open(plain, `/presentations/${id}`);
	await plain.getByText('Correct a mistaken mark').click();
	const correction = { enrollmentId: first.course, topicId, reason: 'Wrong person ticked' };
	const undo = formOf(plain, '?/undo');
	await enter(undo, { ...correction, topicId: topics.at(-1)! });
	await undo.locator('button').click();
	await expect(plain.getByRole('alert')).toContainText('Nothing in this presentation is marked');
	await expectHolds(formOf(plain, '?/undo'), { ...correction, topicId: topics.at(-1)! }, kept);
	await formOf(plain, '?/undo').locator('[name=topicId]').selectOption(topicId);
	await formOf(plain, '?/undo').locator('button').click();
	await expect(plain.getByRole('status')).toHaveText('Correction recorded.');
	const undone = row("SELECT * FROM presentation_coverage WHERE state = 'not_covered' LIMIT 1");
	expectStored('/presentations/[id] ?/undo', correction, { enrollmentId: undone.enrollment_id, topicId: undone.topic_id, reason: undone.reason });
});

test('presentation wording: keeping and resetting a change', async () => {
	const slide = 's2.relationships.discussion';
	mkdirSync(`${custom}/overrides`, { recursive: true });
	const change = { format: 1, topic: 's2.relationships', baseVersion: '0.0.1', slides: { [slide]: { title: 'A kept title' } } };
	writeFileSync(`${custom}/overrides/mine.json`, JSON.stringify(change));
	await open(page, '/presentations/content');
	await page.getByRole('button', { name: 'Reload content' }).click();
	await expect(page.getByRole('status')).toBeVisible();
	const titleIn = () => JSON.stringify(JSON.parse(readFileSync(`${custom}/overrides/mine.json`, 'utf8'))).includes('A kept title');
	await press(page.getByRole('button', { name: 'Keep mine' }), () => {
		const kept = row('SELECT * FROM content_acknowledgements') ?? {};
		return { file: kept.topic_id === change.topic ? 'mine.json' : '', path: kept.path, currentHash: kept.default_sha256 };
	});
	const reset = formOf(page, '?/reset');
	const sent = { file: await control(reset, 'file').inputValue(), path: await control(reset, 'path').inputValue() };
	await reset.locator('button').click();
	await expect(page.getByRole('status')).toContainText('Back to the default');
	let there = true;
	try {
		there = titleIn();
	} catch {
		there = false;
	}
	expectStored('/presentations/content ?/reset', sent, { file: there ? '' : 'mine.json', path: there ? '' : `slides/${slide}/title` });
});

const docs = (sql: string, ...args: string[]) => rows(`SELECT d.* FROM documents d ${sql} ORDER BY d.rowid`, ...args);

test('documents: uploading, renaming, replacing, and from a person or a course', async () => {
	const upload = { docType: 'logbook', personId: people.Dana.person, name: 'Given name', note: 'Given note' };
	await expectKept('/documents', '?/upload', upload, 'Upload');
	await open(page, '/documents');
	await enter(formOf(page, '?/upload'), { ...upload, file: [file('upload.png')] });
	await formOf(page, '?/upload').locator('button').click();
	await expect(page.getByRole('status')).toContainText('Uploaded Given name');
	const [saved] = docs('');
	expectStored('/documents ?/upload', { ...upload, file: [file('upload.png')] }, { docType: saved.doc_type, personId: saved.person_id, name: saved.name, note: saved.note, file: saved.original_name });

	const path = `/documents/${saved.id}`;
	await expectKept(path, '?/rename', { name: LONG }, 'Save name');
	await expectKept(path, '?/replace', { name: 'Never stored' }, 'Replace');
	await open(page, path);
	await enter(formOf(page, '?/rename'), { name: 'Renamed' });
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByRole('status')).toHaveText('Name saved.');
	await open(page, path);
	await expectHolds(formOf(page, '?/rename'), { name: 'Renamed' }, stored);
	expect(docs('WHERE d.id = ?', String(saved.id))[0].name).toBe('Renamed');
	await expectShownWithoutScripts(path, '?/rename', { name: 'Renamed' });
	const replacement = { file: [file('newer.png')], name: 'Newer version' };
	await enter(formOf(page, '?/replace'), replacement);
	await page.getByRole('button', { name: 'Replace', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Newer version');
	const [newer] = docs('WHERE d.replaces_id = ?', String(saved.id));
	expectStored('/documents/[id] ?/replace', replacement, { file: newer.original_name, name: newer.name });

	for (const [who, where] of [['Dana', 'courses'], ['Dana', 'people'], ['Ira', 'courses'], ['Eli', 'courses']] as const) {
		const at = `/${where}/${where === 'courses' ? people[who].course : people[who].person}`;
		await expectKept(at, '?/upload', { docType: 'credential', note: 'Rejected note' }, 'Upload');
		const values: Values = { docType: 'prior_credit', note: `From ${where} of ${who}`, files: [file('a.png'), file('b.png')], filesName: ['Front', 'Back'] };
		await open(page, at);
		await enter(formOf(page, '?/upload'), values);
		await formOf(page, '?/upload').locator('button').click();
		await expect(page.getByRole('status')).toContainText('Uploaded Front, Back');
		const added = docs('WHERE d.person_id = ? AND d.note = ?', people[who].person, String(values.note));
		expect(added.map((d) => [d.original_name, d.name])).toEqual([['a.png', 'Front'], ['b.png', 'Back']]);
		expectStored(`/${where}/[id] ?/upload`, values, { docType: added[0].doc_type, note: added[0].note, files: added.map((d) => d.original_name), filesName: added.map((d) => d.name) });
		papers[who] = String(added[0].id);
	}
});

/** One requirement of each kind of rule, with values that no other field on its form has. */
const RULES: { id: string; kind: string; who: string; first: Values; second: Values }[] = [
	{ id: 'dmc.age', kind: 'confirm', who: 'Dana', first: {}, second: {} },
	{ id: 'dmc.specialties.deep', kind: 'all_items', who: 'Dana', first: {}, second: {} },
	{ id: 'idc.experience_areas.night', kind: 'at_least_items', who: 'Ira', first: {}, second: {} },
	{ id: 'dmc.dives', kind: 'min_number', who: 'Dana', first: { valueNumber: '41' }, second: { valueNumber: '42' } },
	{ id: 'dmc.graduation_dives', kind: 'logbook', who: 'Dana', first: { valueNumber: '51', valueHours: '26.35' }, second: { valueNumber: '53', valueHours: '27.75' } },
	{ id: 'idc.certified_6_months', kind: 'months_since', who: 'Ira', first: { valueDate: '2021-01-02' }, second: { valueDate: '2021-01-03' } },
	{ id: 'iec.idc_completion', kind: 'attend_within', who: 'Eli', first: { valueDate: '2021-01-04' }, second: { valueDate: '2021-01-05' } },
	{ id: 'dmc.completed.open', kind: 'completed_on', who: 'Dana', first: { valueDate: '2021-01-06' }, second: { valueDate: '2021-01-07' } },
	{ id: 'dmc.first_aid', kind: 'current_until', who: 'Dana', first: { expiresOn: '2031-02-08' }, second: { expiresOn: '2031-02-09' } },
	{ id: 'paper.medical', kind: 'medical', who: 'Dana', first: { valueDate: '2021-01-10', expiresOn: '2031-02-10' }, second: { valueDate: '2021-01-11', expiresOn: '2031-02-11' } }
];
const hoursOf = (minutes: unknown) => (minutes === null ? null : String(Math.round((Number(minutes) * 100) / 60) / 100));

for (const { id, kind, who, first, second } of RULES) {
	test(`requirement records: ${kind}`, async () => {
		const course = people[who].course;
		const path = `/courses/${course}/verify/${id}`;
		const key = `/courses/[id]/verify/${id}`;
		const record = () => {
			const r = row('SELECT * FROM verifications WHERE enrollment_id = ? AND requirement_id = ? ORDER BY rowid DESC LIMIT 1', course, id);
			const facts: Record<string, unknown> = {
				state: r.state, method: r.method, conductedBy: r.conducted_by, conductedByMember: r.conducted_by_member, verifiedOn: r.verified_on,
				valueNumber: r.value_number, valueHours: hoursOf(r.value_minutes), valueDate: r.value_date, expiresOn: r.expires_on, notes: r.notes, reason: r.reason
			};
			return { id: String(r.id), only: (values: Values) => Object.fromEntries(Object.keys(values).filter((k) => k in facts).map((k) => [k, facts[k]])) };
		};
		const save = async (p: Page) => {
			await p.getByRole('button', { name: 'Save record' }).click();
			await expect(p.getByRole('status')).toContainText('Saved as');
		};

		await open(page, path);
		await enter(formOf(page, ''), { state: 'received' });
		await save(page);
		expectStored(key, { state: 'received' }, record().only({ state: '' }));

		const values: Values = { method: 'external_record', verifiedOn: '2022-03-01', ...first, conductedBy: 'Jordan Smith', conductedByMember: 'J-404', notes: `Checked ${id}` };
		const proof: Values = { docType: 'supplemental_record', files: [file('front.png'), file('back.png')], filesName: [`${id} front`, `${id} back`], documentIds: [papers[who]] };
		await open(page, path);
		await enter(formOf(page, ''), { ...values, ...proof }, ['method']);
		await save(page);
		const r = record();
		expectStored(key, values, r.only(values));
		const cited = docs('JOIN verification_evidence v ON v.document_id = d.id WHERE v.verification_id = ?', r.id);
		const added = cited.filter((d) => d.id !== papers[who]);
		expectStored(key, proof, { docType: added[0].doc_type, files: added.map((d) => d.original_name), filesName: added.map((d) => d.name), documentIds: cited.filter((d) => d.id === papers[who]).map((d) => d.id) });
		await open(page, path);
		await expectHolds(formOf(page, ''), { state: 'verified', ...values, documentIds: cited.map((d) => String(d.id)) }, stored);

		const change: Values = { method: 'paper_signoff', verifiedOn: '2022-03-05', ...second, conductedBy: 'Casey Jones', conductedByMember: 'C-505', reason: `Second look at ${id}` };
		await expectKept(path, '', { state: 'requires_correction', ...change, notes: LONG, docType: 'liability_release', documentIds: [papers[who]] }, 'Save record');

		// The same change without scripts, now short enough to be accepted.
		const accepted = { ...change, method: 'external_record', notes: `Checked ${id} again\n\nand once more` };
		await open(plain, path);
		await enter(formOf(plain, ''), accepted, ['method']);
		await save(plain);
		expectStored(key, accepted, record().only(accepted));

		const { reason: _, ...same } = accepted as Values;
		const again = await expectShownWithoutScripts(path, '', { ...same, state: 'verified', documentIds: cited.map((d) => String(d.id)) });
		const before = record().id;
		await control(again, 'reason').fill('Saved as it was');
		await save(plain);
		expect(record().id).not.toBe(before);
		expectStored(key, { ...same, reason: 'Saved as it was' }, record().only(accepted));
	});
}

test('courses: status, IEC progress, submissions and the record folder', async () => {
	const { course, person: who } = people.Eli;
	const path = `/courses/${course}`;
	await open(page, path);
	await enter(formOf(page, '?/status'), { status: 'in_training' });
	await page.getByRole('button', { name: 'Save status' }).click();
	await expect(page.getByText('Status saved.')).toBeVisible();
	expectStored('/courses/[id] ?/status', { status: 'in_training' }, { status: pick('SELECT status FROM enrollments WHERE id = ?', course)[0] });
	await open(page, path);
	await expectHolds(formOf(page, '?/status'), { status: 'in_training' }, stored);

	await expectKept(path, '?/iecState', { state: 'in_progress', onDate: '2022-04-01', notes: LONG }, 'Save IEC progress');
	for (const progress of [{ state: 'in_progress', onDate: '2022-04-02', notes: 'Day one' }, { state: 'completed', onDate: '2022-04-03', notes: 'All done' }]) {
		await open(page, path);
		await enter(formOf(page, '?/iecState'), progress);
		await page.getByRole('button', { name: 'Save IEC progress' }).click();
		await expect(page.getByRole('status')).toContainText(progress.onDate);
		const r = row('SELECT * FROM iec_records ORDER BY rowid DESC LIMIT 1');
		expectStored('/courses/[id] ?/iecState', progress, { state: r.state, onDate: r.on_date, notes: r.notes });
	}
	await open(page, path);
	await expectHolds(formOf(page, '?/iecState'), { state: 'completed' }, stored);

	const folder = { files: [file('page1.png'), file('page2.png')], filesName: ['Folder one', 'Folder two'] };
	await enter(formOf(page, '?/folder'), folder);
	await page.getByRole('button', { name: 'Capture folder' }).click();
	await expect(page.getByRole('status')).toContainText('Folder captured (2)');
	const captured = docs("WHERE d.person_id = ? AND d.doc_type = 'record_folder'", who);
	expectStored('/courses/[id] ?/folder', folder, { files: captured.map((d) => d.original_name), filesName: captured.map((d) => d.name) });

	const submission = { formName: '__other', otherName: 'Completion report', submittedOn: '2022-04-05', notes: 'Sent by post' };
	await expectKept(path, '?/submit', submission, 'Record submission');
	const sent = { ...submission, files: [file('report.png')], filesName: ['Report photo'] };
	await open(page, path);
	await enter(formOf(page, '?/submit'), sent);
	await page.getByRole('button', { name: 'Record submission' }).click();
	await expect(page.getByRole('status')).toContainText('Recorded Completion report');
	const s = row('SELECT * FROM submissions');
	const [photo] = docs('JOIN submission_documents x ON x.document_id = d.id WHERE x.submission_id = ?', String(s.id));
	expectStored('/courses/[id] ?/submit', sent, { otherName: s.form_name, submittedOn: s.submitted_on, notes: s.notes, files: photo.original_name, filesName: photo.name });
	const listed = { ...sent, formName: 'Medical form', files: [file('medical.png')] };
	await open(page, path);
	await enter(formOf(page, '?/submit'), { formName: listed.formName, files: listed.files });
	await page.getByRole('button', { name: 'Record submission' }).click();
	await expect(page.getByRole('status')).toContainText('Recorded Medical form');
	expectStored('/courses/[id] ?/submit', listed, { formName: pick('SELECT form_name FROM submissions ORDER BY rowid DESC LIMIT 1')[0] });

	// The second of two such forms, so that one cannot pass for the other.
	await scan(page);
	const processed = { processedOn: '2022-04-07', reference: 'REF-606' };
	await expectKept(path, '?/processed', { processedOn: '2999-04-06', reference: 'REF-999' }, 'processed');
	await expect(control(formOf(plain, '?/processed', 1), 'reference')).toHaveValue('');
	await open(page, path);
	const form = formOf(page, '?/processed', 1);
	const submissionId = await control(form, 'submissionId').inputValue();
	await enter(form, processed);
	await form.locator('button').click();
	await expect(page.getByText('ref REF-606')).toBeVisible();
	const done = row('SELECT * FROM submissions WHERE processed_on IS NOT NULL');
	expectStored('/courses/[id] ?/processed', { ...processed, submissionId }, { submissionId: done.id, processedOn: done.processed_on, reference: done.processed_reference });
});

const COLUMNS: Record<string, string> = {
	kind: 'kind', phase: 'phase', category: 'category', title: 'title', onDate: 'on_date', coversFrom: 'covers_from', site: 'site', startTime: 'start_time', endTime: 'end_time', minutes: 'minutes',
	environment: 'environment', depth: 'depth', depthUnit: 'depth_unit', participation: 'participation', lesson: 'lesson', subject: 'subject', result: 'result', score: 'score', remediation: 'remediation',
	professional: 'professional', professionalMember: 'professional_member', professionalRole: 'professional_role', notes: 'notes', reason: 'reason'
};
/** A record as its form would show it. */
function logged(r: Row, values: Values) {
	const facts: Record<string, unknown> = Object.fromEntries(Object.entries(COLUMNS).map(([name, column]) => [name, r[column]]));
	Object.assign(facts, {
		nextDay: r.next_day === 1, separate: r.separate === 1, fullLesson: r.full_lesson === 1, direct: Number(r.direct_minutes) > 0, activities: String(r.activities).split(' '),
		hours: hoursOf(r.minutes), directHours: hoursOf(r.direct_minutes), revision: String(Number(r.revision) - 1)
	});
	return Object.fromEntries(Object.keys(values).filter((k) => k in facts).map((k) => [k, facts[k]]));
}

const by = (n: number, role = 'instructor_trainer') => ({ professional: `Trainer ${n}`, professionalMember: `P-${n}`, professionalRole: role });
const LOGS: { kind: string; track: string; who: string; add: Values[]; correct: Values[]; rejected?: Values[] }[] = [
	{
		kind: 'session', track: 'idc', who: 'Ira',
		add: [{ phase: 'idc', category: 'confined', title: 'Pool session', onDate: '2022-05-01', site: 'City pool', startTime: '22:40', endTime: '01:10', minutes: '150', nextDay: true, direct: true, ...by(1), participation: 'assisting', notes: 'Late start', separate: true }],
		correct: [{ phase: 'iec', category: 'open', title: 'Lake session', onDate: '2022-05-02', site: 'North lake', startTime: '08:15', endTime: '09:45', minutes: '90', nextDay: false, direct: false, ...by(2, 'course_director'), participation: 'leading', notes: 'Early start', separate: false }]
	},
	{
		kind: 'activity', track: 'dmc', who: 'Dana',
		add: [{ activities: ['training_dive', 'briefing'], title: 'Deep dive', onDate: '2022-05-03', site: 'West reef', startTime: '23:30', endTime: '00:25', minutes: '55', nextDay: true, depth: '18.5', depthUnit: 'm', environment: 'Cold water', participation: 'observing', ...by(3), notes: 'Good briefing', separate: true }],
		correct: [{ activities: ['guided_dive', 'leadership'], title: 'Guided tour', onDate: '2022-05-04', site: 'East reef', startTime: '10:05', endTime: '10:50', minutes: '45', nextDay: false, depth: '61', depthUnit: 'ft', environment: 'Mild current', participation: 'leading', ...by(4, 'instructor'), notes: 'Planned the route', separate: false }]
	},
	{
		// The subject belongs to academic presentations and "full lesson" to the others, so each is saved in its own record.
		kind: 'evaluation', track: 'idc', who: 'Ira',
		add: [
			{ phase: 'idc', lesson: 'academic', subject: 'physics', title: 'Gas laws', onDate: '2022-05-05', result: 'more_work', score: '3 of 5', minutes: '20', remediation: 'Slow down', ...by(5), notes: 'First try', separate: true },
			{ phase: 'iec', lesson: 'open', title: 'Rescue lesson', onDate: '2022-05-06', result: 'passed', minutes: '35', fullLesson: true, ...by(6) }
		],
		correct: [
			{ phase: 'iec', lesson: 'confined', fullLesson: true, title: 'Mask clearing', onDate: '2022-05-07', result: 'passed', score: '4 of 5', minutes: '25', remediation: 'Shorter answers', ...by(7, 'course_director'), notes: 'Second try\n\nmuch better', separate: false },
			{ lesson: 'academic', subject: 'physiology', title: 'Lungs', onDate: '2022-05-08' }
		],
		rejected: [{ fullLesson: true }, { subject: 'physiology' }]
	},
	{
		kind: 'external_total', track: 'idc', who: 'Ira',
		add: [{
			phase: 'iec', title: 'Signed sheet', coversFrom: '2022-05-09', onDate: '2022-05-19', ...by(8), notes: 'Two pages',
			'hours-academic': '12.5', 'direct-academic': '3.25', 'hours-confined': '9.75', 'direct-confined': '2.5', 'hours-open': '7.1', 'direct-open': '1.35'
		}],
		correct: [{ phase: 'idc', category: 'open', title: 'Corrected sheet', coversFrom: '2022-05-10', onDate: '2022-05-20', hours: '14.25', directHours: '4.6', ...by(9, 'course_director'), notes: 'Three pages' }]
	},
	{
		kind: 'credit', track: 'idc', who: 'Ira',
		add: [{ title: 'Earlier course', onDate: '2022-05-11', hours: '15.5', ...by(10), notes: 'From the logbook' }],
		correct: [{ title: 'Other course', onDate: '2022-05-12', hours: '16.25', ...by(11, 'course_director'), notes: 'From the certificate' }]
	}
];
const latest = (entry: string) => row('SELECT * FROM training_log WHERE entry_id = ? ORDER BY revision DESC LIMIT 1', entry);

for (const { kind, track, who, add, correct, rejected = [] } of LOGS) {
	test(`training log, adding and correcting: ${kind}`, async () => {
		const path = `/training/new?track=${track}&kind=${kind}`;
		const key = `/training/new ${kind}`;
		const single = kind === 'external_total' || kind === 'credit';
		const course = people[who].course;
		const chosen = single ? course : [course];
		await expectKept(path, '', { people: chosen, ...add[0], ...rejected[0], notes: LONG }, 'Save', ['professional', 'professionalMember', 'professionalRole']);
		let entry = '';
		for (const values of add) {
			const last = Number(pick('SELECT count(*) FROM training_log')[0]);
			await open(page, path);
			await enter(formOf(page, ''), { people: chosen, ...values }, ['professionalRole']);
			await formOf(page, '').getByRole('button', { name: 'Save' }).click();
			await expect(page.getByRole('status')).toContainText('waiting to be verified');
			const made = rows('SELECT * FROM training_log ORDER BY rowid LIMIT -1 OFFSET ?', String(last) as never);
			expectStored(key, { people: chosen, ...values, kind, phase: values.phase ?? track }, { people: [...new Set(made.map((r) => r.enrollment_id))], ...logged(made[0], { ...values, kind, phase: '' }) });
			if (kind === 'external_total') {
				const rowsOf = Object.fromEntries(made.flatMap((r) => [[`hours-${r.category}`, hoursOf(r.minutes)], [`direct-${r.category}`, hoursOf(r.direct_minutes)]]));
				expect(Object.keys(rowsOf)).toHaveLength(6);
				expectStored(key, values, rowsOf);
			}
			entry ||= String(made[0].entry_id);
		}

		const at = `/training/${entry}`;
		await open(page, at);
		await page.getByText('Correct this record').click();
		// The times already give the minutes, and a paper record holds one category at a time.
		const { minutes, ...shown } = add[0];
		const own = Object.fromEntries(Object.entries(shown).filter(([name]) => !/^(hours|direct)-/.test(name)));
		await expectHolds(formOf(page, '?/correct'), { ...own, ...(add[0].startTime ? {} : minutes ? { minutes } : {}) }, stored);

		await open(plain, at);
		await plain.getByText('Correct this record').click();
		const bad = { ...correct[0], ...rejected[1], notes: LONG, reason: 'A rejected reason' };
		await unchecked(formOf(plain, '?/correct'));
		await enter(formOf(plain, '?/correct'), bad);
		await formOf(plain, '?/correct').locator('button').click();
		await expect(plain.getByRole('alert')).toContainText('too long');
		await expectHolds(formOf(plain, '?/correct'), bad, kept);

		for (const [i, values] of correct.entries()) {
			const reason = `Correction ${i + 1} of ${kind}`;
			await open(page, at);
			await page.getByText('Correct this record').click();
			const form = formOf(page, '?/correct');
			const hidden: Values = { kind, revision: await control(form, 'revision').inputValue(), phase: values.phase ?? String(latest(entry).phase) };
			await enter(form, { ...values, reason });
			await form.locator('button').click();
			await expect(page.getByRole('status')).toContainText('Correction saved');
			const all = { ...hidden, ...values, reason };
			expectStored(`/training/[id] ?/correct ${kind}`, all, logged(latest(entry), all));
			await open(page, at);
			await page.getByText('Correct this record').click();
			const { minutes: _, ...again } = values;
			await expectHolds(formOf(page, '?/correct'), again, stored);

			await open(plain, at);
			await plain.getByText('Correct this record').click();
			await expectHolds(formOf(plain, '?/correct'), again, stored);
			// Sent as it came, it is the same record to the last character: the log refuses a correction that changes nothing.
			await control(formOf(plain, '?/correct'), 'reason').fill('Saved as it was');
			await formOf(plain, '?/correct').locator('button').click();
			await expect(plain.getByRole('alert')).toHaveText('Nothing was changed.');
		}
	});
}

test('training log, verifying and removing', async () => {
	const [entry, other] = pick("SELECT DISTINCT entry_id FROM training_log WHERE kind IN ('session', 'evaluation')").map(String);
	const path = `/training/${entry}`;
	const signing = { method: 'paper_signoff', verifiedOn: '2022-06-01', documentIds: [papers.Ira] };
	await expectKept(path, '?/verify', { ...signing, verifiedOn: '2020-06-01' }, 'Verify');
	await open(page, path);
	const form = formOf(page, '?/verify');
	const values: Values = { ...signing, files: [file('sheet.png'), file('sheet2.png')], filesName: ['Sheet one', 'Sheet two'] };
	const revision = await control(form, 'revision').inputValue();
	await enter(form, values);
	await form.getByRole('button', { name: 'Verify' }).click();
	await expect(page.getByRole('status')).toContainText('Verified');
	const r = latest(entry);
	const cited = docs('JOIN training_log_evidence x ON x.document_id = d.id WHERE x.log_id = ?', String(r.id));
	const added = cited.filter((d) => d.id !== papers.Ira);
	expectStored('/training/[id] ?/verify', { ...values, revision }, {
		method: r.method, verifiedOn: r.verified_on, revision: String(Number(r.revision) - 1), documentIds: cited.filter((d) => d.id === papers.Ira).map((d) => d.id),
		files: added.map((d) => d.original_name), filesName: added.map((d) => d.name)
	});

	await open(plain, `/training/${other}`);
	await plain.getByText('Remove this record').click();
	const remove = formOf(plain, '?/remove');
	await control(remove, 'revision').evaluate((c: HTMLInputElement) => (c.value = '99'));
	await enter(remove, { reason: 'Entered twice' });
	await remove.locator('button').click();
	await expect(plain.getByRole('alert')).toBeVisible();
	await expectHolds(formOf(plain, '?/remove'), { reason: 'Entered twice' }, kept);
	const sent = { reason: 'Entered twice', revision: await control(formOf(plain, '?/remove'), 'revision').inputValue() };
	await formOf(plain, '?/remove').locator('button').click();
	await expect(plain.getByRole('status')).toContainText('Removed');
	const gone = latest(other);
	expect(gone.state).toBe('void');
	expectStored('/training/[id] ?/remove', sent, { reason: gone.reason, revision: String(Number(gone.revision) - 1) });
});

/** Forms the server never turns down for what is in them, so there is no rejected form to look at. */
const NEVER_REJECTED: Record<string, string> = {
	'/people': 'a search',
	'/courses': 'a filter',
	'/training': 'a filter',
	'/courses/[id] ?/status': 'one list of valid choices',
	'/presentations/[id] ?/join': 'turned down only when nobody is ticked'
};

test('every field found on a page was checked', async () => {
	const session = pick('SELECT id FROM presentation_sessions')[0];
	const known: Record<string, string[]> = {
		'courses/[id]': Object.values(people).map((p) => p.course),
		'people/[id]': [people.Dana.person],
		'documents/[id]': [papers.Dana],
		'training/[id]': pick('SELECT DISTINCT entry_id FROM training_log').map(String),
		'presentations/[id]': [String(session)],
		'presentations/[id]/screen': [String(session)]
	};
	const paths = [...RULES.map(({ id, who }) => `/courses/${people[who].course}/verify/${id}`), ...LOGS.map(({ kind, track }) => `/training/new?track=${track}&kind=${kind}`)];
	// Every page is looked at once more, whatever the tests above opened.
	const routes = globSync('src/routes/**/+page.svelte').map((f) => f.replaceAll('\\', '/').replace(/^src\/routes\/?/, '').replace(/\/?\+page\.svelte$/, ''));
	for (const route of routes) {
		if (['setup', 'login', 'audience/[token]', 'courses/[id]/verify/[requirementId]'].includes(route)) continue;
		for (const id of known[route] ?? ['']) {
			const at = `/${route.replace('[id]', id)}`;
			await open(page, at);
			paths.push(at);
		}
		expect(visited, route).toContain(`/${route}`);
	}
	await expectSameStart(paths);
	for (const kind of Object.keys(KINDS)) expect(found.has(`/training/new ${kind}`), kind).toBe(true);
	const pack = readFileSync('content/standards/sdi-part4-0127r2.json', 'utf8');
	const kinds = [...new Set([...pack.matchAll(/"kind":\s*"(\w+)"/g)].map((m) => m[1]))].filter((k) => !k.startsWith('log_'));
	expect(kinds.sort()).toEqual([...new Set(RULES.map((r) => r.kind))].sort());

	const missing: string[] = [];
	for (const [key, names] of found) {
		for (const name of names) {
			if (!stored.get(key)?.has(name)) missing.push(`${key} ${name}: nothing checks that it is stored`);
			const typed = !notTyped.has(`${key} ${name}`) && !isFile(name) && !isSecret(name);
			if (typed && !(key in NEVER_REJECTED) && !kept.get(key)?.has(name)) missing.push(`${key} ${name}: nothing checks that a rejected form keeps it`);
		}
	}
	expect(missing).toEqual([]);
	for (const key of Object.keys(NEVER_REJECTED)) expect(found.has(key) && !kept.has(key), `${key} still belongs on the list`).toBe(true);

	// A field shown only in a case the tests never reach would not be found above, but its name is in the source.
	const all = new Set([...found.values()].flatMap((names) => [...names]));
	const source = globSync('src/{routes,lib/components}/**/*.svelte').map((f) => readFileSync(f, 'utf8')).join('\n');
	const named = [...source.matchAll(/<(?:input|select|textarea|TextArea|button)\b[^>]*?\sname="([\w-]+)"/g), ...source.matchAll(/@render (?:select|field|number|entry)\('(\w+)'/g)].map((m) => m[1]);
	expect(named.length).toBeGreaterThan(60);
	expect([...new Set(named)].filter((name) => !all.has(name))).toEqual([]);
	if (process.env.LIST_FIELDS) for (const [key, names] of found) console.log(`${key}: ${[...names].join(', ')}`);
});
