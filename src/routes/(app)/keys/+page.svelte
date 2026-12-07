<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { resultError } from '$lib/forms';
	import { formatCountdown, formatTokens, relativeTime } from '$lib/health';
	import CodeSnippet from '$lib/components/CodeSnippet.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import { Check, Copy, Gauge, KeyRound, ShieldCheck, Trash2 } from '@lucide/svelte';

	let { data } = $props();

	type Key = (typeof data.keys)[number];
	let createDialog = $state<HTMLDialogElement>();
	let createForm = $state<HTMLFormElement>();
	let revealDialog = $state<HTMLDialogElement>();
	let limitsDialog = $state<HTMLDialogElement>();
	let aclDialog = $state<HTMLDialogElement>();
	let limitKey = $state<Key | null>(null);
	let aclKey = $state<Key | null>(null);
	let copied = $state(false);
	let revealed = $state<string | null>(null);

	function openLimits(k: Key) {
		limitKey = k;
		limitsDialog?.showModal();
	}

	function openAcl(k: Key) {
		aclKey = k;
		aclDialog?.showModal();
	}

	const hasAcl = (k: Key) =>
		(k.allowedProviders?.length ?? 0) > 0 ||
		(k.allowedModels?.length ?? 0) > 0 ||
		(k.allowedCombos?.length ?? 0) > 0;

	const hasLimit = (k: Key) => k.limits.rpm != null || k.limits.tpm != null || k.expiresAt != null;

	const isExpired = (k: Key) =>
		k.expiresAt != null && new Date(k.expiresAt).getTime() <= Date.now();

	function toDateInput(d: Date | string | null): string {
		if (!d) {
			return '';
		}
		const dt = new Date(d);
		if (Number.isNaN(dt.getTime())) {
			return '';
		}
		const p = (n: number) => String(n).padStart(2, '0');
		return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
	}

	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		copied = true;
		toast.success('Key copied to clipboard');
		setTimeout(() => (copied = false), 1500);
	}
</script>

<svelte:head><title>API Keys · model-mondol</title></svelte:head>

<div class="mb-8 flex items-start justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold tracking-tight">Virtual API keys</h1>
		<p class="mt-1 max-w-xl text-sm text-base-content/60">
			Point your agent at <code class="bg-base-200 px-1">{data.baseUrl}</code> with a
			<code class="bg-base-200 px-1">gw-sk-</code> key. Real provider keys stay hidden.
		</p>
	</div>
	<button class="btn shrink-0 btn-primary btn-sm" onclick={() => createDialog?.showModal()}>
		<KeyRound class="h-4 w-4" /> New key
	</button>
</div>

{#if data.keys.length === 0}
	<EmptyState
		title="No keys yet"
		description="Create a virtual key to connect your agent code, scripts, or an OpenAI SDK to the gateway."
		actionLabel="Create your first key"
		onAction={() => createDialog?.showModal()}
	/>
{:else}
	<div class="overflow-x-auto border border-base-300">
		<table class="table">
			<thead>
				<tr class="text-[10px] tracking-wider uppercase">
					<th>Name</th><th>Key</th><th>Providers</th><th class="text-right">Usage</th><th
						>Last used</th
					><th>State</th><th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.keys as k (k.id)}
					<tr>
						<td class="font-medium">{k.name}</td>
						<td class="font-mono text-xs">gw-sk-····{k.keyLast4}</td>
						<td class="text-xs text-base-content/60">{k.allowedProviders?.join(', ') ?? 'all'}</td>
						<td class="tabular text-right text-xs text-base-content/60">
							{#if k.requests}
								{k.requests.toLocaleString()} req · {formatTokens(k.tokens)} tok
							{:else}
								—
							{/if}
						</td>
						<td class="text-xs text-base-content/60">{relativeTime(k.lastUsedAt)}</td>
						<td>
							<form
								method="POST"
								action="?/toggle"
								use:enhance={() => {
									const name = k.name;
									const willDisable = !k.disabled;
									return async ({ result, update }) => {
										await update();
										if (result.type === 'success') {
											toast.success(`${name} ${willDisable ? 'disabled' : 'enabled'}`);
										} else if (result.type === 'failure') {
											toast.error(resultError(result));
										}
									};
								}}
							>
								<input type="hidden" name="id" value={k.id} />
								<input type="hidden" name="disabled" value={(!k.disabled).toString()} />
								<button
									class="border px-1.5 py-0.5 text-[10px] tracking-wide uppercase {k.disabled
										? 'border-error/50 text-error'
										: 'border-success/50 text-success'}"
								>
									{k.disabled ? 'disabled' : 'active'}
								</button>
							</form>
							{#if k.expiresAt}
								<div
									class="mt-1 text-[10px] tracking-wide uppercase {isExpired(k)
										? 'text-error'
										: 'text-base-content/50'}"
								>
									{isExpired(k)
										? `expired ${relativeTime(k.expiresAt)}`
										: `expires in ${formatCountdown(k.expiresAt)}`}
								</div>
							{/if}
						</td>
						<td class="text-right whitespace-nowrap">
							<button
								class="btn btn-ghost btn-xs {hasAcl(k) ? 'text-primary' : ''}"
								title="Access control"
								onclick={() => openAcl(k)}
							>
								<ShieldCheck class="h-4 w-4" />
							</button>
							<button
								class="btn btn-ghost btn-xs {hasLimit(k) ? 'text-primary' : ''}"
								title="Rate limits & expiry"
								onclick={() => openLimits(k)}
							>
								<Gauge class="h-4 w-4" />
							</button>
							<form
								method="POST"
								action="?/delete"
								class="inline"
								use:enhance={({ cancel }) => {
									if (!confirm(`Delete key "${k.name}"? Agents using it stop working.`)) {
										cancel();
										return;
									}
									return async ({ result, update }) => {
										await update();
										if (result.type === 'success') {
											toast.success(`Key "${k.name}" deleted`);
										} else if (result.type === 'failure') {
											toast.error(resultError(result));
										}
									};
								}}
							>
								<input type="hidden" name="id" value={k.id} />
								<button class="btn btn-ghost text-error btn-xs"><Trash2 class="h-4 w-4" /></button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<div class="mt-10">
	<h2 class="mb-3 text-sm font-semibold tracking-[0.02em] uppercase">Quick start</h2>
	<CodeSnippet baseUrl={data.baseUrl} model={data.sampleModel} />
