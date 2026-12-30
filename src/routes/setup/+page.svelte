<script lang="ts">
	let { form } = $props();
</script>

<svelte:head><title>Set up · Trainer Ledger</title></svelte:head>

<main class="mx-auto w-full max-w-sm px-4 py-10">
	<h1 class="text-2xl font-semibold">Set up Trainer Ledger</h1>
	<p class="muted mt-2 text-sm">Create the owner account. You will use it to sign in from any device.</p>

	<form method="POST" class="mt-6 space-y-4">
		<label class="block">
			<span class="text-sm font-medium">Username</span>
			<input name="username" autocomplete="username" required maxlength="64" defaultValue={form?.username ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Password</span>
			<input name="password" type="password" autocomplete="new-password" required aria-describedby="password-hint" class="field" />
		</label>
		<p id="password-hint" class="subtle -mt-3 text-xs">At least 12 characters.</p>
		<label class="block">
			<span class="text-sm font-medium">Confirm password</span>
			<input name="confirm" type="password" autocomplete="new-password" required class="field" />
		</label>
		{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
		<button class="btn w-full">Create owner account</button>
	</form>
</main>
