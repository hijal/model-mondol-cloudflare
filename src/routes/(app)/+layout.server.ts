import type { LayoutServerLoad } from './$types';
import { listProviders } from '$lib/server/providers/service';
import { healthSummary } from '$lib/server/models/service';
import { authEnabled } from '$lib/server/auth/session';
import { isSyncing } from '$lib/server/sync';

export const load: LayoutServerLoad = ({ locals }) => {
	const providers = listProviders();
	const lastSync = providers.reduce<Date | null>((acc, p) => {
		const t = p.lastSyncedAt ? new Date(p.lastSyncedAt) : null;
		return t && (!acc || t > acc) ? t : acc;
	}, null);

	return {
		user: locals.user,
		authEnabled: authEnabled(),
		providerCount: providers.length,
		health: healthSummary(),
		syncing: isSyncing(),
		lastSync
	};
};