</div>

<dialog bind:this={createDialog} class="modal" onclose={() => createForm?.reset()}>
	<div class="modal-box border border-base-300">
		<h3 class="text-lg font-bold tracking-tight">New virtual key</h3>
		<form
			bind:this={createForm}
			method="POST"
			action="?/create"
			use:enhance={() =>
				async ({ result, update }) => {
					if (result.type === 'failure' || result.type === 'error') {
						toast.error(resultError(result));
						return;
					}
					await update({ reset: true });
					createDialog?.close();
					if (result.type === 'success' && result.data?.created) {
						revealed = String(result.data.created);
						revealDialog?.showModal();
					}
				}}
		>
			<label class="form-control mt-4 w-full">
				<span class="label-text mb-1">Name</span>
				<input name="name" required placeholder="my-agent" class="input-bordered input w-full" />
			</label>
			{@render aclFields(null)}
			<div class="mt-4">
				<span class="label-text">
					Rate limits & expiry <span class="opacity-50">(optional, blank = unlimited)</span>
				</span>
				{@render limitFields(null, null)}
			</div>
			<div class="modal-action">
				<button type="button" class="btn btn-ghost" onclick={() => createDialog?.close()}>
					Cancel
				</button>
				<button class="btn btn-primary">Create</button>
			</div>
		</form>
	</div>
	<form method="dialog" class="modal-backdrop"><button>close</button></form>
</dialog>

