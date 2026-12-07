import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	createVirtualKey,
	deleteVirtualKey,
	listVirtualKeys,
	setVirtualKeyAcl,
	setVirtualKeyDisabled,
	setVirtualKeyExpiry,
	setVirtualKeyLimits,
	type KeyLimits
} from '$lib/server/auth/virtual-keys';
import { listModels } from '$lib/server/models/service';
import { listCombos } from '$lib/server/combos/service';
import { listProviders } from '$lib/server/providers/service';
import { keyUsage } from '$lib/server/logs/service';
import { ORIGIN } from '$lib/server/env';
import { HTTP_STATUS } from '$lib/http-status';

function parseLimits(form: FormData): KeyLimits | { error: string } {
	const num = (name: string): number | null | typeof NaN => {
		const s = String(form.get(name) ?? '').trim();
		if (s === '') {
			return null;
		}
		const n = Number(s);
		return Number.isFinite(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER ? n : NaN;
	};
	const rpm = num('rpm');
	const tpm = num('tpm');
	if ([rpm, tpm].some(Number.isNaN)) {
		return {
			error: `Limits must be positive numbers up to ${Number.MAX_SAFE_INTEGER}, or blank for unlimited.`
		};
	}
	return {
		rpm: rpm as number | null,
		tpm: tpm as number | null
	};
}

function parseList(raw: FormDataEntryValue | null): string[] {
	return String(raw ?? '')
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

function parseExpiry(form: FormData): Date | null | { error: string } {
	const s = String(form.get('expiresAt') ?? '').trim();
	if (s === '') {
		return null;
	}
	const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59.999Z` : s);
	return Number.isNaN(d.getTime()) ? { error: 'Expiry must be a valid date.' } : d;
}

export const load: PageServerLoad = ({ url }) => {
	const models = listModels();
	const alive = models.find((m) => m.health === 'alive');
	const usage = keyUsage();

	return {
		keys: listVirtualKeys().map((k) => ({
			id: k.id,
			name: k.name,
			keyLast4: k.keyLast4,
			allowedProviders: k.allowedProviders,
			allowedModels: k.allowedModels,
			allowedCombos: k.allowedCombos,
			disabled: k.disabled,
			lastUsedAt: k.lastUsedAt,
			createdAt: k.createdAt,
			requests: usage.get(k.id)?.requests ?? 0,
			tokens: usage.get(k.id)?.tokens ?? 0,
			limits: {
				rpm: k.rpmLimit,
				tpm: k.tpmLimit
			},
			expiresAt: k.expiresAt
		})),
		providers: listProviders().map((p) => ({ slug: p.slug, name: p.name })),
		modelRefs: models.map((m) => m.ref),
		comboNames: listCombos().map((c) => c.name),
		baseUrl: (ORIGIN || url.origin).replace(/\/$/, '') + '/v1',
		sampleModel: alive?.ref ?? models[0]?.ref ?? 'openrouter/openai/gpt-4.1-nano'
	};
};

export const actions: Actions = {
	create: async ({ request }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (!name) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Name is required.' });
		}

		const allowed = form.getAll('providers').map(String).filter(Boolean);
		const models = parseList(form.get('models'));
		const combos = form.getAll('combos').map(String).filter(Boolean);
		const limits = parseLimits(form);
		if ('error' in limits) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: limits.error });
		}
		const expiresAt = parseExpiry(form);
		if (expiresAt && !(expiresAt instanceof Date)) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: expiresAt.error });
		}
		const { plaintext } = createVirtualKey({
			name,
			allowedProviders: allowed.length ? allowed : null,
			allowedModels: models.length ? models : null,
			allowedCombos: combos.length ? combos : null,
			limits,
			expiresAt: expiresAt as Date | null
		});
		return { created: plaintext };
	},

	setAcl: async ({ request }) => {
		const form = await request.formData();
		const ok = setVirtualKeyAcl(String(form.get('id') ?? ''), {
			providers: form.getAll('providers').map(String).filter(Boolean),
			models: parseList(form.get('models')),
			combos: form.getAll('combos').map(String).filter(Boolean)
		});
		if (!ok) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		return { aclSet: true };
	},

	setLimits: async ({ request }) => {
		const form = await request.formData();
		const limits = parseLimits(form);
		if ('error' in limits) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: limits.error });
		}
		const expiresAt = parseExpiry(form);
		if (expiresAt && !(expiresAt instanceof Date)) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: expiresAt.error });
		}
		const id = String(form.get('id') ?? '');
		if (!setVirtualKeyLimits(id, limits)) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		setVirtualKeyExpiry(id, expiresAt);
		return { limitsSet: true };
	},

	toggle: async ({ request }) => {
		const form = await request.formData();
		if (!setVirtualKeyDisabled(String(form.get('id')), form.get('disabled') === 'true')) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		return { ok: true };
	},

	delete: async ({ request }) => {
		const form = await request.formData();
		if (!deleteVirtualKey(String(form.get('id')))) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Key not found.' });
		}
		return { ok: true };
	}
};
