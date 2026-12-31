<script lang="ts">
	import TextArea from '#lib/components/TextArea.svelte';
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import FilesField from '#lib/components/FilesField.svelte';
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const r = $derived(data.requirement);
	// What was sent and rejected comes back as it was, blanks included; otherwise the form starts from the current record.
	const values = $derived({ reason: '', ...data.defaults, ...form?.values });

	// Starts from the submitted or saved state; the radio buttons override it (writable derived).
	let verdict = $derived(values.state);
	const savedMethod = $derived(values.method);
	// Starts unset, so a choice made before this script ran is read from the page instead of being overwritten.
	let pickedMethod = $state<string>();
	const method = $derived(pickedMethod ?? savedMethod);
	let filesChosen = $state(false);
	let saving = $state(false);
	const past = $derived({ type: 'date', max: data.defaults.today } as const);
	const whole = { type: 'number', min: 0, step: 1 } as const;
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
		el.noValidate = true;
		showProblem(el);
		el.addEventListener('change', read);
		return () => el.removeEventListener('change', read);
	}

	const FIELDS = ['state', 'method', 'verifiedOn', 'conductedBy', 'conductedByMember', 'valueNumber', 'valueHours', 'valueDate', 'expiresOn', 'files', 'notes', 'reason'];
	/** What the browser itself found wrong, such as half a date: nothing was sent. */
	let unsent = $state<{ field: string; message: string }>();
	const problem = $derived.by(() => {
		if (unsent) return unsent;
		if (!form?.error) return undefined;
		return { field: FIELDS.includes(form.field ?? '') ? form.field! : '', message: form.error };
	});

	/** Moves to the field with the problem, or to the message when it is not about one field that can take the focus. */
	function showProblem(el: HTMLFormElement) {
		const alert = el.querySelector<HTMLElement>('[role=alert]');
		alert?.scrollIntoView({ block: 'center' });
		(el.querySelector<HTMLElement>('[aria-invalid=true]') ?? alert)?.focus({ preventScroll: true });
	}

	/**
	 * The browser's own checks, with their message kept on the page. Left to itself a browser shows it only for a moment,
	 * and sends nothing and says nothing when the field is hidden, though a hidden field is not part of the record.
	 */
	function firstInvalid(el: HTMLFormElement) {
		const fields = [...el.elements].filter((f) => f instanceof HTMLInputElement);
		return fields.find((f) => !f.validity.valid && f.getClientRects().length > 0);
	}

	// The page stays open when a record is rejected, so the chosen files stay chosen.
	const submit = enhance(({ formElement, cancel }) => {
		const invalid = firstInvalid(formElement);
		unsent = invalid && { field: invalid.name, message: invalid.validationMessage };
		if (invalid) {
			cancel();
			tick().then(() => showProblem(formElement));
			return;
		}
		saving = true;
		return async ({ result, update }) => {
			await update();
			saving = false;
			await tick();
			if (result.type === 'failure') showProblem(formElement);
		};
	});

	/** Ties a field to the problem shown beside it. */
	const about = (field: string) => (problem?.field === field ? ({ 'aria-invalid': 'true', 'aria-describedby': 'problem' } as const) : {});
</script>

