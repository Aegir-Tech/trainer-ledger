<script lang="ts">
	import TextArea from '#lib/components/TextArea.svelte';
	import PackSelect from '#lib/components/PackSelect.svelte';
	import PersonDocuments from '#lib/components/PersonDocuments.svelte';
	import { formatDateTime } from '#lib/format.ts';
	let { data, form } = $props();
	const p = $derived(data.person);
	/** What was entered and rejected, or the saved details. */
	const details = $derived(form?.details ?? p);
</script>

<svelte:head><title>{p.fullName} · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/people" class="link muted text-sm">← People</a>
	<div class="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
		<h1 class="text-2xl font-semibold">{p.fullName}</h1>
		{#if p.memberNumber}<span class="muted">{p.memberNumber}</span>{/if}
	</div>

	<div class="mt-6 grid gap-6 xl:grid-cols-3">
		<div class="min-w-0 space-y-6 xl:col-span-2">
			<section class="card space-y-4">
				<h2 class="text-lg font-medium">Courses</h2>
				{#if data.courses.length}
					<ul class="space-y-2 text-sm">
						{#each data.courses as c (c.id)}
							<li class="row flex flex-wrap items-center justify-between gap-2 pt-2">
								<span>
									<a href="/courses/{c.id}" class="link font-medium">{c.track}</a>
									<span class="subtle block text-xs">Started {formatDateTime(c.startedAt)}</span>
								</span>
								<span class="flex flex-wrap gap-1.5">
									<span class="badge {c.open ? 'badge-info' : 'badge-neutral'}">{c.status}</span>
									{#if c.outstanding === 0}<span class="badge badge-met">All met</span>
									{:else if c.outstanding !== null}<span class="badge badge-neutral">{c.outstanding} outstanding</span>{/if}
								</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="subtle text-sm">Not enrolled in a course yet.</p>
				{/if}

				<form method="POST" action="?/enroll" class="grid gap-3 rounded border border-slate-200 p-3 sm:grid-cols-3 sm:items-end dark:border-slate-700">
					<h3 class="text-sm font-medium sm:col-span-3">Start a course</h3>
					<label class="block">
						<span class="text-sm font-medium">Course</span>
						<select name="track" required class="field">
							<option value="" disabled selected={!form?.enroll?.track}>Choose…</option>
							{#each data.tracks as t (t.value)}<option value={t.value} selected={form?.enroll?.track === t.value}>{t.label}</option>{/each}
						</select>
					</label>
					<div class="sm:col-span-2"><PackSelect packs={data.packs} selected={form?.enroll?.pack} /></div>
					{#if form?.enrollError}<p role="alert" class="alert-error sm:col-span-3">{form.enrollError}</p>{/if}
					<div class="sm:col-span-3"><button class="btn">Start course</button></div>
				</form>
			</section>

			<section class="card">
				<h2 class="text-lg font-medium">Details</h2>
				<form method="POST" action="?/update" class="mt-3 grid gap-3 sm:grid-cols-2">
					<label class="block sm:col-span-2"><span class="text-sm font-medium">Full name</span><input name="fullName" required maxlength="120" defaultValue={details.fullName} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Email</span><input name="email" type="email" defaultValue={details.email} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Phone</span><input name="phone" type="tel" defaultValue={details.phone} class="field" /></label>
					<label class="block"><span class="text-sm font-medium">Agency member number</span><input name="memberNumber" defaultValue={details.memberNumber} class="field" /></label>
					<label class="block sm:col-span-2"><span class="text-sm font-medium">Notes</span><TextArea name="notes" rows={3} maxlength={2000} text={details.notes} class="field" /></label>
					{#if form?.detailsError}<p role="alert" class="alert-error sm:col-span-2">{form.detailsError}</p>{/if}
					{#if form?.detailsSaved}<p role="status" class="alert-ok sm:col-span-2">Saved.</p>{/if}
					<div><button class="btn">Save details</button></div>
				</form>
			</section>
		</div>

		<aside class="min-w-0 space-y-6">
			<PersonDocuments documents={data.documents} documentTypes={data.documentTypes} uploaded={form?.uploaded} uploadError={form?.uploadError} upload={form?.upload} />
		</aside>
	</div>
</main>
