<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Sign in · Trainer Ledger</title></svelte:head>

<main class="mx-auto w-full max-w-sm px-4 py-10">
	<h1 class="text-2xl font-semibold">Sign in</h1>

	{#if data.provider}
		<form method="POST" action="?/provider" class="mt-6 space-y-4">
			{#if form?.error || data.problem}<p role="alert" class="alert-error">{form?.error ?? data.problem}</p>{/if}
			<button class="btn w-full">Sign in with {data.provider}</button>
		</form>
	{:else}
		<form method="POST" action="?/password" class="mt-6 space-y-4">
			<label class="block">
				<span class="text-sm font-medium">Username</span>
				<input name="username" autocomplete="username" required defaultValue={form?.username ?? ''} class="field" />
			</label>
			<label class="block">
				<span class="text-sm font-medium">Password</span>
				<input name="password" type="password" autocomplete="current-password" required class="field" />
			</label>
			{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
			<button class="btn w-full">Sign in</button>
		</form>
	{/if}
</main>
