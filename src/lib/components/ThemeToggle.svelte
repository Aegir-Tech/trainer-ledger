<script lang="ts">
	import { onMount } from 'svelte';
	import { isDark, parseChoice, type ThemeChoice } from '#lib/theme.ts';

	// Starts unset, so a choice made before this script ran is read from the page instead of being overwritten.
	let choice = $state<ThemeChoice>();
	let media: MediaQueryList | undefined;

	const apply = () => document.documentElement.classList.toggle('dark', isDark(choice ?? 'system', media?.matches ?? false));

	onMount(() => {
		media = matchMedia('(prefers-color-scheme: dark)');
		if (choice === undefined || choice === 'system') choice = parseChoice(localStorage.getItem('theme'));
		else change();
		const onChange = () => apply();
		media.addEventListener('change', onChange);
		return () => media?.removeEventListener('change', onChange);
	});

	function change() {
		if (!choice || choice === 'system') localStorage.removeItem('theme');
		else localStorage.setItem('theme', choice);
		apply();
	}
</script>

<label class="flex items-center gap-2 text-sm">
	<span class="subtle">Theme</span>
	<select bind:value={choice} onchange={change} class="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
		<option value="system">System</option>
		<option value="light">Light</option>
		<option value="dark">Dark</option>
	</select>
</label>
