<script lang="ts">
	import TextArea from './TextArea.svelte';
	import type { FormValues, formChoices } from '#lib/server/training/view.ts';
	import type { LogKind } from '#lib/server/standards/training.ts';
	let {
		kind,
		values,
		choices,
		phases,
		today,
		paperRows
	}: {
		kind: LogKind;
		values: FormValues;
		choices: typeof formChoices;
		phases: { value: string; label: string }[];
		today: string;
		/** One row of hours per category instead of a single category; the values typed so far. */
		paperRows?: Record<string, { hours: string; direct: string }>;
	} = $props();

	const timed = $derived(kind === 'session' || kind === 'activity');
	const paper = $derived(kind === 'external_total' || kind === 'credit');
	const counted = $derived(choices.categories.filter((c) => c.value !== 'excluded'));
	const titleLabel = $derived(
		{ session: 'Activity, topic or class', activity: 'Activity', evaluation: 'Topic', external_total: 'Paper record', credit: 'Earlier course' }[kind]
	);
	const who = $derived(
		{ session: 'Supervising professional', activity: 'Instructor', evaluation: 'Evaluator', external_total: 'Trainer who gave the hours', credit: 'Trainer who approved it' }[kind]
	);
</script>

{#snippet select(name: string, label: string, options: { value: string; label: string }[], value: string | undefined, hint = '')}
	<label class="block">
		<span class="text-sm font-medium">{label}</span>
		<select {name} class="field" defaultValue={value ?? ''}>
			<option value="">Choose…</option>
			{#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
		</select>
		{#if hint}<span class="subtle text-xs">{hint}</span>{/if}
	</label>
{/snippet}
{#snippet field(name: string, label: string, value: string | undefined, maxlength: number, hint = '')}
	<label class="block">
		<span class="text-sm font-medium">{label}</span>
		<input {name} {maxlength} defaultValue={value ?? ''} class="field" />
		{#if hint}<span class="subtle text-xs">{hint}</span>{/if}
	</label>
{/snippet}
{#snippet number(name: string, label: string, value: string | undefined, mode: 'numeric' | 'decimal', hint = '')}
	<label class="block">
		<span class="text-sm font-medium">{label}</span>
		<input {name} inputmode={mode} maxlength="7" autocomplete="off" defaultValue={value ?? ''} class="field" />
		{#if hint}<span class="subtle text-xs">{hint}</span>{/if}
	</label>
{/snippet}

<input type="hidden" name="kind" value={kind} />

<div class="grid gap-4 sm:grid-cols-2">
	{#if kind !== 'credit'}
		{#if phases.length > 1}
			{@render select('phase', 'Phase', phases, values.phase)}
		{:else}
			<input type="hidden" name="phase" value={phases[0].value} />
		{/if}
	{/if}
	{#if kind === 'session' || (kind === 'external_total' && !paperRows)}
		{@render select('category', 'Category', kind === 'session' ? choices.categories : counted, values.category, kind === 'session' ? 'Use "Other" for time that does not count, such as specialty instructor training.' : '')}
	{/if}
	{#if kind === 'evaluation'}
		{@render select('lesson', 'What was evaluated', choices.lessons, values.lesson)}
		{@render select('subject', 'Subject', choices.subjects, values.subject, 'For academic presentations.')}
	{/if}
	{@render field('title', titleLabel, values.title, 200, kind === 'credit' ? 'The course the prior hours come from.' : kind === 'external_total' ? 'Such as "IDC/IEC Tracking Sheet".' : '')}
	{#if kind === 'external_total'}
		<label class="block">
			<span class="text-sm font-medium">First date covered</span>
			<input name="coversFrom" type="date" max={today} defaultValue={values.coversFrom ?? ''} class="field" />
		</label>
	{/if}
	<label class="block">
		<span class="text-sm font-medium">{kind === 'external_total' ? 'Last date covered' : kind === 'credit' ? 'Approved on' : 'Date'}</span>
		<input name="onDate" type="date" max={today} defaultValue={values.onDate ?? (paper ? '' : today)} class="field" />
	</label>
	{#if kind === 'session' || kind === 'activity'}
		{@render field('site', 'Site', values.site, 200)}
	{/if}
</div>

{#if kind === 'activity'}
	<fieldset>
		<legend class="text-sm font-medium">What this shows</legend>
		<p class="subtle text-xs">Tick everything one dive or activity shows, instead of recording it twice.</p>
		<div class="mt-2 grid gap-1 sm:grid-cols-2">
			{#each choices.activities as a (a.value)}
				<label class="flex items-center gap-2 py-1 text-sm">
					<input type="checkbox" name="activities" value={a.value} defaultChecked={(values.activities as string[] | undefined)?.includes(a.value)} />
					{a.label}
				</label>
			{/each}
		</div>
	</fieldset>
{/if}

{#if timed}
	<fieldset>
		<legend class="text-sm font-medium">{kind === 'session' ? 'Time' : 'Length of the dive or activity'}</legend>
		<p class="subtle text-xs">
			{kind === 'session'
				? 'Enter the start and end, or only the minutes. Record a new part when the category, phase or supervision changes.'
				: 'Enter the start and end, or the minutes. This does not add hours: record the session under Hours.'}
		</p>
		<div class="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-3">
			<label class="block">
				<span class="text-sm">Start</span>
				<input name="startTime" type="time" defaultValue={values.startTime ?? ''} class="field" />
			</label>
			<label class="block">
				<span class="text-sm">End</span>
				<input name="endTime" type="time" defaultValue={values.endTime ?? ''} class="field" />
			</label>
			<label class="block">
				<span class="text-sm">Minutes</span>
				<input name="minutes" inputmode="numeric" maxlength="4" autocomplete="off" defaultValue={values.minutes ?? ''} class="field" />
			</label>
		</div>
		<label class="mt-2 flex items-center gap-2 py-1 text-sm">
			<input type="checkbox" name="nextDay" defaultChecked={values.nextDay} /> Ends the next day
		</label>
	</fieldset>
{/if}

{#if kind === 'activity'}
	<div class="grid grid-cols-2 gap-4">
		{@render number('depth', 'Depth', values.depth, 'decimal', 'For dives.')}
		{@render select('depthUnit', 'Unit', choices.units, values.depthUnit)}
	</div>
	{@render field('environment', 'Environment and conditions', values.environment, 200, 'For dives, such as "cold water, 5 m visibility, mild current".')}
{/if}

{#if timed}
	{@render select('participation', 'Took part as', choices.participation, values.participation, 'A candidate stays a student: helping or leading here does not make them certified staff.')}
{/if}

{#if kind === 'evaluation'}
	<div class="grid gap-4 sm:grid-cols-2">
		{@render select('result', 'Result', choices.results, values.result)}
		{@render field('score', 'Score', values.score, 60, 'As given by the evaluator. Optional.')}
		{@render number('minutes', 'Minutes', values.minutes, 'numeric', 'How long it lasted. This does not add hours.')}
		{@render field('remediation', 'Remediation', values.remediation, 1000, 'What to work on or repeat. Optional.')}
	</div>
	<label class="flex items-center gap-2 py-1 text-sm">
		<input type="checkbox" name="fullLesson" defaultChecked={values.fullLesson} /> Full lesson, from briefing to debriefing
	</label>
{/if}

{#if kind === 'credit'}
	{@render number('hours', 'Approved hours', values.hours, 'decimal', 'Decimal hours, such as 12.5. Counts towards the total only, never as directly supervised.')}
{:else if paperRows}
	<fieldset>
		<legend class="text-sm font-medium">Hours on the paper</legend>
		<p class="subtle text-xs">Decimal hours, such as 12.5. Leave a category blank when the paper gives none.</p>
		<div class="mt-2 space-y-3">
			{#each counted as c (c.value)}
				<div class="grid grid-cols-2 gap-4">
					{@render number(`hours-${c.value}`, `${c.label}, total`, paperRows[c.value]?.hours, 'decimal')}
					{@render number(`direct-${c.value}`, `${c.label}, direct`, paperRows[c.value]?.direct, 'decimal')}
				</div>
			{/each}
		</div>
	</fieldset>
{:else if kind === 'external_total'}
	<div class="grid grid-cols-2 gap-4">
		{@render number('hours', 'Total hours', values.hours, 'decimal')}
		{@render number('directHours', 'Directly supervised hours', values.directHours, 'decimal')}
	</div>
{/if}

<fieldset>
	<legend class="text-sm font-medium">{who}</legend>
	{#if kind === 'session'}
		<label class="flex items-center gap-2 py-1 text-sm"><input type="checkbox" name="direct" defaultChecked={values.direct} /> Directly supervised</label>
		<p class="subtle text-xs">
			Tick this only when it meets the standard's definition for this course. Attending, being nearby or shadowing another instructor is not proof.
		</p>
	{/if}
	<div class="mt-2 grid gap-4 sm:grid-cols-3">
		{@render field('professional', 'Name', values.professional, 120)}
		{@render field('professionalMember', 'Member number', values.professionalMember, 40)}
		{@render select('professionalRole', 'Role', choices.roles, values.professionalRole)}
	</div>
</fieldset>

<label class="block">
	<span class="text-sm font-medium">Notes</span>
	<TextArea name="notes" rows={2} maxlength={1000} text={values.notes ?? ''} class="field" />
	{#if kind === 'activity'}<span class="subtle text-xs">For leadership, describe the planning, control and problem solving shown.</span>{/if}
</label>

{#if !paper}
	<label class="flex items-start gap-2 py-1 text-sm">
		<input type="checkbox" name="separate" class="mt-1" defaultChecked={values.separate} />
		<span>Separate from anything else recorded that day <span class="subtle block text-xs">Needed only when the times cannot show it.</span></span>
	</label>
{/if}
