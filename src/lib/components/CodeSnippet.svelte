<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Check, Copy } from '@lucide/svelte';

	let {
		baseUrl,
		apiKey = 'gw-sk-…',
		model
	}: { baseUrl: string; apiKey?: string; model: string } = $props();

	const tabs = ['cURL', 'Python', 'JavaScript'] as const;
	let active = $state<(typeof tabs)[number]>('cURL');
	let copied = $state(false);

	const snippets = $derived({
		cURL: `curl ${baseUrl}/chat/completions \\
  -H "Authorization: Bearer ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "messages": [{ "role": "user", "content": "hello" }]
  }'`,
		Python: `from openai import OpenAI

client = OpenAI(base_url="${baseUrl}", api_key="${apiKey}")

resp = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "hello"}],
)
print(resp.choices[0].message.content)`,
		JavaScript: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseUrl}",
  apiKey: "${apiKey}",
});

const resp = await client.chat.completions.create({
  model: "${model}",
  messages: [{ role: "user", content: "hello" }],
});
console.log(resp.choices[0].message.content);`
	} as Record<(typeof tabs)[number], string>);

	async function copy() {
		try {
			await navigator.clipboard.writeText(snippets[active]);
			copied = true;
			toast.success('Snippet copied');
			setTimeout(() => (copied = false), 1500);
		} catch {
			toast.error('Copy failed');
		}
	}
</script>

<div class="border border-base-300">
	<div class="flex items-center justify-between border-b border-base-300 bg-base-200">
		<div class="flex">
			{#each tabs as tab (tab)}
				<button
					class="border-r border-base-300 px-3 py-1.5 text-xs {active === tab
						? 'bg-base-100 font-medium'
						: 'text-base-content/60'}"
					onclick={() => (active = tab)}
				>
					{tab}
				</button>
			{/each}
		</div>
		<button class="flex items-center gap-1 px-3 py-1.5 text-xs hover:text-primary" onclick={copy}>
			{#if copied}<Check class="h-3.5 w-3.5" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
			{copied ? 'Copied' : 'Copy'}
		</button>
	</div>
	<pre class="overflow-x-auto p-4 font-mono text-xs leading-relaxed">{snippets[active]}</pre>
</div>
