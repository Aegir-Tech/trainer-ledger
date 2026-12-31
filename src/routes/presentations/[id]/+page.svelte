<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { formatDateTime, plural } from '#lib/format.ts';
	import { remoteAction } from '#lib/presentation-keys.ts';
	import { SETTLE_MS, settle } from '#lib/settle.ts';
	let { data, form } = $props();

	const s = $derived(data.session);
	const slides = $derived(data.topics.flatMap((topic) => topic.slides.map((slide) => ({ topic, slide }))));
	const at = $derived(slides.findIndex((x) => x.slide.id === s.presenterSlide));
	const current = $derived(slides[at]);
	const onScreen = $derived(slides.find((x) => x.slide.id === s.audienceSlide)!);
	const previous = $derived(slides[at - 1]);
	const next = $derived(slides[at + 1]);
	const together = $derived(s.presenterSlide === s.audienceSlide);
	const lastId = $derived(slides.at(-1)!.slide.id);
	/** The single screen follows the audience's slide, so ending from there counts as the last slide too. */
	const atEnd = $derived(s.presenterSlide === lastId || s.audienceSlide === lastId);
	const canReveal = $derived(current.slide.takeaways.length > 0 && together);

	const covered = $derived(new Map(data.people.map((p) => [p.id, new Set(p.covered)])));
	const has = (person: string, slideIds: string[]) => slideIds.every((id) => covered.get(person)?.has(id));
	const topicSlides = (topic: { slides: { id: string }[] }) => topic.slides.map((x) => x.id);
	const missing = (topicId: string) => data.unmarked.find((u) => u.topicId === topicId)?.people ?? [];

	/** What was entered for a topic and rejected. */
	const rejected = (topicId: string) => (form?.marked?.topicId === topicId ? form.marked : undefined);
	const present = (topicId: string, person: string) => rejected(topicId)?.present.includes(person) ?? true;

	/** What this presentation itself recorded: the newest mark for each slide. */
	function coveredHere(person: string, topic: { slides: { id: string }[] }) {
		const done = topicSlides(topic).filter((id) => data.history.find((h) => h.enrollmentId === person && h.slideId === id)?.covered).length;
		return done === 0 ? 'not covered' : done === topic.slides.length ? 'covered' : 'partly covered';
	}

	let displayLink = $state('');
	let nextForm = $state<HTMLFormElement>();
	let previousForm = $state<HTMLFormElement>();
	let revealForm = $state<HTMLFormElement>();
	let pauseForm = $state<HTMLFormElement>();

	/** Keys a presentation remote sends, ignored while typing or choosing. */
	function shortcut(e: KeyboardEvent) {
		const action = remoteAction(e);
		if (!action || s.endedAt) return;
		if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
		const forward = canReveal && !s.revealed ? revealForm : nextForm;
		const target = { forward, back: previousForm, takeaway: revealForm, pause: pauseForm }[action];
		if (!target && action !== 'forward') return;
		e.preventDefault();
		// On the last slide there is no next form: a key or a remote never ends the presentation.
		target?.requestSubmit();
	}

	let attendance = $state<HTMLElement>();
	/** When it does not end yet, the redirect stays on this page and the button keeps the focus: go to the attendance part. */
	const finish = enhance(() => async ({ result, update }) => {
		await update();
		if (result.type !== 'redirect') return;
		attendance?.focus({ preventScroll: true });
		attendance?.scrollIntoView();
	});
	/** A marked topic leaves the list and the next one takes its place, where a double click would mark that one too. */
	let marking = $state(false);
	/** Someone left unticked was away, so marking a topic for the others must not tick them again. */
	const mark = enhance(() => {
		marking = true;
		return async ({ update }) => {
			try {
				await update({ reset: false });
			} finally {
				setTimeout(() => (marking = false), SETTLE_MS);
			}
		};
	});
</script>

<svelte:window onkeydown={shortcut} />
<svelte:head><title>{s.title} · Trainer Ledger</title></svelte:head>

