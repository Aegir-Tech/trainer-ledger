<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();

	const modes = [
		{ value: 'single', label: 'Single screen', hint: 'Everyone looks at this screen. It shows slides and controls, never your notes.' },
		{ value: 'presentation', label: 'Presentation mode', hint: 'Notes and attendance stay on this screen; the audience has its own.' }
	];
	// Both start unset, so a choice made before this script ran is read from the page instead of being overwritten.
	let picked = $state<string>();
	const initial = $derived((form?.chosen?.presentation.split('/')[0] || data.selected?.track) ?? data.people[0]?.track ?? data.tracks[0]?.value);
	const track = $derived(data.tracks.some((t) => t.value === picked) ? picked : initial);
	const choices = $derived(data.choices.filter((c) => c.track === track));
	let presentation = $state<string>();
	const choice = $derived(choices.find((c) => c.id === (presentation ?? form?.chosen?.presentation)?.split('/')[1]) ?? choices[0]);
	const groups = $derived([...Map.groupBy(choices, (c) => c.group)]);
	const people = $derived(data.people.filter((p) => p.track === track));
	const open = $derived(data.sessions.filter((s) => !s.endedAt));
	const ended = $derived(data.sessions.filter((s) => s.endedAt));
</script>

<svelte:head><title>Presentations · Trainer Ledger</title></svelte:head>

{#snippet sessionList(sessions: typeof data.sessions, action: string)}
	<ul>
		{#each sessions as s (s.id)}
			<li class="row flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
				<span class="min-w-0">
					<span class="font-medium">{s.title}</span> <span class="muted">· {s.track}</span>
					<span class="subtle block text-xs">{formatDateTime(s.startedAt)} · {s.attendees.join(', ')}</span>
				</span>
				<span class="flex flex-wrap gap-2">
					<a href="/presentations/{s.id}" class="btn-secondary" aria-label="{action} {s.title}, {s.attendees.join(', ')}">{action}</a>
					{#if !s.endedAt}<a href="/presentations/{s.id}/screen" class="btn-secondary" aria-label="Single screen: {s.title}, {s.attendees.join(', ')}">Single screen</a>{/if}
				</span>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet options(list: typeof data.choices)}
	{#each list as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
{/snippet}

<main class="page">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Presentations</h1>
		<a href="/presentations/content" class="btn-secondary">Content</a>
	</div>
	{#if data.contentProblems || data.toReview}
		<p class="card mt-4 border-amber-300 text-sm dark:border-amber-800">
			{#if data.contentProblems}{data.contentProblems === 1 ? 'A content file has' : `${data.contentProblems} content files have`} a problem.{/if}
			{#if data.toReview}{data.toReview === 1 ? 'One of your changes needs' : `${data.toReview} of your changes need`} review.{/if}
			<a href="/presentations/content" class="link">Open content</a>
		</p>
	{/if}

	<div class="mt-6 grid gap-6 xl:grid-cols-2">
		<form method="POST" class="card space-y-4">
			<h2 class="text-lg font-medium">Start a presentation</h2>
			{#if data.people.length === 0}
				<p class="muted text-sm">Nobody has an open course yet. <a href="/people/new" class="link">Add a person</a> first.</p>
			{:else}
				<div class="space-y-4">
					<label class="block">
						<span class="text-sm font-medium">Course</span>
						<select class="field" defaultValue={initial} bind:value={() => picked && track, (v) => (picked = v)}>
							{#each data.tracks as t (t.value)}<option value={t.value}>{t.label}</option>{/each}
						</select>
					</label>
					<label class="block">
						<span class="text-sm font-medium">Presentation</span>
						<select name="presentation" class="field" defaultValue={choice?.value} bind:value={() => presentation && choice?.value, (v) => (presentation = v)}>
							{#each groups as [group, list] (group)}
								{#if group}
									<optgroup label={group}>{@render options(list)}</optgroup>
								{:else}
									{@render options(list)}
								{/if}
							{/each}
						</select>
					</label>
				</div>
				<fieldset>
					<legend class="text-sm font-medium">Attending</legend>
					{#each people as p (p.id)}
						<label class="mt-2 flex items-start gap-2 text-sm">
							<input type="checkbox" name="attendee" value={p.id} defaultChecked={form?.chosen ? form.chosen.attendees.includes(p.id) : data.selected?.course === p.id} class="mt-1" />
							<span>{p.name} {#if choice}<span class="subtle block text-xs">{p.progress[choice.id]}</span>{/if}</span>
						</label>
					{:else}
						<p class="subtle mt-2 text-sm">Nobody has this course open.</p>
					{/each}
				</fieldset>
				<fieldset>
					<legend class="text-sm font-medium">Show it on</legend>
					{#each modes as m (m.value)}
						<label class="mt-2 flex items-start gap-2 text-sm">
							<input type="radio" name="mode" value={m.value} defaultChecked={m.value === (form?.chosen?.mode || 'presentation')} class="mt-1" />
							<span>{m.label} <span class="subtle block text-xs">{m.hint}</span></span>
						</label>
					{/each}
				</fieldset>
				<p class="subtle text-xs">Starts at the first slide someone attending has not covered.</p>
				{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
				<button class="btn">Start</button>
			{/if}
		</form>

		<div class="space-y-6">
			<section class="card" data-testid="open-sessions">
				<h2 class="text-lg font-medium">In progress</h2>
				{#if open.length}{@render sessionList(open, 'Resume')}{:else}<p class="subtle mt-2 text-sm">None.</p>{/if}
			</section>
			<section class="card" data-testid="ended-sessions">
				<h2 class="text-lg font-medium">Ended</h2>
				{#if ended.length}{@render sessionList(ended, 'View')}{:else}<p class="subtle mt-2 text-sm">None.</p>{/if}
			</section>
		</div>
	</div>
</main>
