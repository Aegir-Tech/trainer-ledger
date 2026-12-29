<script lang="ts">
	import { STATUS_BADGE, STATUS_LABELS, type Status } from '#lib/status.ts';
	let { state }: { state: Status } = $props();
</script>

<span class="badge {STATUS_BADGE[state]}">{STATUS_LABELS[state]}</span>
