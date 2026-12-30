<script lang="ts">
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import { formatDateTime, plural } from '#lib/format.ts';
	let { data } = $props();
</script>

<svelte:head>
	<title>Trainer Ledger</title>
</svelte:head>

<main class="page">
	<h1 class="text-2xl font-semibold">Trainer Ledger</h1>

	<div class="mt-6 grid items-start gap-6 xl:grid-cols-3">
		<section class="card xl:col-span-2">
			<h2 class="text-lg font-medium">Needs attention</h2>
			{#if data.attention.length === 0}
				<p class="subtle mt-2 text-sm">
					{data.activeCount ? 'No prerequisites, paperwork or log records need attention in active courses.' : 'No active courses.'}
					<a href="/people/new" class="link">Add a person</a>.
				</p>
			{:else}
				<ul class="mt-3 space-y-3">
					{#each data.attention as a (a.id)}
						<li class="row pt-3">
							<div class="flex flex-wrap items-baseline gap-x-3">
								<a href="/courses/{a.id}" class="link font-medium">{a.name}</a>
								<span class="subtle text-sm">{a.track}</span>
							</div>
							<div class="mt-1 flex flex-wrap gap-1.5 text-sm">
								{#if a.missingPack}<span class="badge badge-bad">Standards pack missing</span>{/if}
								{#each a.items as i (i.id)}
									<span class="flex items-center gap-1.5"><StatusBadge state={i.state} /> {i.label} <span class="subtle">({i.detail})</span></span>
								{/each}
								{#if a.awaiting}<span class="badge badge-info">{plural(a.awaiting, 'item')} to verify</span>{/if}
								{#if a.waiting}<a href="/training?course={a.id}&state=pending" class="badge badge-info">{plural(a.waiting, 'log record')} to verify</a>{/if}
								{#if a.outstanding}<span class="badge badge-neutral">{a.outstanding} outstanding</span>{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<div class="space-y-6">
			<a href="/courses" class="card hover:border-slate-400 dark:hover:border-slate-600">
				<h2 class="font-medium">Courses</h2>
				<p class="muted mt-1 text-sm">{plural(data.activeCount, 'active course')}</p>
			</a>
			<a href="/training" class="card hover:border-slate-400 dark:hover:border-slate-600">
				<h2 class="font-medium">Training log</h2>
				<p class="muted mt-1 text-sm">Hours, dives, activities and evaluations</p>
			</a>
			<a href="/documents" class="card hover:border-slate-400 dark:hover:border-slate-600">
				<h2 class="font-medium">Documents</h2>
				<p class="muted mt-1 text-sm">{plural(data.documentCount, 'document')}</p>
			</a>
			<a href="/settings" class="card hover:border-slate-400 dark:hover:border-slate-600">
				<h2 class="font-medium">Backups</h2>
				<p class="muted mt-1 text-sm">{data.lastBackup ? `Last backup ${formatDateTime(data.lastBackup)}` : 'No backups yet'}</p>
			</a>
		</div>
	</div>
</main>
