<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { toast } from 'svelte-sonner';
	import { resultData, resultError } from '$lib/forms';
	import { HEALTH_META } from '$lib/health';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import { ArrowDown, ArrowUp, Check, Copy, GitFork, Plus, Trash2 } from '@lucide/svelte';

	let { data } = $props();

	let name = $state('');
	let creating = $state(false);
	let copied = $state<string | null>(null);
	const addRef = $state<Record<string, string>>({});

	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		copied = text;
		setTimeout(() => (copied = null), 1500);
	}

	const onStrategy =
		(comboName: string): SubmitFunction =>
		() =>
		async ({ update, result }) => {
			if (result.type === 'error') {
				toast.error(resultError(result));
				return;
			}
			await update();
			if (result.type === 'success') {
				toast.success(`${comboName}: routing updated`);
			} else if (result.type === 'failure') {
				toast.error(resultError(result));
			}
		};

	const onMove: SubmitFunction =
		() =>
		async ({ update, result }) => {
			if (result.type === 'error') {
				toast.error(resultError(result));
				return;
			}
			await update();
			if (result.type === 'failure') {
				toast.error(resultError(result));
			}
		};
</script>

<svelte:head><title>Combos · model-mondol</title></svelte:head>

<div class="mb-8 flex items-start justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold tracking-tight">Combos</h1>
		<p class="mt-1 max-w-xl text-sm text-base-content/60">
			A named fallback chain. Address it as <code class="bg-base-200 px-1">combo/&lt;name&gt;</code>
			in the <code class="bg-base-200 px-1">model</code> field. The gateway tries each target in
			order, skipping any that is dead, locked, rate-limited or on an open circuit, and fails over
			on a 429 / 5xx / network error (max 3 attempts). <span class="font-medium">Round-robin</span>
			rotates which target leads on each call.
		</p>
	</div>
	<form
		method="POST"
		action="?/create"
		use:enhance={() => {
			creating = true;
			return async ({ update, result }) => {
				creating = false;
				if (result.type === 'error') {
					toast.error(resultError(result));
					return;
				}
				await update({ reset: true });
				if (result.type === 'success') {
					name = '';
					toast.success(`Combo "${resultData(result).created}" created`);
				} else if (result.type === 'failure') {
					toast.error(resultError(result));
				}
			};
		}}
		class="flex shrink-0 gap-2"
	>
		<input
			name="name"
			bind:value={name}
			required
			placeholder="fast-lane"
			class="input-bordered input w-40 input-sm"
		/>
		<button class="btn btn-primary btn-sm" disabled={creating}>
			<Plus class="h-4 w-4" /> New combo
		</button>
	</form>
</div>

