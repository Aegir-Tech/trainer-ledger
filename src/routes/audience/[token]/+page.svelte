<script lang="ts">
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	let { data } = $props();

	type View = typeof data.view | { state: 'ended' };
	let view = $state.raw<View>(untrack(() => data.view));
	let offline = $state(false);

	$effect(() => {
		const url = `${page.url.pathname}/state`;
		let timer: ReturnType<typeof setTimeout>;
		let stopped = false;
		async function poll() {
			try {
				const res = await fetch(url, { cache: 'no-store' });
				if (stopped) return;
				if (res.status === 404) {
					view = { state: 'ended' };
					return;
				}
				if (!res.ok) throw new Error(String(res.status));
				view = await res.json();
				offline = false;
			} catch {
				// Keep the slide up and try again; the connection may come back.
				offline = true;
			}
			if (!stopped) timer = setTimeout(poll, 1000);
		}
		timer = setTimeout(poll, 1000);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});
</script>

<svelte:head><title>Presentation</title></svelte:head>

<main class="flex min-h-screen flex-col justify-center px-[6vw] py-[5vh]" aria-live="polite">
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
	{#if offline}<p role="status" class="subtle fixed right-4 bottom-4 text-sm">Reconnecting…</p>{/if}
</main>
