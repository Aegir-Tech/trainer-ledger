<script lang="ts">
	import { formatBytes, formatDateTime, plural } from '#lib/format.ts';
	let { data, form } = $props();
	const identity = $derived(form?.identity ?? data.settings);
</script>

<svelte:head><title>Settings · Trainer Ledger</title></svelte:head>

<main class="page">
	<h1 class="text-2xl font-semibold">Settings</h1>

	<div class="mt-6 grid gap-6 xl:grid-cols-2">
		<section class="card space-y-4">
			<h2 class="text-lg font-medium">Trainer</h2>
			<form method="POST" action="?/identity" class="grid gap-4 sm:grid-cols-2">
				<label class="block">
					<span class="text-sm font-medium">Your name</span>
					<input name="trainerName" maxlength="120" defaultValue={identity.trainerName} class="field" />
					<span class="subtle text-xs">Pre-filled as the verifier and used to sign the bring-list message.</span>
				</label>
				<label class="block">
					<span class="text-sm font-medium">Your member number</span>
					<input name="trainerMember" maxlength="40" defaultValue={identity.trainerMember} class="field" />
				</label>
				<label class="block">
					<span class="text-sm font-medium">Warn before expiry (days)</span>
					<input name="warnDays" type="number" min="0" max="365" step="1" required defaultValue={identity.warnDays} class="field" />
					<span class="subtle text-xs">Your own reminder lead time for credentials and medicals, not an agency rule.</span>
				</label>
				<div class="sm:col-span-2">
					{#if form?.identityError}<p role="alert" class="alert-error mb-3">{form.identityError}</p>{/if}
					{#if form?.identitySaved}<p role="status" class="alert-ok mb-3">Saved.</p>{/if}
					<button class="btn">Save</button>
				</div>
			</form>
		</section>

		<section class="card space-y-4">
			<h2 class="text-lg font-medium">Standards packs</h2>
			<p class="muted text-sm">Versioned requirement data. A pack marked draft has not yet been checked against the official standards by a qualified trainer.</p>
			{#each data.packs as p (p.key)}
				<div class="row space-y-1 pt-3 text-sm">
					<p class="flex flex-wrap items-center gap-2">
						<span class="font-medium">{p.title}</span>
						{#if p.review.status === 'draft'}<span class="badge badge-warn">Draft</span>{:else}<span class="badge badge-met">Reviewed</span>{/if}
					</p>
					<p class="subtle">Effective {p.effectiveDate} · {plural(p.requirements, 'requirement')} · {p.file}</p>
					{#if p.review.note}<p class="muted">{p.review.note}</p>{/if}
					{#each p.sources as s (s.url)}<p><a href={s.url} class="link" rel="noopener noreferrer" target="_blank">{s.title}</a>{s.version ? `, ${s.version}` : ''}</p>{/each}
					<p class="subtle font-mono text-xs break-all">SHA-256 {p.sha256}</p>
				</div>
			{:else}
				<p role="alert" class="alert-error">No standards packs are installed.</p>
			{/each}
			{#each data.packErrors as e (e.file)}
				<p role="alert" class="alert-error">{e.file} was not loaded: {e.problems.join('; ')}</p>
			{/each}
		</section>

		<section class="card space-y-4 xl:col-span-2">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 class="text-lg font-medium">Backups</h2>
					<p class="muted text-sm">A consistent copy of the database, every original document and your custom presentation content, checked against a manifest.</p>
				</div>
				<form method="POST" action="?/backup"><button class="btn">Back up now</button></form>
			</div>

			{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
			{#if form?.message}<p role="status" class="alert-ok">{form.message}</p>{/if}

			{#if data.backups.length === 0}
				<p class="subtle text-sm">No backups yet.</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-left text-sm">
						<thead>
							<tr>
								<th class="th">Backup</th>
								<th class="th hidden sm:table-cell">Created</th>
								<th class="th hidden sm:table-cell">Contents</th>
								<th class="th"><span class="sr-only">Actions</span></th>
							</tr>
						</thead>
						<tbody>
							{#each data.backups as b (b.name)}
								<tr class="row">
									<td class="py-2 pr-3">
										<span class="font-mono text-xs break-all">{b.name}</span>
										<span class="subtle block text-xs sm:hidden">{formatDateTime(b.createdAt)} · {plural(b.documents, 'document')} · {formatBytes(b.bytes)}</span>
									</td>
									<td class="hidden pr-3 whitespace-nowrap sm:table-cell">{formatDateTime(b.createdAt)}</td>
									<td class="hidden pr-3 sm:table-cell">{plural(b.documents, 'document')} · {formatBytes(b.bytes)}</td>
									<td class="text-right">
										<form method="POST" action="?/verify">
											<input type="hidden" name="name" value={b.name} />
											<button class="link muted">Verify</button>
										</form>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}

			<details class="muted text-sm">
				<summary class="cursor-pointer">How to restore</summary>
				<ol class="mt-2 list-decimal space-y-1 pl-5">
					<li>Stop Trainer Ledger.</li>
					<li>Run <code>npm run restore -- &lt;backup folder&gt; &lt;new data folder&gt;</code>. It verifies the backup and the copy.</li>
					<li>Set <code>TRAINER_LEDGER_DATA_DIR</code> to the new folder and start the app. The old folder stays untouched. If the backup held custom presentation content, the command also says where it is.</li>
				</ol>
				<p class="mt-2">Backups live in the data folder unless <code>TRAINER_LEDGER_BACKUP_DIR</code> points elsewhere. Copy them to another disk.</p>
			</details>
		</section>
	</div>

	<p class="subtle mt-6 text-xs">Trainer Ledger {data.version}</p>
</main>
