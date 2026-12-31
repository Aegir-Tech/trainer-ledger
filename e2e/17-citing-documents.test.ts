import { expect, test, type Page } from '@playwright/test';
import { pdf, picture, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const LONG = `Checkout_dive_slate_${'x'.repeat(98)}`;
const heic = Buffer.concat([Buffer.from('00000018', 'hex'), Buffer.from('ftypheic'), Buffer.alloc(8)]);
const FILES = [
	{ name: 'card.png', mimeType: 'image/png', buffer: picture(1600, 1000, [20, 90, 160]) },
	{ name: 'slate.png', mimeType: 'image/png', buffer: picture(700, 1100, [160, 60, 30]) },
	{ name: 'form.pdf', mimeType: 'application/pdf', buffer: pdf },
	{ name: 'damaged.png', mimeType: 'image/png', buffer: png(9) },
	{ name: 'phone.heic', mimeType: 'image/heic', buffer: heic },
	{ name: `${LONG}.png`, mimeType: 'image/png', buffer: picture(900, 900, [30, 120, 60]) }
];

const picker = (page: Page) => page.getByRole('group', { name: 'Or cite existing documents' });
const card = (page: Page, name: string) => picker(page).getByRole('listitem').filter({ has: page.getByRole('checkbox', { name }) });
const box = (page: Page, name: string) => picker(page).getByRole('checkbox', { name });
const opener = (page: Page, name: string) => picker(page).getByRole('link', { name: `View ${name}` });
const viewer = (page: Page) => page.getByRole('dialog');
const press = (page: Page, name: string) => viewer(page).getByRole('button', { name, exact: true }).click();
const natural = (page: Page, name: string) => card(page, name).locator('img').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The browser goes back a moment after the viewer closes. Until then the page is still on the viewer's own history entry. */
const noViewerEntry = (page: Page) => expect.poll(() => page.evaluate(() => JSON.stringify(history.state))).not.toContain('viewing');

/** Where stored documents can be cited, and the parts of each form that must outlast a look at one. */
const PLACES = [
	{
		where: 'a requirement',
		path: '',
		files: 'Files',
		typed: { label: 'Notes', value: 'Looked at every page' },
		state: 'Received' as string | undefined,
		save: 'Save record',
		problem: 'Enter the verified number of dives.'
	},
	{
		where: 'a training record',
		path: '',
		files: 'Add photos or scans as evidence',
		typed: { label: 'Verified on', value: '2024-05-06' },
		state: undefined,
		save: 'Verify',
		problem: 'Choose how it was verified.'
	}
];

test('a person with several documents and a record waiting to be verified', async ({ page }) => {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('Dana Citing');
	await page.getByLabel('First course').selectOption('dmc');
	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dana Citing');
	const course = new URL(page.url()).pathname;
	await page.getByLabel('Document type').selectOption('logbook');
	await page.getByLabel('Photos or files').setInputFiles(FILES);
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toContainText('card.png');
	PLACES[0].path = `${course}/verify/dmc.dives`;

	await page.goto(`/training/new?course=${course.split('/').at(-1)}`);
	await page.getByLabel('Category').selectOption('academic');
	await page.getByLabel('Activity, topic or class').fill('Citing');
	await page.getByLabel('Minutes').fill('5');
	await page.getByLabel('Took part as').selectOption('student');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.getByRole('link', { name: 'Citing', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Citing');
	PLACES[1].path = new URL(page.url()).pathname;
});

for (const place of PLACES) {
	test.describe(`on ${place.where}`, () => {
		test.beforeEach(async ({ page }) => {
			await signIn(page);
			await page.goto(place.path);
		});

		test('each document shows itself, or a file tile when it cannot', async ({ page }) => {
			await box(page, 'card.png').scrollIntoViewIfNeeded();
			await expect.poll(() => natural(page, 'card.png')).toEqual([1600, 1000]);
			await expect(card(page, 'card.png')).toContainText('Logbook evidence');
			await expect(card(page, 'card.png')).toContainText(/Uploaded \w/);
			await expect(card(page, 'card.png').getByTestId('proof')).toHaveText('Not used as proof yet');
			await expect(box(page, 'card.png')).toHaveAccessibleDescription(/Uploaded .*Not used as proof yet/);
			for (const [name, kind] of [['form.pdf', 'PDF'], ['damaged.png', 'Picture'], ['phone.heic', 'HEIC']]) {
				await box(page, name).scrollIntoViewIfNeeded();
				await expect(card(page, name).getByTestId('thumb')).toHaveText(kind);
			}
			await expect(card(page, 'damaged.png').locator('img')).toHaveCount(0);
			await expect(card(page, 'phone.heic').locator('img')).toBeHidden();
		});

		test('looking never chooses, choosing never opens, and everything entered stays', async ({ page }) => {
			await page.getByLabel(place.files).setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: png(1) });
			await page.getByLabel('Name 1: new.png').fill('A new photo');
			await page.getByLabel(place.typed.label).fill(place.typed.value);
			const kept = async () => {
				expect(await page.getByLabel(place.files).evaluate((el: HTMLInputElement) => [...el.files!].map((f) => f.name))).toEqual(['new.png']);
				await expect(page.getByLabel('Name 1: new.png')).toHaveValue('A new photo');
				await expect(page.getByLabel(place.typed.label)).toHaveValue(place.typed.value);
				await expect(page).toHaveURL(new RegExp(`${place.path}$`));
			};

			await opener(page, 'card.png').click();
			await expect(viewer(page)).toHaveAccessibleName('card.png');
			await expect(viewer(page).getByText('Not chosen')).toBeVisible();
			await expect.poll(() => viewer(page).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1600);
			await viewer(page).getByRole('button', { name: 'Show at actual size' }).click();
			await expect.poll(async () => (await viewer(page).locator('img').boundingBox())!.width).toBe(1600);
			await press(page, 'Fit to the window');
			await press(page, 'Close');
			await expect(viewer(page)).toBeHidden();
			await expect(box(page, 'card.png')).not.toBeChecked();
			await kept();

			// As in Safari, where a clicked link does not take the focus.
			await opener(page, 'card.png').evaluate((el) => {
				(document.activeElement as HTMLElement).blur();
				(el as HTMLElement).click();
			});
			await press(page, 'Close');
			await expect(opener(page, 'card.png')).toBeFocused();

			await box(page, 'slate.png').check();
			await expect(viewer(page)).toBeHidden();
			await opener(page, 'slate.png').click();
			await expect(viewer(page).getByText('✓ Chosen')).toBeVisible();
			await press(page, 'Remove from evidence');
			await expect(viewer(page).getByText('Not chosen')).toBeVisible();
			await press(page, 'Close');
			await expect(box(page, 'slate.png')).not.toBeChecked();

			await opener(page, 'card.png').click();
			await press(page, 'Use as evidence');
			await press(page, 'Close');
			await expect(box(page, 'card.png')).toBeChecked();
			await kept();
		});

		test('works by keyboard, and the focus returns to where it was', async ({ page }) => {
			await opener(page, 'card.png').focus();
			await page.keyboard.press('Enter');
			await expect(viewer(page).getByRole('button', { name: 'Close' })).toBeFocused();
			await expect(viewer(page).getByRole('button', { name: 'Show at actual size' })).toBeEnabled();
			await expect(viewer(page).getByRole('button', { name: 'Use as evidence' })).toBeEnabled();
			await page.keyboard.press('Tab');
			await page.keyboard.press('Tab');
			await expect(viewer(page).getByRole('button', { name: 'Use as evidence' })).toBeFocused();
			await page.keyboard.press('Enter');
			await expect(viewer(page).getByText('✓ Chosen')).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(viewer(page)).toBeHidden();
			await expect(opener(page, 'card.png')).toBeFocused();
			await page.keyboard.press('Tab');
			await expect(box(page, 'card.png')).toBeFocused();
			await expect(box(page, 'card.png')).toBeChecked();
			await page.keyboard.press('Space');
			await expect(box(page, 'card.png')).not.toBeChecked();
			await expect(page).toHaveURL(new RegExp(`${place.path}$`));
		});

		test('a rejected form keeps the choice made in the viewer', async ({ page }) => {
			await opener(page, 'card.png').click();
			await press(page, 'Use as evidence');
			await press(page, 'Close');
			await page.getByRole('button', { name: place.save, exact: true }).click();
			await expect(page.getByRole('alert')).toHaveText(place.problem);
			await expect(box(page, 'card.png')).toBeChecked();
			await expect(box(page, 'slate.png')).not.toBeChecked();
			await opener(page, 'card.png').click();
			await expect(viewer(page).getByText('✓ Chosen')).toBeVisible();
			await page.goBack();
			await expect(viewer(page)).toBeHidden();
			await expect(page.getByRole('alert')).toHaveText(place.problem);
			await expect(box(page, 'card.png')).toBeChecked();
		});

		test('a file that cannot be shown can still be opened, downloaded and chosen', async ({ page }) => {
			for (const [name, message, opens] of [
				['form.pdf', 'This browser cannot show a PDF here', 1],
				['damaged.png', 'This picture cannot be shown', 1],
				['phone.heic', 'this browser cannot show HEIC pictures', 0]
			] as const) {
				await opener(page, name).click();
				await expect(viewer(page).getByText(message)).toBeVisible();
				await expect(viewer(page).getByRole('link', { name: 'Open in a new tab' })).toHaveCount(opens);
				const download = page.waitForEvent('download');
				await viewer(page).getByRole('link', { name: 'Download' }).click();
				expect((await download).suggestedFilename()).toBe(name);
				await press(page, 'Use as evidence');
				await press(page, 'Close');
				await expect(box(page, name)).toBeChecked();
			}
		});

		test('a double click on View or Close chooses nothing behind it', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			const ticked = () => picker(page).getByRole('checkbox', { checked: true }).count();
			const before = await ticked();
			await opener(page, 'card.png').click();
			const use = (await viewer(page).getByRole('button', { name: 'Use as evidence' }).boundingBox())!;
			const close = (await viewer(page).getByRole('button', { name: 'Close' }).boundingBox())!;
			await press(page, 'Close');

			/** Scrolls until the target lies under the point, and makes sure that it does. */
			const bringUnder = async (target: ReturnType<typeof opener>, x: number, y: number) => {
				await target.evaluate((el, at) => {
					const r = el.getBoundingClientRect();
					scrollBy({ top: r.top + r.height / 2 - at, behavior: 'instant' });
				}, y);
				await expect.poll(() => target.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px, py)), [x, y])).toBe(true);
			};
			const under = { x: use.x + use.width / 2, y: use.y + use.height / 2 };
			await bringUnder(opener(page, 'card.png'), under.x, under.y);
			await page.mouse.dblclick(under.x, under.y);
			await expect(viewer(page).getByText('Not chosen')).toBeVisible();
			await expect(viewer(page).getByRole('button', { name: 'Use as evidence' })).toBeEnabled();
			await press(page, 'Close');
			expect(await ticked()).toBe(before);

			const corner = { x: close.x + 8, y: close.y + close.height / 2 };
			await bringUnder(card(page, LONG).locator('label'), corner.x, corner.y);
			// Opened without scrolling, so that the label stays under the button.
			await opener(page, LONG).evaluate((el) => (el as HTMLElement).click());
			await expect(viewer(page)).toBeVisible();
			await page.mouse.dblclick(corner.x, corner.y);
			await expect(viewer(page)).toBeHidden();
			expect(await ticked()).toBe(before);
		});

		test('Back closes the viewer and nothing entered is lost; however it is closed, the next Back leaves the form', async ({ page }) => {
			const from = place.path.startsWith('/courses') ? place.path.replace(/\/verify.*/, '') : '/training?state=pending';
			await page.goto(from);
			await page.locator(`main a[href="${place.path}"]`).first().click();
			await expect(page).toHaveURL(new RegExp(`${place.path}$`));
			const onForm = await page.evaluate(() => history.length);
			await page.getByLabel(place.files).setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: png(1) });
			await page.getByLabel('Name 1: new.png').fill('A new photo');
			await page.getByLabel(place.typed.label).fill(place.typed.value);
			await page.getByLabel('How it was verified').selectOption('paper_signoff');
			if (place.state) await page.getByRole('radio', { name: place.state, exact: true }).check();
			await box(page, 'slate.png').check();
			const kept = async () => {
				await expect(viewer(page)).toBeHidden();
				await expect(page).toHaveURL(new RegExp(`${place.path}$`));
				expect(await page.getByLabel(place.files).evaluate((el: HTMLInputElement) => [...el.files!].map((f) => f.name))).toEqual(['new.png']);
				await expect(page.getByLabel('Name 1: new.png')).toHaveValue('A new photo');
				await expect(page.getByLabel(place.typed.label)).toHaveValue(place.typed.value);
				await expect(page.locator('[name=method]')).toHaveValue('paper_signoff');
				if (place.state) await expect(page.getByRole('radio', { name: place.state, exact: true })).toBeChecked();
				await expect(box(page, 'slate.png')).toBeChecked();
			};

			await opener(page, 'card.png').click();
			await expect(viewer(page)).toHaveAccessibleName('card.png');
			await page.goBack();
			await kept();
			await expect(opener(page, 'card.png')).toBeFocused();
			await expect(box(page, 'card.png')).not.toBeChecked();

			// Forward opens it again, with the choice as it is now.
			await box(page, 'card.png').check();
			await page.goForward();
			await expect(viewer(page)).toHaveAccessibleName('card.png');
			await expect(viewer(page).getByText('✓ Chosen')).toBeVisible();
			await page.goBack();
			await kept();

			// Several in turn, each closed in another way.
			for (const [name, close] of [
				['slate.png', () => press(page, 'Close')],
				['form.pdf', () => page.keyboard.press('Escape')],
				['damaged.png', () => page.goBack()],
				['card.png', async () => {
					await press(page, 'Remove from evidence');
					await press(page, 'Close');
				}]
			] as const) {
				await opener(page, name).click();
				await expect(viewer(page)).toHaveAccessibleName(name);
				await close();
				await kept();
				await expect(opener(page, name)).toBeFocused();
			}

			// As fast as a script can: the next is asked for before the browser has finished going back.
			await page.evaluate(async () => {
				const links = [...document.querySelectorAll<HTMLAnchorElement>('a[aria-haspopup=dialog]')];
				for (const link of [...links, ...links]) {
					link.click();
					while (!document.querySelector('dialog[open]')) await new Promise((done) => setTimeout(done));
					document.querySelector<HTMLButtonElement>('dialog button')!.click();
				}
			});
			await kept();
			await noViewerEntry(page);
			expect(await page.evaluate(() => history.length)).toBe(onForm + 1);

			await page.goBack();
			await expect(page).toHaveURL(new RegExp(`${from.replace('?', '\\?')}$`));
			await expect(picker(page)).toHaveCount(0);
		});

		test('a reload with the viewer open shows it again, and Back then closes it and keeps what is on the form', async ({ page }) => {
			await page.goto('/people');
			await page.goto(place.path);
			await opener(page, 'card.png').click();
			await expect(viewer(page)).toBeVisible();
			await page.reload();
			await expect(viewer(page)).toHaveAccessibleName('card.png');
			await press(page, 'Use as evidence');
			// Some browsers fill a form in again after a reload. This one does not, so it is done here, behind the viewer.
			await page.getByLabel(place.files).setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: png(1) });
			await page.locator('main form').first().evaluate((form: HTMLFormElement, state) => {
				for (const [name, value] of [['notes', 'Brought back'], ['verifiedOn', '2024-05-06']]) {
					const field = form.elements.namedItem(name);
					if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
					field.value = value;
					field.dispatchEvent(new Event('input', { bubbles: true }));
				}
				const method = form.elements.namedItem('method') as HTMLSelectElement;
				method.value = 'paper_signoff';
				method.dispatchEvent(new Event('change', { bubbles: true }));
				if (state) form.querySelector<HTMLInputElement>(`input[name=state][value=${state.toLowerCase()}]`)!.click();
			}, place.state);
			const contents = () =>
				page.locator('main form').first().evaluate((form: HTMLFormElement) => [...new FormData(form)].map(([name, value]) => [name, value instanceof File ? value.name : value]));
			const before = await contents();
			for (const entry of [['verifiedOn', '2024-05-06'], ['method', 'paper_signoff'], ['files', 'new.png']]) expect(before).toContainEqual(entry);
			if (place.state) expect(before).toContainEqual(['state', 'received']);

			await page.goBack();
			await expect(viewer(page)).toBeHidden();
			await noViewerEntry(page);
			await page.waitForLoadState('networkidle');
			expect(await contents()).toEqual(before);
			await expect(box(page, 'card.png')).toBeChecked();
			await expect(page).toHaveURL(new RegExp(`${place.path}$`));
			await page.goBack();
			await expect(page).toHaveURL(/\/people$/);

			// Closed with its button after a reload, it leaves no entry either.
			await page.goto(place.path);
			await opener(page, 'slate.png').click();
			await expect(viewer(page)).toBeVisible();
			await page.reload();
			await press(page, 'Close');
			await expect(viewer(page)).toBeHidden();
			await noViewerEntry(page);
			await page.goBack();
			await expect(page).toHaveURL(/\/people$/);
		});

		test('fits a phone, with room to touch', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await box(page, LONG).scrollIntoViewIfNeeded();
			expect(await sideways(page)).toBe(0);
			for (const target of [opener(page, LONG), card(page, LONG).locator('label')]) {
				const size = (await target.boundingBox())!;
				expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
			}
			await opener(page, LONG).click();
			expect(await viewer(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
			for (const target of await viewer(page).locator('button, a').all()) {
				await expect(target).toBeInViewport({ ratio: 1 });
				expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			}
			await press(page, 'Close');
			expect(await sideways(page)).toBe(0);
		});

		test('without scripts, documents are shown, opened in a new tab and chosen', async ({ browser }) => {
			const context = await browser.newContext({ javaScriptEnabled: false });
			const page = await context.newPage();
			await signIn(page);
			const fetched = page.waitForResponse((r) => r.url().endsWith('/file') && r.ok());
			await page.goto(place.path);
			await fetched;
			const shown = card(page, 'card.png').getByTestId('thumb').locator('[style]');
			await expect(shown).toBeVisible();
			await expect(shown).toHaveCSS('background-image', /\/documents\/[^/]+\/file"\)$/);
			const link = picker(page).getByRole('link', { name: 'Open in new tab card.png' });
			const popup = page.waitForEvent('popup');
			await link.click();
			await expect(await popup).toHaveURL(/\/documents\/[^/]+\/file$/);
			await box(page, 'card.png').check();
			await page.getByRole('button', { name: place.save, exact: true }).click();
			await expect(page.getByRole('alert')).toHaveText(place.problem);
			await expect(box(page, 'card.png')).toBeChecked();
			await context.close();
		});
	});
}

