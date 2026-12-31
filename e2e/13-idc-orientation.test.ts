import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const person = 'Harper Tide';
const parts = [
	{ name: 'Getting started', first: 'Introduction to paperwork', topics: 3 },
	{ name: 'Becoming an instructor', first: 'From dive leader to educator', topics: 3 },
	{ name: 'Teaching a class', first: 'Who should answer?', topics: 2 },
	{ name: 'Students and certification', first: 'Value and boundaries', topics: 2 }
].map((p, i) => ({ ...p, option: `Part ${i + 1}: ${p.name}`, title: `Series 1, part ${i + 1} of 4: ${p.name}` }));

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const picker = (page: Page) => page.getByLabel(/^Presentation/);
const progress = (page: Page) => page.locator('[data-testid^="progress-"] summary');

async function choose(page: Page, option: string) {
	await page.goto('/presentations');
	await page.getByLabel(/^Course/).selectOption('idc');
	await picker(page).selectOption({ label: option });
	await page.getByRole('checkbox', { name: person }).check();
}

async function openCourse(page: Page) {
	await page.goto('/people');
	await page.getByRole('link', { name: person }).first().click();
	const course = page.getByRole('link', { name: /Instructor/ }).first();
	if (!(await page.locator('#presentations').count())) await course.click();
	await expect(page.locator('#presentations')).toBeVisible();
}

test('the picker lists the four parts of IDC orientation in order, and one series for the DMC', async ({ page }) => {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill(person);
	await page.getByLabel('First course').selectOption('idc');
	await click(page, 'Add person');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(person);

	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto('/presentations');
		await page.getByLabel(/^Course/).selectOption('idc');
		await expect(picker(page).locator('optgroup[label="Series 1: Orientation"] option')).toHaveText(parts.map((p) => p.option));
		await expect(picker(page).getByRole('option')).toHaveText([...parts.map((p) => p.option), 'Series 2: Professional development', 'Course completion']);
		await expect(picker(page).locator('option:checked')).toHaveText(parts[0].option);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
		await page.getByLabel(/^Course/).selectOption('dmc');
		await expect(picker(page).getByRole('option')).toHaveText(['Series 1: Orientation', 'Series 2: Professional development', 'Course completion']);
	}
});

test('each part starts on its own, holds only its own topics, and ends on its own', async ({ page }) => {
	await signIn(page);
	for (const part of parts) {
		await choose(page, part.option);
		await expect(page.locator('label').filter({ hasText: person })).toContainText(`0 of ${part.topics} covered`);
		await click(page, 'Start');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(part.title);
		await expect(page.getByTestId('presenter-slide')).toHaveText(part.first);
		await expect(page.getByRole('navigation', { name: 'Topics' }).getByRole('listitem')).toHaveCount(part.topics);
	}
	await page.goto('/presentations');
	const open = page.getByTestId('open-sessions');
	for (const part of parts) await expect(open.getByRole('link', { name: `Resume ${part.title}, ${person}` })).toBeVisible();

	await open.getByRole('link', { name: `Resume ${parts[2].title}, ${person}` }).click();
	const topics = page.getByRole('navigation', { name: 'Topics' }).getByRole('button');
	for (const i of [0, 1]) {
		await topics.nth(i).click();
		await click(page, 'Mark whole topic covered');
		await expect(topics.nth(i)).toContainText('Covered by everyone');
	}
	for (const title of ['Working with students and assistants', 'Team communication']) {
		await click(page, 'Next');
		await expect(page.getByTestId('presenter-slide')).toHaveText(title);
	}
	await page.getByRole('region', { name: 'Current slide' }).getByRole('button', { name: 'End presentation' }).click();
	await expect(page.getByText('What was covered in this presentation.')).toBeVisible();
	await page.goto('/presentations');
	await expect(page.getByTestId('ended-sessions').getByText(parts[2].title)).toBeVisible();
	await expect(open.getByText(parts[2].title)).toHaveCount(0);
});

test('progress is shown for each part, with each topic counted once', async ({ page }) => {
	await signIn(page);
	await choose(page, parts[2].option);
	await expect(page.locator('label').filter({ hasText: person })).toContainText('2 of 2 covered');
	await openCourse(page);
	await expect(progress(page)).toHaveText([
		`${parts[0].title} · 0 of 3 topics covered`,
		`${parts[1].title} · 0 of 3 topics covered`,
		`${parts[2].title} · 2 of 2 topics covered`,
		`${parts[3].title} · 0 of 2 topics covered`,
		/^Series 2: Professional development · 0 of 8/,
		/^Course completion · 0 of 1/
	]);
});

test('the content page says which question only the DMC is asked', async ({ page }) => {
	await signIn(page);
	await page.goto('/presentations/content');
	const topic = page.getByRole('group').filter({ hasText: 's1.training-value.value-and-boundaries.q2' });
	await topic.locator('summary').click();
	await expect(topic.getByRole('listitem').filter({ hasText: 'providing informal training?' })).toContainText(/· Divemaster.* only/);
});
