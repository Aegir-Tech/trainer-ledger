<script lang="ts">
	/** A file's status and the records it is attached to, as worked out by `proofFor()`. */
	type Use = { what: string; course: string; href: string; state: string };
	let { proof }: { proof: { label: string; badge: string; relation: string; uses: Use[] } } = $props();
	const several = $derived(new Set(proof.uses.map((u) => u.state)).size > 1);
</script>

<div class="min-w-0" data-testid="proof">
	<span class="badge {proof.badge}">{proof.label}</span>
	{#if proof.uses.length}
		<p class="subtle mt-1 text-xs">{proof.relation}</p>
		<ul class="space-y-1 text-xs">
			{#each proof.uses as u, i (i)}
				<li class="wrap-anywhere"><a href={u.href} class="link">{u.what}</a> <span class="subtle">· {u.course}{several ? ` · ${u.state}` : ''}</span></li>
			{/each}
		</ul>
	{/if}
</div>
