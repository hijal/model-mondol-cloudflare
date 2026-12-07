import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import {
	models,
	providers,
	type Model,
	type Provider,
	type CircuitState
} from '$lib/server/db/schema';
import { classifyStatus } from './failover';
import { HTTP_STATUS } from '$lib/http-status';

export const CIRCUIT_THRESHOLD = 5;
export const CIRCUIT_COOLDOWN_MS = 60_000;
const MODEL_LOCKOUT_MS = 300_000;

export interface Availability {
	available: boolean;
	reason?: 'circuit_open';
	until?: Date;
}

export function effectiveCircuit(provider: Provider): CircuitState {
	if (provider.circuitState === 'open' && provider.circuitOpenedAt) {
		if (Date.now() - provider.circuitOpenedAt.getTime() >= CIRCUIT_COOLDOWN_MS) {
			return 'half_open';
		}
	}
	return provider.circuitState;
}

export function providerAvailability(provider: Provider): Availability {
	if (effectiveCircuit(provider) === 'open') {
		return {
			available: false,
			reason: 'circuit_open',
			until: provider.circuitOpenedAt
				? new Date(provider.circuitOpenedAt.getTime() + CIRCUIT_COOLDOWN_MS)
				: undefined
		};
	}
	return { available: true };
}

export function modelLocked(model: Model | null | undefined): boolean {
	return Boolean(model?.lockedUntil && model.lockedUntil.getTime() > Date.now());
}

export function recordUpstreamOutcome(input: {
	provider: Provider;
	modelId: string;
	status: number | null;
}): void {
	const { modelId, status } = input;
	const providerId = input.provider.id;
	const now = new Date();

	const lockModel = (until: Date | null) =>
		db
			.update(models)
			.set({ lockedUntil: until })
			.where(and(eq(models.providerId, providerId), eq(models.modelId, modelId)))
			.run();

	if (status !== null && status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES) {
		db.update(providers)
			.set({ circuitState: 'closed', circuitFailures: 0, circuitOpenedAt: null })
			.where(eq(providers.id, providerId))
			.run();
		lockModel(null);
		return;
	}

	if (status === HTTP_STATUS.TOO_MANY_REQUESTS) {
		return;
	}

	if (status === HTTP_STATUS.NOT_FOUND) {
		lockModel(new Date(Date.now() + MODEL_LOCKOUT_MS));
		return;
	}

	if (status !== null && classifyStatus(status) === 'permanent') {
		return;
	}

	const current = db.select().from(providers).where(eq(providers.id, providerId)).get();
	if (!current) {
		return;
	}
	const failures = current.circuitFailures + 1;
	const effective = effectiveCircuit(current);
	const trip =
		(failures >= CIRCUIT_THRESHOLD && current.circuitState !== 'open') || effective === 'half_open';
	db.update(providers)
		.set({
			circuitFailures: failures,
			circuitState: trip ? 'open' : current.circuitState,
			circuitOpenedAt: trip ? now : current.circuitOpenedAt
		})
		.where(eq(providers.id, providerId))
		.run();
}

export function parseRetryAfter(header: string | null): number | null {
	if (!header) {
		return null;
	}
	const secs = Number(header);
	if (Number.isFinite(secs)) {
		return Math.max(0, secs * 1000);
	}
	const at = Date.parse(header);
	return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}