{#if data.combos.length === 0}
	<EmptyState
		title="No combos yet"
		description="Create one, add a couple of models as targets, then point an agent at combo/<name>."
	/>
{:else}
	<div class="space-y-4">
		{#each data.combos as combo (combo.id)}
			<div class="border border-base-300">
				<div class="flex items-center justify-between gap-3 border-b border-base-300 px-4 py-3">
					<div class="flex items-center gap-2">
						<GitFork class="h-4 w-4 text-base-content/40" />
						<span class="font-mono text-sm">combo/{combo.name}</span>
						<button
							class="text-base-content/30 hover:text-base-content"
							onclick={() => copy(`combo/${combo.name}`)}
							title="Copy"
						>
							{#if copied === `combo/${combo.name}`}<Check class="h-3.5 w-3.5" />{:else}<Copy
									class="h-3.5 w-3.5"
								/>{/if}
						</button>
						<form method="POST" action="?/setStrategy" use:enhance={onStrategy(combo.name)}>
							<input type="hidden" name="id" value={combo.id} />
							<select
								name="strategy"
								value={combo.strategy}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
								class="select-bordered select select-xs"
								title={data.strategies.find((s) => s.value === combo.strategy)?.hint ?? ''}
							>
								{#each data.strategies as s (s.value)}
									<option value={s.value}>{s.label}</option>
								{/each}
								{#if !data.strategies.some((s) => s.value === combo.strategy)}
									<option value={combo.strategy}>{combo.strategy}</option>
								{/if}
							</select>
						</form>
					</div>
					<form
						method="POST"
						action="?/delete"
						use:enhance={({ cancel }) => {
							if (!confirm(`Delete combo "${combo.name}"?`)) {
								cancel();
								return;
							}
							return async ({ result, update }) => {
								await update();
								if (result.type === 'success') {
									toast.success(`Combo "${combo.name}" deleted`);
								} else if (result.type === 'failure') {
									toast.error(resultError(result));
								}
							};
						}}
					>
						<input type="hidden" name="id" value={combo.id} />
						<button class="btn btn-ghost text-error btn-xs"><Trash2 class="h-3.5 w-3.5" /></button>
					</form>
				</div>

				{#if combo.targets.length === 0}
					<p class="px-4 py-4 text-sm text-base-content/50">No targets yet — add a model below.</p>
				{:else}
					<ol class="divide-y divide-base-300">
						{#each combo.targets as target, i (target.id)}
							<li
								class="flex items-center gap-3 px-4 py-2.5 text-sm {target.eligible
									? ''
									: 'opacity-55'}"
							>
								<span class="tabular w-5 text-xs text-base-content/40">{i + 1}</span>
								{#if target.eligible}
									<span
										class="h-2 w-2 shrink-0 {HEALTH_META[
											target.health === 'unknown' ? 'untested' : target.health
										].dot}"
										title={target.health}
									></span>
								{:else}
									<span class="h-2 w-2 shrink-0 bg-error" title={target.blockedReason}></span>
								{/if}
								<span class="font-mono text-xs {target.eligible ? '' : 'text-base-content/50'}">
									{target.ref}
								</span>
								{#if target.blockedReason}
									<span class="text-[10px] tracking-wide text-error uppercase">
										skipped · {target.blockedReason}
									</span>
								{/if}
								<div class="ml-auto flex items-center gap-1">
									<form method="POST" action="?/move" use:enhance={onMove}>
										<input type="hidden" name="id" value={target.id} />
										<input type="hidden" name="dir" value="up" />
										<button class="btn btn-ghost btn-xs" disabled={i === 0} title="Move up">
											<ArrowUp class="h-3.5 w-3.5" />
										</button>
									</form>
									<form method="POST" action="?/move" use:enhance={onMove}>
										<input type="hidden" name="id" value={target.id} />
										<input type="hidden" name="dir" value="down" />
										<button
											class="btn btn-ghost btn-xs"
											disabled={i === combo.targets.length - 1}
											title="Move down"
										>
											<ArrowDown class="h-3.5 w-3.5" />
										</button>
									</form>
									<form
										method="POST"
										action="?/removeTarget"
										use:enhance={() =>
											async ({ result, update }) => {
												await update();
												if (result.type === 'success') {
													toast.success(`${target.ref} removed`);
												} else if (result.type === 'failure') {
													toast.error(resultError(result));
												}
											}}
									>
										<input type="hidden" name="id" value={target.id} />
										<button class="btn btn-ghost text-error btn-xs" title="Remove">
											<Trash2 class="h-3.5 w-3.5" />
										</button>
									</form>
								</div>
							</li>
						{/each}
					</ol>
				{/if}

				<form
					method="POST"
					action="?/addTarget"
					use:enhance={() =>
						async ({ update, result }) => {
							await update();
							if (result.type === 'success') {
								addRef[combo.id] = '';
								toast.success('Target added');
							} else if (result.type === 'failure') {
								toast.error(resultError(result));
							}
						}}
					class="flex items-center gap-2 border-t border-base-300 px-4 py-3"
				>
					<input type="hidden" name="comboId" value={combo.id} />
					<select
						name="ref"
						bind:value={addRef[combo.id]}
						class="select-bordered select max-w-xs flex-1 select-sm"
					>
						<option value="">Add a model…</option>
						{#each data.models as m (m.ref)}
							<option value={m.ref}>{m.ref}</option>
						{/each}
					</select>
					<button class="btn btn-sm" disabled={!addRef[combo.id]}>
						<Plus class="h-3.5 w-3.5" /> Add target
					</button>
				</form>
			</div>
		{/each}
	</div>
{/if}
