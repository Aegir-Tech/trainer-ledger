<script lang="ts">
	import { plural } from '#lib/format.ts';
	let { data, form } = $props();

	const STATE = {
		current: { label: 'In use', badge: 'badge-met' },
		added: { label: 'Added by you', badge: 'badge-info' },
		changed: { label: 'Default changed', badge: 'badge-warn' },
		unknown_base: { label: 'Needs review', badge: 'badge-warn' },
		orphaned: { label: 'No longer in the default', badge: 'badge-bad' }
	} as const;
	const slidesIn = (f: (typeof data.files)[number]) => [...new Map(f.customizations.filter((c) => c.slideId).map((c) => [c.slideId!, c.slideTitle!]))];
</script>

<svelte:head><title>Presentation content · Trainer Ledger</title></svelte:head>

{#snippet hidden(file: string, path: string)}
	<input type="hidden" name="file" value={file} />
	<input type="hidden" name="path" value={path} />
{/snippet}

<main class="page">
	<a href="/presentations" class="link muted text-sm">← Presentations</a>
	<div class="mt-2 flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Presentation content</h1>
		<form method="POST" action="?/reload"><button class="btn">Reload content</button></form>
	</div>
	<div class="mt-3 space-y-2">
		{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
		{#if form?.message}<p role="status" class="alert-ok">{form.message}</p>{/if}
		{#each data.topicErrors as e (e.file)}
			<p role="alert" class="alert-error">{e.file} was not loaded: {e.problems.join('; ')}</p>
		{/each}
	</div>

	<section class="card mt-6 space-y-3 text-sm">
		<h2 class="text-lg font-medium">Your changes</h2>
		<p class="muted">
			Change wording with files in <code class="break-all">{data.customDir}/{data.overridesFolder}</code>. The README there explains the format, and its AGENTS.md
			guides an AI assistant. Changes apply to presentations you start after reloading.
		</p>
		{#each data.files as f (f.name)}
			<article class="row space-y-3 pt-3" aria-label={f.name}>
				<h3><span class="font-medium">{f.topicTitle ?? 'Not in use'}</span> <span class="subtle font-mono text-xs">{f.name}</span></h3>
				{#if f.problems.length}
					<div role="alert" class="alert-error">
						<p>{f.usingLastValid ? 'This file has a mistake, so its last valid copy is in use:' : 'This file has a mistake and is not in use:'}</p>
						<ul class="list-disc pl-5">{#each f.problems as p, i (i)}<li>{p}</li>{/each}</ul>
					</div>
				{/if}
				{#each f.customizations as c (c.path)}
					<div class="rounded border border-slate-200 p-3 dark:border-slate-700" data-testid="change">
						<p class="flex flex-wrap items-center gap-2">
							<span class="font-medium">{c.label}</span>
							{#if c.slideTitle}<span class="subtle">{c.slideTitle}</span>{/if}
							<span class="badge {STATE[c.state].badge}">{STATE[c.state].label}</span>
						</p>
						<dl class="mt-2 space-y-1">
							<dt class="subtle text-xs">Yours</dt>
							<dd class="whitespace-pre-line">{c.custom}</dd>
							{#if c.current !== null}<dt class="subtle text-xs">Default now</dt><dd class="whitespace-pre-line">{c.current || 'None'}</dd>{/if}
							{#if c.state === 'changed' && c.original !== null}<dt class="subtle text-xs">Default when you changed it</dt><dd class="whitespace-pre-line">{c.original || 'None'}</dd>{/if}
						</dl>
						{#if !f.problems.length}
							<div class="mt-3 flex flex-wrap gap-2">
								{#if c.state === 'changed' || c.state === 'unknown_base'}
									<form method="POST" action="?/keep">
										{@render hidden(f.name, c.path)}
										<input type="hidden" name="currentHash" value={c.currentHash} />
										<button class="btn-secondary">Keep mine</button>
									</form>
								{/if}
								<form method="POST" action="?/reset">
									{@render hidden(f.name, c.path)}
									<button class="btn-secondary">{c.state === 'added' || c.state === 'orphaned' ? 'Remove' : 'Use default'}</button>
								</form>
							</div>
						{/if}
					</div>
				{/each}
				{#if !f.problems.length}
					<div class="flex flex-wrap gap-2">
						{#each slidesIn(f) as [id, title] (id)}
							<form method="POST" action="?/reset">{@render hidden(f.name, `slides/${id}`)}<button class="btn-secondary">Reset slide: {title}</button></form>
						{/each}
					</div>
				{/if}
			</article>
		{:else}
			<p class="subtle">None. Every topic uses the default wording.</p>
		{/each}
	</section>

	<section class="card mt-6 text-sm">
		<h2 class="text-lg font-medium">Topics as presented</h2>
		<p class="muted mt-1">Draft topics are starting wording. Check them, and any insurance details, before you present.</p>
		{#each data.topics as t (t.id)}
			<details class="row mt-2 pt-2">
				<summary class="cursor-pointer">
					<span class="font-medium">{t.title}</span>
					<span class="subtle">· {t.series} · {plural(t.slides.length, 'slide')}</span>
					{#if t.draft}<span class="badge badge-warn">Draft</span>{/if}
				</summary>
				<div class="space-y-4 py-3">
					<p class="subtle text-xs break-all"><code>{t.id}</code> version {t.version} · {t.tracks.join(', ')}</p>
					{#each t.slides as s (s.id)}
						<div>
							<h3 class="font-medium">{s.title}</h3>
							<p class="subtle text-xs break-all"><code>{s.id}</code> · {s.tracks.join(', ')}</p>
							<ul class="mt-1 space-y-1">
								{#each s.questions as q (q.id)}<li>{q.text} {#if q.tracks.length}<span class="subtle">· {q.tracks.join(', ')} only</span>{/if} <code class="subtle block text-xs break-all">{q.id}</code></li>{/each}
							</ul>
							{#each s.notes as n, i (i)}<p class="muted mt-1">Note: {n}</p>{/each}
							{#if s.takeaway}<p class="mt-1">Takeaway: {s.takeaway}</p>{/if}
						</div>
					{/each}
					<div>
						<h3 class="font-medium">Presenter notes</h3>
						<ul class="muted list-disc space-y-1 pl-5">{#each t.notes as n, i (i)}<li>{n}</li>{/each}</ul>
					</div>
					<p><span class="font-medium">Takeaway:</span> {t.takeaway}</p>
				</div>
			</details>
		{/each}
	</section>
</main>
