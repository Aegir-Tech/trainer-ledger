<script lang="ts">
	import TextArea from '#lib/components/TextArea.svelte';
	import PackSelect from '#lib/components/PackSelect.svelte';
	let { data, form } = $props();
</script>

<svelte:head><title>New person · Trainer Ledger</title></svelte:head>

<main class="page">
	<a href="/people" class="link muted text-sm">← People</a>
	<h1 class="mt-2 text-2xl font-semibold">New person</h1>

	<form method="POST" class="card mt-6 grid max-w-4xl gap-4 sm:grid-cols-2">
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Full name</span>
			<input name="fullName" required maxlength="120" defaultValue={form?.fullName ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Email</span>
			<input name="email" type="email" maxlength="254" defaultValue={form?.email ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Phone</span>
			<input name="phone" type="tel" maxlength="40" defaultValue={form?.phone ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Agency member number</span>
			<input name="memberNumber" maxlength="40" defaultValue={form?.memberNumber ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">First course</span>
			<select name="track" class="field">
				<option value="" selected={!form?.track}>Not yet</option>
				{#each data.tracks as t (t.value)}<option value={t.value} selected={form?.track === t.value}>{t.label}</option>{/each}
			</select>
		</label>
		<div class="sm:col-span-2"><PackSelect packs={data.packs} selected={form?.pack} /></div>
		<label class="block sm:col-span-2">
			<span class="text-sm font-medium">Notes</span>
			<TextArea name="notes" rows={3} maxlength={2000} text={form?.notes ?? ''} class="field" />
		</label>
		<div class="sm:col-span-2">
			{#if form?.error}<p role="alert" class="alert-error mb-3">{form.error}</p>{/if}
			<button class="btn">Add person</button>
		</div>
	</form>
</main>
