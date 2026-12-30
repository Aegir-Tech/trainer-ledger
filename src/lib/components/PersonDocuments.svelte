<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';
	type Doc = { id: string; name: string; type: string; status: string; uploadedAt: string };
	let {
		documents,
		documentTypes,
		uploaded,
		uploadError
	}: { documents: Doc[]; documentTypes: { value: string; label: string }[]; uploaded?: string; uploadError?: string } = $props();
</script>

<section class="card space-y-3">
	<h2 class="text-lg font-medium">Documents</h2>
	<p class="subtle text-xs">Kept with the person, so any of their courses can cite them.</p>
	<form method="POST" action="?/upload" enctype="multipart/form-data" class="space-y-3">
		<label class="block">
			<span class="text-sm font-medium">Document type</span>
			<select name="docType" required class="field">
				<option value="" disabled selected>Choose…</option>
				{#each documentTypes as t (t.value)}<option value={t.value}>{t.label}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Photos or files</span>
			<input name="files" type="file" multiple required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
			<span class="subtle text-xs">On a phone this offers the camera.</span>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Note</span>
			<input name="note" maxlength="500" class="field" />
		</label>
		{#if uploadError}<p role="alert" class="alert-error">{uploadError}</p>{/if}
		{#if uploaded}<p role="status" class="alert-ok">Uploaded {uploaded}.</p>{/if}
		<button class="btn">Upload</button>
	</form>
	{#if documents.length}
		<ul class="space-y-2 text-sm">
			{#each documents as d (d.id)}
				<li class="row pt-2">
					<a href="/documents/{d.id}" class="link">{d.name}</a>
					<span class="subtle block text-xs">{d.type} · {d.status} · {formatDateTime(d.uploadedAt)}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="subtle text-sm">No documents yet.</p>
	{/if}
</section>
