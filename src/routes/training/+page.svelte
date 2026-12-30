<script lang="ts">
	import { plural } from '#lib/format.ts';
	let { data } = $props();
	const add = $derived(`/training/new${data.course?.open ? `?course=${data.course.id}` : ''}`);
</script>

<svelte:head><title>Training log · Trainer Ledger</title></svelte:head>

<main class="page">
	{#if data.course}<a href="/courses/{data.course.id}" class="link muted text-sm">← {data.course.name}</a>{/if}
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Training log</h1>
		<a href={add} class="btn">Add a record</a>
	</div>
	<p class="muted mt-1 text-sm">
		{data.course ? `${data.course.name}, ${data.course.track}. ` : ''}Hours, dives, activities and evaluations. Only verified records count towards a requirement.
	</p>

	{#if data.added}
		<p role="status" class="card alert-ok mt-4">
			Saved {plural(data.added, 'record')}, waiting to be verified.
			{#if data.nextPart}<a href="/training/new?after={data.nextPart}" class="link">Add the next part of this session</a>{/if}
		</p>
	{:else if data.done === 'verified'}
		<p role="status" class="card alert-ok mt-4">Verified.</p>
	{/if}

	<form method="GET" class="card mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
		<label class="block">
			<span class="text-sm font-medium">Course</span>
			<select name="course" class="field" defaultValue={data.filter.course}>
				<option value="">Everyone</option>
				{#each data.courses as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Status</span>
			<select name="state" class="field" defaultValue={data.filter.state}>
				<option value="">All but removed</option>
				{#each data.states as s (s.value)}<option value={s.value}>{s.label}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Kind</span>
			<select name="kind" class="field" defaultValue={data.filter.kind}>
				<option value="">All kinds</option>
				{#each data.kinds as k (k.value)}<option value={k.value}>{k.label}</option>{/each}
			</select>
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<button class="btn-secondary">Filter</button>
			{#if data.waiting}
				<a href="/training?state=pending{data.course ? `&course=${data.course.id}` : ''}" class="link text-sm">{data.waiting} waiting to be verified</a>
			{/if}
		</div>
	</form>

	{#if data.entries.length === 0}
		<p class="subtle mt-8">No records here yet.</p>
	{:else}
		<ul class="mt-6 text-sm" aria-label="Records">
			{#each data.entries as e (e.id)}
				<li class="row flex flex-wrap items-start justify-between gap-2 py-3">
					<div class="min-w-0">
						<a href="/training/{e.id}" class="link font-medium break-words">{e.title}</a>
						{#if !data.course}<span class="block">{e.name}</span>{/if}
						<span class="muted block">{e.when}</span>
						<span class="subtle block text-xs">{e.kind} · {e.details}</span>
					</div>
					<span class="badge {e.state === 'verified' ? 'badge-met' : e.state === 'pending' ? 'badge-info' : 'badge-neutral'}">{e.stateLabel}</span>
				</li>
			{/each}
		</ul>
	{/if}
</main>
