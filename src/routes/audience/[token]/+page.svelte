<script lang="ts">
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import SlideView from '#lib/components/SlideView.svelte';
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

<div class="flex min-h-screen flex-col">
	<SlideView {view} />
	{#if offline}<p role="status" class="subtle fixed right-4 bottom-4 text-sm">Reconnecting…</p>{/if}
</div>
