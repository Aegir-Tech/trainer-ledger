<script lang="ts">
	import { formatBytes, formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const previewable = (type: string) => ['image/jpeg', 'image/png', 'image/webp'].includes(type);
</script>

<svelte:head><title>Documents · Trainer Ledger</title></svelte:head>

<main class="mx-auto max-w-4xl p-4 sm:p-8">
	<h1 class="text-2xl font-semibold">Documents</h1>
	<p class="mt-1 text-sm text-slate-600">
		Supporting paperwork: photos or scans. Paper stays the official record; uploads are evidence, verified separately.
	</p>

	<form method="POST" action="?/upload" enctype="multipart/form-data" class="card mt-6 grid gap-4 sm:grid-cols-2">
		<label class="block">
			<span class="text-sm font-medium">Document type</span>
			<select name="docType" required class="field">
				<option value="" disabled selected={!form?.docType}>Choose…</option>
				{#each data.types as t (t.value)}
					<option value={t.value} selected={form?.docType === t.value}>{t.label}</option>
				{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">File</span>
			<input name="file" type="file" required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
		</label>
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Note</span>
			<input name="note" maxlength="500" value={form?.note ?? ''} class="field" />
		</label>
		<div class="sm:col-span-2">
			{#if form?.error}<p role="alert" class="mb-3 text-sm text-red-700">{form.error}</p>{/if}
			{#if form?.uploaded}<p role="status" class="mb-3 text-sm text-green-700">Uploaded {form.uploaded}.</p>{/if}
			<button class="btn sm:w-auto">Upload</button>
			<span class="ml-3 text-xs text-slate-500">JPEG, PNG, WebP, HEIC or PDF, up to 25 MB.</span>
		</div>
	</form>

	{#if data.documents.length === 0}
		<p class="mt-8 text-slate-500">No documents yet.</p>
	{:else}
		<div class="mt-8 overflow-x-auto">
			<table class="w-full text-left text-sm">
				<thead class="text-slate-500">
					<tr><th class="py-2 pr-3"><span class="sr-only">Preview</span></th><th class="pr-3">Name</th><th class="hidden pr-3 sm:table-cell">Type</th><th class="pr-3">Status</th><th class="hidden pr-3 sm:table-cell">Size</th><th class="hidden sm:table-cell">Uploaded</th></tr>
				</thead>
				<tbody>
					{#each data.documents as d (d.id)}
						<tr class="border-t border-slate-200">
							<td class="py-2 pr-3">
								{#if previewable(d.mediaType)}
									<img src="/documents/{d.id}/file" alt="" class="h-10 w-10 rounded object-cover" loading="lazy" />
								{:else}
									<span class="inline-block h-10 w-10 rounded bg-slate-200 text-center text-xs leading-10 text-slate-600">
										{d.mediaType === 'application/pdf' ? 'PDF' : 'HEIC'}
									</span>
								{/if}
							</td>
							<td class="pr-3 break-words">
								<a href="/documents/{d.id}" class="underline">{d.name}</a>
								<span class="block text-xs text-slate-500 sm:hidden">{d.type} · {formatBytes(d.sizeBytes)}</span>
							</td>
							<td class="hidden pr-3 sm:table-cell">{d.type}</td>
							<td class="pr-3">{d.status}</td>
							<td class="hidden pr-3 whitespace-nowrap sm:table-cell">{formatBytes(d.sizeBytes)}</td>
							<td class="hidden whitespace-nowrap sm:table-cell">{formatDateTime(d.uploadedAt)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</main>
