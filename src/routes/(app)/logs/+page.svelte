<script lang="ts">
	import { formatTokens, relativeTime } from '$lib/health';
	import EmptyState from '$lib/components/EmptyState.svelte';

	let { data } = $props();

	let q = $state('');
	let status = $state<'' | 'ok' | 'err'>('');
	let expanded = $state<string | null>(null);

	function pageHref(targetPage: number): string {
		const pairs: string[][] = [];
		if (data.session) {
			pairs.push(['session', data.session]);
		}
		pairs.push(['page', String(targetPage)]);
		return `?${new URLSearchParams(pairs).toString()}`;
	}

	const filtered = $derived(
		data.logs.filter((l) => {
			if (status === 'ok' && !l.ok) {
				return false;
			}
			if (status === 'err' && l.ok) {
				return false;
			}
			if (q) {
				const hay = `${l.model ?? ''} ${l.keyName ?? ''}`.toLowerCase();
				if (!hay.includes(q.toLowerCase())) {
					return false;
				}
			}
			return true;
		})
	);
</script>

<svelte:head><title>Logs · model-mondol</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">Request logs</h1>
<p class="mt-1 mb-6 text-sm text-base-content/60">
	Every call through <code class="bg-base-200 px-1">/v1</code> and the chat playground. Click a row for
	details.
</p>

{#if data.session}
	<div class="mb-4 border border-base-300 bg-base-200 px-4 py-3 text-sm">
		<div class="flex items-center justify-between gap-3">
			<span>
				Session <span class="font-mono text-xs">{data.session}</span>
			</span>
			<a href="/logs" class="text-xs text-primary hover:underline">clear</a>
		</div>
		{#if data.sessionSummary}
			{@const s = data.sessionSummary}
			<p class="tabular mt-1 text-xs text-base-content/60">
				{s.turns} turns · {formatTokens(s.tokens)} tokens
				{#if s.fallbacks > 0}
					· {s.fallbacks} fallback{s.fallbacks === 1 ? '' : 's'}{/if}
				· {Math.max(1, Math.round((+new Date(s.lastAt) - +new Date(s.firstAt)) / 60000))}m span
			</p>
		{/if}
	</div>
{/if}

{#if data.logs.length === 0 && data.page === 1 && !data.session}
	<EmptyState
		title="No requests logged yet"
		description="Once an agent or the chat playground makes a call, it shows up here with timing and token counts."
		actionLabel="Open the playground"
		actionHref="/chat"
	/>
{:else}
	<div class="mb-4 flex flex-wrap items-center gap-3">
		<input
			bind:value={q}
			placeholder="Filter by model or key…"
			class="input-bordered input w-64 input-sm"
		/>
		<div class="join">
			{#each [['', 'All'], ['ok', 'OK'], ['err', 'Errors']] as [val, label] (val)}
				<button
					class="btn join-item btn-sm {status === val ? 'btn-primary' : ''}"
					onclick={() => (status = val as '' | 'ok' | 'err')}
				>
					{label}
				</button>
			{/each}
		</div>
		<span class="tabular ml-auto text-sm text-base-content/50">{filtered.length} shown</span>
	</div>

	<div class="overflow-x-auto border border-base-300">
		<table class="table table-sm">
			<thead>
				<tr class="text-[10px] tracking-wider uppercase">
					<th>When</th><th>Key</th><th>Model</th><th>Status</th>
					<th class="text-right">TTFT</th><th class="text-right">Latency</th>
					<th class="text-right">Tokens</th>
				</tr>
			</thead>
			<tbody>
				{#each filtered as log (log.id)}
					<tr
						class="cursor-pointer hover:bg-base-200/50"
						onclick={() => (expanded = expanded === log.id ? null : log.id)}
					>
						<td class="text-xs whitespace-nowrap text-base-content/60"
							>{relativeTime(log.createdAt)}</td
						>
						<td class="text-xs">{log.keyName ?? '—'}</td>
						<td class="font-mono text-xs">{log.model ?? '—'}</td>
						<td>
							<span class="tabular text-xs {log.ok ? 'text-success' : 'text-error'}">
								{log.statusCode ?? 'ERR'}
							</span>
							{#if log.stream}<span class="ml-1 text-[10px] text-base-content/40 uppercase"
									>stream</span
								>{/if}
							{#if log.strippedFields?.length}<span
									class="ml-1 border border-base-300 px-1 text-[10px] text-base-content/50 uppercase"
									>{log.strippedFields.length} stripped</span
								>{/if}
							{#if log.keptFields?.length}<span
									class="ml-1 border border-base-300 px-1 text-[10px] text-base-content/50 uppercase"
									>{log.keptFields.length} passed</span
								>{/if}
						</td>
						<td class="tabular text-right">{log.ttftMs ? `${log.ttftMs}ms` : '—'}</td>
						<td class="tabular text-right">{log.latencyMs ? `${log.latencyMs}ms` : '—'}</td>
						<td class="tabular text-right">{formatTokens(log.totalTokens)}</td>
					</tr>
					{#if expanded === log.id}
						<tr class="bg-base-200/40">
							<td colspan="7" class="px-4 py-3">
								<dl class="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
									<div class="flex gap-2">
										<dt class="text-base-content/50">Endpoint</dt>
										<dd class="font-mono">{log.endpoint}</dd>
									</div>
									<div class="flex gap-2">
										<dt class="text-base-content/50">Time</dt>
										<dd>{new Date(log.createdAt).toLocaleString()}</dd>
									</div>
									{#if log.sessionId}
										<div class="flex gap-2">
											<dt class="text-base-content/50">Session</dt>
											<dd>
												<a
													href="/logs?session={encodeURIComponent(log.sessionId)}"
													class="font-mono text-primary hover:underline">{log.sessionId}</a
												>
											</dd>
										</div>
									{/if}
									{#if log.requestId}
										<div class="flex gap-2">
											<dt class="text-base-content/50">Request id</dt>
											<dd class="font-mono">{log.requestId}</dd>
										</div>
									{/if}
									{#if log.strippedFields?.length}
										<div class="flex gap-2 sm:col-span-2">
											<dt class="text-base-content/50">Stripped fields</dt>
											<dd class="font-mono">{log.strippedFields.join(', ')}</dd>
										</div>
									{/if}
									{#if log.keptFields?.length}
										<div class="flex gap-2 sm:col-span-2">
											<dt class="text-base-content/50">Forwarded extensions</dt>
											<dd class="font-mono">{log.keptFields.join(', ')}</dd>
										</div>
									{/if}
									{#if log.error}
										<div class="flex gap-2 sm:col-span-2">
											<dt class="text-base-content/50">Error</dt>
											<dd class="font-mono whitespace-pre-wrap text-error">{log.error}</dd>
										</div>
									{/if}
								</dl>
							</td>
						</tr>
					{/if}
				{:else}
					<tr><td colspan="7" class="py-6 text-center text-base-content/40">No rows match.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>

	<div class="mt-4 flex items-center justify-between">
		<a
			class="btn btn-sm"
			class:btn-disabled={data.page <= 1}
			href={pageHref(data.page - 1)}
			aria-disabled={data.page <= 1}>← Newer</a
		>
		<span class="tabular text-sm text-base-content/50">Page {data.page}</span>
		<a
			class="btn btn-sm"
			class:btn-disabled={!data.hasNext}
			href={pageHref(data.page + 1)}
			aria-disabled={!data.hasNext}>Older →</a
		>
	</div>
{/if}
