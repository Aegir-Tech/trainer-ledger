import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const people = ['Morgan Kelp', 'Jordan Drift'];
const [morgan, jordan] = people;
const completion = 'Course completion';
const first = 'Expectations after certification';
const last = 'Setting expectations';
const topic = 'DMC completion — Working with different instructors';
const takeaway = 'Know the standards, know your qualifications';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const click = (page: Page, name: string) => button(page, name).click();
const key = (page: Page, name: string) => page.locator('body').press(name);
const slide = (page: Page) => page.getByTestId('presenter-slide');
const shown = (page: Page) => page.getByRole('heading', { level: 1 });
/** The controls under the slide, where End presentation takes the place of Next. */
const controls = (page: Page) => page.getByRole('region', { name: 'Current slide' });
const endHere = (page: Page) => controls(page).getByRole('button', { name: 'End presentation' });
const attendance = (page: Page) => page.getByRole('region', { name: 'Who covered this' });
const panel = (page: Page) => page.getByTestId('before-ending');
const endedPage = (page: Page) => page.getByText('What was covered in this presentation.');

async function start(page: Page, attending: string[], mode: 'Single screen' | 'Presentation mode', series = completion) {
	await page.goto('/presentations');
	await page.getByLabel(/^Course/).selectOption('dmc');
	await page.getByLabel(/^Presentation/).selectOption({ label: series });
	for (const name of attending) await page.getByRole('checkbox', { name }).check();
	await page.getByRole('radio', { name: new RegExp(`^${mode}`) }).check();
	await click(page, 'Start');
	await expect(page).toHaveURL(mode === 'Single screen' ? /\/screen$/ : /\/presentations\/[0-9a-f-]+$/);
	return page.url().replace(/\/screen$/, '');
}

/** A press the page took would reach the server; this gives it the time to. */
async function pressAndSettle(page: Page, name: string) {
	const posts: string[] = [];
	const note = (r: { method(): string; url(): string }) => r.method() === 'POST' && posts.push(r.url());
	page.on('request', note);
	await page.keyboard.press(name);
	await page.waitForTimeout(300);
	page.off('request', note);
	return posts;
}

async function expectAttendance(page: Page, id: string) {
	await expect(page).toHaveURL(`${id}#attendance`);
	await expect(panel(page)).toContainText('This presentation has not ended yet');
	await expect(attendance(page)).toBeInViewport();
	await expect(button(page, 'End anyway')).toBeInViewport();
	await expect(button(page, 'End anyway')).not.toBeFocused();
}

test('presentation mode: End replaces Next, and first asks for what is not marked', async ({ page }) => {
	await signIn(page);
	for (const name of people) {
		await page.goto('/people/new');
		await page.getByLabel('Full name').fill(name);
		await page.getByLabel('First course').selectOption('dmc');
		await click(page, 'Add person');
		await expect(shown(page)).toHaveText(name);
	}
	const id = await start(page, people, 'Presentation mode');
	await expect(slide(page)).toHaveText(first);
	await expect(endHere(page)).toHaveCount(0);
	await expect(panel(page)).toHaveCount(0);

	await click(page, 'Next');
	await expect(slide(page)).toHaveText(last);
	await expect(button(page, 'Next')).toHaveCount(0);
	await endHere(page).click();
	await expectAttendance(page, id);
	await expect(attendance(page)).toBeFocused();
	await expect(panel(page)).toContainText('One topic is not marked for everyone attending');

	// Again from the same address, and from the button at the top, which does the same here.
	for (const end of [endHere(page), button(page, 'End presentation').first()]) {
		await page.evaluate(() => scrollTo(0, 0));
		await end.click();
		await expect(attendance(page)).toBeFocused();
		await expectAttendance(page, id);
	}

	// Someone away stays unticked, and still left, after the topic is marked for the others.
	const mark = button(page, `Mark covered: ${topic}`);
	await panel(page).getByRole('checkbox', { name: jordan }).uncheck();
	await mark.click();
	await expect(page.getByRole('status')).toHaveText('Marked covered.');
	await expect(panel(page).getByRole('checkbox', { name: morgan })).toHaveCount(0);
	await expect(panel(page).getByRole('checkbox', { name: jordan })).not.toBeChecked();
	await expect(slide(page)).toHaveText(last);

	await click(page, 'End anyway');
	await expect(endedPage(page)).toBeVisible();
	await expect(page.getByText(`${morgan}: covered`)).toBeVisible();
	await expect(page.getByText(`${jordan}: not covered`)).toBeVisible();
	await expect(button(page, `Mark covered: ${topic}`)).toHaveCount(0);
});

