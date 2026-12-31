<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import FilesField from '#lib/components/FilesField.svelte';
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const r = $derived(data.requirement);
	const values = $derived(form?.values);

	// Starts from the submitted or saved state; the radio buttons override it (writable derived).
	let verdict = $derived(form?.values?.state ?? data.defaults.state);
	const savedMethod = $derived(form?.values?.method ?? data.defaults.method);
	// Starts unset, so a choice made before this script ran is read from the page instead of being overwritten.
	let pickedMethod = $state<string>();
	const method = $derived(pickedMethod ?? savedMethod);
	const cited = $derived(form?.values?.documentIds ?? data.defaults.documentIds);
	let filesChosen = $state(false);
	let saving = $state(false);
	const states = $derived(data.states.filter((s) => s.value !== 'not_applicable' || r.allowNotApplicable));

	/** Shows the method that proof brings with it while nothing else is chosen, and takes it back if the proof goes. */
	function followProof(el: HTMLFormElement) {
		let filled = false;
		const read = (event?: Event) => {
			const select = el.elements.namedItem('method') as HTMLSelectElement;
			if (event?.target === select) filled = false;
			const chosen = new FormData(el);
			filesChosen = chosen.getAll('files').some((f) => f instanceof File && f.size > 0);
			const proof = filesChosen || chosen.has('documentIds');
			if (proof && !select.value) {
				pickedMethod = data.defaults.proofMethod;
				filled = true;
			} else if (!proof && filled) {
				pickedMethod = '';
				filled = false;
			}
		};
		// Files may have been chosen before this script ran.
		read();
		showProblem(el);
		el.addEventListener('change', read);
		return () => el.removeEventListener('change', read);
	}

	function showProblem(el: HTMLFormElement) {
		el.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' });
		el.querySelector<HTMLElement>('[aria-invalid=true]')?.focus({ preventScroll: true });
	}

	// The page stays open when a record is rejected, so the chosen files stay chosen.
	const submit = enhance(({ formElement }) => {
		saving = true;
		return async ({ result, update }) => {
			await update();
			saving = false;
			await tick();
			if (result.type === 'failure') showProblem(formElement);
		};
	});

	const FIELDS = ['state', 'method', 'verifiedOn', 'conductedBy', 'conductedByMember', 'valueNumber', 'valueHours', 'valueDate', 'expiresOn', 'files', 'notes', 'reason'];
	/** Ties a field to the problem shown beside it. */
	const about = (field: string) => (form?.field === field ? ({ 'aria-invalid': 'true', 'aria-describedby': 'problem' } as const) : {});
</script>

