import type { Actions, PageServerLoad } from './$types';
import { listRequestLogs, usageToday } from '$lib/server/logs/service';
import { healthSummary } from '$lib/server/models/service';
import { listProviders } from '$lib/server/providers/service';
import { runSync } from '$lib/server/sync';
import {
	activeCooldowns,
	clearConnectionCooldown,
	clearModelLock,
	resetProviderCircuit
} from '$lib/server/routing/cooldowns';

export const load: PageServerLoad = () => {
	return {
		usage: usageToday(),
		health: healthSummary(),
		providers: listProviders().map((p) => ({
			slug: p.slug,
			name: p.name,
			status: p.status,
			lastSyncedAt: p.lastSyncedAt
		})),
		recentLogs: listRequestLogs({ limit: 12 }),
		cooldowns: activeCooldowns()
	};
};

export const actions: Actions = {
	sync: async () => {
		await runSync();
		return { synced: true };
	},

	clearModelLock: async ({ request }) => {
		clearModelLock(String((await request.formData()).get('ref') ?? ''));
		return { cooldownCleared: true };
	},

	resetCircuit: async ({ request }) => {
		resetProviderCircuit(String((await request.formData()).get('slug') ?? ''));
		return { cooldownCleared: true };
	},

	clearKeyCooldown: async ({ request }) => {
		clearConnectionCooldown(String((await request.formData()).get('id') ?? ''));
		return { cooldownCleared: true };
	}
};
