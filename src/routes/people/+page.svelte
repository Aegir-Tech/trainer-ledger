<script lang="ts">
	let { data } = $props();
	// Follows the address, so leaving a search clears the box.
	let q = $derived(data.q);
</script>

<svelte:head><title>People · Trainer Ledger</title></svelte:head>

<main class="page">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">People</h1>
		<a href="/people/new" class="btn">New person</a>
	</div>

	<form method="GET" class="card mt-6 flex flex-wrap items-end gap-3">
		<label class="block min-w-0 flex-1">
			<span class="text-sm font-medium">Search</span>
			<input name="q" bind:value={q} placeholder="Name, email or member number" class="field" />
		</label>
		<button class="btn-secondary">Search</button>
	</form>

	{#if data.people.length === 0}
		<p class="subtle mt-8">No people match. <a href="/people/new" class="link">Add one</a>.</p>
	{:else}
		<div class="mt-6 overflow-x-auto">
			<table class="w-full text-left text-sm">
				<thead>
					<tr>
						<th class="th">Name</th>
						<th class="th hidden md:table-cell">Member number</th>
						<th class="th">Courses</th>
					</tr>
				</thead>
				<tbody>
					{#each data.people as p (p.id)}
						<tr class="row align-top">
							<td class="py-3 pr-3">
								<a href="/people/{p.id}" class="link font-medium">{p.name}</a>
								{#if p.email}<span class="subtle block text-xs">{p.email}</span>{/if}
							</td>
							<td class="hidden py-3 pr-3 md:table-cell">{p.memberNumber}</td>
							<td class="py-3 pr-3">
								<div class="flex flex-wrap gap-1.5">
									{#each p.courses as c (c.id)}
										<a href="/courses/{c.id}" class="badge {c.open ? 'badge-info' : 'badge-neutral'}">{c.track}: {c.status}</a>
									{:else}
										<span class="subtle">None yet</span>
									{/each}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</main>
