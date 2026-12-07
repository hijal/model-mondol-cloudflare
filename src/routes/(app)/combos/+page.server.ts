import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
	addComboTarget,
	createCombo,
	deleteCombo,
	listCombos,
	moveComboTarget,
	removeComboTarget,
	setComboStrategy
} from '$lib/server/combos/service';
import { listModels } from '$lib/server/models/service';
import { ROUTING_STRATEGIES, isRoutingStrategy } from '$lib/server/routing/strategy';
import { HTTP_STATUS } from '$lib/http-status';

export const load: PageServerLoad = () => {
	return {
		combos: listCombos(),
		strategies: ROUTING_STRATEGIES,
		models: listModels().map((m) => ({
			ref: m.ref,
			providerSlug: m.providerSlug,
			modelId: m.modelId
		}))
	};
};

export const actions: Actions = {
	create: async ({ request }) => {
		const name = String((await request.formData()).get('name') ?? '');
		const result = createCombo(name);
		if (!result.ok) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: result.error });
		}
		return { created: result.combo.name };
	},

	delete: async ({ request }) => {
		if (!deleteCombo(String((await request.formData()).get('id') ?? ''))) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Combo not found.' });
		}
		return { deleted: true };
	},

	setStrategy: async ({ request }) => {
		const form = await request.formData();
		const strategy = String(form.get('strategy') ?? '');
		if (!isRoutingStrategy(strategy)) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Unknown strategy.' });
		}
		if (!setComboStrategy(String(form.get('id') ?? ''), strategy)) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Combo not found.' });
		}
		return { strategySet: true };
	},

	addTarget: async ({ request }) => {
		const form = await request.formData();
		const ref = String(form.get('ref') ?? '');
		const slash = ref.indexOf('/');
		if (slash === -1) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Pick a model.' });
		}
		const result = addComboTarget(
			String(form.get('comboId') ?? ''),
			ref.slice(0, slash),
			ref.slice(slash + 1)
		);
		if (!result.ok) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: result.error });
		}
		return { targetAdded: true };
	},

	removeTarget: async ({ request }) => {
		if (!removeComboTarget(String((await request.formData()).get('id') ?? ''))) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Target not found.' });
		}
		return { targetRemoved: true };
	},

	move: async ({ request }) => {
		const form = await request.formData();
		const dir = form.get('dir') === 'up' ? 'up' : 'down';
		if (!moveComboTarget(String(form.get('id') ?? ''), dir)) {
			return fail(HTTP_STATUS.NOT_FOUND, { error: 'Target not found.' });
		}
		return { moved: true };
	}
};
