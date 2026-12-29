<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	let { data, children } = $props();

	const links = [
		{ href: '/', label: 'Home' },
		{ href: '/documents', label: 'Documents' },
		{ href: '/settings', label: 'Settings' }
	];
	const current = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
</script>

{#if data.owner}
	<header class="border-b border-slate-200 bg-white">
		<nav class="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
			<a href="/" class="font-semibold">Trainer Ledger</a>
			<ul class="flex gap-4 text-sm">
				{#each links as link (link.href)}
					<li>
						<a
							href={link.href}
							aria-current={current(link.href) ? 'page' : undefined}
							class={current(link.href) ? 'font-medium text-slate-900' : 'text-slate-600 hover:text-slate-900'}
							>{link.label}</a
						>
					</li>
				{/each}
			</ul>
			<form method="POST" action="/logout" class="ml-auto flex items-center gap-3 text-sm text-slate-500">
				<span>Signed in as {data.owner}</span>
				<button class="text-slate-600 underline">Sign out</button>
			</form>
		</nav>
	</header>
{/if}

<div class="min-h-screen bg-slate-50 text-slate-900">
	{@render children()}
</div>
