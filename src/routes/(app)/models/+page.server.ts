import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { countModels, listModels, setModelsExcluded } from '$lib/server/models/service';
import { listProviders } from '$lib/server/providers/service';
import { modelThroughput } from '$lib/server/logs/service';
import { probeModel, probeModels } from '$lib/server/gateway/probe';
import { HTTP_STATUS } from '$lib/http-status';

const ROW_LIMIT = 1000;

export const load: PageServerLoad = ({ url }) => {
	const provider = url.searchParams.get('provider') ?? '';
	const freeOnly = url.searchParams.get('free') !== '0';
	const untrackedParam = url.searchParams.get('untracked');
	const explicitUntracked = untrackedParam === '1';
	const untracked = untrackedParam === '1' || (provider !== '' && untrackedParam !== '0');

	const rows = listModels({
		providerSlug: provider || undefined,
		freeOnly,
		includeMissing: false,
		includeExcluded: untracked,
		limit: ROW_LIMIT + 1
	});

	const throughput = modelThroughput();

	const models = rows.slice(0, ROW_LIMIT).map((m) => ({
		ref: m.ref,
		providerSlug: m.providerSlug,
		displayName: m.displayName,
		contextLength: m.contextLength,
		isFree: m.isFree,
		excluded: m.excluded,
		health: m.health,
		lastLatencyMs: m.lastLatencyMs,
		tokensPerSec: throughput.get(m.ref) ?? null,
		lastCheckedAt: m.lastCheckedAt,
		missing: m.missing,
		capabilities: m.capabilities
	}));

	return {
		models,
		truncated: rows.length > ROW_LIMIT,
		rowLimit: ROW_LIMIT,
		counts: countModels(provider || undefined),
		hasAnyModels: countModels().total > 0,
		provider,
		freeOnly,
		untracked,
		explicitUntracked,
		providers: listProviders().map((p) => p.slug)
	};
};

export const actions: Actions = {
	test: async ({ request }) => {
		const ref = String((await request.formData()).get('ref') ?? '');
		if (!ref) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Missing model.' });
		}
		const result = await probeModel(ref);
		return { tested: result };
	},

	testScope: async ({ request }) => {
		const form = await request.formData();
		const scope = String(form.get('scope') ?? 'untested');
		const providerSlug = String(form.get('provider') ?? '').trim() || undefined;
		const freeOnly = form.get('freeOnly') !== 'false';
		const summary = await probeModels(
			scope === 'all' ? 'all' : scope === 'free' ? 'free' : 'untested',
			{ providerSlug, freeOnly }
		);
		return { bulk: summary };
	},

	setExcluded: async ({ request }) => {
		const form = await request.formData();
		const refs = form.getAll('ref').map(String).filter(Boolean);
		const excluded = form.get('excluded') === 'true';
		if (!refs.length) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'No models selected.' });
		}
		const changed = setModelsExcluded(refs, excluded);
		return { setExcluded: { changed, excluded } };
	}
};
