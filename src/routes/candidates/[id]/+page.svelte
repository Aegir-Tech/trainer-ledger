<script lang="ts">
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const c = $derived(data.candidate);
	const iec = $derived(data.iec);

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
				{#if iec}
					<section class="card space-y-4" id="iec">
						<div class="flex flex-wrap items-baseline justify-between gap-2">
							<h2 class="text-lg font-medium">Incoming IEC</h2>
							<span class="muted text-sm">{iec.current ? `${iec.current.label} · ${iec.current.onDate}` : 'Not started'}</span>
						</div>

						{#if iec.closure}
							<div>
								<h3 class="text-sm font-medium">
									Closure: {iec.closure.complete ? 'IDC + IEC complete' : 'Open'}
									<span class="subtle font-normal">· {iec.closure.agency}</span>
								</h3>
								<ul class="mt-2 grid gap-1 text-sm sm:grid-cols-2" data-testid="closure">
									{#each iec.closure.items as item (item.label)}
										<li class="flex items-start gap-2">
											<span aria-hidden="true" class={item.done ? 'text-emerald-600 dark:text-emerald-400' : 'subtle'}>{item.done ? '✓' : '○'}</span>
											<span>{item.label} <span class="subtle block text-xs">{item.detail}</span></span>
										</li>
									{/each}
								</ul>
							</div>
						{/if}

						<div class="grid gap-4 lg:grid-cols-2">
							<form method="POST" action="?/iecState" class="space-y-3 rounded border border-slate-200 p-3 dark:border-slate-700">
								<h3 class="text-sm font-medium">Record IEC progress</h3>
								<div class="grid gap-3 sm:grid-cols-2">
									<label class="block">
										<span class="text-sm font-medium">IEC state</span>
										<select name="state" class="field">
											{#each iec.states as st (st.value)}<option value={st.value}>{st.label}</option>{/each}
										</select>
									</label>
									<label class="block">
										<span class="text-sm font-medium">Date</span>
										<input name="onDate" type="date" value={data.today} class="field" />
									</label>
								</div>
								<label class="block">
									<span class="text-sm font-medium">IEC notes</span>
									<input name="notes" maxlength="1000" class="field" />
								</label>
								{#if form?.iecError}<p role="alert" class="alert-error">{form.iecError}</p>{/if}
								<button class="btn">Save IEC progress</button>
							</form>

							<form method="POST" action="?/folder" enctype="multipart/form-data" class="space-y-3 rounded border border-slate-200 p-3 dark:border-slate-700">
								<h3 class="text-sm font-medium">Completed record folder</h3>
								{#if iec.folderOpen}
									<label class="block">
										<span class="text-sm font-medium">Folder photos</span>
										<input name="files" type="file" multiple accept="image/*,application/pdf" class="field" />
										<span class="subtle text-xs">Photograph every page of the completed folder.</span>
									</label>
									{#if form?.folderError}<p role="alert" class="alert-error">{form.folderError}</p>{/if}
									{#if form?.folderSaved}<p role="status" class="alert-ok">Folder captured ({form.folderSaved}).</p>{/if}
									<button class="btn">Capture folder</button>
								{:else}
									<p class="subtle text-sm">Available once the IEC is recorded as completed.</p>
								{/if}
							</form>
						</div>

						<form method="POST" action="?/submit" enctype="multipart/form-data" class="space-y-3 rounded border border-slate-200 p-3 dark:border-slate-700">
							<h3 class="text-sm font-medium">Record a form submitted to the agency</h3>
							<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
								<label class="block">
									<span class="text-sm font-medium">Form</span>
									<select name="formName" value={iec.forms[0] ?? '__other'} class="field">
										{#each iec.forms as f (f)}<option value={f}>{f}</option>{/each}
										<option value="__other">Other…</option>
									</select>
								</label>
								<label class="block">
									<span class="text-sm font-medium">Other form name</span>
									<input name="otherName" maxlength="120" class="field" />
								</label>
								<label class="block">
									<span class="text-sm font-medium">Submitted on</span>
									<input name="submittedOn" type="date" max={data.today} value={data.today} class="field" />
								</label>
								<label class="block">
									<span class="text-sm font-medium">Photos of what was sent</span>
									<input name="files" type="file" multiple accept="image/*,application/pdf" class="field" />
								</label>
							</div>
							<label class="block">
								<span class="text-sm font-medium">Submission notes</span>
								<input name="notes" maxlength="1000" class="field" />
							</label>
							{#if form?.submitError}<p role="alert" class="alert-error">{form.submitError}</p>{/if}
							{#if form?.submitted}<p role="status" class="alert-ok">Recorded {form.submitted}.</p>{/if}
							<button class="btn">Record submission</button>
						</form>

						{#if iec.submissions.length}
							<div>
								<h3 class="text-sm font-medium">Submissions</h3>
								{#if form?.processedError}<p role="alert" class="alert-error mt-2">{form.processedError}</p>{/if}
								<ul class="mt-2 space-y-3 text-sm">
									{#each iec.submissions as sub (sub.id)}
										<li class="row pt-3">
											<p class="font-medium">{sub.formName}</p>
											<p class="subtle text-xs">Submitted {sub.submittedOn} by {sub.submittedBy}{sub.notes ? ` · ${sub.notes}` : ''}</p>
											<p class="flex flex-wrap gap-x-3">
												{#each sub.documents as d (d.id)}<a href="/documents/{d.id}" class="link">{d.originalName}</a>{/each}
											</p>
											{#if sub.processedOn}
												<p class="text-emerald-700 dark:text-emerald-400">
													Processed {sub.processedOn}{sub.processedReference ? ` · ref ${sub.processedReference}` : ''}
												</p>
											{:else}
												<form method="POST" action="?/processed" class="mt-2 flex flex-wrap items-end gap-2">
													<input type="hidden" name="submissionId" value={sub.id} />
													<label class="block">
														<span class="text-xs">Processed on</span>
														<input name="processedOn" type="date" max={data.today} value={data.today} class="field" />
													</label>
													<label class="block">
														<span class="text-xs">Agency reference</span>
														<input name="reference" maxlength="120" class="field" />
													</label>
													<button class="btn-secondary" aria-label="Mark {sub.formName} processed">Mark processed</button>
												</form>
											{/if}
										</li>
									{/each}
								</ul>
							</div>
						{/if}

						{#if iec.history.length}
							<details class="text-sm">
								<summary class="cursor-pointer font-medium">IEC history ({iec.history.length})</summary>
								<ol class="mt-2 space-y-2">
									{#each iec.history as h (h.id)}
										<li class="row pt-2">
											{h.label} · {h.onDate} · {h.evaluator}{h.evaluatorMember ? ` (${h.evaluatorMember})` : ''}
											{#if h.notes}<span class="muted block">{h.notes}</span>{/if}
										</li>
									{/each}
								</ol>
							</details>
						{/if}
					</section>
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
						<span class="text-sm font-medium">Photos or files</span>
						<input name="files" type="file" multiple required accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" class="field" />
						<span class="subtle text-xs">On a phone this offers the camera.</span>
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
