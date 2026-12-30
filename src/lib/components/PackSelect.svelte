<script lang="ts">
	let { packs, selected }: { packs: { key: string; title: string; effectiveDate: string; draft: boolean }[]; selected?: string } = $props();
</script>

<label class="block">
	<span class="text-sm font-medium">Standards pack</span>
	<select name="pack" class="field">
		{#each packs as p, i (p.key)}
			<option value={p.key} selected={selected ? selected === p.key : i === packs.length - 1}>
				{p.title} (effective {p.effectiveDate}){p.draft ? ' · draft, not yet reviewed' : ''}
			</option>
		{/each}
	</select>
	<span class="subtle mt-1 block text-xs">The version that applies to this course; do not apply a newer version retroactively.</span>
</label>
