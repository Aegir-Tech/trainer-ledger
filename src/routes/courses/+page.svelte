<script lang="ts">
	import { plural } from '#lib/format.ts';
	let { data } = $props();
	// Follows the address, so leaving a search clears it.
	let q = $derived(data.filter.q);
	let attention = $derived(data.filter.attention);
</script>

<svelte:head><title>Courses · Trainer Ledger</title></svelte:head>

<main class="page">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Courses</h1>
		<a href="/people/new" class="btn">New person</a>
	</div>

	<form method="GET" class="card mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
		<label class="block lg:col-span-2">
			<span class="text-sm font-medium">Search</span>
			<input name="q" bind:value={q} placeholder="Name or email" class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Course</span>
			<select name="track" class="field">
				<option value="">All courses</option>
				{#each data.tracks as t (t.value)}<option value={t.value} selected={data.filter.track === t.value}>{t.label}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Status</span>
			<select name="status" class="field">
				<option value="">Any status</option>
				{#each data.statuses as s (s.value)}<option value={s.value} selected={data.filter.status === s.value}>{s.label}</option>{/each}
			</select>
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="attention" bind:checked={attention} /> Needs attention</label>
			<button class="btn-secondary">Filter</button>
		</div>
	</form>

	{#if data.courses.length === 0}
		<p class="subtle mt-8">No courses match. <a href="/people" class="link">Find a person</a> to start one.</p>
	{:else}
		<div class="mt-6 overflow-x-auto">
			<table class="w-full text-left text-sm">
				<thead>
					<tr>
						<th class="th">Name</th>
						<th class="th hidden md:table-cell">Course</th>
						<th class="th hidden md:table-cell">Status</th>
						<th class="th">Prerequisites and paperwork</th>
						<th class="th hidden md:table-cell">Training</th>
					</tr>
				</thead>
				<tbody>
					{#each data.courses as c (c.id)}
						<tr class="row align-top">
							<td class="py-3 pr-3">
								<a href="/courses/{c.id}" class="link font-medium">{c.name}</a>
								{#if c.email}<span class="subtle block text-xs">{c.email}</span>{/if}
								<span class="subtle block text-xs md:hidden">{c.track} · {c.status}</span>
							</td>
							<td class="hidden py-3 pr-3 md:table-cell">{c.track}</td>
							<td class="hidden py-3 pr-3 md:table-cell">{c.status}</td>
							<td class="py-3 pr-3">
								<div class="flex flex-wrap gap-1.5">
									{#if c.missingPack}
										<span class="badge badge-bad">Standards pack missing</span>
									{:else if c.outstanding === 0}
										<span class="badge badge-met">All met</span>
									{:else}
										<span class="badge badge-neutral">{c.outstanding} outstanding</span>
									{/if}
									{#if c.expired}<span class="badge badge-bad">{c.expired} expired</span>{/if}
									{#if c.expiring}<span class="badge badge-warn">{c.expiring} expiring</span>{/if}
									{#if c.awaiting}<span class="badge badge-info">{plural(c.awaiting, 'item')} to verify</span>{/if}
									{#if c.waiting}<span class="badge badge-info">{plural(c.waiting, 'log record')} to verify</span>{/if}
								</div>
								{#if c.training}<span class="subtle mt-1 block text-xs md:hidden">Training: {c.training.met} of {c.training.of} met</span>{/if}
							</td>
							<td class="hidden py-3 pr-3 md:table-cell">{c.training ? `${c.training.met} of ${c.training.of} met` : 'Not measured'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</main>