test('a PDF is shown in the page where the browser can', async ({ page }) => {
	await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { value: true }));
	await signIn(page);
	await page.goto(PLACES[0].path);
	await opener(page, 'form.pdf').click();
	await expect(viewer(page).getByTitle('Preview of form.pdf')).toHaveAttribute('src', /^\/documents\/[^/]+\/file$/);

	// A link in a PDF would take over the page: the browser asks first, and staying keeps the form.
	await page.getByLabel('Notes').evaluate((el: HTMLTextAreaElement) => (el.value = 'Still here'));
	const asked = page.waitForEvent('dialog');
	await page.evaluate(() => void setTimeout(() => (location.href = '/people')));
	const question = await asked;
	expect(question.type()).toBe('beforeunload');
	await question.dismiss();
	await expect(viewer(page)).toBeVisible();
	await press(page, 'Close');
	await expect(page.getByLabel('Notes')).toHaveValue('Still here');
	// Nothing is asked once the PDF is closed.
	await noViewerEntry(page);
	let again = false;
	page.on('dialog', (d) => ((again = true), d.accept()));
	await page.goto('/people');
	expect(again).toBe(false);
});

test('documents can still be viewed when the browser does not go back', async ({ page }) => {
	await signIn(page);
	await page.goto(PLACES[0].path);
	await opener(page, 'card.png').click();
	await expect(viewer(page)).toBeVisible();
	await page.evaluate(() => (history.back = () => {}));
	await press(page, 'Close');
	await expect(viewer(page)).toBeHidden();
	await opener(page, 'card.png').click();
	await expect(viewer(page)).toHaveAccessibleName('card.png');
});

