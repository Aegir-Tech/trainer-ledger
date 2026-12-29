<script lang="ts">
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const c = $derived(data.candidate);

	let copied = $state(false);
	let messageBox = $state<HTMLTextAreaElement>();
	async function copy() {
		try {
			await navigator.clipboard.writeText(data.bring.message);
			copied = true;
		} catch {
			// The clipboard API needs HTTPS or localhost; fall back to selecting the text.
			messageBox?.select();
		}
	}
</script>

<svelte:head><title>{c.fullName} · Trainer Ledger</title></svelte:head>

{#snippet requirementTable(title: string, rows: NonNullable<typeof data.summary>['prerequisites'])}
	<section class="card">
		<h2 class="text-lg font-medium">{title}</h2>
		<table class="mt-3 w-full text-left text-sm">
			<thead><tr><th class="th">Requirement</th><th class="th hidden sm:table-cell">Status</th><th class="th"><span class="sr-only">Actions</span></th></tr></thead>
			<tbody>
				{#each rows as r (r.id)}
					<tr class="row align-top" id={r.id}>
						<td class="py-2 pr-3">
							<span class="font-medium">{r.label}</span>
							<span class="subtle block text-xs">{r.detail}</span>
							<span class="mt-1 block sm:hidden"><StatusBadge state={r.state} /></span>
							{#if r.items}
								<ul class="mt-2 space-y-1">
									{#each r.items as item (item.id)}
										<li class="flex items-start gap-2">
											<StatusBadge state={item.state} />
											<span>
												{item.label}
												<a href="/candidates/{c.id}/verify/{item.id}" class="link subtle ml-1 text-xs whitespace-nowrap" aria-label="Record {item.label}">Record</a>
											</span>
										</li>
									{/each}
								</ul>
							{/if}
						</td>
						<td class="hidden py-2 pr-3 sm:table-cell"><StatusBadge state={r.state} /></td>
						<td class="py-2 text-right">
							{#if !r.items}<a href="/candidates/{c.id}/verify/{r.id}" class="btn-secondary" aria-label="Record {r.label}">Record</a>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
{/snippet}

<main class="page">
	<a href="/candidates" class="link muted text-sm">← Candidates</a>
	<div class="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
		<h1 class="text-2xl font-semibold">{c.fullName}</h1>
		<span class="muted">{c.trackLabel} · {c.statusLabel}</span>
	</div>

	<div class="mt-6 grid gap-6 xl:grid-cols-3">
		<div class="min-w-0 space-y-6 xl:col-span-2">
			{#if data.missingPack}
				<p role="alert" class="card alert-error">
					The standards pack for this candidate ({data.missingPack}) is not installed, so requirements cannot be shown. Install it under the
					content folder and restart.
				</p>
			{:else if data.summary}
				{#if data.summary.expired.length || data.summary.expiring.length}
					<div class="card border-amber-300 dark:border-amber-800">
						<h2 class="font-medium">Needs renewal</h2>
						<ul class="mt-2 space-y-1 text-sm">
							{#each [...data.summary.expired, ...data.summary.expiring] as r (r.id)}
								<li class="flex flex-wrap items-center gap-2"><StatusBadge state={r.state} /> {r.label} <span class="subtle">{r.detail}</span></li>
							{/each}
						</ul>
					</div>
				{/if}
				{@render requirementTable('Prerequisites', data.summary.prerequisites)}
				{@render requirementTable('Paperwork', data.summary.paperwork)}
			{/if}
		</div>

		<aside class="min-w-0 space-y-6">
			<section class="card space-y-3">
				<h2 class="text-lg font-medium">Session 0 bring list</h2>
				<p class="muted text-sm">Send this yourself. Marking it sent records only that it was communicated, not that anything was received.</p>
				<label class="block">
					<span class="sr-only">Bring list message</span>
					<textarea bind:this={messageBox} readonly rows="10" class="field font-mono text-xs">{data.bring.message}</textarea>
				</label>
				<div class="flex flex-wrap items-center gap-3">
					<button type="button" class="btn-secondary" onclick={copy}>Copy message</button>
					<form method="POST" action="?/communicated"><button class="btn-secondary">Mark as sent</button></form>
					{#if copied}<span role="status" class="alert-ok">Copied</span>{/if}
				</div>
				{#if data.bring.sent.length}
					<p class="subtle text-xs">
						Sent {formatDateTime(data.bring.sent[0].communicatedAt)} by {data.bring.sent[0].communicatedBy}{data.bring.sent.length > 1
							? ` (${data.bring.sent.length} times)`
							: ''}
					</p>
				{:else}
					<p class="subtle text-xs">Not sent yet.</p>
				{/if}
			</section>

			<section class="card space-y-3">
				<h2 class="text-lg font-medium">Documents</h2>
				<form method="POST" action="?/upload" enctype="multipart/form-data" class="space-y-3">
					<label class="block">
						<span class="text-sm font-medium">Document type</span>
						<select name="docType" required class="field">
							<option value="" disabled selected>Choose…</option>
							{#each data.documentTypes as t (t.value)}<option value={t.value}>{t.label}</option>{/each}
						</select>
					</label>
					<label class="block">
						<span class="text-sm font-medium">Photo or file</span>
						<input name="file" type="file" required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
					</label>
					<label class="block">
						<span class="text-sm font-medium">Note</span>
						<input name="note" maxlength="500" class="field" />
					</label>
					{#if form?.uploadError}<p role="alert" class="alert-error">{form.uploadError}</p>{/if}
					{#if form?.uploaded}<p role="status" class="alert-ok">Uploaded {form.uploaded}.</p>{/if}
					<button class="btn">Upload</button>
				</form>
				{#if data.documents.length}
					<ul class="space-y-2 text-sm">
						{#each data.documents as d (d.id)}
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

			<section class="card">
				<h2 class="text-lg font-medium">Details</h2>
				<form method="POST" action="?/update" class="mt-3 grid gap-3">
					<label class="block"><span class="text-sm font-medium">Full name</span><input name="fullName" required maxlength="120" value={c.fullName} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Email</span><input name="email" type="email" value={c.email} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Phone</span><input name="phone" type="tel" value={c.phone} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Agency member number</span><input name="memberNumber" value={c.memberNumber} class="field" /></label>
					<label class="block">
						<span class="text-sm font-medium">Status</span>
						<select name="status" class="field">
							{#each data.statuses as s (s.value)}<option value={s.value} selected={c.status === s.value}>{s.label}</option>{/each}
						</select>
					</label>
					<label class="block"><span class="text-sm font-medium">Notes</span><textarea name="notes" rows="3" maxlength="2000" class="field">{c.notes}</textarea></label>
					{#if form?.detailsError}<p role="alert" class="alert-error">{form.detailsError}</p>{/if}
					{#if form?.detailsSaved}<p role="status" class="alert-ok">Saved.</p>{/if}
					<div><button class="btn">Save details</button></div>
				</form>
			</section>

			{#if data.standards}
				<section class="card text-sm">
					<h2 class="text-lg font-medium">Standards</h2>
					<p class="mt-2">{data.standards.title}</p>
					{#if data.standards.effectiveDate}<p class="subtle">Effective {data.standards.effectiveDate}</p>{/if}
					{#if data.standards.draft}<p class="mt-2"><span class="badge badge-warn">Draft pack, not yet reviewed</span></p>{/if}
					<p class="subtle mt-2 text-xs">{data.standards.reason}, {formatDateTime(data.standards.decidedAt)} by {data.standards.decidedBy}</p>
				</section>
			{/if}
		</aside>
	</div>
</main>
