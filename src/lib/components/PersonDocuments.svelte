<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';
	import type { ComponentProps } from 'svelte';
	import FilesField from './FilesField.svelte';
	import ProofStatus from './ProofStatus.svelte';
	type Doc = { id: string; name: string; type: string; proof: ComponentProps<typeof ProofStatus>['proof']; uploadedAt: string };
	let {
		documents,
		documentTypes,
		uploaded,
		uploadError,
		upload
	}: { documents: Doc[]; documentTypes: { value: string; label: string }[]; uploaded?: string; uploadError?: string; upload?: { docType: string; note: string } } = $props();
</script>

<section class="card space-y-3">
	<h2 class="text-lg font-medium">Documents</h2>
	<p class="subtle text-xs">Kept with the person, so any of their courses can use them as proof. To prove a requirement in one step, add the file on its Record page.</p>
	<form method="POST" action="?/upload" enctype="multipart/form-data" class="space-y-3">
		<label class="block">
			<span class="text-sm font-medium">Document type</span>
			<select name="docType" required class="field">
				<option value="" disabled selected={!upload?.docType}>Choose…</option>
				{#each documentTypes as t (t.value)}<option value={t.value} selected={upload?.docType === t.value}>{t.label}</option>{/each}
			</select>
		</label>
		<FilesField label="Photos or files" hint="On a phone this offers the camera." required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" />
		<label class="block">
			<span class="text-sm font-medium">Note</span>
			<input name="note" maxlength="500" defaultValue={upload?.note ?? ''} class="field" />
		</label>
		{#if uploadError}<p role="alert" class="alert-error">{uploadError}</p>{/if}
		{#if uploaded}<p role="status" class="alert-ok wrap-anywhere">Uploaded {uploaded}.</p>{/if}
		<button class="btn">Upload</button>
	</form>
	{#if documents.length}
		<ul class="space-y-2 text-sm">
			{#each documents as d (d.id)}
				<li class="row pt-2">
					<a href="/documents/{d.id}" class="link wrap-anywhere">{d.name}</a>
					<span class="subtle block text-xs">{d.type} · {formatDateTime(d.uploadedAt)}</span>
					<div class="mt-1"><ProofStatus proof={d.proof} /></div>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="subtle text-sm">No documents yet.</p>
	{/if}
</section>
