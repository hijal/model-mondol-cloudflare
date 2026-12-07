<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { toast } from 'svelte-sonner';
	import { resultError } from '$lib/forms';
	import { formatCountdown, formatTokens, relativeTime } from '$lib/health';

	let { data } = $props();

	const cd = $derived(data.cooldowns);
	const cooldownTotal = $derived(cd.models.length + cd.providers.length + cd.connections.length);
	const clearCooldown: SubmitFunction =
		() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				toast.success('Cooldown cleared');
			} else if (result.type === 'failure') {
				toast.error(resultError(result));
			} else {
				toast.error('Could not clear cooldown');
			}
		};

	const stats = $derived([
		{
			label: 'Requests today',
			value: String(data.usage.requestsToday),
			sub: `${data.usage.okToday} ok`
		},
		{
			label: 'Avg latency',
			value: data.usage.avgLatencyMs != null ? `${data.usage.avgLatencyMs}ms` : '—',
			sub: ''
		},
		{ label: 'Tokens today', value: formatTokens(data.usage.tokensToday), sub: '' },
		{
			label: 'Live models',
			value: String(data.health.alive),
			sub: `of ${data.health.total}`,
			accent: true
		}
	]);
</script>

<svelte:head><title>Overview · model-mondol</title></svelte:head>

<div class="grid grid-cols-2 border border-base-300 lg:grid-cols-4">
	{#each stats as s, i (s.label)}
		<div
			class="border-base-300 px-5 py-4 {i % 2 === 0 ? 'border-r' : ''} {i < 2
				? 'border-b lg:border-b-0'
				: ''} {i === 2 ? 'lg:border-r' : ''}"
		>
			<p class="text-[10px] tracking-[0.14em] text-base-content/40 uppercase">{s.label}</p>
			<p class="tabular mt-1 text-3xl font-bold {s.accent ? 'text-success' : ''}">
				{s.value}<span class="ml-1 text-sm font-normal text-base-content/40">{s.sub}</span>
			</p>
		</div>
	{/each}
</div>

{#if cooldownTotal > 0}
	<section class="mt-10 border border-warning/40">
		<h2
			class="border-b border-warning/40 bg-warning/5 px-4 py-2 text-sm font-semibold tracking-[0.02em] text-warning uppercase"
		>
			Cooling down · {cooldownTotal}
		</h2>
		<ul class="divide-y divide-base-300">
			{#each cd.providers as p (p.slug)}
				<li class="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
					<span>
						<span class="font-medium">{p.name}</span>
						<span class="text-xs text-base-content/50">
							· circuit {p.state}{p.failures ? ` · ${p.failures} fails` : ''}{p.openedAt
								? ` · ${relativeTime(p.openedAt)}`
								: ''}
						</span>
					</span>
					<form method="POST" action="?/resetCircuit" use:enhance={clearCooldown}>
						<input type="hidden" name="slug" value={p.slug} />
						<button class="btn btn-ghost btn-xs">reset circuit</button>
					</form>
				</li>
			{/each}
			{#each cd.connections as c (c.id)}
				<li class="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
					<span>
						<span class="font-mono text-xs">{c.provider} ····{c.last4}</span>
						<span class="text-xs text-base-content/50">
							· rate-limited, resets in {formatCountdown(c.until)}</span
						>
					</span>
					<form method="POST" action="?/clearKeyCooldown" use:enhance={clearCooldown}>
						<input type="hidden" name="id" value={c.id} />
						<button class="btn btn-ghost btn-xs">clear</button>
					</form>
				</li>
			{/each}
			{#each cd.models as m (m.ref)}
				<li class="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
					<span>
						<span class="font-mono text-xs">{m.ref}</span>
						<span class="text-xs text-base-content/50">
							· locked, resets in {formatCountdown(m.until)}</span
						>
					</span>
					<form method="POST" action="?/clearModelLock" use:enhance={clearCooldown}>
						<input type="hidden" name="ref" value={m.ref} />
						<button class="btn btn-ghost btn-xs">unlock</button>
					</form>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<div class="mt-10 grid gap-10 lg:grid-cols-2">
	<section>
		<div class="mb-3 flex items-baseline justify-between">
			<h2 class="text-sm font-semibold tracking-[0.02em] uppercase">Providers</h2>
			<a class="text-xs text-primary hover:underline" href="/providers">Manage</a>
		</div>
		{#if data.providers.length === 0}
			<p class="border border-dashed border-base-300 px-4 py-6 text-sm text-base-content/50">
				No providers connected. <a class="text-primary hover:underline" href="/providers"
					>Connect one →</a
				>
			</p>
		{:else}
			<ul class="border border-base-300">
				{#each data.providers as p (p.slug)}
					<li
						class="flex items-center justify-between border-b border-base-300 px-4 py-3 last:border-b-0"
					>
						<div>
							<p class="text-sm font-medium">{p.name}</p>
							<p class="text-xs text-base-content/50">synced {relativeTime(p.lastSyncedAt)}</p>
						</div>
						<span
							class="border px-1.5 py-0.5 text-[10px] tracking-wide uppercase {p.status === 'valid'
								? 'border-success/50 text-success'
								: 'border-error/50 text-error'}"
						>
							{p.status}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section>
		<div class="mb-3 flex items-baseline justify-between">
			<h2 class="text-sm font-semibold tracking-[0.02em] uppercase">Recent requests</h2>
			<a class="text-xs text-primary hover:underline" href="/logs">All logs</a>
		</div>
		<div class="overflow-x-auto border border-base-300">
			<table class="table table-sm">
				<thead>
					<tr class="text-[10px] tracking-wider uppercase">
						<th>Model</th><th>Status</th><th class="text-right">Latency</th><th class="text-right"
							>When</th
						>
					</tr>
				</thead>
				<tbody>
					{#each data.recentLogs as log (log.id)}
						<tr>
							<td class="font-mono text-xs">{log.model ?? '—'}</td>
							<td>
								<span class="tabular text-xs {log.ok ? 'text-success' : 'text-error'}">
									{log.statusCode ?? 'ERR'}
								</span>
							</td>
							<td class="tabular text-right text-xs">
								{log.latencyMs != null ? `${log.latencyMs}ms` : '—'}
							</td>
							<td class="text-right text-xs text-base-content/50">{relativeTime(log.createdAt)}</td>
						</tr>
					{:else}
						<tr
							><td colspan="4" class="py-6 text-center text-base-content/40">No requests yet</td
							></tr
						>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
</div>