{#snippet problem(field: string)}
	{#if form?.error && form.field === field}<p id="problem" role="alert" class="alert-error mt-1">{form.error}</p>{/if}
{/snippet}

<svelte:head><title>{r.label} · {data.candidate.fullName} · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/courses/{data.candidate.id}#{r.anchor}" class="link muted text-sm">← {data.candidate.fullName}</a>
	<h1 class="mt-2 text-2xl font-semibold">{r.label}</h1>
	<p class="mt-2 flex flex-wrap items-center gap-2 text-sm">
		<StatusBadge state={data.status.state} />
		<span class="muted">{data.status.detail}</span>
	</p>
	<p class="subtle mt-2 text-sm">Evidence: {r.evidence} <span class="whitespace-nowrap">Source: {r.source}, pack {r.packVersion}.</span></p>

	<div class="mt-6 grid gap-6 xl:grid-cols-3">
		<form method="POST" enctype="multipart/form-data" {@attach submit} {@attach followProof} class="card space-y-5 xl:col-span-2">
			<fieldset>
				<legend class="text-sm font-medium">State</legend>
				<div class="mt-2 flex flex-wrap gap-x-5 gap-y-2">
					{#each states as s (s.value)}
						<label class="flex items-center gap-2 text-sm"><input type="radio" name="state" value={s.value} bind:group={verdict} /> {s.label}</label>
					{/each}
				</div>
				<p class="subtle mt-1 text-xs">{#if verdict === 'verified'}A photo, scan or document attached below is proof: the requirement is recorded as verified unless you choose another state.{:else}Saved in this state, also with a file attached. Choose Verified if the file proves the requirement.{/if}</p>
				{@render problem('state')}
			</fieldset>

			<!-- Without scripts nothing can bring hidden fields back, so they all show. -->
			<fieldset class="gap-4 sm:grid-cols-2 {verdict === 'verified' ? 'grid' : 'hidden noscript:grid'}">
				<legend class="mb-2 text-sm font-medium">Verification</legend>
				<p class="text-sm sm:col-span-2" data-testid="verifier">
					{#if data.verifier.name}
						Verified by <strong>{data.verifier.name}</strong>{data.verifier.member ? ` (${data.verifier.member})` : ''}
					{:else}
						<span class="alert-error inline-block">Add your name in <a href="/settings" class="link">Settings</a> first: you are recorded as the verifier.</span>
					{/if}
				</p>
				<div>
					<label class="block">
						<span class="text-sm font-medium">How it was verified</span>
						<select name="method" {...about('method')} class="field" defaultValue={savedMethod} bind:value={pickedMethod}>
							<option value="">Choose…</option>
							{#each data.methods as m (m.value)}<option value={m.value}>{m.label}</option>{/each}
						</select>
					</label>
					<p class="subtle text-xs">
						{#if r.requireConductedBy}Done by another trainer: record who conducted it.{:else}With proof attached and nothing chosen, this is “{data.methods.find((m) => m.value === data.defaults.proofMethod)?.label}”.{/if}
					</p>
					{@render problem('method')}
				</div>
				<div>
					<label class="block">
						<span class="text-sm font-medium">Verified on</span>
						<input name="verifiedOn" {...about('verifiedOn')} type="date" max={data.defaults.today} defaultValue={values?.verifiedOn ?? data.defaults.today} class="field" />
					</label>
					{@render problem('verifiedOn')}
				</div>

				<div class={method === 'external_record' ? '' : 'hidden noscript:block'}>
					<label class="block">
						<span class="text-sm font-medium">Conducted by</span>
						<input name="conductedBy" {...about('conductedBy')} maxlength="120" defaultValue={values?.conductedBy ?? data.defaults.conductedBy} class="field" />
					</label>
					{@render problem('conductedBy')}
				</div>
				<div class={method === 'external_record' ? '' : 'hidden noscript:block'}>
					<label class="block">
						<span class="text-sm font-medium">Their member number</span>
						<input name="conductedByMember" {...about('conductedByMember')} maxlength="40" defaultValue={values?.conductedByMember ?? data.defaults.conductedByMember} class="field" />
					</label>
					{@render problem('conductedByMember')}
				</div>

				{#if r.rule.kind === 'min_number'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">Verified number of {r.rule.unit}</span>
							<input name="valueNumber" {...about('valueNumber')} type="number" min="0" step="1" defaultValue={values?.valueNumber ?? ''} class="field" />
							<span class="subtle text-xs">At least {r.rule.min} required.</span>
						</label>
						{@render problem('valueNumber')}
					</div>
				{:else if r.rule.kind === 'logbook'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">Verified number of dives</span>
							<input name="valueNumber" {...about('valueNumber')} type="number" min="0" step="1" defaultValue={values?.valueNumber ?? ''} class="field" />
							<span class="subtle text-xs">Needed: {r.rule.options.map((o) => `${o.dives} dives${o.hours ? ` with ${o.hours} hours underwater` : ''}`).join(', or ')}.</span>
						</label>
						{@render problem('valueNumber')}
					</div>
					<div>
						<label class="block">
							<span class="text-sm font-medium">Verified hours underwater</span>
							<input name="valueHours" {...about('valueHours')} inputmode="decimal" maxlength="7" defaultValue={values?.valueHours ?? ''} class="field" />
							<span class="subtle text-xs">Decimal hours, such as 25.5. Leave blank when the number of dives is enough.</span>
						</label>
						{@render problem('valueHours')}
					</div>
				{:else if r.rule.kind === 'completed_on'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">{r.rule.dateLabel}</span>
							<input name="valueDate" {...about('valueDate')} type="date" max={data.defaults.today} defaultValue={values?.valueDate ?? ''} class="field" />
						</label>
						{@render problem('valueDate')}
					</div>
				{:else if r.rule.kind === 'months_since'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">{r.rule.dateLabel}</span>
							<input name="valueDate" {...about('valueDate')} type="date" max={data.defaults.today} defaultValue={values?.valueDate ?? ''} class="field" />
							<span class="subtle text-xs">At least {r.rule.months} months before today.</span>
						</label>
						{@render problem('valueDate')}
					</div>
				{:else if r.rule.kind === 'attend_within'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">{r.rule.dateLabel}</span>
							<input name="valueDate" {...about('valueDate')} type="date" max={data.defaults.today} defaultValue={values?.valueDate ?? ''} class="field" />
							<span class="subtle text-xs">The IEC must start within {r.rule.months} months of this date.</span>
						</label>
						{@render problem('valueDate')}
					</div>
				{:else if r.rule.kind === 'current_until'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">Expiration date</span>
							<input name="expiresOn" {...about('expiresOn')} type="date" defaultValue={values?.expiresOn ?? ''} class="field" />
							<span class="subtle text-xs">The actual date on the credential.</span>
						</label>
						{@render problem('expiresOn')}
					</div>
				{:else if r.rule.kind === 'medical'}
					<div>
						<label class="block">
							<span class="text-sm font-medium">Physician approval date</span>
							<input name="valueDate" {...about('valueDate')} type="date" max={data.defaults.today} defaultValue={values?.valueDate ?? ''} class="field" />
							<span class="subtle text-xs">From the signed form. Valid for {r.rule.maxMonths} months under the local rule.</span>
						</label>
						{@render problem('valueDate')}
					</div>
					<div>
						<label class="block">
							<span class="text-sm font-medium">Form expiry, if shorter</span>
							<input name="expiresOn" {...about('expiresOn')} type="date" defaultValue={values?.expiresOn ?? ''} class="field" />
							<span class="subtle text-xs">A longer validity on the form does not extend the local rule.</span>
						</label>
						{@render problem('expiresOn')}
					</div>
				{/if}
			</fieldset>

			<fieldset class="grid gap-4 sm:grid-cols-2">
				<legend class="mb-2 text-sm font-medium">Add photos or scans{r.requireEvidence ? ' (required)' : ''}</legend>
				<FilesField label="Files" hint="On a phone this offers the camera. JPEG, PNG, WebP, HEIC or PDF, 25 MB each." />
				<label class="block">
					<span class="text-sm font-medium">Document type</span>
					<select name="docType" class="field">
						{#each data.documentTypes as t (t.value)}<option value={t.value} selected={t.value === data.defaults.docType}>{t.label}</option>{/each}
					</select>
				</label>
				<div class="sm:col-span-2">
					{#if form?.filesSent && !filesChosen}<p class="alert-error">No file was stored. Choose the photos or scans again.</p>{/if}
					{@render problem('files')}
				</div>
			</fieldset>

			{#if data.documents.length}
				<fieldset>
					<legend class="text-sm font-medium">Or cite existing documents</legend>
					<div class="mt-2 grid gap-1 sm:grid-cols-2">
						{#each data.documents as d (d.id)}
							<label class="flex items-start gap-2 text-sm">
								<input type="checkbox" name="documentIds" value={d.id} class="mt-1" defaultChecked={cited.includes(d.id)} />
								<span class="min-w-0 wrap-anywhere">{d.name} <span class="subtle">({d.type})</span></span>
							</label>
						{/each}
					</div>
				</fieldset>
			{/if}

			<div>
				<label class="block">
					<span class="text-sm font-medium">Notes</span>
					<textarea name="notes" {...about('notes')} rows="2" maxlength="1000" defaultValue={values?.notes ?? ''} class="field"></textarea>
				</label>
				{@render problem('notes')}
			</div>
			{#if data.needsReason}
				<div>
					<label class="block">
						<span class="text-sm font-medium">Reason for changing a verified record</span>
						<input name="reason" {...about('reason')} required maxlength="500" defaultValue={values?.reason ?? ''} class="field" />
					</label>
					{@render problem('reason')}
				</div>
			{/if}

			{#if form?.error && !FIELDS.includes(form.field ?? '')}<p role="alert" class="alert-error">{form.error}</p>{/if}
			<button class="btn" disabled={saving}>Save record</button>
		</form>

		<section class="card">
			<h2 class="text-lg font-medium">History</h2>
			{#if data.history.length === 0}
				<p class="subtle mt-2 text-sm">Nothing recorded yet.</p>
			{:else}
				<ol class="mt-3 space-y-3 text-sm">
					{#each data.history as h (h.id)}
						<li class="row pt-3">
							<p class="font-medium">{h.stateLabel}</p>
							{#if h.verifier}<p>By {h.verifier}{h.verifierMember ? ` (${h.verifierMember})` : ''} on {h.verifiedOn}</p>{/if}
							{#if h.methodLabel}<p class="subtle">{h.methodLabel}</p>{/if}
							{#if h.conductedBy}<p>Conducted by {h.conductedBy}{h.conductedByMember ? ` (${h.conductedByMember})` : ''}</p>{/if}
							{#if h.valueNumber !== null}<p>Number: {h.valueNumber}</p>{/if}
							{#if h.valueTime}<p>Underwater: {h.valueTime}</p>{/if}
							{#if h.valueDate}<p>Date: {h.valueDate}</p>{/if}
							{#if h.expiresOn}<p>Expires: {h.expiresOn}</p>{/if}
							{#if h.notes}<p class="muted">{h.notes}</p>{/if}
							{#if h.reason}<p class="muted">Reason: {h.reason}</p>{/if}
							{#each h.evidence as e (e.id)}<p><a href="/documents/{e.id}" class="link wrap-anywhere">{e.name}</a></p>{/each}
							<p class="subtle text-xs">Recorded {formatDateTime(h.recordedAt)} by {h.recordedBy}</p>
						</li>
					{/each}
				</ol>
			{/if}
		</section>
	</div>
</main>
