<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>New candidate · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/candidates" class="link muted text-sm">← Candidates</a>
	<h1 class="mt-2 text-2xl font-semibold">New candidate</h1>

	<form method="POST" class="card mt-6 grid max-w-4xl gap-4 sm:grid-cols-2">
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Full name</span>
			<input name="fullName" required maxlength="120" value={form?.fullName ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Email</span>
			<input name="email" type="email" maxlength="254" value={form?.email ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Phone</span>
			<input name="phone" type="tel" maxlength="40" value={form?.phone ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Track</span>
			<select name="track" required class="field">
				<option value="" disabled selected={!form?.track}>Choose…</option>
				{#each data.tracks as t (t.value)}<option value={t.value} selected={form?.track === t.value}>{t.label}</option>{/each}
			</select>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Agency member number</span>
			<input name="memberNumber" maxlength="40" value={form?.memberNumber ?? ''} class="field" />
		</label>
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Standards pack</span>
			<select name="pack" required class="field">
				{#each data.packs as p, i (p.key)}
					<option value={p.key} selected={form?.pack ? form.pack === p.key : i === data.packs.length - 1}>
						{p.title} (effective {p.effectiveDate}){p.draft ? ' · draft, not yet reviewed' : ''}
					</option>
				{/each}
			</select>
			<span class="subtle mt-1 block text-xs">Pick the version that actually applies to this course; do not apply a newer version retroactively.</span>
		</label>
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Notes</span>
			<textarea name="notes" rows="3" maxlength="2000" class="field">{form?.notes ?? ''}</textarea>
		</label>
		<div class="sm:col-span-2">
			{#if form?.error}<p role="alert" class="alert-error mb-3">{form.error}</p>{/if}
			<button class="btn">Create candidate</button>
		</div>
	</form>
</main>
