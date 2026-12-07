<script lang="ts">
	import { browser } from '$app/environment';
	import { marked } from 'marked';
	import DOMPurify from 'dompurify';

	let { source }: { source: string } = $props();

	marked.setOptions({ gfm: true, breaks: true });

	const html = $derived(
		browser ? DOMPurify.sanitize(marked.parse(source, { async: false }) as string) : ''
	);
</script>

<div class="md text-sm">{@html html}</div>

<style>
	.md :global(> :first-child) {
		margin-top: 0;
	}
	.md :global(> :last-child) {
		margin-bottom: 0;
	}
	.md :global(h1),
	.md :global(h2),
	.md :global(h3),
	.md :global(h4) {
		margin: 1.2em 0 0.5em;
		font-weight: 600;
		letter-spacing: -0.021em;
		line-height: 1.25;
	}
	.md :global(h1) {
		font-size: 1.25rem;
	}
	.md :global(h2) {
		font-size: 1.1rem;
	}
	.md :global(h3) {
		font-size: 1rem;
	}
	.md :global(h4) {
		font-size: 0.9rem;
	}
	.md :global(p),
	.md :global(ul),
	.md :global(ol),
	.md :global(blockquote),
	.md :global(pre),
	.md :global(table) {
		margin: 0.6em 0;
	}
	.md :global(p),
	.md :global(li) {
		line-height: 1.6;
	}
	.md :global(ul),
	.md :global(ol) {
		padding-left: 1.4em;
	}
	.md :global(ul) {
		list-style: disc;
	}
	.md :global(ol) {
		list-style: decimal;
	}
	.md :global(li) {
		margin: 0.2em 0;
	}
	.md :global(li > ul),
	.md :global(li > ol) {
		margin: 0.2em 0;
	}
	.md :global(a) {
		color: var(--color-primary);
		text-decoration: underline;
	}
	.md :global(strong) {
		font-weight: 600;
	}
	.md :global(em) {
		font-style: italic;
	}
	.md :global(code) {
		font-family: var(--font-mono);
		font-size: 0.85em;
		background: var(--color-base-200);
		border: 1px solid var(--color-base-300);
		padding: 0.05em 0.3em;
	}
	.md :global(pre) {
		background: var(--color-base-200);
		border: 1px solid var(--color-base-300);
		padding: 0.85rem 1rem;
		overflow-x: auto;
	}
	.md :global(pre code) {
		font-size: 0.8rem;
		line-height: 1.55;
		background: none;
		border: none;
		padding: 0;
	}
	.md :global(blockquote) {
		border-left: 2px solid var(--color-base-300);
		padding-left: 0.9rem;
		color: color-mix(in oklch, var(--color-base-content) 65%, transparent);
	}
	.md :global(hr) {
		border: none;
		border-top: 1px solid var(--color-base-300);
		margin: 1.2em 0;
	}
	.md :global(table) {
		border-collapse: collapse;
		display: block;
		overflow-x: auto;
		font-variant-numeric: tabular-nums;
	}
	.md :global(th),
	.md :global(td) {
		border: 1px solid var(--color-base-300);
		padding: 0.35rem 0.6rem;
		text-align: left;
	}
	.md :global(th) {
		background: var(--color-base-200);
		font-weight: 600;
	}
	.md :global(img) {
		max-width: 100%;
	}
</style>
