<script lang="ts">
	import { enhance } from '$app/forms';
	import SlideView from '#lib/components/SlideView.svelte';
	import { remoteAction } from '#lib/presentation-keys.ts';
	import { settle } from '#lib/settle.ts';
	let { data, form } = $props();

	const c = $derived(data.controls);
	let nextForm = $state<HTMLFormElement>();
	let previousForm = $state<HTMLFormElement>();
	let takeawayForm = $state<HTMLFormElement>();
	let pauseForm = $state<HTMLFormElement>();
	let fullscreen = $state(false);

	function shortcut(e: KeyboardEvent) {
		const action = remoteAction(e);
		if (!action || !c) return;
		const forward = c.hasTakeaway && !c.revealed && !c.paused ? takeawayForm : nextForm;
		const target = { forward, back: previousForm, takeaway: takeawayForm, pause: pauseForm }[action];
		if (!target && action !== 'forward') return;
		e.preventDefault();
		// On the last slide there is no next form: a key or a remote never ends the presentation.
		target?.requestSubmit();
	}

	const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
</script>

<svelte:window onkeydown={shortcut} />
<svelte:document onfullscreenchange={() => (fullscreen = document.fullscreenElement !== null)} />
<svelte:head><title>Presentation</title></svelte:head>

<div class="flex min-h-screen flex-col">
	<SlideView view={data.view} />
	<footer class="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
		{#if c}
			<form method="POST" action="?/move" {@attach enhance()} bind:this={previousForm}>
				<input type="hidden" name="slide" value={c.previous ?? c.slide} />
				<button class="btn-secondary" disabled={!c.previous}>Previous</button>
			</form>
			{#if c.next}
				<form method="POST" action="?/move" {@attach enhance()} bind:this={nextForm}>
					<input type="hidden" name="slide" value={c.next} />
					<button class="btn-secondary">Next</button>
				</form>
			{:else}
				<form method="POST" action="?/end" {@attach enhance()}><button class="btn-secondary" {@attach settle}>End presentation</button></form>
			{/if}
			{#if c.hasTakeaway && !c.paused}
				<form method="POST" action="?/move" {@attach enhance()} bind:this={takeawayForm}>
					<input type="hidden" name="slide" value={c.slide} />
					<input type="hidden" name="revealed" value={String(!c.revealed)} />
					<button class="btn-secondary">{c.revealed ? 'Hide takeaway' : 'Show takeaway'}</button>
				</form>
			{/if}
			<form method="POST" action="?/move" {@attach enhance()} bind:this={pauseForm}>
				<input type="hidden" name="slide" value={c.slide} />
				<input type="hidden" name="paused" value={String(!c.paused)} />
				<button class="btn-secondary">{c.paused ? 'Continue' : 'Pause'}</button>
			</form>
			<span class="subtle tabular-nums">{c.number} of {c.total}</span>
		{/if}
		{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
		<span class="ml-auto flex flex-wrap items-center gap-4">
			<button type="button" class="link muted" onclick={toggleFullscreen}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>
			<a href="/presentations/{data.id}" class="link muted">Notes and attendance</a>
		</span>
	</footer>
</div>
