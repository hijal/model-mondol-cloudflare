<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { resultData, resultError } from '$lib/forms';
	import { formatCountdown, relativeTime } from '$lib/health';
	import { ExternalLink, Plug, Plus, RefreshCw, SlidersHorizontal, Trash2 } from '@lucide/svelte';

	let { data } = $props();

	type Prov = { slug: string; name: string; keysUrl: string; baseUrl: string };

	let dialog = $state<HTMLDialogElement>();
	let confirmDialog = $state<HTMLDialogElement>();
	let active = $state<Prov | null>(null);
	let mode = $state<'preset' | 'custom'>('preset');
	let confirmSlug = $state('');
	let confirmName = $state('');
	let confirmType = $state<'disconnect' | 'removeKey'>('disconnect');
	let removeKeyId = $state('');
	let removeKeyLast4 = $state('');
	let removeKeySlug = $state('');
	let phase = $state<'key' | 'result'>('key');
	let connectRes = $state<{ total: number; free: number; tracked: number; scope: string } | null>(
		null
	);
	let submitting = $state(false);
	let scopeBusy = $state(false);
	let dialogNonce = $state(0);

	const SLUG_PATTERN = '[a-z0-9][a-z0-9_-]{0,39}';
	const SCOPE_LABEL: Record<string, string> = {
		all: 'All models',
		free: 'Free only',
		selected: 'Custom'
	};

	function openConnect(p: Prov) {
		mode = 'preset';
		active = p;
		phase = 'key';
		connectRes = null;
		dialogNonce++;
		dialog?.showModal();
	}

	function openCustom() {
		mode = 'custom';
		active = null;
		phase = 'key';
		connectRes = null;
		dialogNonce++;
		dialog?.showModal();
	}

	const connectEnhance: SubmitFunction = () => {
		submitting = true;
		return async ({ update, result }) => {
			submitting = false;
			if (result.type === 'error') {
				toast.error(resultError(result, 'Could not connect'));
				return;
			}
			await update({ reset: false });
			if (result.type === 'success') {
				const d = resultData(result);
				if (mode === 'custom') {
					active = {
						slug: String(d.slug ?? ''),
						name: String(d.name ?? d.slug ?? ''),
						keysUrl: '',
						baseUrl: ''
					};
				}
				connectRes = {
					total: Number(d.total ?? d.discovered ?? 0),
					free: Number(d.free ?? 0),
					tracked: Number(d.tracked ?? 0),
					scope: String(d.scope ?? 'all')
				};
				phase = 'result';
			} else if (result.type === 'failure') {
				toast.error(resultError(result, 'Could not connect'));
			}
		};
	};

	function openDisconnect(slug: string, name: string) {
		confirmType = 'disconnect';
		confirmSlug = slug;
		confirmName = name;
		confirmDialog?.showModal();
	}

	function openRemoveKey(slug: string, id: string, last4: string) {
		confirmType = 'removeKey';
		removeKeySlug = slug;
		removeKeyId = id;
		removeKeyLast4 = last4;
		confirmDialog?.showModal();
	}

	function finishConnect() {
		dialog?.close();
		phase = 'key';
		connectRes = null;
		invalidateAll();
	}
</script>

<svelte:head><title>Providers · model-mondol</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">Providers</h1>
<p class="mt-1 mb-8 max-w-xl text-sm text-base-content/60">
	Connect an API key once. It is AES-256-GCM encrypted at rest and never shown again.
</p>

