<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { Waypoints } from '@lucide/svelte';
	let { form } = $props();

	const next = $derived(page.url.searchParams.get('next') ?? '');
</script>

<svelte:head><title>Sign in · model-mondol</title></svelte:head>

<div class="flex min-h-screen items-center justify-center p-4">
	<div class="w-full max-w-sm border border-base-300 bg-base-100">
		<div class="flex items-center gap-3 border-b border-base-300 px-6 py-4">
			<div class="grid h-8 w-8 place-items-center bg-primary text-primary-content">
				<Waypoints class="h-4 w-4" />
			</div>
			<div class="leading-none">
				<p class="text-sm font-bold tracking-tight">model&#8209;mondol</p>
				<p class="mt-1 text-[10px] font-medium tracking-[0.18em] text-base-content/40 uppercase">
					Multi-AI Gateway
				</p>
			</div>
		</div>
		<form method="POST" action="?/login" use:enhance class="px-6 py-6">
			<p class="mb-3 text-sm text-base-content/60">Enter the dashboard password.</p>
			<input type="hidden" name="next" value={next} />
			<!-- svelte-ignore a11y_autofocus -->
			<input
				name="password"
				type="password"
				required
				autofocus
				placeholder="Password"
				class="input-bordered input w-full"
			/>
			{#if form?.error}<p class="mt-2 text-sm text-error">{form.error}</p>{/if}
			<button class="btn mt-4 w-full btn-primary">Sign in</button>
		</form>
	</div>
</div>