test('presentation mode: ends at once when everything is marked, also in an earlier presentation', async ({ page }) => {
	await signIn(page);
	await start(page, [jordan], 'Presentation mode');
	await click(page, 'Next');
	await expect(slide(page)).toHaveText(last);
	await click(page, 'Mark whole topic covered');
	await expect(panel(page)).toContainText('Every topic is marked for everyone attending');
	await endHere(page).click();
	await expect(endedPage(page)).toBeVisible();

	await start(page, people, 'Presentation mode');
	await click(page, 'Next');
	await endHere(page).click();
	await expect(endedPage(page)).toBeVisible();
	await expect(page.getByRole('status')).toHaveText('Presentation ended.');
});

test('a double click marks one topic, not also the one that moves into its place', async ({ page }) => {
	await signIn(page);
	await start(page, [morgan], 'Presentation mode', 'Series 2: Professional development');
	await page.getByRole('navigation', { name: 'Topics' }).getByRole('button').last().click();
	const marks = panel(page).getByRole('button', { name: /^Mark covered: / });
	await expect(panel(page)).toBeVisible();
	const all = await marks.count();
	await marks.first().click();
	await expect(marks).toHaveCount(all - 1);
	await marks.first().scrollIntoViewIfNeeded();
	const box = (await marks.first().boundingBox())!;
	const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
	await expect(marks.first()).toBeEnabled();
	await page.mouse.click(...at);
	await expect(marks).toHaveCount(all - 2);
	await page.mouse.click(...at);
	await expect(marks.first()).toBeEnabled();
	await page.reload();
	await expect(marks).toHaveCount(all - 2);
	await click(page, 'End anyway');
	await expect(endedPage(page)).toBeVisible();
});

for (const mode of ['Presentation mode', 'Single screen'] as const) {
	test(`${mode}: keys, remotes, repeated presses and double clicks never end it`, async ({ page }) => {
		await signIn(page);
		// Everything is marked by now, so a press that reached End would end it at once.
		const id = await start(page, people, mode);
		const title = mode === 'Single screen' ? shown(page) : slide(page);
		const end = mode === 'Single screen' ? button(page, 'End presentation') : endHere(page);
		await expect(title).toHaveText(first);

		// Pressing Next by keyboard, then pressing again.
		await button(page, 'Next').focus();
		await page.keyboard.press('Enter');
		await expect(title).toHaveText(last);
		await expect(end).not.toBeFocused();
		for (const k of ['Enter', 'Space']) expect(await pressAndSettle(page, k)).toEqual([]);
		await expect(end).toBeVisible();

		// The takeaway is still shown by the first press forward; after that, forward does nothing.
		if (mode === 'Single screen') await expect(page.getByText(takeaway)).toHaveCount(0);
		await key(page, 'PageDown');
		await expect(button(page, 'Hide takeaway')).toBeVisible();
		await expect(page.getByText(takeaway)).toBeVisible();
		for (const k of ['ArrowRight', 'PageDown', 'ArrowRight', 'PageDown']) expect(await pressAndSettle(page, k)).toEqual([]);
		await expect(title).toHaveText(last);

		// Paused on the last slide, forward still does nothing.
		await key(page, 'p');
		await expect(button(page, 'Continue')).toBeVisible();
		expect(await pressAndSettle(page, 'ArrowRight')).toEqual([]);
		await key(page, 'p');
		await expect(button(page, 'Hide takeaway')).toBeVisible();

		// A double click on Next can put its second press on End, which has just appeared.
		await key(page, 'ArrowLeft');
		await expect(title).toHaveText(first);
		await button(page, 'Next').click();
		const box = (await end.boundingBox())!;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await page.waitForTimeout(300);
		await expect(title).toHaveText(last);
		await expect(end).toBeEnabled();

		await page.goto(id);
		await expect(slide(page)).toHaveText(last);
		await button(page, 'End presentation').first().click();
		await expect(endedPage(page)).toBeVisible();
	});
}

test('single screen: ends at once when everything is marked, and stays free of names', async ({ page }) => {
	await signIn(page);
	const id = await start(page, people, 'Single screen');
	await click(page, 'Next');
	await expect(shown(page)).toHaveText(last);
	await click(page, 'End presentation');
	await expect(page.getByText('This presentation has ended')).toBeVisible();
	await expect(page).toHaveURL(`${id}/screen`);
	expect(await page.content()).not.toMatch(/Morgan|Jordan|Pat Trainer/);
	await page.getByRole('link', { name: 'Notes and attendance' }).click();
	await expect(endedPage(page)).toBeVisible();
});

