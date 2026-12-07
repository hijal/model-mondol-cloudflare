import { PROVIDERS, PROVIDER_SLUGS } from '../src/lib/server/providers/defs.ts';

const TIMEOUT_MS = 15_000;
const CONCURRENCY = 8;

const REJECTED_KEY = 'model-mondol-provider-verification-not-a-real-key';

type Verdict = 'ok' | 'bad' | 'warn';

interface Result {
	slug: string;
	baseUrl: string;
	detail: string;
	verdict: Verdict;
}

function classify(status: number): { verdict: Verdict; detail: string } {
	if (status === 200) {
		return { verdict: 'ok', detail: '200 open listing' };
	}
	if (status === 401 || status === 403) {
		return { verdict: 'ok', detail: `${status} rejected key` };
	}
	if (status === 400) {
		return { verdict: 'ok', detail: '400 rejected key' };
	}
	if (status === 404 || status === 405) {
		return { verdict: 'bad', detail: `${status} no /models` };
	}
	if (status === 429) {
		return { verdict: 'warn', detail: '429 rate limited' };
	}
	if (status >= 500) {
		return { verdict: 'warn', detail: `${status} upstream error` };
	}
	return { verdict: 'bad', detail: `${status} unexpected` };
}

async function probe(slug: string, baseUrl: string): Promise<Result> {
	try {
		const res = await fetch(`${baseUrl}/models`, {
			headers: { Authorization: `Bearer ${REJECTED_KEY}` },
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		return { slug, baseUrl, ...classify(res.status) };
	} catch (err) {
		const cause = (err as { cause?: { code?: string } }).cause?.code;
		return {
			slug,
			baseUrl,
			verdict: 'bad',
			detail: `unreachable (${cause ?? (err as Error).name})`
		};
	}
}

async function main() {
	const queue = PROVIDER_SLUGS.map((slug) => ({ slug, baseUrl: PROVIDERS[slug].baseUrl }));
	const results: Result[] = [];

	async function worker() {
		for (let next = queue.shift(); next; next = queue.shift()) {
			results.push(await probe(next.slug, next.baseUrl));
		}
	}
	await Promise.all(Array.from({ length: CONCURRENCY }, worker));

	results.sort((a, b) => a.slug.localeCompare(b.slug));
	const mark = { ok: '✓', warn: '!', bad: '✗' } as const;
	for (const r of results) {
		console.log(`${mark[r.verdict]} ${r.slug.padEnd(16)} ${r.detail.padEnd(24)} ${r.baseUrl}`);
	}

	const bad = results.filter((r) => r.verdict === 'bad');
	const warn = results.filter((r) => r.verdict === 'warn');
	console.log(
		`\n${results.length} curated providers · ${results.length - bad.length - warn.length} ok · ${warn.length} warn · ${bad.length} bad`
	);

	if (bad.length > 0) {
		console.error(
			`\nUnreachable base URLs — fix or remove them in src/lib/server/providers/defs.ts:\n` +
				bad.map((r) => `  ${r.slug}: ${r.detail}`).join('\n')
		);
		process.exit(1);
	}
}

await main();
