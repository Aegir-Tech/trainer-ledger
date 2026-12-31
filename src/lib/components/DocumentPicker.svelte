<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { formatDateTime } from '#lib/format.ts';
	import { SETTLE_MS, settle } from '#lib/settle.ts';
	import { tick, untrack, type ComponentProps } from 'svelte';
	import DocumentThumb from './DocumentThumb.svelte';
	import ProofStatus from './ProofStatus.svelte';

	/** Stored documents to cite as evidence, each with its picture. Goes inside a form and sends `documentIds`. */
	type Doc = { id: string; name: string; type: string; mediaType: string; note: string; uploadedAt: string; proof: ComponentProps<typeof ProofStatus>['proof'] };
	let { documents, chosen }: { documents: Doc[]; chosen: string[] } = $props();

	/** Without scripts pictures cannot wait until they are needed, so only the first few are shown. */
	const WITHOUT_SCRIPTS = 6;
	const uid = $props.id();

	let list: HTMLElement;
	let dialog: HTMLDialogElement;
	let closeButton = $state<HTMLButtonElement>();
	let viewed = $state.raw<Doc>();
	let viewedChosen = $state(false);
	let picture = $state<'shown' | 'failed'>();
	let actualSize = $state(false);
	let shielded = $state(false);

	const file = $derived(viewed && `/documents/${viewed.id}/file`);
	const pdf = $derived(viewed?.mediaType === 'application/pdf');
	const heic = $derived(viewed?.mediaType === 'image/heic');

	/** The checkbox in the list is the only record of the choice. */
	const boxFor = (doc: Doc) => [...list.querySelectorAll<HTMLInputElement>('input[name=documentIds]')].find((box) => box.value === doc.id)!;

	/**
	 * The viewer has a history entry of its own, so Back closes it and stays on the form. What is open always follows
	 * `page.state`, also for Forward and after a reload. Closing in any other way takes the entry back out.
	 */
	let opening = false;
	let leaving: Promise<void> | undefined;
	let left: (() => void) | undefined;

	async function view(event: MouseEvent, doc: Doc) {
		// Other clicks keep the link's own meaning, such as a new tab.
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		if (opening) return;
		opening = true;
		try {
			// The entry of a viewer closed just now has to be gone first, or this one would be added on top of it.
			leave();
			await leaving;
			await goto(location.href, { shallow: true, state: { viewing: doc.id }, persistState: true });
		} finally {
			opening = false;
		}
	}

	function leave() {
		if (!page.state.viewing || leaving) return;
		const current = (leaving = new Promise((resolve) => (left = resolve)));
		history.back();
		// If going back did not reach this page, such as when something inside a PDF frame was undone, the entry is emptied instead.
		setTimeout(() => {
			if (leaving === current) goto(location.href, { shallow: true, replace: true });
		}, 1000);
	}

	$effect(() => {
		const id = page.state.viewing;
		untrack(() => (id ? show(id) : hide()));
	});

	async function show(id: string) {
		const doc = documents.find((d) => d.id === id);
		if (!doc) return leave();
		viewed = doc;
		viewedChosen = boxFor(doc).checked;
		picture = undefined;
		actualSize = false;
		await tick();
		if (viewed !== doc || dialog.open) return;
		dialog.showModal();
		closeButton?.focus();
	}

	function hide() {
		left?.();
		leaving = left = undefined;
		if (dialog.open) dialog.close();
		else viewed = undefined;
	}

	function toggle() {
		const box = boxFor(viewed!);
		// A click, so that the form hears of the change as if the box itself had been used.
		box.click();
		viewedChosen = box.checked;
	}

	/** For a moment nothing behind the viewer can be pressed: a double click on Close would land there, perhaps on another document. */
	function shield() {
		const timer = setTimeout(() => (shielded = false), SETTLE_MS);
		return () => clearTimeout(timer);
	}

	function close() {
		shielded = true;
		dialog.close();
	}

	function closed() {
		// The browser tells of a close a moment late, when another document may already be open.
		if (dialog.open) return;
		const opener = viewed && boxFor(viewed).closest('li')?.querySelector('a');
		viewed = undefined;
		leave();
		// The browser has already returned the focus, unless the link never had it: Safari does not focus a link that is clicked.
		// Someone may also have moved on before this runs, so the focus is not taken from anything else.
		if (document.activeElement === document.body) opener?.focus();
	}
</script>

<!-- A web link inside a PDF opens in place of the whole page, and a browser's PDF viewer cannot be told otherwise. So the browser asks first. -->
<svelte:window onbeforeunload={pdf ? (event) => event.preventDefault() : undefined} />

