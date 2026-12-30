<script lang="ts">
	/** A multi-file input that lets each chosen file be named. Without scripts it is a plain input, and files can be renamed later. */
	let {
		label,
		hint = '',
		required = false,
		accept = 'image/*,application/pdf'
	}: { label: string; hint?: string; required?: boolean; accept?: string } = $props();

	const uid = $props.id();
	let chosen = $state.raw<{ fileName: string; preview: string }[]>([]);
	let unseen = $state.raw<string[]>([]);

	function track(input: HTMLInputElement) {
		// Not state: reading `chosen` here would run this again each time it changes.
		let previews: string[] = [];
		const release = () => previews.forEach((url) => URL.revokeObjectURL(url));
		const read = () => {
			release();
			const next = [...(input.files ?? [])].map((f) => ({ fileName: f.name, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : '' }));
			previews = next.flatMap((c) => c.preview || []);
			chosen = next;
			unseen = [];
		};
		// Files may have been chosen before this script ran.
		if (input.files?.length) read();
		input.addEventListener('change', read);
		return () => {
			input.removeEventListener('change', read);
			release();
		};
	}
</script>

<div class="min-w-0">
	<label class="block">
		<span class="text-sm font-medium">{label}</span>
		<input name="files" type="file" multiple {required} {accept} class="field" {@attach track} />
		{#if hint}<span class="subtle text-xs">{hint}</span>{/if}
	</label>
	{#if chosen.length}
		<fieldset class="mt-3 min-w-0" aria-describedby="{uid}-help">
			<legend class="text-sm font-medium">{chosen.length === 1 ? 'Name' : 'Names'} (optional)</legend>
			<p id="{uid}-help" class="subtle text-xs">Left blank, a camera name such as image.jpg becomes the document type and time.</p>
			<ul class="mt-2 space-y-3">
				{#each chosen as c, i (c)}
					<li class="flex items-end gap-3">
						{#if c.preview && !unseen.includes(c.preview)}
							<img src={c.preview} alt="" class="h-14 w-14 shrink-0 rounded object-cover" onerror={() => (unseen = [...unseen, c.preview])} />
						{/if}
						<label class="block min-w-0 flex-1">
							<span class="block truncate text-xs">Name {i + 1}: {c.fileName}</span>
							<input name="filesName" maxlength="120" autocomplete="off" class="field" />
						</label>
					</li>
				{/each}
			</ul>
		</fieldset>
	{/if}
</div>
