<script lang="ts">
	let { data } = $props();
</script>

<svelte:head>
	<title>Trainer Ledger</title>
</svelte:head>

<main class="mx-auto max-w-2xl p-8">
	<div class="flex items-center justify-between">
		<h1 class="text-3xl font-semibold">Trainer Ledger</h1>
		<form method="POST" action="/logout">
			<button class="text-sm text-slate-600 underline">Sign out</button>
		</form>
	</div>
	<p class="mt-2 text-slate-600">Training presentations, candidate records and handoffs.</p>
	<p class="mt-6 text-sm text-slate-500">Signed in as {data.owner}</p>
</main>