{#snippet aclFields(k: Key | null)}
	<div class="mt-4">
		<span class="label-text"
			>Restrict to providers <span class="opacity-50">(blank = all)</span></span
		>
		{#if data.providers.length}
			<div class="mt-2 flex flex-wrap gap-3">
				{#each data.providers as provider (provider.slug)}
					<label class="label cursor-pointer gap-1.5">
						<input
							type="checkbox"
							name="providers"
							value={provider.slug}
							checked={k?.allowedProviders?.includes(provider.slug) ?? false}
							class="checkbox checkbox-xs"
						/>
						<span class="label-text text-sm">{provider.name}</span>
					</label>
				{/each}
			</div>
		{:else}
			<p class="mt-2 text-sm text-base-content/50">No providers connected yet.</p>
		{/if}
	</div>
	<label class="form-control mt-4 w-full">
		<span class="label-text">
			Restrict to models <span class="opacity-50">(one ref per line, blank = all)</span>
		</span>
		<textarea
			name="models"
			rows="2"
			placeholder="openrouter/openai/gpt-4.1-nano"
			class="textarea-bordered textarea mt-1 w-full font-mono text-xs"
			value={k?.allowedModels?.join('\n') ?? ''}></textarea>
	</label>
	{#if data.comboNames.length}
		<div class="mt-4">
			<span class="label-text"
				>Restrict to combos <span class="opacity-50">(blank = all)</span></span
			>
			<div class="mt-2 flex flex-wrap gap-3">
				{#each data.comboNames as name (name)}
					<label class="label cursor-pointer gap-1.5">
						<input
							type="checkbox"
							name="combos"
							value={name}
							checked={k?.allowedCombos?.includes(name) ?? false}
							class="checkbox checkbox-xs"
						/>
						<span class="label-text font-mono text-xs">combo/{name}</span>
					</label>
				{/each}
			</div>
		</div>
	{/if}
{/snippet}

{#snippet limitFields(l: Key['limits'] | null, exp: Date | string | null)}
	<div class="mt-2 grid grid-cols-2 gap-3">
		<label class="form-control">
			<span class="label-text mb-1 text-xs">Requests / min</span>
			<input
				name="rpm"
				type="number"
				min="1"
				value={l?.rpm ?? ''}
				class="input-bordered tabular input input-sm"
			/>
		</label>
		<label class="form-control">
			<span class="label-text mb-1 text-xs">Tokens / min</span>
			<input
				name="tpm"
				type="number"
				min="1"
				value={l?.tpm ?? ''}
				class="input-bordered tabular input input-sm"
			/>
		</label>
		<label class="form-control col-span-2">
			<span class="label-text mb-1 text-xs">Expires on</span>
			<input
				name="expiresAt"
				type="date"
				value={toDateInput(exp)}
				class="input-bordered tabular input input-sm"
			/>
			<span class="label-text mt-1 text-[11px] text-base-content/50">
				Blank = never. After this date the key is rejected like a disabled one (401).
			</span>
		</label>
	</div>
{/snippet}

<dialog bind:this={limitsDialog} class="modal" onclose={() => (limitKey = null)}>
	<div class="modal-box border border-base-300">
		{#if limitKey}
			{#key limitKey.id}
				<h3 class="text-lg font-bold tracking-tight">Rate limits & expiry · {limitKey.name}</h3>
				<p class="mt-1 text-xs text-base-content/50">
					Over a per-minute rate → <code class="bg-base-200 px-1">429</code> with
					<code class="bg-base-200 px-1">Retry-After</code>.
				</p>
				<form
					method="POST"
					action="?/setLimits"
					use:enhance={() => {
						const name = limitKey?.name ?? '';
						return async ({ update, result }) => {
							if (result.type === 'error') {
								toast.error(resultError(result));
								return;
							}
							await update();
							if (result.type === 'success') {
								toast.success(`${name} limits saved`);
								limitsDialog?.close();
							} else if (result.type === 'failure') {
								toast.error(resultError(result));
							}
						};
					}}
				>
					<input type="hidden" name="id" value={limitKey.id} />
					{@render limitFields(limitKey.limits, limitKey.expiresAt)}
					<div class="modal-action">
						<button type="button" class="btn btn-ghost" onclick={() => limitsDialog?.close()}>
							Cancel
						</button>
						<button class="btn btn-primary btn-sm">Save</button>
					</div>
				</form>
			{/key}
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop"><button>close</button></form>
</dialog>

<dialog bind:this={aclDialog} class="modal" onclose={() => (aclKey = null)}>
	<div class="modal-box border border-base-300">
		{#if aclKey}
			{#key aclKey.id}
				<h3 class="text-lg font-bold tracking-tight">Access control · {aclKey.name}</h3>
				<p class="mt-1 text-xs text-base-content/50">
					Each list is tri-state — leave it blank to allow everything. Over any rule the request
					gets a
					<code class="bg-base-200 px-1">403 permission_error</code> and the model / combo is hidden
					from <code class="bg-base-200 px-1">/v1/models</code>.
				</p>
				<form
					method="POST"
					action="?/setAcl"
					use:enhance={() => {
						const name = aclKey?.name ?? '';
						return async ({ update, result }) => {
							if (result.type === 'error') {
								toast.error(resultError(result));
								return;
							}
							await update();
							if (result.type === 'success') {
								toast.success(`${name} access saved`);
								aclDialog?.close();
							} else if (result.type === 'failure') {
								toast.error(resultError(result));
							}
						};
					}}
				>
					<input type="hidden" name="id" value={aclKey.id} />
					{@render aclFields(aclKey)}
					<div class="modal-action">
						<button type="button" class="btn btn-ghost" onclick={() => aclDialog?.close()}>
							Cancel
						</button>
						<button class="btn btn-primary btn-sm">Save</button>
					</div>
				</form>
			{/key}
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop"><button>close</button></form>
</dialog>

<dialog bind:this={revealDialog} class="modal">
	<div class="modal-box max-w-2xl border border-base-300">
		<h3 class="text-lg font-bold tracking-tight">Copy your key now</h3>
		<p class="mt-1 text-sm text-base-content/60">This is the only time the full key is shown.</p>
		<div class="join mt-4 w-full">
			<input
				readonly
				value={revealed ?? ''}
				class="input-bordered input join-item w-full font-mono text-sm"
			/>
			<button class="btn join-item" onclick={() => revealed && copy(revealed)}>
				{#if copied}<Check class="h-4 w-4" />{:else}<Copy class="h-4 w-4" />{/if}
				{copied ? 'Copied' : 'Copy'}
			</button>
		</div>

		<p class="mt-6 mb-2 text-[10px] tracking-wider text-base-content/40 uppercase">
			Drop this into your agent
		</p>
		<CodeSnippet baseUrl={data.baseUrl} apiKey={revealed ?? 'gw-sk-…'} model={data.sampleModel} />

		<div class="modal-action">
			<form method="dialog">
				<button class="btn btn-primary" onclick={() => (revealed = null)}>Done</button>
			</form>
		</div>
	</div>
</dialog>
