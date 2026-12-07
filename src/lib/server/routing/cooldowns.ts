import { and, eq, gt, isNotNull, ne } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { connections, models, providers } from '$lib/server/db/schema';
import { effectiveCircuit } from './resilience';

export interface ModelCooldown {
	ref: string;
	provider: string;
	until: Date;
}

export interface ProviderCooldown {
	slug: string;
	name: string;
	state: string;
	failures: number;
	openedAt: Date | null;
}

export interface ConnectionCooldown {
	id: string;
	provider: string;
	last4: string;
	until: Date;
}

export interface Cooldowns {
	models: ModelCooldown[];
	providers: ProviderCooldown[];
	connections: ConnectionCooldown[];
}

export function activeCooldowns(): Cooldowns {
	const now = new Date();

	const lockedModels = db
		.select({
			modelId: models.modelId,
			slug: providers.slug,
			until: models.lockedUntil
		})
		.from(models)
		.innerJoin(providers, eq(providers.id, models.providerId))
		.where(and(isNotNull(models.lockedUntil), gt(models.lockedUntil, now)))
		.all();

	const openProviders = db
		.select()
		.from(providers)
		.where(ne(providers.circuitState, 'closed'))
		.all();

	const coolingConnections = db
		.select({
			id: connections.id,
			slug: providers.slug,
			last4: connections.keyLast4,
			until: connections.rateLimitedUntil
		})
		.from(connections)
		.innerJoin(providers, eq(providers.id, connections.providerId))
		.where(and(isNotNull(connections.rateLimitedUntil), gt(connections.rateLimitedUntil, now)))
		.all();

	return {
		models: lockedModels.map((m) => ({
			ref: `${m.slug}/${m.modelId}`,
			provider: m.slug,
			until: m.until as Date
		})),
		providers: openProviders.map((p) => ({
			slug: p.slug,
			name: p.name,
			state: effectiveCircuit(p),
			failures: p.circuitFailures,
			openedAt: p.circuitOpenedAt
		})),
		connections: coolingConnections.map((c) => ({
			id: c.id,
			provider: c.slug,
			last4: c.last4,
			until: c.until as Date
		}))
	};
}

export function clearModelLock(ref: string): void {
	const slash = ref.indexOf('/');
	if (slash === -1) {
		return;
	}
	const slug = ref.slice(0, slash);
	const modelId = ref.slice(slash + 1);
	const provider = db.select().from(providers).where(eq(providers.slug, slug)).get();
	if (!provider) {
		return;
	}
	db.update(models)
		.set({ lockedUntil: null, health: 'untested' })
		.where(and(eq(models.providerId, provider.id), eq(models.modelId, modelId)))
		.run();
}

export function resetProviderCircuit(slug: string): void {
	db.update(providers)
		.set({
			circuitState: 'closed',
			circuitFailures: 0,
			circuitOpenedAt: null,
			updatedAt: new Date()
		})
		.where(eq(providers.slug, slug))
		.run();
}

export function clearConnectionCooldown(id: string): void {
	db.update(connections).set({ rateLimitedUntil: null }).where(eq(connections.id, id)).run();
}
