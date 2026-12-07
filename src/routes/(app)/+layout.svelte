<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { resultError } from '$lib/forms';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import { relativeTime } from '$lib/health';
	import {
		LayoutDashboard,
		Plug,
		Boxes,
		GitFork,
		MessagesSquare,
		KeyRound,
		ScrollText,
		Settings,
		RefreshCw,
		LogOut,
		Waypoints
	} from '@lucide/svelte';

	let { data, children } = $props();
	let syncing = $state(false);
	let drawerOpen = $state(false);

	const nav = [
		{ href: '/', label: 'Overview', icon: LayoutDashboard },
		{ href: '/providers', label: 'Providers', icon: Plug },
		{ href: '/models', label: 'Models', icon: Boxes },
		{ href: '/combos', label: 'Combos', icon: GitFork },
		{ href: '/chat', label: 'Chat', icon: MessagesSquare },
		{ href: '/keys', label: 'API Keys', icon: KeyRound },
		{ href: '/logs', label: 'Logs', icon: ScrollText },
		{ href: '/settings', label: 'Settings', icon: Settings }
	];

	const isActive = (href: string) =>
		href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href);
	const current = $derived(nav.find((n) => isActive(n.href))?.label ?? 'Overview');
</script>

<div class="drawer lg:drawer-open">
	<input id="nav-drawer" type="checkbox" class="drawer-toggle" bind:checked={drawerOpen} />

	<div class="drawer-content flex min-h-screen flex-col">
		<header
			class="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-base-300 bg-base-100 px-4 sm:px-6"
		>
			<label for="nav-drawer" class="btn btn-square btn-ghost drawer-button btn-sm lg:hidden">
				<svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
					<path stroke-linecap="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
				</svg>
			</label>
			<h1 class="text-base font-semibold tracking-tight">{current}</h1>

			<div class="ml-auto flex items-center gap-1.5">
				<form
					method="POST"
					action="/?/sync"
					class="flex items-center gap-2"
					use:enhance={() => {
						syncing = true;
						const t = toast.loading('Syncing providers…');
						return async ({ result, update }) => {
							syncing = false;
							if (result.type === 'error') {
								toast.error(resultError(result, 'Sync failed'), { id: t });
								return;
							}
							await update();
							if (result.type === 'success') {
								toast.success('Sync complete', { id: t });
							} else {
								toast.error(resultError(result, 'Sync failed'), { id: t });
							}
						};
					}}
				>
					{#if data.lastSync}
						<span class="hidden text-xs text-base-content/40 md:inline">
							synced {relativeTime(data.lastSync)}
						</span>
					{/if}
					<button class="btn gap-1.5 btn-ghost btn-sm" disabled={syncing || data.syncing}>
						<RefreshCw class="h-4 w-4 {syncing || data.syncing ? 'animate-spin' : ''}" />
						<span class="hidden sm:inline">{syncing || data.syncing ? 'Syncing…' : 'Sync'}</span>
					</button>
				</form>
				<ThemeToggle />
				{#if data.authEnabled}
					<form method="POST" action="/login?/logout" use:enhance>
						<button class="btn btn-square btn-ghost btn-sm" title="Log out">
							<LogOut class="h-4 w-4" />
						</button>
					</form>
				{/if}
			</div>
		</header>

		<main class="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-10">
			{@render children()}
		</main>
	</div>

	<div class="drawer-side z-20">
		<label for="nav-drawer" class="drawer-overlay"></label>
		<div class="flex min-h-screen w-60 flex-col border-r border-base-300 bg-base-100">
			<div class="flex items-center gap-3 border-b border-base-300 px-5 py-4">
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

			<nav class="flex-1 py-3">
				{#each nav as item, i (item.href)}
					<a
						href={item.href}
						onclick={() => (drawerOpen = false)}
						class="flex items-center gap-3 border-l-2 px-5 py-2.5 text-sm transition-colors {isActive(
							item.href
						)
							? 'border-primary bg-base-200 font-medium'
							: 'border-transparent text-base-content/70 hover:bg-base-200/60'}"
					>
						<span class="tabular font-mono text-[10px] text-base-content/30" aria-hidden="true">
							{String(i + 1).padStart(2, '0')}
						</span>
						<item.icon class="h-4 w-4" />
						{item.label}
					</a>
				{/each}
			</nav>

			<div class="grid grid-cols-2 border-t border-base-300">
				<div class="border-r border-base-300 px-5 py-3">
					<p class="text-[10px] tracking-[0.14em] text-base-content/40 uppercase">Providers</p>
					<p class="tabular mt-0.5 text-2xl font-bold">{data.providerCount}</p>
				</div>
				<div class="px-5 py-3">
					<p class="text-[10px] tracking-[0.14em] text-base-content/40 uppercase">Live models</p>
					<p class="tabular mt-0.5 text-2xl font-bold text-success">{data.health.alive}</p>
				</div>
			</div>
		</div>
	</div>
</div>
