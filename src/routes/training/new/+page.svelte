<script lang="ts">
	import { enhance } from '$app/forms';
	import LogFields from '#lib/components/LogFields.svelte';
	let { data, form } = $props();
	const values = $derived(form?.values ?? data.values);
	const people = $derived(form?.people ?? data.people);
	const rows = $derived(data.kind === 'external_total' ? (form?.rows ?? {}) : undefined);
	const link = (track: string, kind: string) => `/training/new?${data.course && track === data.track ? `course=${data.course.id}` : `track=${track}`}&kind=${kind}`;
</script>

<svelte:head><title>Add a training record · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/training{data.course ? `?course=${data.course.id}` : ''}" class="link muted text-sm">← Training log</a>
	<h1 class="mt-2 text-2xl font-semibold">Add a training record</h1>

	{#if data.enrolled.length === 0}
		<p class="subtle mt-6">Nobody has an open course. <a href="/people" class="link">Start one from a person</a> first.</p>
	{:else}
		{#if data.tracks.length > 1}
			<nav aria-label="Course" class="mt-4 flex flex-wrap gap-2">
				{#each data.tracks as t (t.value)}
					<a href={link(t.value, 'session')} class="btn-secondary {t.value === data.track ? 'font-semibold' : 'muted'}" aria-current={t.value === data.track ? 'page' : undefined}>{t.label}</a>
				{/each}
			</nav>
		{/if}
		<nav aria-label="Kind of record" class="mt-3 flex flex-wrap gap-2">
			{#each data.kinds as k (k.value)}
				<a href={link(data.track, k.value)} class="btn-secondary {k.value === data.kind ? 'font-semibold' : 'muted'}" aria-current={k.value === data.kind ? 'page' : undefined}>{k.label}</a>
			{/each}
		</nav>

		<div class="mt-6 grid gap-6 xl:grid-cols-3">
			<form method="POST" {@attach enhance()} class="card space-y-5 xl:col-span-2">
				{#if data.source}
					<p class="text-sm">
						Filled in from "{data.source}". Decide whether this was course time, check the times, and choose the category and supervision yourself.
					</p>
				{/if}
				{#if data.single}
					<label class="block">
						<span class="text-sm font-medium">Person</span>
						<select name="people" class="field" defaultValue={people[0] ?? ''}>
							<option value="">Choose…</option>
							{#each data.enrolled as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
						</select>
					</label>
				{:else}
					<fieldset>
						<legend class="text-sm font-medium">People</legend>
						<p class="subtle text-xs">Everyone ticked gets their own record, verified separately.</p>
						<div class="mt-2 grid gap-1 sm:grid-cols-2">
							{#each data.enrolled as p (p.id)}
								<label class="flex items-center gap-2 py-1 text-sm">
									<input type="checkbox" name="people" value={p.id} defaultChecked={people.includes(p.id)} />
									{p.name}
								</label>
							{/each}
						</div>
					</fieldset>
				{/if}
				{#if data.creditLimit}<p class="subtle text-sm">The standards pack counts at most {data.creditLimit} of prior credit.</p>{/if}
				<LogFields kind={data.kind} {values} choices={data.choices} phases={data.phases} today={data.today} paperRows={rows} />
				{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
				<button class="btn">Save</button>
			</form>

			<aside class="min-w-0 space-y-6 text-sm">
				<section class="card space-y-2">
					<h2 class="text-lg font-medium">After saving</h2>
					<p class="muted">The record waits until you verify it for each person, with any evidence. Only then does it count.</p>
					{#if data.kind === 'session' || data.kind === 'activity'}<p class="subtle text-xs">Times are in the {data.timeZone} time zone.</p>{/if}
				</section>
				{#if data.presentations.length}
					<section class="card">
						<h2 class="text-lg font-medium">Start from a presentation</h2>
						<p class="muted mt-1">Fills in the date, times and people. A presentation never adds hours by itself.</p>
						<ul class="mt-2">
							{#each data.presentations as p (p.id)}
								<li class="row py-2">
									<a href="/training/new?presentation={p.id}" class="link">{p.title}, {p.date}</a>
									<span class="subtle block text-xs">{p.people}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			</aside>
		</div>
	{/if}
</main>