test('choosing in the viewer brings the method, as the checkbox does, and the record shows what was cited', async ({ page }) => {
	await signIn(page);
	await page.goto(PLACES[0].path);
	const method = page.getByLabel('How it was verified');
	await opener(page, 'card.png').click();
	await press(page, 'Use as evidence');
	await expect(method).toHaveValue('reviewed_original');
	await press(page, 'Remove from evidence');
	await expect(method).toHaveValue('');
	await press(page, 'Use as evidence');
	await press(page, 'Close');
	await page.getByLabel('Verified number of dives').fill('50');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('status')).toContainText('Saved as verified');
	// Saving left the form behind as usual, with no viewer in between.
	await page.goBack();
	await expect(page.getByRole('button', { name: 'Save record' })).toBeVisible();
	await expect(viewer(page)).toBeHidden();
	await expect(page.getByLabel('Verified number of dives')).toHaveValue('50');

	// Saved evidence starts chosen, and what a file proves is told without a link that would leave the form.
	await page.goto(PLACES[0].path);
	await expect(box(page, 'card.png')).toBeChecked();
	await expect(box(page, 'slate.png')).not.toBeChecked();
	await page.goto(PLACES[1].path);
	await expect(card(page, 'card.png').getByTestId('proof')).toContainText('Proof of');
	await expect(card(page, 'card.png').getByTestId('proof')).toContainText('At least 40 logged dives');
	await expect(card(page, 'card.png').getByTestId('proof').getByRole('link')).toHaveCount(0);
});