<fieldset class="min-w-0">
	<legend class="text-sm font-medium">Or cite existing documents</legend>
	<ul bind:this={list} class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-3">
		{#each documents as d, i (d.id)}
			<li class="flex min-w-0 gap-3 rounded-lg border border-slate-200 p-2 has-checked:border-sky-600 has-checked:bg-sky-50 dark:border-slate-700 dark:has-checked:border-sky-500 dark:has-checked:bg-sky-950/40">
				<a href="/documents/{d.id}/file" target="_blank" rel="noopener" aria-haspopup="dialog" onclick={(event) => view(event, d)} class="block shrink-0 self-start rounded">
					<DocumentThumb id={d.id} mediaType={d.mediaType} withoutScripts={i < WITHOUT_SCRIPTS} />
					<span class="block rounded-b bg-slate-700 py-1 text-center text-xs font-medium text-white">
						<span class="noscript:hidden">View</span><span class="hidden noscript:inline">Open in new tab</span><span class="sr-only">{' '}{d.name}</span>
					</span>
				</a>
				<div class="min-w-0 flex-1 text-sm">
					<label class="flex min-h-11 cursor-pointer items-start gap-2 py-1">
						<input type="checkbox" name="documentIds" value={d.id} class="mt-0.5 h-5 w-5 shrink-0" defaultChecked={chosen.includes(d.id)} aria-describedby="{uid}-{d.id}" />
						<span class="min-w-0 wrap-anywhere"><span class="font-medium">{d.name}</span> <span class="subtle">({d.type})</span></span>
					</label>
					<div id="{uid}-{d.id}" class="space-y-1">
						{#if d.note}<p class="muted text-xs wrap-anywhere">{d.note}</p>{/if}
						<p class="subtle text-xs">Uploaded {formatDateTime(d.uploadedAt)}</p>
						<ProofStatus proof={d.proof} links={false} />
					</div>
				</div>
			</li>
		{/each}
	</ul>

	<dialog
		bind:this={dialog}
		onclose={closed}
		aria-labelledby="{uid}-title"
		class="m-auto h-dvh max-h-none w-screen max-w-none flex-col bg-white text-slate-900 backdrop:bg-black/70 open:flex sm:h-[92dvh] sm:w-[min(72rem,94vw)] sm:rounded-lg dark:bg-slate-900 dark:text-slate-100"
	>
		{#if viewed}
			<div class="flex items-start gap-3 p-3">
				<div class="min-w-0 flex-1">
					<h2 id="{uid}-title" class="line-clamp-3 font-medium wrap-anywhere">{viewed.name}</h2>
					<p class="subtle text-xs">{viewed.type} · Uploaded {formatDateTime(viewed.uploadedAt)}</p>
				</div>
				<button bind:this={closeButton} type="button" class="btn-secondary min-h-11 shrink-0" onclick={close}>Close</button>
			</div>

			<div class="relative min-h-0 flex-1 overflow-auto bg-slate-100 dark:bg-slate-950">
				{#if pdf && navigator.pdfViewerEnabled}
					<iframe src={file} title="Preview of {viewed.name}" class="block h-full w-full"></iframe>
				{:else}
					{#if picture !== 'shown'}
						<p class="muted absolute inset-0 flex items-center justify-center p-6 text-center text-sm">
							{#if pdf}This browser cannot show a PDF here. Open it in a new tab or download it.
							{:else if picture === 'failed'}This picture cannot be shown. Download it to look at the file.
							{:else if heic}If no picture appears, this browser cannot show HEIC pictures. Download it to look at it.
							{:else}Loading…{/if}
						</p>
					{/if}
					{#if !pdf && picture !== 'failed'}
						<!-- A button, so that the enlarged picture can be scrolled with the arrow keys. -->
						<button
							type="button"
							disabled={picture !== 'shown'}
							onclick={() => (actualSize = !actualSize)}
							class="relative {actualSize ? 'block min-h-full min-w-full cursor-zoom-out' : 'flex h-full w-full cursor-zoom-in items-center justify-center'} disabled:cursor-default"
						>
							<picture class="contents">
								{#if heic}<source type="image/heic" srcset={file} />{/if}
								<img src={heic ? undefined : file} alt="" class="{actualSize ? 'mx-auto max-w-none' : 'max-h-full max-w-full object-contain'} {picture === 'shown' ? '' : 'invisible'}" onload={() => (picture = 'shown')} onerror={() => (picture = 'failed')} />
							</picture>
							<span class="sr-only">{actualSize ? 'Fit to the window' : 'Show at actual size'}</span>
						</button>
					{/if}
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-x-5 gap-y-1 p-3 text-sm">
				<button type="button" class="{viewedChosen ? 'btn-secondary' : 'btn'} min-h-11" onclick={toggle} {@attach settle}>{viewedChosen ? 'Remove from evidence' : 'Use as evidence'}</button>
				<p aria-live="polite" class="font-medium">{viewedChosen ? '✓ Chosen' : 'Not chosen'}</p>
				<span class="flex flex-wrap gap-x-5 sm:ml-auto">
					<!-- The server only ever sends HEIC as a download. -->
					{#if !heic}<a href={file} target="_blank" rel="noopener" class="link inline-flex min-h-11 items-center">Open in a new tab</a>{/if}
					<a href="{file}?download" download class="link inline-flex min-h-11 items-center">Download</a>
				</span>
			</div>
		{/if}
	</dialog>
	{#if shielded}<div class="fixed inset-0 z-50" {@attach shield}></div>{/if}
</fieldset>
