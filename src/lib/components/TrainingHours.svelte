<script lang="ts">
	import type { HoursView } from '#lib/server/training/view.ts';
	let { hours }: { hours: HoursView } = $props();
	const together = $derived(hours.phases.length > 1);
</script>

{#snippet cell(c: HoursView['rows'][number]['cells'][number])}
	<td class="py-2 pr-3">
		<span class="whitespace-nowrap">{c.total}</span> <span class="subtle whitespace-nowrap">/ {c.direct}</span>
		{#if c.imported}<span class="subtle block text-xs">{c.imported} from paper</span>{/if}
		{#if c.waiting}<span class="block text-xs text-sky-700 dark:text-sky-300">+ {c.waiting} waiting</span>{/if}
	</td>
{/snippet}

<table class="w-full text-left text-sm" data-testid="hours">
	<caption class="subtle pb-1 text-left text-xs">Verified hours: total / directly supervised</caption>
	<thead>
		<tr>
			<th class="th">Category</th>
			{#each hours.phases as p (p)}<th class="th">{p}</th>{/each}
			{#if together}<th class="th">Together</th>{/if}
			<th class="th hidden sm:table-cell">Completed</th>
		</tr>
	</thead>
	<tbody>
		{#each hours.rows as r (r.label)}
			<tr class="row align-top">
				<th class="py-2 pr-3 font-normal">
					{r.label}
					{#if r.completed}<span class="subtle block text-xs sm:hidden">Completed {r.completed}</span>{/if}
				</th>
				{#each r.cells as c, i (i)}{@render cell(c)}{/each}
				<td class="hidden py-2 sm:table-cell">{r.completed ?? (r.label === 'Total' ? '' : 'Not confirmed')}</td>
			</tr>
		{/each}
	</tbody>
</table>
{#if hours.credit}<p class="mt-2 text-sm">Prior credit, not split by category: {hours.credit}.</p>{/if}
{#if hours.excluded}<p class="subtle mt-2 text-sm">Other time, not counted: {hours.excluded}.</p>{/if}
