<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { toast } from 'svelte-sonner';
	import { resultData, resultError } from '$lib/forms';
	import { RefreshCw } from '@lucide/svelte';

	let { data } = $props();
	let syncing = $state(false);

	const notify =
		(msg: string, opts: { reset?: boolean } = {}): SubmitFunction =>
		() =>
		async ({ update, result }) => {
			if (result.type === 'error') {
				toast.error(resultError(result));
				return;
			}
			await update({ reset: opts.reset ?? true });
			if (result.type === 'success') {
				toast.success(msg);
			} else if (result.type === 'failure') {
				toast.error(resultError(result));
			}
		};
</script>

<svelte:head><title>Settings · model-mondol</title></svelte:head>

<h1 class="mb-8 text-2xl font-bold tracking-tight">Settings</h1>

<div class="grid gap-px border border-base-300 bg-base-300 lg:grid-cols-2">
	<section class="bg-base-100 p-5">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Dashboard access</h2>
		{#if data.envPassword}
			<p class="text-sm text-base-content/70">
				Password is set via the <code class="bg-base-200 px-1">ADMIN_PASSWORD</code> environment variable
				and can't be changed here.
			</p>
		{:else}
			<p class="text-sm text-base-content/70">
				{data.authEnabled
					? 'A password is currently required to open the dashboard.'
					: 'The dashboard is open — anyone who can reach this server can use it. Set a password to lock it.'}
			</p>
			<form
				method="POST"
				action="?/setPassword"
				use:enhance={notify('Password updated')}
				class="mt-3 flex flex-wrap gap-2"
			>
				{#if data.authEnabled}
					<input
						name="currentPassword"
						type="password"
						autocomplete="current-password"
						placeholder="current password"
						class="input-bordered input flex-1 input-sm"
					/>
				{/if}
				<input
					name="password"
					type="password"
					autocomplete="new-password"
					placeholder="new password"
					class="input-bordered input flex-1 input-sm"
				/>
				<button class="btn btn-primary btn-sm">
					{data.authEnabled ? 'Change' : 'Set password'}
				</button>
			</form>
			{#if data.authEnabled}
				<form
					method="POST"
					action="?/disableAuth"
					use:enhance={notify('Password removed')}
					class="mt-2 flex flex-wrap gap-2"
				>
					<input
						name="currentPassword"
						type="password"
						autocomplete="current-password"
						placeholder="current password"
						class="input-bordered input flex-1 input-sm"
					/>
					<button class="btn btn-ghost text-error btn-xs">Disable password</button>
				</form>
			{/if}
		{/if}
	</section>

	<section class="bg-base-100 p-5">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Model sync</h2>
		<p class="text-sm text-base-content/70">
			Provider model discovery and log pruning run on this schedule (cron syntax, UTC).
		</p>
		<form
			method="POST"
			action="?/setSyncCron"
			use:enhance={notify('Schedule updated', { reset: false })}
			class="mt-3 flex gap-2"
		>
			<input
				name="cron"
				value={data.syncCron}
				class="input-bordered input flex-1 font-mono input-sm"
			/>
			<button class="btn btn-sm">Save</button>
		</form>
		<p class="mt-1 text-xs text-base-content/50">default: <code>{data.syncCronDefault}</code></p>

		<form
			method="POST"
			action="?/syncNow"
			use:enhance={() => {
				syncing = true;
				const t = toast.loading('Syncing all providers…');
				return async ({ update, result }) => {
					await update();
					syncing = false;
					if (result.type === 'success') {
						const d = resultData(result);
						toast.success(`Synced ${Number(d.models)} models`, { id: t });
					} else {
						toast.error('Sync failed', { id: t });
					}
				};
			}}
			class="mt-3"
		>
			<button class="btn btn-outline btn-sm" disabled={syncing}>
				<RefreshCw class="h-4 w-4 {syncing ? 'animate-spin' : ''}" />
				{syncing ? 'Syncing…' : 'Sync now'}
			</button>
		</form>
	</section>

	<section class="bg-base-100 p-5">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Request log retention</h2>
		<p class="text-sm text-base-content/70">
			Request logs are pruned on every sync pass. Older entries are deleted; <code
				class="bg-base-200 px-1">0</code
			> keeps them forever.
		</p>
		<form
			method="POST"
			action="?/setLogRetention"
			use:enhance={notify('Retention updated', { reset: false })}
			class="mt-3 flex flex-wrap items-center gap-2"
		>
			<input
				name="days"
				type="number"
				min="0"
				value={data.logRetentionDays}
				class="input-bordered tabular input w-24 input-sm"
			/>
			<span class="text-sm text-base-content/60">days</span>
			<button class="btn btn-sm">Save</button>
		</form>
		<p class="mt-1 text-xs text-base-content/50">
			default: <code>{data.logRetentionDefault}</code> days
		</p>
	</section>

	<section class="bg-base-100 p-5">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Outbound request body</h2>
		<p class="text-sm text-base-content/70">
			Unrecognised fields outside the OpenAI schema can be stripped before forwarding, or passed
			through as-is.
		</p>
		<form
			method="POST"
			action="?/setBodyFieldPolicy"
			use:enhance={notify('Policy updated', { reset: false })}
			class="mt-3 flex flex-wrap items-center gap-2"
		>
			<select name="policy" class="select-bordered select select-sm">
				<option value="strip" selected={data.bodyFieldPolicy === 'strip'}
					>Strip unrecognised fields</option
				>
				<option value="pass" selected={data.bodyFieldPolicy === 'pass'}>Forward everything</option>
			</select>
			<button class="btn btn-sm">Save</button>
		</form>
	</section>

	<section class="bg-base-100 p-5 lg:col-span-2">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Model aliases</h2>
		<p class="text-sm text-base-content/70">
			A short name that stands in for a <code class="bg-base-200 px-1"
				>&lt;provider&gt;/&lt;model&gt;</code
			>
			or <code class="bg-base-200 px-1">combo/&lt;name&gt;</code> ref in the
			<code class="bg-base-200 px-1">model</code> field, on
			<code class="bg-base-200 px-1">/v1</code> and in the playground.
		</p>
		{#if data.aliases.length}
			<div class="mt-3 overflow-x-auto border border-base-300">
				<table class="table table-sm">
					<tbody>
						{#each data.aliases as a (a.alias)}
							<tr>
								<td class="font-mono text-xs">{a.alias}</td>
								<td class="text-base-content/40">→</td>
								<td class="font-mono text-xs">{a.target}</td>
								<td class="text-right">
									<form
										method="POST"
										action="?/deleteAlias"
										use:enhance={notify(`${a.alias} removed`)}
									>
										<input type="hidden" name="alias" value={a.alias} />
										<button class="btn btn-ghost text-error btn-xs">remove</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
		<form
			method="POST"
			action="?/setAlias"
			use:enhance={notify('Alias saved')}
			class="mt-3 flex flex-wrap items-center gap-2"
		>
			<input
				name="alias"
				required
				placeholder="fast"
				class="input-bordered input w-32 font-mono input-sm"
			/>
			<span class="text-base-content/40">→</span>
			<input
				name="target"
				required
				placeholder="openrouter/openai/gpt-4.1-nano"
				class="input-bordered input flex-1 font-mono input-sm"
			/>
			<button class="btn btn-sm">Add</button>
		</form>
	</section>

	<section class="bg-base-100 p-5 lg:col-span-2">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Backup</h2>
		<p class="text-sm text-base-content/70">
			Export the whole gateway database — providers, keys, combos, logs, settings — as one JSON
			file. Import replaces every table from a backup taken on this build; the encryption key is not
			in the file, so keep <code class="bg-base-200 px-1">GATEWAY_ENCRYPTION_KEY</code> stable or the
			restored provider keys will not decrypt.
		</p>
		<div class="mt-3 flex flex-wrap items-center gap-3">
			<a class="btn btn-outline btn-sm" href="/settings/export" data-sveltekit-reload
				>Export .json</a
			>
			<form
				method="POST"
				action="?/importDb"
				enctype="multipart/form-data"
				use:enhance={() => {
					const t = toast.loading('Importing…');
					return async ({ update, result }) => {
						await update();
						if (result.type === 'success') {
							toast.success(`Imported ${resultData(result).imported} tables — reload to see it`, {
								id: t
							});
						} else {
							toast.error(resultError(result), { id: t });
						}
					};
				}}
				class="flex items-center gap-2"
			>
				<input
					name="file"
					type="file"
					accept=".json,application/json"
					required
					class="file-input-bordered file-input file-input-sm"
				/>
				<button class="btn btn-sm">Import</button>
			</form>
		</div>
	</section>

	<section class="bg-base-100 p-5 lg:col-span-2">
		<h2 class="mb-2 text-sm font-semibold tracking-[0.02em] uppercase">Encryption</h2>
		<p class="text-sm text-base-content/70">
			Provider API keys are encrypted with AES-256-GCM. Key source:
			<span class="border border-base-300 px-1.5 py-0.5 text-xs">{data.encryptionKeySource}</span>
		</p>
		<p class="mt-1 text-xs text-base-content/50">
			For production set <code class="bg-base-200 px-1">GATEWAY_ENCRYPTION_KEY</code> to a base64
			32-byte value (<code>openssl rand -base64 32</code>) and keep it stable.
		</p>
	</section>
</div>
