import { DurableObject } from 'cloudflare:workers';
import sveltekit from './sveltekit.js';

const OBJECT_NAME = 'gateway';

async function ensureApp(env) {
	if (globalThis.__gatewayAlarm) {
		return;
	}
	await sveltekit.fetch(new Request('https://gateway.internal/healthz'), env);
}

export class GatewayDurableObject extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		globalThis.__gatewayStorage = ctx.storage;
		globalThis.__gatewayDb = undefined;
		globalThis.__gatewayInit = undefined;
	}

	async fetch(request) {
		return sveltekit.fetch(request, this.env, this.ctx);
	}

	async alarm() {
		await ensureApp(this.env);
		await globalThis.__gatewayAlarm();
	}
}

export default {
	async fetch(request, env) {
		const stub = env.GATEWAY.get(env.GATEWAY.idFromName(OBJECT_NAME));
		return stub.fetch(request);
	}
};