{#snippet wrong(field: string)}
	{#if problem?.field === field}<p id="problem" role="alert" tabindex="-1" class="alert-error mt-1">{problem.message}</p>{/if}
{/snippet}

{#snippet entry(name: 'valueNumber' | 'valueHours' | 'valueDate' | 'expiresOn', label: string, attributes: HTMLInputAttributes, hint = '')}
	<div>
		<label class="block">
			<span class="text-sm font-medium">{label}</span>
			<input {name} {...attributes} {...about(name)} defaultValue={values[name]} class="field" />
			{#if hint}<span class="subtle text-xs">{hint}</span>{/if}
		</label>
		{@render wrong(name)}
	</div>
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
				{@render wrong('state')}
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
				{#if data.reversed}
					<p class="alert-error sm:col-span-2" data-testid="reversed">
						The saved record has the two dates the wrong way round: {data.reversed.label.toLowerCase()} {data.reversed.date}, proof checked {data.reversed.checked}. Check both before saving.
					</p>
				{/if}

				<!-- What the proof says comes first, on its own row, so its date is not taken for the day it was checked. -->
				<div class="grid gap-4 empty:hidden sm:col-span-2 sm:grid-cols-2">
					{#if r.rule.kind === 'min_number'}
						{@render entry('valueNumber', `Verified number of ${r.rule.unit}`, whole, `At least ${r.rule.min} required.`)}
					{:else if r.rule.kind === 'logbook'}
						{@render entry('valueNumber', 'Verified number of dives', whole, `Needed: ${r.rule.options.map((o) => `${o.dives} dives${o.hours ? ` with ${o.hours} hours underwater` : ''}`).join(', or ')}.`)}
						{@render entry('valueHours', 'Verified hours underwater', { inputmode: 'decimal', maxlength: 7 }, 'Decimal hours, such as 25.5. Leave blank when the number of dives is enough.')}
					{:else if r.rule.kind === 'completed_on'}
						{@render entry('valueDate', r.rule.dateLabel, past)}
					{:else if r.rule.kind === 'months_since'}
						{@render entry('valueDate', r.rule.dateLabel, past, `At least ${r.rule.months} months before today.`)}
					{:else if r.rule.kind === 'attend_within'}
						{@render entry('valueDate', r.rule.dateLabel, past, `The IEC must start within ${r.rule.months} months of this date.`)}
					{:else if r.rule.kind === 'current_until'}
						{@render entry('expiresOn', 'Expiration date', { type: 'date' }, 'The actual date on the credential.')}
					{:else if r.rule.kind === 'medical'}
						{@render entry('valueDate', 'Physician approval date', past, `From the signed form. Valid for ${r.rule.maxMonths} months under the local rule.`)}
						{@render entry('expiresOn', 'Form expiry, if shorter', { type: 'date' }, 'A longer validity on the form does not extend the local rule.')}
					{/if}
				</div>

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
					{@render wrong('method')}
				</div>
				<div>
					<label class="block">
						<span class="text-sm font-medium">Verified on (the day you checked the proof)</span>
						<input name="verifiedOn" {...about('verifiedOn')} {...past} defaultValue={values.verifiedOn} class="field" />
					</label>
					{#if data.needsReason}<p class="subtle text-xs">From the saved record. Change it if you have checked the proof again.</p>{/if}
					{@render wrong('verifiedOn')}
				</div>

				<div class={method === 'external_record' ? '' : 'hidden noscript:block'}>
					<label class="block">
						<span class="text-sm font-medium">Conducted by</span>
						<input name="conductedBy" {...about('conductedBy')} maxlength="120" defaultValue={values.conductedBy} class="field" />
					</label>
					{@render wrong('conductedBy')}
				</div>
				<div class={method === 'external_record' ? '' : 'hidden noscript:block'}>
					<label class="block">
						<span class="text-sm font-medium">Their member number</span>
						<input name="conductedByMember" {...about('conductedByMember')} maxlength="40" defaultValue={values.conductedByMember} class="field" />
					</label>
					{@render wrong('conductedByMember')}
				</div>
			</fieldset>

			<fieldset class="grid gap-4 sm:grid-cols-2">
				<legend class="mb-2 text-sm font-medium">Add photos or scans{r.requireEvidence ? ' (required)' : ''}</legend>
				<FilesField label="Files" hint="On a phone this offers the camera. JPEG, PNG, WebP, HEIC or PDF, 25 MB each." />
				<label class="block">
					<span class="text-sm font-medium">Document type</span>
					<select name="docType" class="field">
						{#each data.documentTypes as t (t.value)}<option value={t.value} selected={t.value === values.docType}>{t.label}</option>{/each}
					</select>
				</label>
				<div class="sm:col-span-2">
					{#if form?.filesSent && !filesChosen}<p class="alert-error">No file was stored. Choose the photos or scans again.</p>{/if}
					{@render wrong('files')}
				</div>
			</fieldset>

			{#if data.documents.length}
				<fieldset>
					<legend class="text-sm font-medium">Or cite existing documents</legend>
					<div class="mt-2 grid gap-1 sm:grid-cols-2">
						{#each data.documents as d (d.id)}
							<label class="flex items-start gap-2 text-sm">
								<input type="checkbox" name="documentIds" value={d.id} class="mt-1" defaultChecked={values.documentIds.includes(d.id)} />
								<span class="min-w-0 wrap-anywhere">{d.name} <span class="subtle">({d.type})</span></span>
							</label>
						{/each}
					</div>
				</fieldset>
			{/if}

			<div>
				<label class="block">
					<span class="text-sm font-medium">Notes</span>
					<TextArea name="notes" {...about('notes')} rows={2} maxlength={1000} text={values.notes} class="field" />
				</label>
				{@render wrong('notes')}
			</div>
			{#if data.needsReason}
				<div>
					<label class="block">
						<span class="text-sm font-medium">Reason for changing a verified record</span>
						<input name="reason" {...about('reason')} required maxlength="500" defaultValue={values.reason} class="field" />
					</label>
					{@render wrong('reason')}
				</div>
			{/if}

			{#if problem}
				<p class="alert-error"><strong>Not saved.</strong> {#if problem.field}{problem.message}{:else}<span role="alert" tabindex="-1">{problem.message}</span>{/if}</p>
			{/if}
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
							{#if h.valueDate}<p>{data.dateLabel || 'Date'}: {h.valueDate}</p>{/if}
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
