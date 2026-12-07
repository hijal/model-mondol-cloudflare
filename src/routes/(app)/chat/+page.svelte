<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ModelSelect from '$lib/components/ModelSelect.svelte';
	import Markdown from '$lib/components/Markdown.svelte';
	import {
		ArrowDown,
		Check,
		Copy,
		RefreshCw,
		ArrowUp,
		Code2,
		Lightbulb,
		PenLine,
		Plus,
		Sparkles,
		SlidersHorizontal,
		Square,
		Waypoints
	} from '@lucide/svelte';
	import { HTTP_STATUS } from '$lib/http-status';

	let { data } = $props();

	interface Msg {
		role: 'user' | 'assistant';
		content: string;
		model?: string;
		failed?: boolean;
	}

	const INPUT_MAX_HEIGHT = 200;
	const starters = [
		{
			title: 'Build something',
			detail: 'Turn an idea into working code',
			icon: Code2,
			prompt: 'Help me build '
		},
		{
			title: 'Find the right words',
			detail: 'Write, rewrite, or refine',
			icon: PenLine,
			prompt: 'Help me write '
		},
		{
			title: 'Think it through',
			detail: 'Explore a question or an idea',
			icon: Lightbulb,
			prompt: 'Help me think through '
		}
	];

	let model = $state(
		untrack(() => {
			const wanted = page.url.searchParams.get('model');
			if (wanted && data.models.some((m) => m.ref === wanted)) {
				return wanted;
			}
			return data.models[0]?.ref ?? '';
		})
	);
	let lastQueryModel = untrack(() => page.url.searchParams.get('model'));

	$effect(() => {
		const wanted = page.url.searchParams.get('model');
		if (wanted !== lastQueryModel) {
			lastQueryModel = wanted;
			if (wanted && data.models.some((m) => m.ref === wanted)) {
				model = wanted;
				return;
			}
		}
		if (!model && data.models.length > 0) {
			model = data.models[0].ref;
		}
	});
	let system = $state('');
	let showSystem = $state(false);
	let input = $state('');
	let messages = $state<Msg[]>([]);
	let streaming = $state(false);
	let error = $state('');
	let ttft = $state<number | null>(null);
	let elapsed = $state<number | null>(null);
	let usage = $state<{ total_tokens?: number } | null>(null);
	let copiedIdx = $state<number | null>(null);
	let controller: AbortController | null = null;
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => {
		controller?.abort();
		clearTimeout(copyTimer);
	});
	let listEl = $state<HTMLDivElement>();
	let inputEl = $state<HTMLTextAreaElement>();
	let stickToBottom = $state(true);

	function attachList(node: HTMLDivElement) {
		listEl = node;
		return () => {
			listEl = undefined;
		};
	}

	function attachInput(node: HTMLTextAreaElement) {
		inputEl = node;
		return () => {
			inputEl = undefined;
		};
	}

	function handleListScroll() {
		if (!listEl) {
			return;
		}
		stickToBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 56;
	}

	async function scrollToBottom() {
		await tick();
		listEl?.scrollTo({ top: listEl.scrollHeight });
	}

	function maybeAutoScroll() {
		if (stickToBottom) {
			scrollToBottom();
		}
	}

	function jumpToLatest() {
		stickToBottom = true;
		scrollToBottom();
	}

	function autoGrow(el: HTMLTextAreaElement) {
		el.style.height = 'auto';
		el.style.height = Math.min(el.scrollHeight, INPUT_MAX_HEIGHT) + 'px';
	}

	async function resetInputHeight() {
		await tick();
		if (inputEl) {
			inputEl.style.height = 'auto';
		}
	}

	async function runCompletion(history: Msg[]) {
		error = '';
		ttft = null;
		elapsed = null;
		usage = null;
		stickToBottom = true;
		messages = [...history, { role: 'assistant', content: '', model }];
		scrollToBottom();
		streaming = true;
		controller = new AbortController();
		const startedAt = performance.now();

		const payloadMessages = [
			...(system.trim() ? [{ role: 'system' as const, content: system.trim() }] : []),
			...history
				.filter((m) => !m.failed && m.content.trim().length > 0)
				.map((m) => ({ role: m.role, content: m.content }))
		];

		try {
			const res = await fetch('/chat/api', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({ model, stream: true, messages: payloadMessages })
			});

			if (res.status === HTTP_STATUS.UNAUTHORIZED) {
				toast.error('Session expired. Please sign in again.');
				await goto('/login?next=%2Fchat');
				return;
			}

			if (!res.ok || !res.body) {
				const body = await res.json().catch(() => null);
				throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
			}

			const contentType = res.headers.get('content-type') ?? '';
			if (res.redirected || contentType.includes('text/html')) {
				toast.error('Session expired. Please sign in again.');
				await goto('/login?next=%2Fchat');
				return;
			}

			const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
			let buffer = '';

			const processLine = (line: string) => {
				const trimmed = line.trim();
				if (!trimmed.startsWith('data:')) {
					return;
				}
				const payload = trimmed.slice(5).trim();
				if (payload === '[DONE]') {
					return;
				}
				let chunk: {
					choices?: { delta?: { content?: string } }[];
					usage?: { total_tokens?: number };
					error?: { message?: string };
				};
				try {
					chunk = JSON.parse(payload);
				} catch {
					return;
				}
				if (chunk.error) {
					throw new Error(chunk.error.message ?? 'Upstream stream error');
				}
				const delta = chunk.choices?.[0]?.delta?.content;
				if (delta) {
					if (ttft === null) {
						ttft = Math.round(performance.now() - startedAt);
					}
					messages[messages.length - 1].content += delta;
					maybeAutoScroll();
				}
				if (chunk.usage) {
					usage = chunk.usage;
				}
			};

			while (true) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				buffer += value;
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';
				for (const line of lines) {
					processLine(line);
				}
			}
			if (buffer.trim()) {
				for (const line of buffer.split('\n')) {
					processLine(line);
				}
			}
		} catch (err) {
			if ((err as Error).name !== 'AbortError') {
				error = (err as Error).message;
				if (!messages[messages.length - 1].content) {
					messages[messages.length - 1].failed = true;
				}
				toast.error(error);
			}
		} finally {
			elapsed = Math.round(performance.now() - startedAt);
			streaming = false;
			controller = null;
		}
	}

	function send() {
		if (!input.trim() || !model || streaming) {
			return;
		}
		const history: Msg[] = [...messages, { role: 'user', content: input.trim() }];
		input = '';
		resetInputHeight();
		runCompletion(history);
	}

	function regenerate() {
		if (streaming) {
			return;
		}
		let end = messages.length;
		while (end > 0 && messages[end - 1].role === 'assistant') {
			end--;
		}
		if (end === 0) {
			return;
		}
		runCompletion(messages.slice(0, end));
	}

	function stop() {
		controller?.abort();
	}

	function clear() {
		if (streaming) {
			return;
		}
		input = '';
		copiedIdx = null;
		resetInputHeight();
		inputEl?.focus();
		messages = [];
		error = '';
		ttft = null;
		elapsed = null;
		usage = null;
	}

	async function copyMsg(text: string, idx: number) {
		try {
			await navigator.clipboard.writeText(text);
			copiedIdx = idx;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copiedIdx = null), 1500);
		} catch {
			toast.error('Could not copy. Select the message and copy it manually.');
		}
	}

	async function useStarter(prompt: string) {
		input = prompt;
		await tick();
		if (inputEl) {
			autoGrow(inputEl);
			inputEl.focus();
		}
	}
