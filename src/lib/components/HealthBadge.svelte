<script lang="ts">
	import { HEALTH_META, type ModelHealth } from '$lib/health';

	let { health, size = 'sm' }: { health: ModelHealth; size?: 'xs' | 'sm' | 'md' } = $props();
	const meta = $derived(HEALTH_META[health] ?? HEALTH_META.untested);
	const text = $derived(size === 'xs' ? 'text-[10px]' : size === 'md' ? 'text-sm' : 'text-xs');
</script>

<span class="inline-flex items-center gap-1.5 whitespace-nowrap {text} tracking-wide uppercase">
	<span class="h-1.5 w-1.5 rounded-full {meta.dot}"></span>
	{meta.label}
</span>
