<script lang="ts">
	import { browser } from '$app/env';
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	/**
	 * A text area with a starting text. The plain element cannot do this in Svelte: `defaultValue` is left out of the page
	 * the server sends, so the text is missing until the scripts run, and `value` erases what was typed before then.
	 */
	let { text, ...attributes }: { text: string } & Omit<HTMLTextareaAttributes, 'value' | 'defaultValue' | 'children'> = $props();
</script>

<!-- A browser drops one line break at the start of a text area in a page, so the server sends one to drop. -->
<svelte:element this={'textarea'} {...attributes}>{browser ? text : `\n${text}`}</svelte:element>
