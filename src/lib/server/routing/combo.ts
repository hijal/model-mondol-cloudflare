import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { combos, comboTargets, type ComboStrategy } from '$lib/server/db/schema';
import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import { GatewayError, type ResolvedTarget } from '$lib/server/gateway/resolve';
import { getProvider } from '$lib/server/providers/service';
import { getAvailableConnection, hasAvailableConnection } from '$lib/server/providers/connections';
import { findModel } from '$lib/server/models/service';
import { modelLocked, providerAvailability } from './resilience';
import { orderTargets } from './strategy';
import { HTTP_STATUS } from '$lib/http-status';

const PREFIX = 'combo/';

export function isComboRef(model: string): boolean {
	return model.startsWith(PREFIX);
}

export interface SkippedTarget {
	ref: string;
	reason: string;
}

export interface ComboPlan {
	name: string;
	comboId: string;
	strategy: ComboStrategy;
	targets: ResolvedTarget[];
	skipped: SkippedTarget[];
}

export function resolveCombo(model: string, key: VirtualKeyContext): ComboPlan {
	const name = model.slice(PREFIX.length);
	if (!name) {
		throw new GatewayError(HTTP_STATUS.BAD_REQUEST, 'Combo reference must be "combo/<name>".');
	}

	if (key.allowedCombos && !key.allowedCombos.includes(name)) {
		throw new GatewayError(
			HTTP_STATUS.FORBIDDEN,
			`This API key is not allowed to use combo "${name}".`,
			'permission_error'
		);
	}

	const combo = db.select().from(combos).where(eq(combos.name, name)).get();
	if (!combo) {
		throw new GatewayError(
			HTTP_STATUS.NOT_FOUND,
			`Combo "${name}" is not defined on this gateway.`
		);
	}

	const rows = db
		.select()
		.from(comboTargets)
		.where(eq(comboTargets.comboId, combo.id))
		.orderBy(asc(comboTargets.position), asc(comboTargets.createdAt))
		.all();
	if (rows.length === 0) {
		throw new GatewayError(HTTP_STATUS.UNPROCESSABLE_ENTITY, `Combo "${name}" has no targets.`);
	}

	const targets: ResolvedTarget[] = [];
	const skipped: SkippedTarget[] = [];

	for (const t of rows) {
		const ref = `${t.providerSlug}/${t.modelId}`;
		if (key.allowedProviders && !key.allowedProviders.includes(t.providerSlug)) {
			skipped.push({ ref, reason: 'key not allowed' });
			continue;
		}
		if (key.allowedModels && !key.allowedModels.includes(ref)) {
			skipped.push({ ref, reason: 'key not allowed' });
			continue;
		}
		const provider = getProvider(t.providerSlug);
		if (!provider) {
			skipped.push({ ref, reason: 'provider not connected' });
			continue;
		}
		const known = findModel(provider.id, t.modelId);
		if (known?.health === 'dead') {
			skipped.push({ ref, reason: 'dead' });
			continue;
		}
		if (!providerAvailability(provider).available) {
			skipped.push({ ref, reason: 'circuit open' });
			continue;
		}
		const hasConn = t.connectionId
			? Boolean(getAvailableConnection(provider.id, t.connectionId))
			: hasAvailableConnection(provider.id);
		if (!hasConn) {
			skipped.push({ ref, reason: 'no usable key' });
			continue;
		}
		if (modelLocked(known)) {
			skipped.push({ ref, reason: 'locked' });
			continue;
		}
		targets.push({ provider, modelId: t.modelId, ref, connectionId: t.connectionId });
	}

	if (targets.length === 0) {
		const detail = skipped.map((s) => `${s.ref} (${s.reason})`).join(', ');
		throw new GatewayError(
			HTTP_STATUS.SERVICE_UNAVAILABLE,
			`Combo "${name}" has no eligible target: ${detail}`,
			'no_healthy_target'
		);
	}

	return {
		name,
		comboId: combo.id,
		strategy: combo.strategy,
		targets: orderTargets(combo.strategy, targets, combo.id),
		skipped
	};
}
