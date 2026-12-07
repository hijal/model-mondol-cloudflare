<script lang="ts">
	import Select from 'svelte-select';

	interface ModelOption {
		ref: string;
		providerSlug: string;
		isFree?: boolean;
	}

	let {
		models,
		value = $bindable<string>(''),
		placeholder = 'Pick a model…',
		placement = 'bottom-start'
	}: {
		models: ModelOption[];
		value?: string;
		placeholder?: string;
		placement?: 'top-start' | 'bottom-start';
	} = $props();

	const items = $derived(
		models.map((m) => ({
			value: m.ref,
			label: m.ref + (m.isFree ? '  ·  free' : ''),
			group: m.providerSlug
		}))
	);
</script>

<div class="model-select">
	<Select
		{items}
		bind:value
		{placeholder}
		floatingConfig={{ placement }}
		valueMode="id"
		itemId="value"
		groupBy={(item) => String(item.group)}
		clearable={false}
		showChevron
	/>
</div>

<style>
	.model-select {
		--border: 1px solid var(--color-base-300, #d1d5db);
		--border-radius: var(--radius-field, 0.5rem);
		--background: var(--color-base-100, #fff);
		--list-background: var(--color-base-100, #fff);
		--item-hover-bg: var(--color-base-200, #f3f4f6);
		--item-is-active-bg: var(--color-primary, #3b82f6);
		--group-title-color: var(--color-base-content, #111);
		--font-size: 0.875rem;
		min-width: 18rem;
	}
</style>
