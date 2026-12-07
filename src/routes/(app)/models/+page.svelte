<script lang="ts">
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { resultData, resultError } from '$lib/forms';
	import HealthBadge from '$lib/components/HealthBadge.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import { relativeTime, HEALTH_META, type ModelHealth } from '$lib/health';
	import { ArrowUpDown, Check, Copy, Eye, EyeOff, MessagesSquare, Play, Zap } from '@lucide/svelte';

	let { data } = $props();

	type Bulk = { tested: number; alive: number; rate_limited: number; dead: number };
	type Probe = { health: ModelHealth; latencyMs: number | null; error?: string };
	type SortKey = 'ref' | 'health' | 'context' | 'latency' | 'tps' | 'checked';

	type Capability = 'reasoning' | 'toolCall' | 'vision' | 'jsonMode';
	const CAPABILITIES: [Capability, string][] = [
		['reasoning', 'Reasoning'],
		['toolCall', 'Tools'],
		['vision', 'Vision'],
		['jsonMode', 'JSON mode']
	];

	let search = $state('');
	let health = $state<ModelHealth | ''>('');
	let capability = $state<Capability | ''>('');

	const provider = $derived(data.provider);
	const freeOnly = $derived(data.freeOnly);
	const showUntracked = $derived(data.untracked);
	const explicitUntracked = $derived(data.explicitUntracked);

	function navigate(next: { provider?: string; untracked?: boolean; freeOnly?: boolean }) {
		const slug = next.provider ?? provider;
		const onlyFree = next.freeOnly ?? freeOnly;
		const withUntracked =
			next.untracked !== undefined
				? next.untracked
				: next.provider !== undefined
					? slug
						? true
						: explicitUntracked
					: showUntracked;
		const pairs: string[][] = [];
		if (slug) {
			pairs.push(['provider', slug]);
			if (!withUntracked) {
				pairs.push(['untracked', '0']);
			}
		} else if (withUntracked) {
			pairs.push(['untracked', '1']);
		}
		if (!onlyFree) {
			pairs.push(['free', '0']);
		}
		const qs = new URLSearchParams(pairs).toString();
		goto(qs ? `?${qs}` : '?', { keepFocus: true, noScroll: true });
	}
	let bulkRunning = $state('');
	let bulkTracking = $state('');
	let testing = $state<string | null>(null);
	let copiedRef = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(copyTimer));
	let sortKey = $state<SortKey>('ref');
	let sortDir = $state<1 | -1>(1);

	const HEALTH_RANK: Record<string, number> = { alive: 0, rate_limited: 1, untested: 2, dead: 3 };
	const trackedCount = $derived(freeOnly ? data.counts.trackedFree : data.counts.tracked);
	const discoveredCount = $derived(freeOnly ? data.counts.free : data.counts.total);
	const hiddenPaidCount = $derived(Math.max(0, data.counts.total - data.counts.free));
	const hiddenDeadCount = $derived(data.models.filter((m) => m.health === 'dead').length);

	const bulkScopes = $derived<[string, string][]>(
		freeOnly
			? [
					['untested', 'Test untested'],
					['all', 'Test all free']
				]
			: [
					['untested', 'Test untested'],
					['free', 'Test free'],
					['all', 'Test all']
				]
	);

	function toggleSort(key: SortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 1 ? -1 : 1;
		} else {
			sortKey = key;
			sortDir = 1;
		}
	}

	function compareNullableNumber(a: number | null, b: number | null, dir: 1 | -1): number {
		if (a == null && b == null) {
			return 0;
		}
		if (a == null) {
			return 1;
		}
		if (b == null) {
			return -1;
		}
		return (a - b) * dir;
	}

	const filtered = $derived(
		data.models
			.filter((m) => {
				if (freeOnly && !m.isFree) {
					return false;
				}
				if (health) {
					if (m.health !== health) {
						return false;
					}
				} else if (m.health === 'dead') {
					return false;
				}
				if (capability && !m.capabilities?.[capability]) {
					return false;
				}
				if (search && !m.ref.toLowerCase().includes(search.toLowerCase())) {
					return false;
				}
				return true;
			})
			.toSorted((a, b) => {
				const dir = sortDir;
				switch (sortKey) {
					case 'health':
						return ((HEALTH_RANK[a.health] ?? 9) - (HEALTH_RANK[b.health] ?? 9)) * dir;
					case 'context':
						return compareNullableNumber(a.contextLength, b.contextLength, dir);
					case 'latency':
						return compareNullableNumber(a.lastLatencyMs, b.lastLatencyMs, dir);
					case 'tps':
						return compareNullableNumber(a.tokensPerSec, b.tokensPerSec, dir);
					case 'checked':
						return compareNullableNumber(
							a.lastCheckedAt ? new Date(a.lastCheckedAt).getTime() : null,
							b.lastCheckedAt ? new Date(b.lastCheckedAt).getTime() : null,
							dir
						);
					default:
						return a.ref.localeCompare(b.ref) * dir;
				}
			})
	);

	const shownUntrackedInView = $derived(filtered.filter((m) => m.excluded).length);
	const shownTrackedInView = $derived(filtered.filter((m) => !m.excluded).length);

	async function copyRef(ref: string) {
		try {
			await navigator.clipboard.writeText(ref);
			copiedRef = ref;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copiedRef = null), 1500);
		} catch {
			toast.error('Could not copy model ref.');
		}
	}
