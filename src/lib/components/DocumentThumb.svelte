<script lang="ts">
	/**
	 * A small picture of a stored document. There are no separate small copies, so the original is fetched only once this is
	 * nearly on screen. A browser's own lazy loading starts far too early for files of this size.
	 */
	let { id, mediaType, withoutScripts = false }: { id: string; mediaType: string; withoutScripts?: boolean } = $props();
	const src = $derived(`/documents/${id}/file`);
	const heic = $derived(mediaType === 'image/heic');
	const kind = $derived(mediaType === 'application/pdf' ? 'PDF' : heic ? 'HEIC' : 'Picture');
	let near = $state(false);
	let result = $state<'shown' | 'failed'>();

	function whenNear(el: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				near = true;
				observer.disconnect();
			},
			{ rootMargin: '150px' }
		);
		observer.observe(el);
		return () => observer.disconnect();
	}
</script>

<!-- The file tile stays behind the picture, so it is what shows when there is none. -->
<span class="relative block h-28 w-28 overflow-hidden rounded-t border border-slate-300 bg-slate-100 sm:h-32 sm:w-32 dark:border-slate-700 dark:bg-slate-800" data-testid="thumb" {@attach whenNear}>
	{#if result !== 'shown'}
		<span class="muted absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs font-medium">
			<svg viewBox="0 0 24 24" class="h-10 w-10" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true"><path d="M6 2.75h8l4.25 4.25v14.25H6zM14 2.75V7h4.25" /></svg>
			{kind}
		</span>
	{/if}
	{#if kind !== 'PDF'}
		{#if near && result !== 'failed'}
			<!-- A browser that cannot show HEIC skips that source, so it does not download the file for nothing. Until something is shown the picture is invisible, or it would be drawn as a broken one. -->
			<picture>
				{#if heic}<source type="image/heic" srcset={src} />{/if}
				<img src={heic ? undefined : src} alt="" decoding="async" class="absolute inset-0 h-full w-full object-contain {result === 'shown' ? '' : 'invisible'}" onload={() => (result = 'shown')} onerror={() => (result = 'failed')} />
			</picture>
		{/if}
		{#if withoutScripts && !heic}
			<!-- A background, because one that cannot be shown leaves the tile as it is. -->
			<noscript><span class="absolute inset-0 bg-contain bg-center bg-no-repeat" style:background-image="url({src})"></span></noscript>
		{/if}
	{/if}
</span>
