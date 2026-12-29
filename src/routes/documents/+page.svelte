<script lang="ts">
	import { formatBytes, formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const previewable = (type: string) => ['image/jpeg', 'image/png', 'image/webp'].includes(type);
</script>

<svelte:head><title>Documents · Trainer Ledger</title></svelte:head>

<main class="page">
	<h1 class="text-2xl font-semibold">Documents</h1>
	<p class="muted mt-1 text-sm">Supporting paperwork: photos or scans. Paper stays the official record; uploads are evidence, verified separately.</p>

	<form method="POST" action="?/upload" enctype="multipart/form-data" class="card mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
			<span class="text-sm font-medium">Candidate</span>
			<select name="candidateId" class="field">
				<option value="">None</option>
				{#each data.candidates as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">File</span>
			<input name="file" type="file" required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Note</span>
			<input name="note" maxlength="500" value={form?.note ?? ''} class="field" />
		</label>
		<div class="md:col-span-2 xl:col-span-4">
			{#if form?.error}<p role="alert" class="alert-error mb-3">{form.error}</p>{/if}
			{#if form?.uploaded}<p role="status" class="alert-ok mb-3">Uploaded {form.uploaded}.</p>{/if}
			<button class="btn">Upload</button>
			<span class="subtle ml-3 text-xs">JPEG, PNG, WebP, HEIC or PDF, up to 25 MB.</span>
		</div>
	</form>

	{#if data.documents.length === 0}
		<p class="subtle mt-8">No documents yet.</p>
	{:else}
		<div class="mt-8 overflow-x-auto">
			<table class="w-full text-left text-sm">
				<thead>
					<tr>
						<th class="th"><span class="sr-only">Preview</span></th>
						<th class="th">Name</th>
						<th class="th hidden md:table-cell">Candidate</th>
						<th class="th hidden sm:table-cell">Type</th>
						<th class="th">Status</th>
						<th class="th hidden lg:table-cell">Size</th>
						<th class="th hidden sm:table-cell">Uploaded</th>
					</tr>
				</thead>
				<tbody>
					{#each data.documents as d (d.id)}
						<tr class="row">
							<td class="py-2 pr-3">
								{#if previewable(d.mediaType)}
									<img src="/documents/{d.id}/file" alt="" class="h-10 w-10 rounded object-cover" loading="lazy" />
								{:else}
									<span class="badge-neutral inline-block h-10 w-10 rounded text-center text-xs leading-10">
										{d.mediaType === 'application/pdf' ? 'PDF' : 'HEIC'}
									</span>
								{/if}
							</td>
							<td class="pr-3 break-words">
								<a href="/documents/{d.id}" class="link">{d.name}</a>
								<span class="subtle block text-xs sm:hidden">{d.type} · {formatBytes(d.sizeBytes)}</span>
							</td>
							<td class="hidden pr-3 md:table-cell">
								{#if d.candidateId}<a href="/candidates/{d.candidateId}" class="link">{d.candidate}</a>{:else}<span class="subtle">—</span>{/if}
							</td>
							<td class="hidden pr-3 sm:table-cell">{d.type}</td>
							<td class="pr-3">{d.status}</td>
							<td class="hidden pr-3 whitespace-nowrap lg:table-cell">{formatBytes(d.sizeBytes)}</td>
							<td class="hidden whitespace-nowrap sm:table-cell">{formatDateTime(d.uploadedAt)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</main>