</script>

<svelte:head><title>Models · model-mondol</title></svelte:head>

<div class="mb-5 flex flex-wrap items-start justify-between gap-3">
	<div>
		<h1 class="text-2xl font-bold tracking-tight">Models</h1>
		<p class="mt-1 text-sm text-base-content/60">
			<span class="tabular">{trackedCount}</span>
			tracked · <span class="tabular">{discoveredCount}</span>
			{freeOnly ? 'free' : 'discovered'}
			{#if freeOnly && hiddenPaidCount > 0}
				· <span class="tabular">{hiddenPaidCount}</span> paid hidden
			{/if}
			{#if !health && hiddenDeadCount > 0}
				· <span class="tabular">{hiddenDeadCount}</span> dead hidden
			{/if}
			· health is recorded every time a model is used
		</p>
	</div>
	{#if data.models.length}
		<div class="join">
			{#each bulkScopes as [scope, label] (scope)}
				<form
					method="POST"
					action="?/testScope"
					class="join-item"
					use:enhance={() => {
						bulkRunning = scope;
						const t = toast.loading(`Testing ${label.toLowerCase()}…`);
						return async ({ update, result }) => {
							bulkRunning = '';
							if (result.type === 'error') {
								toast.error(resultError(result, 'Bulk test failed'), { id: t });
								return;
							}
							await update();
							const b = resultData(result).bulk as Bulk | undefined;
							if (result.type === 'success' && b) {
								toast.success(
									`Tested ${b.tested} · 🟢 ${b.alive}  🟡 ${b.rate_limited}  🔴 ${b.dead}`,
									{
										id: t
									}
								);
							} else {
								toast.error(resultError(result, 'Bulk test failed'), { id: t });
							}
						};
					}}
				>
					<input type="hidden" name="scope" value={scope} />
					<input type="hidden" name="provider" value={provider} />
					<input type="hidden" name="freeOnly" value={String(freeOnly)} />
					<button class="btn join-item btn-sm" disabled={bulkRunning !== ''}>
						{#if bulkRunning === scope}
							<span class="loading loading-xs loading-spinner"></span>
						{:else}
							<Zap class="h-3.5 w-3.5" />
						{/if}
						{label}
					</button>
				</form>
			{/each}
		</div>
	{/if}
</div>

{#if !data.hasAnyModels && !provider}
	<EmptyState
		title="No models yet"
		description="Connect a provider — its models are discovered automatically and listed here with health and context length."
		actionLabel="Connect a provider"
		actionHref="/providers"
	/>
{:else}
	<div class="mb-4 flex flex-wrap items-end gap-3">
		<input bind:value={search} placeholder="Search…" class="input-bordered input w-56 input-sm" />
		<select
			value={provider}
			onchange={(e) => navigate({ provider: e.currentTarget.value })}
			class="select-bordered select select-sm"
		>
			<option value="">All providers</option>
			{#each data.providers as p (p)}<option value={p}>{p}</option>{/each}
		</select>
		<select bind:value={health} class="select-bordered select select-sm">
			<option value="">Active (hide dead)</option>
			{#each Object.entries(HEALTH_META) as [key, meta] (key)}
				<option value={key}>{meta.emoji} {meta.label}</option>
			{/each}
		</select>
		<select bind:value={capability} class="select-bordered select select-sm">
			<option value="">Any capability</option>
			{#each CAPABILITIES as [key, label] (key)}
				<option value={key}>{label}</option>
			{/each}
		</select>
		<label class="label cursor-pointer gap-2">
			<input
				checked={freeOnly}
				onchange={(e) => navigate({ freeOnly: e.currentTarget.checked })}
				type="checkbox"
				class="checkbox checkbox-sm"
			/>
			<span class="label-text">Free only</span>
		</label>
		<label class="label cursor-pointer gap-2">
			<input
				checked={showUntracked}
				onchange={(e) => navigate({ untracked: e.currentTarget.checked })}
				type="checkbox"
				class="checkbox checkbox-sm"
			/>
			<span class="label-text">Show untracked</span>
		</label>
		<span class="tabular ml-auto text-sm text-base-content/50">{filtered.length} shown</span>
	</div>

	{#if data.truncated}
		<div class="mb-3 border border-base-300 bg-base-200 px-3 py-2 text-xs text-base-content/70">
			Showing the first <span class="tabular">{data.rowLimit}</span> rows of
			<span class="tabular">{discoveredCount}</span>. Pick a provider to narrow the list.
		</div>
	{/if}

	{#if provider || showUntracked}
		<div
			class="mb-3 flex flex-wrap items-center gap-3 border border-base-300 bg-base-200 px-3 py-2 text-xs"
		>
			<span class="text-base-content/60">
				<span class="tabular">{shownTrackedInView}</span> tracked ·
				<span class="tabular">{shownUntrackedInView}</span> untracked in view
			</span>
			<div class="ml-auto flex gap-1">
				{#each [['track', false, 'Track all shown'], ['untrack', true, 'Untrack all shown']] as [k, exc, label] (k)}
					<form
						method="POST"
						action="?/setExcluded"
						use:enhance={() => {
							bulkTracking = String(k);
							return async ({ update, result }) => {
								await update();
								bulkTracking = '';
								if (result.type === 'success') {
									const r = resultData(result).setExcluded as
										{ changed: number; excluded: boolean } | undefined;
									if (r) {
										toast.success(
											`${r.changed} ${r.changed === 1 ? 'model' : 'models'} ${r.excluded ? 'untracked' : 'tracked'}`
										);
									}
								} else {
									toast.error(resultError(result, 'Update failed'));
								}
							};
						}}
					>
						<input type="hidden" name="excluded" value={String(exc)} />
						{#each filtered as m (m.ref)}
							<input type="hidden" name="ref" value={m.ref} />
						{/each}
						<button class="btn btn-xs" disabled={bulkTracking !== '' || filtered.length === 0}>
							{#if bulkTracking === k}
								<span class="loading loading-xs loading-spinner"></span>
							{/if}
							{label}
						</button>
					</form>
				{/each}
			</div>
		</div>
	{/if}

	{#snippet sortable(key: SortKey, label: string, right = false)}
		<th class={right ? 'text-right' : ''}>
			<button
				class="inline-flex items-center gap-1 hover:text-base-content {sortKey === key
					? 'text-base-content'
					: ''}"
				onclick={() => toggleSort(key)}
			>
				{label}<ArrowUpDown class="h-3 w-3 opacity-50" />
			</button>
		</th>
	{/snippet}

	<div class="overflow-x-auto border border-base-300">
		<table class="table table-sm">
			<thead>
				<tr class="text-[10px] tracking-wider uppercase">
					<th></th>
					{@render sortable('ref', 'Model')}
					{@render sortable('health', 'Health')}
					{@render sortable('context', 'Context', true)}
					{@render sortable('latency', 'Latency', true)}
					{@render sortable('tps', 'Tok/s', true)}
					{@render sortable('checked', 'Checked')}
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each filtered as m (m.ref)}
					<tr class={m.missing || m.excluded ? 'opacity-45' : ''}>
						<td class="w-8">
							<form
								method="POST"
								action="?/setExcluded"
								use:enhance={() => {
									const ref = m.ref;
									return async ({ update, result }) => {
										if (result.type === 'error') {
											toast.error(resultError(result, 'Update failed'));
											return;
										}
										await update();
										if (result.type === 'success') {
											const r = resultData(result).setExcluded as { excluded: boolean } | undefined;
											if (r) {
												toast.success(ref + (r.excluded ? ' untracked' : ' tracked'));
											}
										} else {
											toast.error(resultError(result, 'Update failed'));
										}
									};
								}}
							>
								<input type="hidden" name="ref" value={m.ref} />
								<input type="hidden" name="excluded" value={String(!m.excluded)} />
								<button
									class="btn btn-ghost btn-xs {m.excluded
										? 'text-base-content/30'
										: 'text-primary'}"
									title={m.excluded ? 'Track this model' : 'Untrack (hide + skip health checks)'}
								>
									{#if m.excluded}<EyeOff class="h-3.5 w-3.5" />{:else}<Eye
											class="h-3.5 w-3.5"
										/>{/if}
								</button>
							</form>
						</td>
						<td>
							<span class="group inline-flex items-center gap-1.5">
								<span class="font-mono text-xs" class:line-through={m.missing}>{m.ref}</span>
								<button
									class="text-base-content/30 opacity-0 transition group-hover:opacity-100 hover:text-base-content"
									onclick={() => copyRef(m.ref)}
									title="Copy model ref"
								>
									{#if copiedRef === m.ref}<Check class="h-3 w-3" />{:else}<Copy
											class="h-3 w-3"
										/>{/if}
								</button>
							</span>
							{#if m.isFree}<span class="ml-1 border px-1 text-[10px] tracking-wide uppercase"
									>free</span
								>{/if}
							{#if m.capabilities?.reasoning}<span class="ml-1 border px-1 text-[10px]">reason</span
								>{/if}
							{#if m.capabilities?.toolCall}<span class="ml-1 border px-1 text-[10px]">tools</span
								>{/if}
							{#if m.capabilities?.vision}<span class="ml-1 border px-1 text-[10px]">vision</span
								>{/if}
							{#if m.capabilities?.jsonMode}<span class="ml-1 border px-1 text-[10px]">json</span
								>{/if}
						</td>
						<td><HealthBadge health={m.health} size="xs" /></td>
						<td class="tabular text-right">{m.contextLength?.toLocaleString() ?? '—'}</td>
						<td class="tabular text-right">
							{m.lastLatencyMs != null ? `${m.lastLatencyMs}ms` : '—'}
						</td>
						<td class="tabular text-right">
							{m.tokensPerSec ? Math.round(m.tokensPerSec) : '—'}
						</td>
						<td class="text-xs text-base-content/55">{relativeTime(m.lastCheckedAt)}</td>
						<td class="text-right whitespace-nowrap">
							{#if m.missing || m.excluded || m.health === 'dead'}
								<span
									class="btn btn-disabled pointer-events-none btn-ghost btn-xs"
									aria-disabled="true"
									title="Unavailable in chat"
								>
									<MessagesSquare class="h-3.5 w-3.5" />
								</span>
							{:else}
								<a
									href="/chat?model={encodeURIComponent(m.ref)}"
									class="btn btn-ghost btn-xs"
									title="Try in chat"
								>
									<MessagesSquare class="h-3.5 w-3.5" />
								</a>
							{/if}
							<form
								method="POST"
								action="?/test"
								class="inline"
								use:enhance={() => {
									const ref = m.ref;
									testing = ref;
									return async ({ update, result }) => {
										testing = null;
										if (result.type === 'error') {
											toast.error(resultError(result, `${ref} test failed`));
											return;
										}
										await update();
										const r = resultData(result).tested as Probe | undefined;
										if (result.type === 'success' && r) {
											if (r.health === 'alive') {
												toast.success(`${ref} 🟢 ${r.latencyMs}ms`);
											} else if (r.health === 'rate_limited') {
												toast.warning(`${ref} 🟡 rate limited`);
											} else {
												toast.error(`${ref} 🔴 ${r.error ?? 'failed'}`);
											}
										} else {
											toast.error(resultError(result, `${ref} test failed`));
										}
									};
								}}
							>
								<input type="hidden" name="ref" value={m.ref} />
								<button
									class="btn btn-ghost btn-xs"
									disabled={m.missing || m.excluded || testing !== null}
									title="Send a test request"
								>
									{#if testing === m.ref}
										<span class="loading loading-xs loading-spinner"></span>
									{:else}
										<Play class="h-3.5 w-3.5" />
									{/if}
								</button>
							</form>
						</td>
					</tr>
				{:else}
					<tr>
						<td colspan="8" class="py-6 text-center text-base-content/40">
							{#if freeOnly && data.counts.free === 0 && data.counts.total > 0}
								No free models detected ({data.counts.total} paid or unpriced hidden — uncheck “Free only”
								to view).
							{:else if !health && hiddenDeadCount > 0 && data.models.length === hiddenDeadCount}
								All {hiddenDeadCount} models are dead and hidden — click “Test all free” or Sync to re-check
								them.
							{:else if freeOnly && data.counts.trackedFree === 0 && data.counts.free > 0 && !showUntracked}
								All {data.counts.free} free models are untracked — check “Show untracked” to re-enable.
							{:else}
								No models match.
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
