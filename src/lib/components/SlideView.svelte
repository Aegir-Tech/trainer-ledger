<script lang="ts">
	import type { AudienceView } from '#lib/server/presentations/sessions.ts';
	/** The slide as an audience sees it, sized to be read across a room. */
	let { view }: { view: AudienceView | { state: 'ended' } } = $props();
</script>

<main class="flex flex-1 flex-col justify-center px-[6vw] py-[5vh]" aria-live="polite">
	{#if view.state === 'live'}
		<p class="muted text-[clamp(1rem,2vw,2rem)]">{view.topic}</p>
		<h1 class="mt-2 text-[clamp(1.75rem,4.5vw,4.5rem)] leading-tight font-semibold">{view.slide}</h1>
		<ol class="mt-[4vh] space-y-[2.5vh] text-[clamp(1.25rem,2.8vw,3rem)] leading-snug">
			{#each view.questions as q (q.n)}
				<li class="flex gap-[0.6em]"><span class="subtle tabular-nums">{q.n}.</span><span class="min-w-0">{q.text}</span></li>
			{/each}
		</ol>
		{#each view.takeaways as t, i (i)}
			<p class="mt-[4vh] border-l-4 border-sky-500 pl-[1em] text-[clamp(1.25rem,2.6vw,2.75rem)] leading-snug font-medium">{t}</p>
		{/each}
	{:else if view.state === 'paused'}
		<p class="muted text-center text-[clamp(1.5rem,4vw,4rem)]">Paused</p>
	{:else}
		<p class="muted text-center text-[clamp(1.5rem,4vw,4rem)]">This presentation has ended</p>
	{/if}
</main>
