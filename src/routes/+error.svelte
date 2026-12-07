<script lang="ts">
	import { page } from '$app/state';
	import { ArrowLeft, RefreshCw, Waypoints } from '@lucide/svelte';
	import { HTTP_STATUS } from '$lib/http-status';

	const status = $derived(page.status);
	const rawMessage = $derived(page.error?.message ?? '');
	const isNetwork = $derived(/failed to fetch|networkerror|load failed/i.test(rawMessage));

	const heading = $derived(
		status === HTTP_STATUS.NOT_FOUND
			? 'Page not found'
			: isNetwork
				? 'Cannot reach the server'
				: 'Something went wrong'
	);

	const detail = $derived(
		status === HTTP_STATUS.NOT_FOUND
			? 'That route does not exist on this gateway.'
			: isNetwork
				? 'The server did not respond. Make sure it is running, then try again.'
				: rawMessage || 'An unexpected error interrupted this request.'
	);
</script>

<svelte:head><title>{status} · model-mondol</title></svelte:head>

<div class="grid min-h-screen place-items-center bg-base-100 px-4 py-12">
	<div class="w-full max-w-md border border-base-300 bg-base-100">
		<div class="flex items-center gap-3 border-b border-base-300 px-5 py-4">
			<div class="grid h-7 w-7 place-items-center bg-primary text-primary-content">
				<Waypoints class="h-3.5 w-3.5" />
			</div>
			<span class="text-xs font-bold tracking-tight">model&#8209;mondol</span>
			<span
				class="tabular ml-auto border border-error/50 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-error uppercase"
			>
				HTTP {status}
			</span>
		</div>

		<div class="px-5 py-6">
			<p class="tabular font-mono text-4xl font-bold tracking-tight text-primary">{status}</p>
			<h1 class="mt-2 text-lg font-semibold tracking-tight">{heading}</h1>
			<p class="mt-1.5 text-sm text-base-content/60">{detail}</p>
			{#if rawMessage && rawMessage !== detail}
				<p
					class="mt-3 border-l-2 border-error/50 bg-base-200 px-3 py-2 font-mono text-xs text-error"
				>
					{rawMessage}
				</p>
			{/if}

			<div class="mt-6 flex flex-wrap gap-2">
				<button class="btn btn-primary btn-sm" onclick={() => location.reload()}>
					<RefreshCw class="h-3.5 w-3.5" /> Try again
				</button>
				<a href="/" class="btn btn-ghost btn-sm">
					<ArrowLeft class="h-3.5 w-3.5" /> Overview
				</a>
			</div>
		</div>
	</div>
</div>