{#if data.connected.length}
	<h2 class="mb-3 text-sm font-semibold tracking-[0.02em] uppercase">Connected</h2>
	<div class="mb-12 grid border-t border-l border-base-300 sm:grid-cols-2 xl:grid-cols-3">
		{#each data.connected as p (p.slug)}
			<div class="flex flex-col gap-3 border-r border-b border-base-300 p-4">
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<h3 class="font-semibold tracking-tight">{p.name}</h3>
						<p class="truncate font-mono text-xs text-base-content/45">{p.baseUrl}</p>
					</div>
					<div class="flex shrink-0 flex-col items-end gap-1">
						{#if p.custom}
							<span
								class="border border-base-300 px-1.5 py-0.5 text-[10px] tracking-wide text-base-content/50 uppercase"
							>
								custom
							</span>
						{/if}
						<span
							class="border px-1.5 py-0.5 text-[10px] tracking-wide uppercase {p.status === 'valid'
								? 'border-success/50 text-success'
								: 'border-error/50 text-error'}"
						>
							{p.status}
						</span>
						{#if p.blocked}
							<span
								class="border border-warning/50 px-1.5 py-0.5 text-[10px] tracking-wide text-warning uppercase"
							>
								{p.blocked}
							</span>
						{/if}
					</div>
				</div>

				<div class="flex-1 space-y-0.5 text-xs text-base-content/60">
					<p>
						<span class="tabular text-base-content/80">{p.trackedModels}</span>
						of {p.totalModels} models tracked
						{#if p.freeModels}· {p.freeModels} free{/if}
					</p>
					<p class="flex items-center gap-1.5">
						<SlidersHorizontal class="h-3 w-3" />
						{SCOPE_LABEL[p.importScope ?? 'all']}
						<a class="text-primary hover:underline" href="/models?provider={p.slug}">Manage</a>
					</p>
					<p>synced {relativeTime(p.lastSyncedAt)}</p>
				</div>

				<div class="space-y-1 border-t border-base-300 pt-2">
					{#each p.connections as c (c.id)}
						<div class="flex items-center gap-2 text-xs">
							<span class="font-mono text-base-content/60">····{c.last4}</span>
							{#if c.rateLimitedUntil && new Date(c.rateLimitedUntil) > new Date()}
								<span class="text-warning">cooling {formatCountdown(c.rateLimitedUntil)}</span>
							{:else if !c.isActive}
								<span class="text-error">disabled{c.authFailures >= 3 ? ' · auth failed' : ''}</span
								>
							{/if}
							<div class="ml-auto flex gap-1">
								<form
									method="POST"
									action="?/toggleKey"
									use:enhance={() =>
										async ({ update, result }) => {
											if (result.type === 'error') {
												toast.error(resultError(result));
												return;
											}
											await update();
											if (result.type === 'failure') {
												toast.error(resultError(result));
											}
										}}
								>
									<input type="hidden" name="id" value={c.id} />
									<input type="hidden" name="active" value={(!c.isActive).toString()} />
									<button class="text-base-content/40 hover:text-base-content">
										{c.isActive ? 'disable' : 'enable'}
									</button>
								</form>
								{#if p.connections.length > 1}
									<button
										type="button"
										class="text-error/70 hover:text-error"
										onclick={() => openRemoveKey(p.slug, c.id, c.last4)}
									>
										remove
									</button>
								{/if}
							</div>
						</div>
					{/each}
					<form
						method="POST"
						action="?/addKey"
						use:enhance={() =>
							async ({ update, result }) => {
								if (result.type === 'error') {
									toast.error(resultError(result));
									return;
								}
								await update({ reset: true });
								if (result.type === 'success') {
									toast.success(`${p.name}: key added`);
								} else if (result.type === 'failure') {
									toast.error(resultError(result));
								}
							}}
						class="flex items-center gap-1.5 pt-0.5"
					>
						<input type="hidden" name="slug" value={p.slug} />
						<input
							name="apiKey"
							type="password"
							required
							autocomplete="off"
							placeholder="add another key…"
							class="input-bordered input flex-1 font-mono input-xs"
						/>
						<button class="btn btn-ghost btn-xs">Add</button>
					</form>
				</div>

				<details class="text-xs">
					<summary class="cursor-pointer text-base-content/50 select-none"
						>Request compatibility</summary
					>
					<form
						method="POST"
						action="?/setCompat"
						use:enhance={() =>
							async ({ update, result }) => {
								if (result.type === 'error') {
									toast.error(resultError(result));
									return;
								}
								await update();
								if (result.type === 'success') {
									toast.success(`${p.name} compat updated`);
								} else if (result.type === 'failure') {
									toast.error(resultError(result));
								}
							}}
						class="mt-2 grid grid-cols-2 gap-2"
					>
						<input type="hidden" name="slug" value={p.slug} />
						{@render compatField('developerRole', 'developer role', p.compat.developerRole, [
							['default', 'default'],
							['system', '→ system'],
							['passthrough', 'keep as-is']
						])}
						{@render compatField('maxTokensField', 'max-tokens field', p.compat.maxTokensField, [
							['default', 'default'],
							['max_tokens', 'max_tokens'],
							['max_completion_tokens', 'max_completion_tokens'],
							['passthrough', 'keep as-is']
						])}
						{@render compatField('toolChoice', 'tool_choice', p.compat.toolChoice, [
							['default', 'default'],
							['auto', 'default to "auto"'],
							['passthrough', 'keep as-is']
						])}
						{@render compatField(
							'streamOptions',
							'stream_options.include_usage',
							p.compat.streamOptions,
							[
								['default', 'default'],
								['on', 'add'],
								['off', 'strip']
							]
						)}
						<button class="btn col-span-2 justify-self-end btn-ghost btn-xs">Save</button>
					</form>
				</details>

				<div class="flex justify-end gap-1">
					<form
						method="POST"
						action="?/resync"
						use:enhance={() =>
							async ({ update, result }) => {
								if (result.type === 'error') {
									toast.error(resultError(result, 'Re-sync failed'));
									return;
								}
								await update();
								if (result.type === 'success') {
									toast.success(
										`${p.name}: ${Number(resultData(result).resynced ?? 0)} models synced`
									);
								} else if (result.type === 'failure') {
									toast.error(resultError(result, 'Re-sync failed'));
								}
							}}
					>
						<input type="hidden" name="slug" value={p.slug} />
						<button class="btn btn-ghost btn-xs"><RefreshCw class="h-3.5 w-3.5" /> Re-sync</button>
					</form>
					<button
						class="btn btn-ghost text-error btn-xs"
						onclick={() => openDisconnect(p.slug, p.name)}
					>
						<Trash2 class="h-3.5 w-3.5" />
					</button>
				</div>
			</div>
		{/each}
	</div>
{/if}

<div class="mb-3 flex items-center gap-3">
	<h2 class="text-sm font-semibold tracking-[0.02em] uppercase">Add a provider</h2>
	<button class="btn ml-auto btn-primary btn-sm" onclick={openCustom}>
		<Plus class="h-3.5 w-3.5" /> Custom provider
	</button>
</div>
<p class="mb-3 max-w-xl text-xs text-base-content/50">
	Pick a preset, or add any OpenAI-compatible API by its base URL.
</p>

<div class="grid border-t border-l border-base-300 sm:grid-cols-2 lg:grid-cols-3">
	{#each data.catalog as p (p.slug)}
		<div class="flex items-center gap-2 border-r border-b border-base-300 px-3 py-2.5">
			<div class="min-w-0 flex-1">
				<p class="truncate text-sm font-medium">
					{p.name}
					{#if p.custom}<span class="ml-1 text-[10px] text-base-content/40 uppercase">custom</span
						>{/if}
				</p>
				<p class="truncate font-mono text-xs text-base-content/40">{p.baseUrl}</p>
			</div>
			<button
				class="btn shrink-0 btn-ghost btn-xs"
				onclick={() => openConnect(p)}
				aria-label="Connect {p.name}"
			>
				<Plug class="h-3.5 w-3.5" />
			</button>
		</div>
	{:else}
		<div
			class="border-r border-b border-base-300 px-3 py-8 text-sm text-base-content/40 sm:col-span-2 lg:col-span-3"
		>
			Every preset is connected. Use “Custom provider” to add another.
		</div>
	{/each}
</div>

<dialog bind:this={dialog} class="modal" onclose={() => dialogNonce++}>
	<div class="modal-box border border-base-300">
		{#key dialogNonce}
			{#if phase === 'key' && mode === 'custom'}
				<h3 class="text-lg font-bold tracking-tight">Add a custom provider</h3>
				<p class="mt-1 text-xs text-base-content/50">
					Any OpenAI-compatible API: it must serve <span class="font-mono">GET /models</span> and
					<span class="font-mono">POST /chat/completions</span> under the base URL.
				</p>
				<form
					method="POST"
					action="?/addCustom"
					use:enhance={connectEnhance}
					class="mt-4 space-y-3"
				>
					<div class="grid grid-cols-2 gap-3">
						<label class="form-control">
							<span class="label-text mb-1">Name</span>
							<input
								name="name"
								required
								placeholder="My vLLM"
								class="input-bordered input w-full input-sm"
							/>
						</label>
						<label class="form-control">
							<span class="label-text mb-1">Slug</span>
							<input
								name="slug"
								required
								pattern={SLUG_PATTERN}
								placeholder="my-vllm"
								class="input-bordered input w-full font-mono input-sm"
							/>
						</label>
					</div>
					<label class="form-control block">
						<span class="label-text mb-1">Base URL</span>
						<input
							name="baseUrl"
							type="url"
							required
							placeholder="https://example.com/v1"
							class="input-bordered input w-full font-mono input-sm"
						/>
					</label>
					<label class="form-control block">
						<span class="label-text mb-1">API key</span>
						<input
							name="apiKey"
							type="password"
							required
							autocomplete="off"
							placeholder="paste key…"
							class="input-bordered input w-full font-mono input-sm"
						/>
					</label>
					<label class="form-control block">
						<span class="label-text mb-1">
							Keys page URL <span class="text-base-content/40">(optional)</span>
						</span>
						<input
							name="keysUrl"
							type="url"
							placeholder="https://example.com/keys"
							class="input-bordered input w-full font-mono input-sm"
						/>
					</label>
					<p class="text-xs text-base-content/50">
						Models are addressed as <span class="font-mono">&lt;slug&gt;/&lt;model&gt;</span>. The
						key is validated against <span class="font-mono">/models</span> before anything is saved.
					</p>
					<div class="modal-action">
						<button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}
							>Cancel</button
						>
						<button class="btn btn-primary" disabled={submitting}>
							{#if submitting}<span class="loading loading-sm loading-spinner"></span>{/if}
							Add &amp; connect
						</button>
					</div>
				</form>
			{:else if phase === 'key'}
				<h3 class="text-lg font-bold tracking-tight">Connect {active?.name}</h3>
				<p class="mt-1 font-mono text-xs text-base-content/45">{active?.baseUrl}</p>
				<form method="POST" action="?/connect" use:enhance={connectEnhance}>
					<input type="hidden" name="slug" value={active?.slug} />
					<label class="form-control mt-4 w-full">
						<span class="label-text mb-1 flex items-center justify-between">
							<span>API key</span>
							{#if active?.keysUrl}
								<a
									href={active.keysUrl}
									target="_blank"
									rel="noreferrer"
									class="inline-flex items-center gap-1 text-xs text-primary hover:underline"
								>
									Where do I get this? <ExternalLink class="h-3 w-3" />
								</a>
							{/if}
						</span>
						<input
							name="apiKey"
							type="password"
							required
							autocomplete="off"
							placeholder="paste key…"
							class="input-bordered input w-full font-mono"
						/>
					</label>
					<p class="mt-2 text-xs text-base-content/50">
						The key is validated against the provider before it is stored.
					</p>
					<div class="modal-action">
						<button type="button" class="btn btn-ghost" onclick={() => dialog?.close()}
							>Cancel</button
						>
						<button class="btn btn-primary" disabled={submitting}>
							{#if submitting}<span class="loading loading-sm loading-spinner"></span>{/if}
							Connect
						</button>
					</div>
				</form>
			{:else if connectRes}
				<h3 class="text-lg font-bold tracking-tight">{active?.name} connected</h3>
				<p class="mt-1 text-sm text-base-content/60">
					Found <span class="tabular font-medium text-base-content">{connectRes.total}</span> models
					{#if connectRes.free}
						· <span class="tabular">{connectRes.free}</span> free
					{/if}
				</p>

				<p class="mt-5 mb-2 text-[10px] tracking-wider text-base-content/40 uppercase">Track</p>
				<div class="flex border border-base-300">
					{#each [['all', 'All'], ['free', 'Free only'], ['selected', 'Pick…']] as [val, label] (val)}
						{#if val === 'selected'}
							<form
								method="POST"
								action="?/setScope"
								class="flex-1"
								use:enhance={() =>
									async ({ update }) => {
										await update();
										dialog?.close();
										phase = 'key';
										goto(`/models?provider=${active?.slug}`);
									}}
							>
								<input type="hidden" name="slug" value={active?.slug} />
								<input type="hidden" name="scope" value="selected" />
								<button
									class="w-full border-l border-base-300 px-3 py-2 text-sm hover:bg-base-200 {connectRes.scope ===
									val
										? 'bg-base-200 font-medium'
										: ''}"
								>
									{label}
								</button>
							</form>
						{:else}
							<form
								method="POST"
								action="?/setScope"
								class="flex-1"
								use:enhance={() => {
									scopeBusy = true;
									return async ({ update, result }) => {
										scopeBusy = false;
										await update();
										if (result.type === 'success') {
											const d = resultData(result);
											connectRes = {
												total: Number(d.total ?? connectRes?.total ?? 0),
												free: Number(d.free ?? connectRes?.free ?? 0),
												tracked: Number(d.tracked ?? 0),
												scope: String(d.scope ?? val)
											};
										}
									};
								}}
							>
								<input type="hidden" name="slug" value={active?.slug} />
								<input type="hidden" name="scope" value={val} />
								<button
									class="w-full px-3 py-2 text-sm hover:bg-base-200 {val === 'free'
										? 'border-l border-base-300'
										: ''} {connectRes.scope === val ? 'bg-base-200 font-medium' : ''}"
									disabled={scopeBusy}
								>
									{label}
								</button>
							</form>
						{/if}
					{/each}
				</div>
				<p class="mt-2 text-xs text-base-content/60">
					Keeping <span class="tabular font-medium text-base-content">{connectRes.tracked}</span>
					{connectRes.tracked === 1 ? 'model' : 'models'}. Health checks and the model list only
					cover tracked models — change this any time from the provider.
				</p>

				<div class="modal-action">
					<button class="btn btn-primary" onclick={finishConnect}>Done</button>
				</div>
			{/if}
		{/key}
	</div>
	<form method="dialog" class="modal-backdrop"><button>close</button></form>
</dialog>

<dialog bind:this={confirmDialog} class="modal">
	<div class="modal-box border border-base-300">
		{#if confirmType === 'disconnect'}
			<h3 class="text-lg font-bold tracking-tight">Disconnect {confirmName}?</h3>
			<p class="mt-2 text-sm text-base-content/60">
				Its tracked models and all API keys will be removed. Request logs are kept.
			</p>
			<div class="modal-action">
				<button class="btn btn-ghost" onclick={() => confirmDialog?.close()}>Cancel</button>
				<form
					method="POST"
					action="?/disconnect"
					use:enhance={() =>
						async ({ update, result }) => {
							confirmDialog?.close();
							await update();
							if (result.type === 'success') {
								toast.success(`${confirmName} disconnected`);
							} else if (result.type === 'failure') {
								toast.error(resultError(result));
							}
						}}
				>
					<input type="hidden" name="slug" value={confirmSlug} />
					<button class="btn btn-error">Disconnect</button>
				</form>
			</div>
		{:else}
			<h3 class="text-lg font-bold tracking-tight">Remove key ····{removeKeyLast4}?</h3>
			<p class="mt-2 text-sm text-base-content/60">
				This key will stop working immediately. You can add it back later.
			</p>
			<div class="modal-action">
				<button class="btn btn-ghost" onclick={() => confirmDialog?.close()}>Cancel</button>
				<form
					method="POST"
					action="?/removeKey"
					use:enhance={() =>
						async ({ update, result }) => {
							confirmDialog?.close();
							await update();
							if (result.type === 'failure') {
								toast.error(resultError(result));
							}
						}}
				>
					<input type="hidden" name="slug" value={removeKeySlug} />
					<input type="hidden" name="id" value={removeKeyId} />
					<button class="btn btn-error">Remove</button>
				</form>
			</div>
		{/if}
	</div>
	<form method="dialog" class="modal-backdrop"><button>close</button></form>
</dialog>

{#snippet compatField(
	name: string,
	label: string,
	current: string | null,
	options: [string, string][]
)}
	<label class="flex flex-col gap-0.5">
		<span class="text-base-content/40">{label}</span>
		<select {name} class="select-bordered select select-xs">
			{#each options as [value, text] (value)}
				<option {value} selected={(current ?? 'default') === value}>{text}</option>
			{/each}
		</select>
	</label>
{/snippet}
