import type { PageServerLoad } from './$types';
import { listModels } from '$lib/server/models/service';

const RANK: Record<string, number> = { alive: 0, rate_limited: 1, untested: 2, dead: 3 };

export const load: PageServerLoad = () => {
	const models = listModels()
		.filter((m) => m.health !== 'dead')
		.map((m) => ({ ref: m.ref, providerSlug: m.providerSlug, health: m.health, isFree: m.isFree }))
		.sort((a, b) => (RANK[a.health] ?? 9) - (RANK[b.health] ?? 9) || a.ref.localeCompare(b.ref));

	return { models };
};