{#snippet messages()}
	{#if form?.error}<p role="alert" class="alert-error">{form.error}</p>{/if}
	{#if form?.message}<p role="status" class="alert-ok">{form.message}</p>{/if}
{/snippet}

{#snippet undoForm()}
	<details class="text-sm" open={form?.correction !== undefined}>
		<summary class="cursor-pointer font-medium">Correct a mistaken mark</summary>
		<form method="POST" action="?/undo" {@attach enhance()} class="mt-3 space-y-3">
			<label class="block">
				<span class="font-medium">Person</span>
				<select name="enrollmentId" class="field" defaultValue={form?.correction?.enrollmentId ?? data.people[0]?.id}>
					{#each data.people as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</label>
			<label class="block">
				<span class="font-medium">Topic marked by mistake</span>
				<select name="topicId" class="field" defaultValue={form?.correction?.topicId ?? data.topics[0].id}>
					{#each data.topics as t (t.id)}<option value={t.id}>{t.title}</option>{/each}
				</select>
			</label>
			<label class="block">
				<span class="font-medium">Reason</span>
				<input name="reason" required maxlength="500" defaultValue={form?.correction?.reason ?? ''} class="field" />
			</label>
			<button class="btn-secondary">Mark as not covered</button>
		</form>
	</details>
{/snippet}

{#snippet history()}
	<details class="text-sm">
		<summary class="cursor-pointer font-medium">Record ({plural(data.history.length, 'mark')})</summary>
		<ol class="mt-2">
			{#each data.history as h (h.id)}
				<li class="row py-2">
					{h.name} · {h.slide}
					<span class="subtle block text-xs">{h.covered ? 'Covered' : 'Marked not covered'} {h.coveredOn} by {h.recordedBy}{h.reason ? `: ${h.reason}` : ''}</span>
					{#if h.notes}<span class="muted block text-xs">{h.notes}</span>{/if}
				</li>
			{/each}
		</ol>
	</details>
{/snippet}

{#snippet beforeEnding()}
	<div class="mt-3 rounded-lg border border-amber-300 p-4 text-sm dark:border-amber-800" data-testid="before-ending">
		<h3 class="text-base font-medium">This presentation has not ended yet</h3>
		{#if data.unmarked.length}
			<p class="mt-1">{data.unmarked.length === 1 ? 'One topic is' : `${data.unmarked.length} topics are`} not marked for everyone attending. Mark what was covered, clearing the box for anyone who was away, or end anyway. After it ends, nothing more can be marked.</p>
			<form method="POST" action="?/end" {@attach enhance()} class="mt-3"><button class="btn">End anyway</button></form>
		{:else}
			<p class="mt-1">Every topic is marked for everyone attending.</p>
			<form method="POST" action="?/finish" {@attach finish} class="mt-3"><button class="btn">End presentation</button></form>
		{/if}
		<div class="mt-3">{@render messages()}</div>
		{#each data.unmarked as u (u.topicId)}
			<form method="POST" action="?/cover#attendance" {@attach mark} class="row mt-3 pt-3">
				<input type="hidden" name="topicId" value={u.topicId} />
				<fieldset>
					<legend class="float-left w-full font-medium">{u.title}</legend>
					<div class="clear-both flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
						{#each u.people as p (p.id)}
							<label class="flex items-center gap-2">
								<input type="checkbox" name="present" value={p.id} defaultChecked={present(u.topicId, p.id)} />
								<span>{p.name}{#if p.left < u.slides}<span class="subtle"> · {p.left} of {u.slides} slides left</span>{/if}</span>
							</label>
						{/each}
						<button class="btn-secondary" name="scope" value="topic" disabled={marking} aria-label="Mark covered: {u.title}">Mark covered</button>
					</div>
				</fieldset>
			</form>
		{/each}
	</div>
{/snippet}

<main class="page">
	<a href="/presentations" class="link muted text-sm">← Presentations</a>
	<div class="mt-2 flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold">{s.title}</h1>
			<p class="muted text-sm">
				{s.trackLabel} · {s.presenter}{s.presenterMember ? ` (${s.presenterMember})` : ''} · started {formatDateTime(s.startedAt)}{s.endedAt
					? ` · ended ${formatDateTime(s.endedAt)}`
					: ''}
			</p>
		</div>
		{#if !s.endedAt}
			<div class="flex flex-wrap items-center gap-2">
				<a href="/presentations/{s.id}/screen" class="btn-secondary">Switch to single screen</a>
				<!-- Stopping partway is normal and ends at once. On the last slide it does what the button there does. -->
				<form method="POST" action={atEnd ? '?/finish' : '?/end'} {@attach finish}><button class="btn-secondary">End presentation</button></form>
			</div>
		{/if}
	</div>

	{#if s.endedAt}
		<div class="mt-6 max-w-4xl space-y-6">
			{@render messages()}
			<section class="card">
				<h2 class="text-lg font-medium">Topics</h2>
				<p class="subtle text-xs">What was covered in this presentation. The course page shows progress across all of them.</p>
				<ul class="mt-2 text-sm">
					{#each data.topics as t (t.id)}
						<li class="row py-3">
							<span class="font-medium">{t.title}</span> <span class="subtle">· version {t.version}</span>
							<ul class="mt-1 flex flex-wrap gap-1.5">
								{#each data.people as p (p.id)}
									{const done = $derived(coveredHere(p.id, t))}
									<li class="badge {done === 'covered' ? 'badge-met' : done === 'partly covered' ? 'badge-warn' : 'badge-neutral'}">{p.name}: {done}</li>
								{/each}
							</ul>
						</li>
					{/each}
				</ul>
			</section>
			<section class="card space-y-4">
				{@render undoForm()}
				{@render history()}
				<p class="subtle font-mono text-xs break-all">Content SHA-256 {s.snapshotSha256}</p>
			</section>
		</div>
	{:else}
		<div class="mt-6 grid gap-6 xl:grid-cols-3">
			<div class="min-w-0 space-y-6 xl:col-span-2">
				<section class="card" aria-label="Current slide">
					<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
						<span class="muted">{current.topic.title}</span>
						<span class="subtle tabular-nums">Slide {at + 1} of {slides.length}</span>
					</div>
					<h2 class="mt-1 text-xl font-semibold" data-testid="presenter-slide">{current.slide.title}</h2>
					<ol class="mt-4 space-y-2 text-lg">
						{#each current.slide.questions as q (q.id)}
							<li class="flex gap-2"><span class="subtle tabular-nums">{q.n}.</span><span class="min-w-0">{q.text}</span></li>
						{/each}
					</ol>
					{#each current.slide.takeaways as t, i (i)}
						<p class="mt-4 border-l-4 border-sky-500 pl-3"><span class="subtle block text-xs">Takeaway{together && s.revealed ? ', showing' : ', hidden'}</span>{t}</p>
					{/each}

					<div class="mt-6 flex flex-wrap items-center gap-2">
						<form method="POST" action="?/move" {@attach enhance()} bind:this={previousForm}>
							<input type="hidden" name="slide" value={previous?.slide.id ?? current.slide.id} />
							<button class="btn-secondary" disabled={!previous}>Previous</button>
						</form>
						{#if next}
							<form method="POST" action="?/move" {@attach enhance()} bind:this={nextForm}>
								<input type="hidden" name="slide" value={next.slide.id} />
								<button class="btn">Next</button>
							</form>
						{:else}
							<form method="POST" action="?/finish" {@attach finish}><button class="btn" {@attach settle}>End presentation</button></form>
						{/if}
						{#if canReveal}
							<form method="POST" action="?/move" {@attach enhance()} bind:this={revealForm}>
								<input type="hidden" name="revealed" value={String(!s.revealed)} />
								<button class="btn-secondary">{s.revealed ? 'Hide takeaway' : 'Show takeaway'}</button>
							</form>
						{/if}
						<form method="POST" action="?/move" {@attach enhance()} bind:this={pauseForm}>
							<input type="hidden" name="paused" value={String(!s.paused)} />
							<button class="btn-secondary">{s.paused ? 'Continue' : 'Pause screen'}</button>
						</form>
					</div>
					<p class="subtle mt-3 text-xs">Keys: right arrow shows the takeaway, then the next slide; left arrow goes back; R takeaway; P pause. Keys never end the presentation.</p>
				</section>

				<section class="card">
					<h2 class="text-lg font-medium">Presenter notes</h2>
					<p class="subtle text-xs">Only you see these.</p>
					<ul class="mt-3 list-disc space-y-2 pl-5 text-sm">
						{#each [...current.slide.notes, ...current.topic.notes] as n, i (i)}<li>{n}</li>{/each}
					</ul>
				</section>

				<section class="card outline-none" id="attendance" tabindex="-1" aria-labelledby="attendance-title" bind:this={attendance}>
					<h2 class="text-lg font-medium" id="attendance-title">Who covered this</h2>
					{#if atEnd}{@render beforeEnding()}{/if}
					<!-- Keyed by topic: someone away stays unticked for the topic, and a new topic starts with everyone. -->
					{#key current.topic.id}
						<form
							method="POST"
							action="?/cover"
							{@attach enhance(({ formElement }) =>
								async ({ result, update }) => {
									await update({ reset: false });
									if (result.type === 'success') for (const note of formElement.querySelectorAll<HTMLInputElement>('input[name^="note-"]')) note.value = '';
								})}
							class="mt-3"
						>
							<input type="hidden" name="topicId" value={current.topic.id} />
							<input type="hidden" name="slideId" value={current.slide.id} />
							{#each data.people as p (p.id)}
								<div class="row grid items-center gap-2 py-3 sm:grid-cols-[1fr_2fr]">
									<div>
										<label class="flex items-center gap-2"><input type="checkbox" name="present" value={p.id} defaultChecked={present(current.topic.id, p.id)} /> {p.name}</label>
										{#if has(p.id, topicSlides(current.topic))}<span class="badge badge-met mt-1">Topic covered</span>
										{:else if has(p.id, [current.slide.id])}<span class="badge badge-info mt-1">Slide covered</span>{/if}
									</div>
									<input name="note-{p.id}" maxlength="1000" defaultValue={rejected(current.topic.id)?.notes[p.id] ?? ''} placeholder="Note (optional)" aria-label="Note for {p.name}" class="field" />
								</div>
							{/each}
							<div class="mt-3 flex flex-wrap items-center gap-2">
								<button class="btn" name="scope" value="slide">Mark slide covered</button>
								<button class="btn-secondary" name="scope" value="topic">Mark whole topic covered</button>
							</div>
							<p class="subtle mt-2 text-xs">Clear the box for anyone who was away. This records the discussion only, not hours or requirements.</p>
						</form>
					{/key}
					{#if !atEnd}<div class="mt-3">{@render messages()}</div>{/if}
				</section>
			</div>

			<aside class="min-w-0 space-y-6">
				<section class="card space-y-3 text-sm">
					<h2 class="text-lg font-medium">Audience screen</h2>
					<p data-testid="on-screen">
						{#if s.paused}<span class="badge badge-warn">Paused</span>{:else}Showing: <span class="font-medium">{onScreen.slide.title}</span>{/if}
					</p>
					<div class="flex flex-wrap gap-2">
						<form method="POST" action="?/move" {@attach enhance()}>
							<input type="hidden" name="follow" value={String(!s.follow)} />
							<button class="btn-secondary">{s.follow ? 'Look ahead without the audience' : 'Move the audience with me'}</button>
						</form>
						{#if !together}
							<form method="POST" action="?/move" {@attach enhance()}>
								<input type="hidden" name="show" value={current.slide.id} />
								<button class="btn-secondary">Show this slide</button>
							</form>
						{/if}
					</div>
					<div class="flex flex-wrap gap-2">
						<form method="POST" action="?/openDisplay" target="_blank" onsubmit={() => setTimeout(invalidateAll, 1500)}><button class="btn-secondary">Open audience window</button></form>
						<form
							method="POST"
							action="?/linkDisplay"
							{@attach enhance(() =>
								async ({ result, update }) => {
									if (result.type === 'success' && result.data?.displayPath) displayLink = page.url.origin + result.data.displayPath;
									await update();
								})}
						>
							<button class="btn-secondary">Get a link for another screen</button>
						</form>
					</div>
					{#if displayLink}
						<label class="block">
							<span class="font-medium">Link for one screen</span>
							<input readonly value={displayLink} class="field font-mono text-xs" onfocus={(e) => e.currentTarget.select()} />
						</label>
					{/if}
					<p class="subtle text-xs">
						{plural(data.displays, 'active link')}. A link shows slides only, never notes or names. It stops when you end the presentation or after {data.displayHours} hours.
					</p>
					{#if data.displays}
						<form method="POST" action="?/revokeDisplays" {@attach enhance()} onsubmit={() => (displayLink = '')}><button class="link muted">Disconnect all screens</button></form>
					{/if}
				</section>

				<nav class="card text-sm" aria-label="Topics">
					<h2 class="text-lg font-medium">Topics</h2>
					<ul class="mt-2">
						{#each data.topics as t (t.id)}
							{const left = $derived(missing(t.id))}
							<li class="row">
								<form method="POST" action="?/move" {@attach enhance()}>
									<input type="hidden" name="slide" value={t.slides[0].id} />
									<button class="w-full rounded py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800" aria-current={t.id === current.topic.id ? 'step' : undefined}>
										<span class={t.id === current.topic.id ? 'font-semibold' : ''}>{t.title}</span>
										<span class="subtle block text-xs">
											{left.length === 0 ? '✓ Covered by everyone' : left.length === data.people.length ? (data.people.some((p) => topicSlides(t).some((id) => has(p.id, [id]))) ? 'Partly covered' : 'Not covered') : `Still needed: ${left.map((p) => p.name).join(', ')}`}
										</span>
									</button>
								</form>
							</li>
						{/each}
					</ul>
				</nav>

				<section class="card space-y-4">
					{#if data.joinable.length}
						<details class="text-sm">
							<summary class="cursor-pointer font-medium">Add someone who joined</summary>
							<form method="POST" action="?/join" {@attach enhance()} class="mt-2 space-y-2">
								{#each data.joinable as p (p.id)}<label class="flex items-center gap-2"><input type="checkbox" name="attendee" value={p.id} /> {p.name}</label>{/each}
								<button class="btn-secondary">Add</button>
							</form>
						</details>
					{/if}
					{@render undoForm()}
					{@render history()}
				</section>
			</aside>
		</div>
	{/if}
</main>
