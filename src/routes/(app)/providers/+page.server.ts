import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isProviderSlug, listConnectableProviders } from '$lib/server/providers/registry';
import {
	addCustomProvider,
	connectProvider,
	disconnectProvider,
	getProvider,
	listProviders,
	setProviderCompat,
	setProviderImportScope,
	type ConnectResult
} from '$lib/server/providers/service';
import {
	addConnection,
	listConnections,
	removeConnection,
	setConnectionActive
} from '$lib/server/providers/connections';
import {
	applyImportScope,
	discoverProvider,
	providerModelCounts
} from '$lib/server/models/discover';
import { providerAvailability } from '$lib/server/routing/resilience';
import type { ImportScope } from '$lib/server/db/schema';
import { HTTP_STATUS } from '$lib/http-status';

const SCOPES: ImportScope[] = ['all', 'free', 'selected'];

function smartScope(free: number): ImportScope {
	return free > 0 ? 'free' : 'all';
}

export const load: PageServerLoad = () => {
	const connectedRows = listProviders();
	const connectedSlugs = new Set(connectedRows.map((p) => p.slug));

	const connected = connectedRows.map((p) => {
		const counts = providerModelCounts(p.id);
		const avail = providerAvailability(p);
		return {
			slug: p.slug,
			name: p.name,
			baseUrl: p.baseUrl,
			custom: !isProviderSlug(p.slug),
			status: p.status,
			lastSyncedAt: p.lastSyncedAt,
			importScope: p.importScope,
			totalModels: counts.total,
			trackedModels: counts.tracked,
			freeModels: counts.free,
			compat: {
				developerRole: (p.compat?.developerRole as string) ?? null,
				maxTokensField: (p.compat?.maxTokensField as string) ?? null,
				toolChoice: (p.compat?.toolChoice as string) ?? null,
				streamOptions:
					p.compat?.streamOptions === true ? 'on' : p.compat?.streamOptions === false ? 'off' : null
			},
			blocked: avail.available ? null : 'circuit open',
			connections: listConnections(p.id).map((c) => ({
				id: c.id,
				last4: c.keyLast4,
				isActive: c.isActive,
				rateLimitedUntil: c.rateLimitedUntil,
				authFailures: c.authFailures
			}))
		};
	});

	const catalog = listConnectableProviders()
		.filter((def) => !connectedSlugs.has(def.slug))
		.map((def) => ({
			slug: def.slug,
			name: def.name,
			keysUrl: def.keysUrl,
			baseUrl: def.baseUrl,
			custom: !def.curated
		}));

	return { connected, catalog };
};

async function afterConnect(slug: string, result: ConnectResult) {
	if (!result.ok) {
		return fail(HTTP_STATUS.BAD_REQUEST, { slug, error: result.error });
	}
	if (!result.provider) {
		return { slug, connected: true, discovered: 0 };
	}

	const res = await discoverProvider(result.provider).catch((err: Error) => ({
		error: err.message,
		discovered: 0
	}));
	if ('error' in res && res.error) {
		return fail(HTTP_STATUS.BAD_GATEWAY, {
			slug,
			error: `Connected, but model discovery failed: ${res.error}`
		});
	}

	const counts = providerModelCounts(result.provider.id);
	const scope = smartScope(counts.free);
	setProviderImportScope(result.provider.id, scope);
	applyImportScope(result.provider.id, scope);
	const after = providerModelCounts(result.provider.id);

	return {
		slug,
		name: result.provider.name,
		connected: true,
		discovered: res.discovered,
		total: after.total,
		free: after.free,
		tracked: after.tracked,
		scope
	};
}

export const actions: Actions = {
	connect: async ({ request }) => {
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '');
		return afterConnect(slug, await connectProvider(slug, String(form.get('apiKey') ?? '')));
	},

	addCustom: async ({ request }) => {
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '')
			.trim()
			.toLowerCase();
		const result = await addCustomProvider({
			name: String(form.get('name') ?? ''),
			slug,
			baseUrl: String(form.get('baseUrl') ?? ''),
			keysUrl: String(form.get('keysUrl') ?? ''),
			apiKey: String(form.get('apiKey') ?? '')
		});
		return afterConnect(slug, result);
	},

	setScope: async ({ request }) => {
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '');
		const scope = String(form.get('scope') ?? '') as ImportScope;
		if (!SCOPES.includes(scope)) {
			return fail(HTTP_STATUS.BAD_REQUEST, { slug, error: 'Unknown import scope.' });
		}

		const provider = getProvider(slug);
		if (!provider) {
			return fail(HTTP_STATUS.NOT_FOUND, { slug, error: 'Not connected.' });
		}

		setProviderImportScope(provider.id, scope);
		applyImportScope(provider.id, scope);
		const counts = providerModelCounts(provider.id);
		return { slug, scope, total: counts.total, free: counts.free, tracked: counts.tracked };
	},

	setCompat: async ({ request }) => {
		const form = await request.formData();
		const provider = getProvider(String(form.get('slug') ?? ''));
		if (!provider) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Not connected.' });
		}
		setProviderCompat(provider.id, {
			developerRole: form.get('developerRole'),
			maxTokensField: form.get('maxTokensField'),
			toolChoice: form.get('toolChoice'),
			streamOptions: form.get('streamOptions')
		});
		return { slug: provider.slug, compatSet: true };
	},

	addKey: async ({ request }) => {
		const form = await request.formData();
		const provider = getProvider(String(form.get('slug') ?? ''));
		if (!provider) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Not connected.' });
		}
		const result = await addConnection(
			provider.id,
			provider.slug,
			String(form.get('apiKey') ?? '')
		);
		if (!result.ok) {
			return fail(HTTP_STATUS.BAD_REQUEST, { slug: provider.slug, error: result.error });
		}
		return { slug: provider.slug, keyAdded: true };
	},

	toggleKey: async ({ request }) => {
		const form = await request.formData();
		if (!setConnectionActive(String(form.get('id') ?? ''), form.get('active') === 'true')) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		return { ok: true };
	},

	removeKey: async ({ request }) => {
		const form = await request.formData();
		const provider = getProvider(String(form.get('slug') ?? ''));
		if (!provider) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Not connected.' });
		}
		if (listConnections(provider.id).length <= 1) {
			return fail(HTTP_STATUS.BAD_REQUEST, {
				slug: provider.slug,
				error: 'A provider needs at least one key.'
			});
		}
		if (!removeConnection(String(form.get('id') ?? ''), provider.id)) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		return { ok: true };
	},

	resync: async ({ request }) => {
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '');
		const provider = getProvider(slug);
		if (!provider) {
			return fail(HTTP_STATUS.NOT_FOUND, { slug, error: 'Not connected.' });
		}
		const res = await discoverProvider(provider);
		if (res.error) {
			return fail(HTTP_STATUS.BAD_GATEWAY, { slug, error: res.error });
		}
		return { slug, resynced: res.discovered, tracked: res.tracked };
	},

	disconnect: async ({ request }) => {
		const form = await request.formData();
		const slug = String(form.get('slug') ?? '');
		if (!disconnectProvider(slug)) {
			return fail(HTTP_STATUS.NOT_FOUND, { slug, error: 'Not connected.' });
		}
		return { slug, disconnected: true };
	}
};
