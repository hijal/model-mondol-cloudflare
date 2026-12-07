import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import {
	combos,
	comboTargets,
	type Combo,
	type ComboStrategy,
	type ComboTarget,
	type ModelHealth
} from '$lib/server/db/schema';
import { getProvider } from '$lib/server/providers/service';
import { hasAvailableConnection } from '$lib/server/providers/connections';
import { findModel } from '$lib/server/models/service';
import { modelLocked, providerAvailability } from '$lib/server/routing/resilience';

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/i;

export interface ComboTargetView extends ComboTarget {
	ref: string;
	connected: boolean;
	health: ModelHealth | 'unknown';
	eligible: boolean;
	blockedReason: string | null;
}

export interface ComboView extends Combo {
	targets: ComboTargetView[];
}

export function listCombos(): ComboView[] {
	const rows = db.select().from(combos).orderBy(asc(combos.name)).all();
	return rows.map((c) => ({ ...c, targets: comboTargetViews(c.id) }));
}

function comboTargetViews(comboId: string): ComboTargetView[] {
	const targets = db
		.select()
		.from(comboTargets)
		.where(eq(comboTargets.comboId, comboId))
		.orderBy(asc(comboTargets.position), asc(comboTargets.createdAt))
		.all();

	return targets.map((t) => {
		const provider = getProvider(t.providerSlug);
		const model = provider ? findModel(provider.id, t.modelId) : null;
		const blockedReason = targetBlock(provider, model);
		return {
			...t,
			ref: `${t.providerSlug}/${t.modelId}`,
			connected: provider !== null,
			health: model?.health ?? 'unknown',
			eligible: blockedReason === null,
			blockedReason
		};
	});
}

function targetBlock(
	provider: ReturnType<typeof getProvider>,
	model: ReturnType<typeof findModel>
): string | null {
	if (!provider) {
		return 'provider not connected';
	}
	if (model?.health === 'dead') {
		return 'dead';
	}
	if (!providerAvailability(provider).available) {
		return 'circuit open';
	}
	if (!hasAvailableConnection(provider.id)) {
		return 'no usable key';
	}
	if (modelLocked(model)) {
		return 'locked';
	}
	return null;
}

export function createCombo(
	name: string
): { ok: true; combo: Combo } | { ok: false; error: string } {
	const trimmed = name.trim();
	if (!NAME_RE.test(trimmed)) {
		return { ok: false, error: 'Use letters, digits and hyphens (1-64 chars).' };
	}
	if (db.select().from(combos).where(eq(combos.name, trimmed)).get()) {
		return { ok: false, error: `A combo named "${trimmed}" already exists.` };
	}
	const combo = db.insert(combos).values({ name: trimmed }).returning().get();
	return { ok: true, combo };
}

export function deleteCombo(id: string): boolean {
	return db.delete(combos).where(eq(combos.id, id)).run().changes > 0;
}

export function setComboStrategy(id: string, strategy: ComboStrategy): boolean {
	const res = db
		.update(combos)
		.set({ strategy, updatedAt: new Date() })
		.where(eq(combos.id, id))
		.run();
	return res.changes > 0;
}

export function addComboTarget(
	comboId: string,
	providerSlug: string,
	modelId: string
): { ok: true } | { ok: false; error: string } {
	const combo = db.select().from(combos).where(eq(combos.id, comboId)).get();
	if (!combo) {
		return { ok: false, error: 'Combo not found.' };
	}
	if (!providerSlug || !modelId) {
		return { ok: false, error: 'Pick a model.' };
	}

	const exists = db
		.select()
		.from(comboTargets)
		.where(
			and(
				eq(comboTargets.comboId, comboId),
				eq(comboTargets.providerSlug, providerSlug),
				eq(comboTargets.modelId, modelId)
			)
		)
		.get();
	if (exists) {
		return { ok: false, error: 'That target is already in the chain.' };
	}

	const max = db
		.select({ v: sql<number>`coalesce(max(${comboTargets.position}), -1)` })
		.from(comboTargets)
		.where(eq(comboTargets.comboId, comboId))
		.get();

	db.insert(comboTargets)
		.values({ comboId, providerSlug, modelId, position: (max?.v ?? -1) + 1 })
		.run();
	touch(comboId);
	return { ok: true };
}

export function removeComboTarget(targetId: string): boolean {
	const t = db.select().from(comboTargets).where(eq(comboTargets.id, targetId)).get();
	if (!t) {
		return false;
	}
	db.delete(comboTargets).where(eq(comboTargets.id, targetId)).run();
	touch(t.comboId);
	return true;
}

export function moveComboTarget(targetId: string, dir: 'up' | 'down'): boolean {
	const t = db.select().from(comboTargets).where(eq(comboTargets.id, targetId)).get();
	if (!t) {
		return false;
	}
	const siblings = db
		.select()
		.from(comboTargets)
		.where(eq(comboTargets.comboId, t.comboId))
		.orderBy(asc(comboTargets.position), asc(comboTargets.createdAt))
		.all();
	const i = siblings.findIndex((s) => s.id === targetId);
	const j = dir === 'up' ? i - 1 : i + 1;
	if (j < 0 || j >= siblings.length) {
		return true;
	}

	db.transaction((tx) => {
		tx.update(comboTargets)
			.set({ position: siblings[j].position })
			.where(eq(comboTargets.id, siblings[i].id))
			.run();
		tx.update(comboTargets)
			.set({ position: siblings[i].position })
			.where(eq(comboTargets.id, siblings[j].id))
			.run();
	});
	touch(t.comboId);
	return true;
}

function touch(comboId: string): void {
	db.update(combos).set({ updatedAt: new Date() }).where(eq(combos.id, comboId)).run();
}
