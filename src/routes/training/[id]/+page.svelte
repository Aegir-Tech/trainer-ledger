<script lang="ts">
	import { enhance } from '$app/forms';
	import LogFields from '#lib/components/LogFields.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const e = $derived(data.entry);
	const chosen = $derived(form?.verify?.documentIds ?? data.evidence.map((d) => d.id));
</script>

<svelte:head><title>{e.title} · {e.name} · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/training?course={e.courseId}" class="link muted text-sm">← Training log of {e.name}</a>
	<h1 class="mt-2 text-2xl font-semibold break-words">{e.title}</h1>
	<p class="mt-2 flex flex-wrap items-center gap-2 text-sm">
		<span class="badge {e.state === 'verified' ? 'badge-met' : e.state === 'pending' ? 'badge-info' : 'badge-neutral'}">{e.stateLabel}</span>
		<span class="muted">{e.kindLabel} · <a href="/courses/{e.courseId}" class="link">{e.name}</a> · {e.track}</span>
	</p>
	{#if form?.message}<p role="status" class="alert-ok mt-3">{form.message}</p>{/if}

	<div class="mt-6 grid gap-6 xl:grid-cols-3">
		<!-- A new revision starts with fresh forms. -->
		{#key e.revision}
		<div class="min-w-0 space-y-6 xl:col-span-2">
			<section class="card" aria-label="Record">
				<dl class="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
					{#each data.facts as f (f.label)}
						<div class="min-w-0"><dt class="subtle text-xs">{f.label}</dt><dd class="break-words">{f.value}</dd></div>
					{/each}
				</dl>
				{#if e.timeZone}<p class="subtle mt-2 text-xs">Times are in the {e.timeZone} time zone.</p>{/if}
				{#if data.evidence.length}
					<p class="mt-3 flex flex-wrap gap-x-3 text-sm">
						<span class="subtle">Evidence:</span>
						{#each data.evidence as d (d.id)}<a href="/documents/{d.id}" class="link break-all">{d.originalName}</a>{/each}
					</p>
				{/if}
			</section>

			{#if e.state === 'pending'}
				<form method="POST" action="?/verify" enctype="multipart/form-data" {@attach enhance()} class="card space-y-4">
					<h2 class="text-lg font-medium">Verify for {e.name}</h2>
					<input type="hidden" name="revision" value={e.revision} />
					<p class="text-sm" data-testid="verifier">
						{#if data.verifier.name}
							Verified by <strong>{data.verifier.name}</strong>{data.verifier.member ? ` (${data.verifier.member})` : ''}. This is a typed record of your check, not an electronic signature.
						{:else}
							<span class="alert-error">Add your name in <a href="/settings" class="link">Settings</a> first: you are recorded as the verifier.</span>
						{/if}
					</p>
					<div class="grid gap-4 sm:grid-cols-2">
						<label class="block">
							<span class="text-sm font-medium">How it was verified</span>
							<select name="method" class="field" defaultValue={form?.verify?.method ?? ''}>
								<option value="">Choose…</option>
								{#each data.methods as m (m.value)}<option value={m.value}>{m.label}</option>{/each}
							</select>
						</label>
						<label class="block">
							<span class="text-sm font-medium">Verified on</span>
							<input name="verifiedOn" type="date" max={data.today} defaultValue={form?.verify?.verifiedOn ?? data.today} class="field" />
						</label>
					</div>
					<label class="block">
						<span class="text-sm font-medium">Add photos or scans as evidence{data.paper ? ' (required)' : ''}</span>
						<input name="files" type="file" multiple accept="image/*,application/pdf" class="field" />
					</label>
					{#if data.documents.length}
						<fieldset>
							<legend class="text-sm font-medium">Or cite existing documents</legend>
							<div class="mt-2 grid gap-1 sm:grid-cols-2">
								{#each data.documents as d (d.id)}
									<label class="flex items-start gap-2 py-1 text-sm">
										<input type="checkbox" name="documentIds" value={d.id} class="mt-1" defaultChecked={chosen.includes(d.id)} />
										<span class="min-w-0 break-words">{d.name} <span class="subtle">({d.type})</span></span>
									</label>
								{/each}
							</div>
						</fieldset>
					{/if}
					{#if form?.verifyError}<p role="alert" class="alert-error">{form.verifyError}</p>{/if}
					<button class="btn">Verify</button>
				</form>
			{/if}

			{#if e.state !== 'void'}
				<details class="card" open={form?.correctError !== undefined}>
					<summary class="cursor-pointer font-medium">Correct this record</summary>
					<form method="POST" action="?/correct" {@attach enhance()} class="mt-4 space-y-5">
						<p class="muted text-sm">The earlier values and your reason stay in the history. {e.state === 'verified' ? 'It stops counting until you verify it again.' : ''}</p>
						<input type="hidden" name="revision" value={e.revision} />
						<LogFields kind={e.kind} values={form?.values ?? data.values} choices={data.choices} phases={data.phases} today={data.today} />
						<label class="block">
							<span class="text-sm font-medium">Reason for the correction</span>
							<input name="reason" required maxlength="500" defaultValue={form?.reason ?? ''} class="field" />
						</label>
						{#if form?.correctError}<p role="alert" class="alert-error">{form.correctError}</p>{/if}
						<button class="btn">Save correction</button>
					</form>
				</details>
				<details class="card" open={form?.removeError !== undefined}>
					<summary class="cursor-pointer font-medium">Remove this record</summary>
					<form method="POST" action="?/remove" {@attach enhance()} class="mt-4 space-y-3">
						<p class="muted text-sm">For something that did not happen or was entered twice. It stops counting and stays in the history.</p>
						<input type="hidden" name="revision" value={e.revision} />
						<label class="block">
							<span class="text-sm font-medium">Reason for removing it</span>
							<input name="reason" required maxlength="500" class="field" />
						</label>
						{#if form?.removeError}<p role="alert" class="alert-error">{form.removeError}</p>{/if}
						<button class="btn-secondary">Remove record</button>
					</form>
				</details>
			{/if}
		</div>
		{/key}

		<aside class="min-w-0 space-y-6 text-sm">
			{#if data.group.length}
				<section class="card">
					<h2 class="text-lg font-medium">Recorded together</h2>
					<ul class="mt-2 space-y-1">
						{#each data.group as g (g.id)}<li><a href="/training/{g.id}" class="link">{g.name}</a> <span class="subtle">· {g.stateLabel}</span></li>{/each}
					</ul>
				</section>
			{/if}
			<section class="card" aria-labelledby="history">
				<h2 id="history" class="text-lg font-medium">History</h2>
				<ol class="mt-3 space-y-3">
					{#each data.history as h (h.id)}
						<li class="row pt-3">
							<p class="font-medium">{h.title}</p>
							{#if h.verifier}<p>By {h.verifier}{h.verifierMember ? ` (${h.verifierMember})` : ''} on {h.verifiedOn}</p>{/if}
							{#if h.method}<p class="subtle">{h.method}</p>{/if}
							{#if h.reason}<p class="muted">Reason: {h.reason}</p>{/if}
							{#each h.changes as c (c.label)}<p class="break-words"><span class="subtle">{c.label}:</span> {c.from ? `${c.from} → ${c.to}` : c.to}</p>{/each}
							{#each h.evidence as d (d.id)}<p><a href="/documents/{d.id}" class="link break-all">{d.originalName}</a></p>{/each}
							<p class="subtle text-xs">Recorded {formatDateTime(h.recordedAt)} by {h.recordedBy}</p>
						</li>
					{/each}
				</ol>
			</section>
		</aside>
	</div>
</main>
