<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	let { data, children } = $props();

	const links = [
		{ href: '/', label: 'Home' },
		{ href: '/people', label: 'People' },
		{ href: '/courses', label: 'Courses' },
		{ href: '/training', label: 'Training log' },
		{ href: '/presentations', label: 'Presentations' },
		{ href: '/documents', label: 'Documents' },
		{ href: '/settings', label: 'Settings' }
	];
	// Screens an audience sees show the slide, not the app around it.
	const audience = $derived(page.route.id?.startsWith('/audience') || page.route.id === '/presentations/[id]/screen');
	const current = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
</script>

{#if !audience}
<header class="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
	<nav aria-label="Main" class="mx-auto flex w-full max-w-screen-2xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
		<a href="/" class="font-semibold">Trainer Ledger</a>
		{#if data.owner}
			<ul class="flex flex-wrap gap-4 text-sm">
				{#each links as link (link.href)}
					<li>
						<a
							href={link.href}
							aria-current={current(link.href) ? 'page' : undefined}
							class={current(link.href) ? 'font-medium' : 'muted hover:text-slate-900 dark:hover:text-white'}>{link.label}</a
						>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="ml-auto flex flex-wrap items-center gap-4 text-sm">
			<ThemeToggle />
			{#if data.owner}
				<form method="POST" action="/logout" class="flex items-center gap-3">
					<span class="subtle">Signed in as {data.owner}</span>
					<button class="link muted">Sign out</button>
				</form>
			{/if}
		</div>
	</nav>
</header>
{/if}

{@render children()}
