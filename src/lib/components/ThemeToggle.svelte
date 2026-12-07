<script lang="ts">
	import { Moon, Sun } from '@lucide/svelte';

	const THEMES = { light: 'swiss', dark: 'swiss-dark' } as const;

	let mode = $state<'light' | 'dark'>('light');

	$effect(() => {
		try {
			mode = (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
		} catch {
			mode = 'light';
		}
	});

	function toggle() {
		mode = mode === 'light' ? 'dark' : 'light';
		document.documentElement.dataset.theme = THEMES[mode];
		try {
			localStorage.setItem('theme', mode);
		} catch {
			/* storage unavailable */
		}
	}
</script>

<button
	class="btn btn-square btn-ghost btn-sm"
	onclick={toggle}
	aria-label="Toggle {mode === 'light' ? 'dark' : 'light'} mode"
	title="Toggle theme"
>
	{#if mode === 'light'}
		<Moon class="h-4 w-4" />
	{:else}
		<Sun class="h-4 w-4" />
	{/if}
</button>