test('single screen: goes to the attendance part when something is not marked, and never says so itself', async ({ page }) => {
	await signIn(page);
	// The same slide with everything marked and with nothing marked must look the same to this page.
	const seen: string[] = [];
	for (const series of [completion, 'Series 2: Professional development']) {
		const id = await start(page, [morgan], 'Single screen', series);
		if (series === completion) {
			await click(page, 'Next');
			await expect(shown(page)).toHaveText(last);
		} else {
			await page.goto(id);
			await page.getByRole('navigation', { name: 'Topics' }).getByRole('button').last().click();
			// Looking elsewhere must not hide what is left when this screen is on the last slide.
			await expect(endHere(page)).toBeVisible();
			await click(page, 'Look ahead without the audience');
			await expect(button(page, 'Move the audience with me')).toBeVisible();
			await page.getByRole('navigation', { name: 'Topics' }).getByRole('button').first().click();
			await expect(slide(page)).not.toHaveText('Incident reporting');
			await page.getByRole('link', { name: 'Switch to single screen' }).click();
			await expect(button(page, 'End presentation')).toBeVisible();
		}
		const source = await (await page.request.get(`${id}/screen`)).text();
		expect(source).not.toMatch(/Morgan|Jordan|Pat Trainer|unmarked|marked|covered/i);
		seen.push([...source.matchAll(/controls:\s*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/(\w+):/g)].map((k) => k[1])).join());
		const answer = page.waitForResponse((r) => r.request().method() === 'POST');
		await click(page, 'End presentation');
		const body = await (await answer).text();
		expect(Object.keys(JSON.parse(body)).sort()).toEqual(['location', 'status', 'type']);
		if (series === completion) {
			await expect(page.getByText('This presentation has ended')).toBeVisible();
			continue;
		}
		await expectAttendance(page, id);
		await expect(panel(page)).toContainText('topics are not marked for everyone attending');
		await page.goto(`${id}/screen`);
		await expect(button(page, 'End presentation')).toBeVisible();
		await page.goto(id);
		await click(page, 'End anyway');
		await expect(endedPage(page)).toBeVisible();
	}
	expect(seen[0]).toContain('next');
	expect(seen[1]).toBe(seen[0]);
});

test('one that was already ended in another window is shown as ended', async ({ page }) => {
	await signIn(page);
	const other = await page.context().newPage();
	const endElsewhere = async (id: string) => {
		await other.goto(id);
		await button(other, 'End presentation').first().click();
		await expect(endedPage(other)).toBeVisible();
	};
	const presented = await start(page, people, 'Presentation mode');
	await click(page, 'Next');
	await expect(endHere(page)).toBeEnabled();
	await endElsewhere(presented);
	await endHere(page).click();
	await expect(endedPage(page)).toBeVisible();

	const early = await start(page, people, 'Presentation mode');
	await endElsewhere(early);
	await click(page, 'End presentation');
	await expect(endedPage(page)).toBeVisible();
	await expect(page.getByRole('status')).toHaveText('This presentation had already ended.');

	const single = await start(page, people, 'Single screen');
	await click(page, 'Next');
	await expect(button(page, 'End presentation')).toBeEnabled();
	await endElsewhere(single);
	await click(page, 'End presentation');
	await expect(page.getByText('This presentation has ended')).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('ending works without scripts and at phone width', async ({ page, browser }) => {
	await signIn(page);
	const id = await start(page, [jordan], 'Presentation mode', 'Series 2: Professional development');
	await page.getByRole('navigation', { name: 'Topics' }).getByRole('button').last().click();
	await expect(endHere(page)).toBeVisible();
	const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 390, height: 844 } });
	const plain = await context.newPage();
	const fits = async () => expect((await plain.locator('body').boundingBox())!.width).toBeLessThanOrEqual(390);

	await plain.goto(`${id}/screen`);
	await fits();
	await click(plain, 'End presentation');
	await expectAttendance(plain, id);
	await fits();
	const marks = panel(plain).getByRole('button', { name: /^Mark covered: / });
	for (let left = await marks.count(); left > 0; left--) {
		await marks.first().click();
		await expect(marks).toHaveCount(left - 1);
	}
	await expect(panel(plain)).toContainText('Every topic is marked for everyone attending');
	await plain.goto(`${id}/screen`);
	await click(plain, 'End presentation');
	await expect(plain.getByText('This presentation has ended')).toBeVisible();
	await context.close();

	// With scripts, the page can report its own scroll width.
	const wide = await start(page, [morgan], 'Presentation mode', 'Series 2: Professional development');
	await page.getByRole('navigation', { name: 'Topics' }).getByRole('button').last().click();
	await expect(panel(page)).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	for (const theme of ['light', 'dark']) {
		await page.evaluate((t) => localStorage.setItem('theme', t), theme);
		for (const path of [wide, `${wide}/screen`]) {
			await page.goto(path);
			expect(await page.evaluate(() => document.documentElement.scrollWidth), `${theme} ${path}`).toBeLessThanOrEqual(390);
		}
	}
	await page.goto(wide);
	await click(page, 'End anyway');
	await expect(endedPage(page)).toBeVisible();
});