</script>

<svelte:head><title>Chat · model-mondol</title></svelte:head>

<div class="chat-workspace mx-auto flex h-[calc(100dvh-7.5rem)] min-h-96 max-w-5xl flex-col">
	<div class="relative min-h-0 flex-1">
		<div
			{@attach attachList}
			onscroll={handleListScroll}
			class="absolute inset-0 overflow-y-auto overscroll-contain"
			role="region"
			aria-label="Conversation"
		>
			{#if messages.length === 0}
				<div
					class="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-2 py-8 text-center sm:py-12"
				>
					<Waypoints class="mb-5 h-9 w-9 text-primary" strokeWidth={1.3} />
					<p class="mb-3 text-[10px] tracking-[0.2em] text-base-content/45 uppercase">
						A little curiosity goes a long way
					</p>
					<h2 class="text-3xl font-medium tracking-tight sm:text-[2.75rem] sm:leading-tight">
						What’s on your mind?
					</h2>
					<p class="mt-3 max-w-sm text-sm leading-relaxed text-base-content/55">
						A question, a first draft, a fresh perspective.<br />Start a conversation with your
						model of choice.
					</p>
					{#if data.models.length === 0}
						<div class="mt-7 border border-base-300 p-5 text-sm">
							<p class="font-medium">Connect a model to start chatting</p>
							<p class="mt-1 text-base-content/60">Add a provider and choose a usable model.</p>
							<a href="/providers" class="btn mt-4 btn-primary btn-sm">Connect a provider</a>
						</div>
					{:else}
						<div class="mt-8 grid w-full gap-2 text-left sm:grid-cols-3">
							{#each starters as starter (starter.title)}
								<button
									class="group flex items-center gap-3 border border-base-300 px-4 py-4 text-left transition-colors hover:border-base-content/30 hover:bg-base-200 sm:block"
									onclick={() => useStarter(starter.prompt)}
								>
									<starter.icon
										class="h-4 w-4 shrink-0 text-base-content/55 sm:mb-4"
										strokeWidth={1.5}
									/>
									<div>
										<p class="text-xs font-medium">{starter.title}</p>
										<p class="mt-1 text-xs leading-relaxed text-base-content/45">
											{starter.detail}
										</p>
									</div>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{:else}
				<div class="mx-auto max-w-3xl space-y-8 px-1 py-8 sm:px-5">
					{#each messages as msg, i (i)}
						<article
							class="group min-w-0"
							aria-label={msg.role === 'user' ? 'Your message' : 'Assistant response'}
						>
							{#if msg.role === 'user'}
								<div
									class="ml-auto w-fit max-w-[90%] border border-base-300 bg-base-200 px-5 py-3.5 sm:max-w-[80%]"
								>
									<p class="text-[15px] leading-7 wrap-anywhere whitespace-pre-wrap">
										{msg.content}
									</p>
								</div>
							{:else}
								<div class="mb-4 flex min-w-0 items-center gap-2.5">
									<Sparkles class="h-4 w-4 shrink-0 text-primary" strokeWidth={1.5} />
									<span class="truncate text-xs font-medium text-base-content/60"
										>{msg.model ?? model}</span
									>
								</div>
								<div class="assistant-copy min-w-0 text-[15px] leading-7 wrap-anywhere">
									{#if streaming && i === messages.length - 1 && !msg.content}
										<span class="inline-flex items-center gap-2 text-sm text-base-content/50"
											><span class="h-2 w-2 bg-primary motion-safe:animate-pulse"
											></span>Thinking…</span
										>
									{:else if msg.content}
										<Markdown source={msg.content} />
										{#if streaming && i === messages.length - 1}<span
												class="text-primary motion-safe:animate-pulse"
												aria-hidden="true">▍</span
											>{/if}
									{:else if msg.failed}
										<p class="text-sm text-error">Request failed.</p>
									{:else}
										<p class="text-sm text-base-content/50">Response stopped.</p>
									{/if}
								</div>
							{/if}
							{#if !(streaming && i === messages.length - 1) && (msg.content || (msg.role === 'assistant' && i === messages.length - 1))}
								<div
									class="mt-2 flex items-center gap-1 {msg.role === 'user' ? 'justify-end' : ''}"
								>
									{#if msg.content}
										<button
											class="btn btn-square btn-ghost text-base-content/45 btn-xs"
											onclick={() => copyMsg(msg.content, i)}
											title={copiedIdx === i ? 'Copied' : 'Copy message'}
											aria-label={copiedIdx === i ? 'Copied' : 'Copy message'}
										>
											{#if copiedIdx === i}<Check class="h-3.5 w-3.5 text-success" />{:else}<Copy
													class="h-3.5 w-3.5"
												/>{/if}
										</button>
									{/if}
									{#if msg.role === 'assistant' && i === messages.length - 1}
										<button
											class="btn btn-square btn-ghost text-base-content/45 btn-xs"
											onclick={regenerate}
											disabled={streaming}
											title="Regenerate response"
											aria-label="Regenerate response"><RefreshCw class="h-3.5 w-3.5" /></button
										>
									{/if}
								</div>
							{/if}
						</article>
					{/each}
				</div>
			{/if}
		</div>
		{#if messages.length > 0 && !stickToBottom}
			<button
				class="btn absolute bottom-3 left-1/2 -translate-x-1/2 gap-1.5 border-base-300 bg-base-100 btn-sm"
				onclick={jumpToLatest}><ArrowDown class="h-3.5 w-3.5" /> Latest</button
			>
		{/if}
	</div>

	<div class="mx-auto w-full max-w-3xl shrink-0 pt-3">
		{#if error}<div
				role="alert"
				class="mb-3 max-h-24 overflow-y-auto border-l-2 border-error bg-error/5 px-4 py-3 text-xs text-error"
			>
				{error}
			</div>{/if}
		{#if showSystem}
			<div class="mb-3 border border-base-300 bg-base-200/40 p-3">
				<label
					for="chat-system"
					class="mb-2 block text-[10px] tracking-[0.14em] text-base-content/60 uppercase"
					>System instructions</label
				>
				<textarea
					id="chat-system"
					bind:value={system}
					rows="2"
					disabled={streaming}
					placeholder="How should your model respond?"
					class="textarea w-full resize-y border-base-300 bg-base-100 text-sm"></textarea>
				<p class="mt-1.5 text-xs text-base-content/45">
					Applied to each message in this conversation.
				</p>
			</div>
		{/if}
		<form
			class="border border-base-300 bg-base-200/40 transition-colors focus-within:border-base-content/40"
			onsubmit={(e) => {
				e.preventDefault();
				send();
			}}
		>
			<label for="chat-message" class="sr-only">Message</label>
			<textarea
				id="chat-message"
				{@attach attachInput}
				bind:value={input}
				rows="2"
				placeholder={model
					? 'Ask anything, or think out loud…'
					: 'Connect a model to start chatting…'}
				disabled={!model}
				class="block max-h-50 min-h-20 w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[15px] leading-6 outline-none placeholder:text-base-content/40 sm:px-5"
				oninput={(e) => autoGrow(e.currentTarget)}
				onkeydown={(e) => {
					if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
						e.preventDefault();
						send();
					}
				}}></textarea>
			<div class="flex flex-wrap items-center gap-2 px-3 pb-3 sm:px-4">
				<button
					type="button"
					class="btn gap-2 btn-ghost text-base-content/55 btn-sm"
					class:text-primary={showSystem || !!system.trim()}
					onclick={() => (showSystem = !showSystem)}
					aria-label="Instructions"
					aria-expanded={showSystem}
					aria-controls="chat-system"
					><SlidersHorizontal class="h-3.5 w-3.5" />
					<span class="hidden sm:inline">Instructions</span>{#if system.trim()}<span
							class="h-1 w-1 bg-primary"
						></span>{/if}</button
				>
				<button
					type="button"
					class="btn btn-square btn-ghost text-base-content/55 btn-sm"
					onclick={clear}
					disabled={streaming || (!messages.length && !input)}
					title="New chat"
					aria-label="New chat"
				>
					<Plus class="h-4 w-4" />
				</button>
				<div class="model-picker ml-auto min-w-0 flex-1 basis-24 sm:max-w-80">
					<ModelSelect models={data.models} bind:value={model} placement="top-start" />
				</div>
				{#if streaming}
					<button
						type="button"
						class="btn gap-2 btn-neutral btn-sm"
						onclick={stop}
						aria-label="Stop response"><Square class="h-3 w-3" fill="currentColor" /> Stop</button
					>
				{:else}
					<button
						type="submit"
						class="btn btn-square btn-primary btn-sm"
						disabled={!input.trim() || !model}
						title="Send message"
						aria-label="Send message"><ArrowUp class="h-4 w-4" /></button
					>
				{/if}
			</div>
		</form>
		<div
			class="mt-2 flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-base-content/45"
		>
			<p>
				{#if messages.length}This conversation stays here until you leave or reload.{:else}Your
					models. Your conversation.{/if}
			</p>
			<div class="tabular flex items-center gap-3" role="status">
				{#if streaming}<span>Generating…</span>{:else if elapsed !== null}<span
						>{(elapsed / 1000).toFixed(1)}s total</span
					>{:else}<span class="hidden sm:inline">Enter to send · Shift+Enter for a new line</span
					>{/if}
				{#if ttft !== null}<span>TTFT {ttft}ms</span>{/if}
				{#if usage?.total_tokens}<span>{usage.total_tokens} tokens</span>{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.model-picker :global(.model-select) {
		--height: 2rem;
		--font-size: 0.75rem;
		--border: 1px solid transparent;
		--background: transparent;
		min-width: 0;
		width: 100%;
	}
	.assistant-copy :global(.md) {
		font-size: 15px;
		line-height: 1.85;
	}
	.assistant-copy :global(.md p),
	.assistant-copy :global(.md li) {
		line-height: 1.85;
	}
	.chat-workspace :global(button:focus-visible),
	.chat-workspace :global(a:focus-visible) {
		outline: 2px solid var(--color-primary);
		outline-offset: 3px;
	}
</style>
