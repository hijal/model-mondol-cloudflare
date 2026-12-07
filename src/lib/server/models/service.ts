import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { models, providers, type Model, type ModelHealth } from '$lib/server/db/schema';
import { statusToHealth } from '$lib/health';

export { statusToHealth };

export interface ModelWithProvider extends Model {
	providerSlug: string;
	providerName: string;
	ref: string;
}

export interface ModelFilter {
	providerSlug?: string;
	freeOnly?: boolean;
	health?: ModelHealth;
	includeMissing?: boolean;
	includeExcluded?: boolean;
	limit?: number;
}

export function listModels(filter?: ModelFilter): ModelWithProvider[] {
	const where = [];
	if (!filter?.includeMissing) {
		where.push(eq(models.missing, false));
	}
	if (!filter?.includeExcluded) {
		where.push(eq(models.excluded, false));
	}
	if (filter?.providerSlug) {
		where.push(eq(providers.slug, filter.providerSlug));
	}
	if (filter?.freeOnly) {
		where.push(eq(models.isFree, true));
	}
	if (filter?.health) {
		where.push(eq(models.health, filter.health));
	}

	const query = db
		.select({ model: models, providerSlug: providers.slug, providerName: providers.name })
		.from(models)
		.innerJoin(providers, eq(models.providerId, providers.id))
		.where(where.length ? and(...where) : undefined)
		.orderBy(providers.slug, models.modelId);

	const rows = filter?.limit ? query.limit(filter.limit).all() : query.all();

	return rows.map(({ model, providerSlug, providerName }) => ({
		...model,
		providerSlug,
		providerName,
		ref: `${providerSlug}/${model.modelId}`
	}));
}

export function countModels(providerSlug?: string): {
	total: number;
	tracked: number;
	free: number;
	trackedFree: number;
} {
	const scope = providerSlug ? eq(providers.slug, providerSlug) : undefined;
	const row = db
		.select({
			total: sql<number>`count(*)`,
			tracked: sql<number>`sum(case when ${models.excluded} then 0 else 1 end)`,
			free: sql<number>`sum(case when ${models.isFree} then 1 else 0 end)`,
			trackedFree: sql<number>`sum(case when ${models.isFree} and not ${models.excluded} then 1 else 0 end)`
		})
		.from(models)
		.innerJoin(providers, eq(models.providerId, providers.id))
		.where(scope ? and(eq(models.missing, false), scope) : eq(models.missing, false))
		.get();
	return {
		total: row?.total ?? 0,
		tracked: row?.tracked ?? 0,
		free: row?.free ?? 0,
		trackedFree: row?.trackedFree ?? 0
	};
}

export function setModelsExcluded(refs: string[], excluded: boolean): number {
	const bySlug = new Map<string, string[]>();
	for (const ref of refs) {
		const slash = ref.indexOf('/');
		if (slash === -1) {
			continue;
		}
		const slug = ref.slice(0, slash);
		const modelId = ref.slice(slash + 1);
		if (!bySlug.has(slug)) {
			bySlug.set(slug, []);
		}
		bySlug.get(slug)!.push(modelId);
	}

	let changed = 0;
	for (const [slug, ids] of bySlug) {
		const provider = db.select().from(providers).where(eq(providers.slug, slug)).get();
		if (!provider) {
			continue;
		}
		for (let i = 0; i < ids.length; i += 90) {
			const res = db
				.update(models)
				.set({ excluded, updatedAt: new Date() })
				.where(
					and(eq(models.providerId, provider.id), inArray(models.modelId, ids.slice(i, i + 90)))
				)
				.run();
			changed += res.changes;
		}
		db.update(providers)
			.set({ importScope: 'selected', updatedAt: new Date() })
			.where(eq(providers.id, provider.id))
			.run();
	}
	return changed;
}

export function findModel(providerId: string, modelId: string): Model | null {
	return (
		db
			.select()
			.from(models)
			.where(and(eq(models.providerId, providerId), eq(models.modelId, modelId)))
			.get() ?? null
	);
}

export function recordModelHealth(
	providerId: string,
	modelId: string,
	outcome: { health: ModelHealth; latencyMs?: number }
): void {
	db.update(models)
		.set({
			health: outcome.health,
			lastLatencyMs: outcome.latencyMs ?? null,
			lastCheckedAt: new Date(),
			updatedAt: new Date()
		})
		.where(and(eq(models.providerId, providerId), eq(models.modelId, modelId)))
		.run();
}

export interface HealthSummary {
	total: number;
	alive: number;
	rate_limited: number;
	dead: number;
	untested: number;
}

export function healthSummary(): HealthSummary {
	const rows = db
		.select({ health: models.health, count: sql<number>`count(*)` })
		.from(models)
		.where(and(eq(models.missing, false), eq(models.excluded, false)))
		.groupBy(models.health)
		.all();

	const summary: HealthSummary = { total: 0, alive: 0, rate_limited: 0, dead: 0, untested: 0 };
	for (const r of rows) {
		summary[r.health as keyof Omit<HealthSummary, 'total'>] = r.count;
		summary.total += r.count;
	}
	return summary;
}
