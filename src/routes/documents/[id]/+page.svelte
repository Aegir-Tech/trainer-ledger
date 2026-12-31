<script lang="ts">
	import ProofStatus from '#lib/components/ProofStatus.svelte';
	import { formatBytes, formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const doc = $derived(data.doc);
	const image = $derived(['image/jpeg', 'image/png', 'image/webp'].includes(doc.mediaType));
</script>

<svelte:head><title>{doc.name} · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/documents" class="link muted text-sm">← Documents</a>
	<h1 class="mt-2 text-2xl font-semibold wrap-anywhere">{doc.name}</h1>

	{#if data.replacedBy}
		<p class="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950">
			Replaced by <a href="/documents/{data.replacedBy.id}" class="link wrap-anywhere">{data.replacedBy.name}</a>. Kept for the record.
		</p>
	{/if}

	<div class="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
		<div class="card">
			{#if image}
				<img src="/documents/{doc.id}/file" alt={doc.name} class="max-h-[70vh] w-full object-contain" />
			{:else if doc.mediaType === 'application/pdf'}
				<iframe src="/documents/{doc.id}/file" title="Preview of {doc.name}" class="h-[75vh] w-full rounded border border-slate-200 dark:border-slate-800"></iframe>
				<a href="/documents/{doc.id}/file" target="_blank" rel="noopener" class="link mt-2 inline-block text-sm">Open PDF in a new tab</a>
			{:else}
				<p class="muted text-sm">This browser may not preview HEIC images. Download the original to view it.</p>
			{/if}
		</div>

		<dl class="card space-y-2 text-sm">
			{#if data.person}<div><dt class="subtle">Person</dt><dd><a href="/people/{data.person.id}" class="link">{data.person.name}</a></dd></div>{/if}
			<div><dt class="subtle">Original file name</dt><dd class="wrap-anywhere">{doc.originalName}</dd></div>
			<div><dt class="subtle">Type</dt><dd>{doc.type}</dd></div>
			<div><dt class="subtle">Status</dt><dd class="mt-1"><ProofStatus proof={doc.proof} /></dd></div>
			{#if doc.note}<div><dt class="subtle">Note</dt><dd>{doc.note}</dd></div>{/if}
			<div><dt class="subtle">Uploaded</dt><dd>{formatDateTime(doc.uploadedAt)} by {doc.uploadedBy}</dd></div>
			<div><dt class="subtle">Size</dt><dd>{formatBytes(doc.sizeBytes)} · {doc.mediaType}</dd></div>
			<div><dt class="subtle">SHA-256</dt><dd class="font-mono text-xs break-all">{doc.sha256}</dd></div>
			{#if data.replaces}
				<div><dt class="subtle">Replaces</dt><dd><a href="/documents/{data.replaces.id}" class="link wrap-anywhere">{data.replaces.name}</a></dd></div>
			{/if}
			<div class="pt-2"><a href="/documents/{doc.id}/file?download" class="link">Download original</a></div>
		</dl>
	</div>

	<form method="POST" action="?/rename" class="card mt-6 space-y-3">
		<h2 class="font-medium">Rename</h2>
		<label class="block">
			<span class="text-sm font-medium">Name</span>
			<input name="name" maxlength="120" autocomplete="off" defaultValue={form?.renameTo ?? doc.givenName ?? ''} aria-describedby="name-help" class="field" />
		</label>
		<p id="name-help" class="subtle text-xs wrap-anywhere">Left blank, it shows as “{doc.defaultName}”. The stored file and its original name do not change.</p>
		{#if form?.renameError}<p role="alert" class="alert-error">{form.renameError}</p>{/if}
		{#if form?.renamed}<p role="status" class="alert-ok">Name saved.</p>{/if}
		<button class="btn">Save name</button>
		{#if data.renames.length}
			<div class="text-sm">
				<h3 class="font-medium">Name changes</h3>
				<ul class="mt-1 space-y-1">
					{#each data.renames as r (r.id)}
						<li class="wrap-anywhere">{r.from ?? doc.defaultName} → {r.to ?? doc.defaultName} <span class="subtle text-xs">{formatDateTime(r.renamedAt)} by {r.renamedBy}</span></li>
					{/each}
				</ul>
			</div>
		{/if}
	</form>

	{#if !doc.superseded}
		<form method="POST" action="?/replace" enctype="multipart/form-data" class="card mt-6 space-y-3">
			<h2 class="font-medium">Replace with a new version</h2>
			<p class="muted text-sm">The current file stays on record, marked as replaced.</p>
			<label class="block">
				<span class="text-sm font-medium">Replacement file</span>
				<input name="file" type="file" required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
			</label>
			<label class="block">
				<span class="text-sm font-medium">Name for the new version (optional)</span>
				<input name="name" maxlength="120" autocomplete="off" defaultValue={form?.replaceName ?? doc.givenName ?? ''} class="field" />
			</label>
			{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
			<button class="btn">Replace</button>
		</form>
	{/if}
</main>
