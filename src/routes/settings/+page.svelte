<script lang="ts">
	import { formatBytes, formatDateTime, plural } from '#lib/format.ts';
	let { data, form } = $props();
</script>

<svelte:head><title>Settings · Trainer Ledger</title></svelte:head>

<main class="mx-auto max-w-4xl p-4 sm:p-8">
	<h1 class="text-2xl font-semibold">Settings</h1>

	<section class="card mt-6 space-y-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h2 class="font-medium">Backups</h2>
				<p class="text-sm text-slate-600">A consistent copy of the database and every original document, checked against a manifest.</p>
			</div>
			<form method="POST" action="?/backup"><button class="btn">Back up now</button></form>
		</div>

		{#if form?.error}<p role="alert" class="text-sm text-red-700">{form.error}</p>{/if}
		{#if form?.message}<p role="status" class="text-sm text-green-700">{form.message}</p>{/if}

		{#if data.backups.length === 0}
			<p class="text-sm text-slate-500">No backups yet.</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="text-slate-500"><tr><th class="py-2 pr-3">Backup</th><th class="hidden pr-3 sm:table-cell">Created</th><th class="hidden pr-3 sm:table-cell">Contents</th><th><span class="sr-only">Actions</span></th></tr></thead>
					<tbody>
						{#each data.backups as b (b.name)}
							<tr class="border-t border-slate-200">
								<td class="py-2 pr-3">
									<span class="font-mono text-xs break-all">{b.name}</span>
									<span class="block text-xs text-slate-500 sm:hidden">{formatDateTime(b.createdAt)} · {plural(b.documents, 'document')} · {formatBytes(b.bytes)}</span>
								</td>
								<td class="hidden pr-3 whitespace-nowrap sm:table-cell">{formatDateTime(b.createdAt)}</td>
								<td class="hidden pr-3 sm:table-cell">{plural(b.documents, 'document')} · {formatBytes(b.bytes)}</td>
								<td class="text-right">
									<form method="POST" action="?/verify">
										<input type="hidden" name="name" value={b.name} />
										<button class="text-slate-600 underline">Verify</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}

		<details class="text-sm text-slate-600">
			<summary class="cursor-pointer">How to restore</summary>
			<ol class="mt-2 list-decimal space-y-1 pl-5">
				<li>Stop Trainer Ledger.</li>
				<li>Run <code>npm run restore -- &lt;backup folder&gt; &lt;new data folder&gt;</code>. It verifies the backup and the copy.</li>
				<li>Set <code>TRAINER_LEDGER_DATA_DIR</code> to the new folder and start the app. The old folder stays untouched.</li>
			</ol>
			<p class="mt-2">Backups live in the data folder unless <code>TRAINER_LEDGER_BACKUP_DIR</code> points elsewhere. Copy them to another disk.</p>
		</details>
	</section>

	<p class="mt-6 text-xs text-slate-500">Trainer Ledger {data.version}</p>
</main>
