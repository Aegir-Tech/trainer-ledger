<script lang="ts">
	let { form } = $props();
</script>

<svelte:head><title>Sign in · Trainer Ledger</title></svelte:head>

<main class="mx-auto max-w-sm p-8">
	<h1 class="text-2xl font-semibold">Sign in</h1>

	<form method="POST" class="mt-6 space-y-4">
		<label class="block">
			<span class="text-sm font-medium">Username</span>
			<input name="username" autocomplete="username" required value={form?.username ?? ''} class="field" />
		</label>
		<label class="block">
			<span class="text-sm font-medium">Password</span>
			<input name="password" type="password" autocomplete="current-password" required class="field" />
		</label>
		{#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
		<button class="btn">Sign in</button>
	</form>
</main>
