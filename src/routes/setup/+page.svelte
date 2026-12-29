<script lang="ts">
	let { form } = $props();
</script>

<svelte:head><title>Set up · Trainer Ledger</title></svelte:head>

<main class="mx-auto max-w-sm p-8">
	<h1 class="text-2xl font-semibold">Set up Trainer Ledger</h1>
	<p class="mt-2 text-sm text-slate-600">Create the owner account. You will use it to sign in from any device.</p>

	<form method="POST" class="mt-6 space-y-4">
		<label class="block">
			<span class="text-sm font-medium">Username</span>
			<input name="username" autocomplete="username" required maxlength="64" value={form?.username ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Password</span>
			<input name="password" type="password" autocomplete="new-password" required aria-describedby="password-hint" class="field" />
		</label>
		<p id="password-hint" class="-mt-3 text-xs text-slate-500">At least 12 characters.</p>
		<label class="block">
			<span class="text-sm font-medium">Confirm password</span>
			<input name="confirm" type="password" autocomplete="new-password" required class="field" />
		</label>
		{#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
		<button class="btn">Create owner account</button>
	</form>
</main>
