<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		actionLabel,
		actionHref,
		onAction,
		icon
	}: {
		title: string;
		description?: string;
		actionLabel?: string;
		actionHref?: string;
		onAction?: () => void;
		icon?: Snippet;
	} = $props();
</script>

<div
	class="flex flex-col items-start gap-3 border border-dashed border-base-300 px-6 py-10 sm:items-center sm:text-center"
>
	{#if icon}
		<div class="text-base-content/30">{@render icon()}</div>
	{/if}
	<p class="text-base font-semibold tracking-tight">{title}</p>
	{#if description}
		<p class="max-w-sm text-sm text-base-content/60">{description}</p>
	{/if}
	{#if actionLabel && onAction}
		<button class="btn mt-1 btn-primary btn-sm" onclick={onAction}>{actionLabel}</button>
	{:else if actionLabel && actionHref}
		<a href={actionHref} class="btn mt-1 btn-primary btn-sm">{actionLabel}</a>
	{/if}
</div>