test('pictures are fetched only when nearly on screen, and never where the browser cannot show them', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await page.goto(PLACES[0].path.replace('/verify/dmc.dives', ''));
	await page.getByLabel('Document type').selectOption('other');
	const many = Array.from({ length: 20 }, (_, i) => ({ name: `page-${i + 1}.png`, mimeType: 'image/png', buffer: picture(40, 30, [i * 12, 80, 80]) }));
	await page.getByLabel('Photos or files').setInputFiles(many);
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toContainText('page-1.png');

	const fetched = new Set<string>();
	page.on('request', (r) => {
		if (r.url().endsWith('/file')) fetched.add(r.url());
	});
	await page.goto(PLACES[0].path);
	const boxes = picker(page).getByRole('checkbox');
	await expect(boxes).toHaveCount(26);
	await boxes.first().scrollIntoViewIfNeeded();
	await expect(picker(page).locator('img').first()).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(fetched.size).toBeGreaterThan(0);
	expect(fetched.size).toBeLessThan(12);
	for (const each of await boxes.all()) {
		await each.scrollIntoViewIfNeeded();
		// Long enough for the page to notice what has come into view.
		await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	}
	// All but the PDF and the HEIC picture.
	await expect.poll(() => fetched.size).toBe(24);
	await page.waitForLoadState('networkidle');
	expect(fetched.size).toBe(24);
});
