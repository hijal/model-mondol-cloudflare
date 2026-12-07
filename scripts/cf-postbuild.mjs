import { appendFileSync, copyFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '.svelte-kit/cloudflare');
const worker = resolve(out, '_worker.js');

if (!existsSync(worker)) {
	console.error(`[postbuild] ${worker} not found — run vite build first`);
	process.exit(1);
}

const existingWorker = readFileSync(worker, 'utf8');
if (!existingWorker.includes('GatewayDurableObject')) {
	renameSync(worker, resolve(out, 'sveltekit.js'));
	copyFileSync(resolve(root, 'worker/entry.js'), worker);
}

const ignore = resolve(out, '.assetsignore');
const current = existsSync(ignore) ? readFileSync(ignore, 'utf8') : '';
if (!current.split('\n').includes('sveltekit.js')) {
	appendFileSync(ignore, '\nsveltekit.js\n');
}

console.log('[postbuild] _worker.js → Durable Object wrapper, SvelteKit worker → sveltekit.js');
