<script lang="ts">
	import { formatDateTime, plural } from '#lib/format.ts';
	let { data } = $props();
</script>

<svelte:head>
	<title>Trainer Ledger</title>
</svelte:head>

<main class="mx-auto max-w-4xl p-4 sm:p-8">
	<h1 class="text-3xl font-semibold">Trainer Ledger</h1>
	<p class="mt-2 text-slate-600">Training presentations, candidate records and handoffs.</p>

	<div class="mt-8 grid gap-4 sm:grid-cols-2">
		<a href="/documents" class="card hover:border-slate-400">
			<h2 class="font-medium">Documents</h2>
			<p class="mt-1 text-sm text-slate-600">{plural(data.documentCount, 'document')}</p>
		</a>
		<a href="/settings" class="card hover:border-slate-400">
			<h2 class="font-medium">Backups</h2>
			<p class="mt-1 text-sm text-slate-600">
				{data.lastBackup ? `Last backup ${formatDateTime(data.lastBackup)}` : 'No backups yet'}
			</p>
		</a>
	</div>
	<p class="mt-8 text-sm text-slate-500">Candidates, presentations and training logs arrive in the next phases.</p>
</main>
