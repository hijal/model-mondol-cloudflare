import { and, asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import {
	comboTargets,
	connections,
	AUTH_FAILURE_LIMIT,
	type Connection
} from '$lib/server/db/schema';
import { decryptSecret, encryptSecret, last4, safeEqual } from '$lib/server/crypto';
import { validateKey } from './upstream';
import { HTTP_STATUS } from '$lib/http-status';

const RATE_LIMIT_COOLDOWN_MS = 60_000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 3_600_000;
const AUTH_403_PATTERN =
	/\b(invalid|revoked|expired|disabled|missing|incorrect|bad|unknown)\b[^.\n]{0,40}\b(api[_ -]?key|token|auth|credential)|\b(unauthorized|authentication\s+failed|invalid\s+key)\b/i;

export function listConnections(providerId: string): Connection[] {
	return db
		.select()
		.from(connections)
		.where(eq(connections.providerId, providerId))
		.orderBy(asc(connections.createdAt))
		.all();
}

export function connectionApiKey(connection: Connection): string {
	return decryptSecret({
		ciphertext: connection.keyCiphertext,
		iv: connection.keyIv,
		authTag: connection.keyAuthTag
	});
}

export function hasMatchingKey(providerId: string, apiKey: string): boolean {
	for (const c of listConnections(providerId)) {
		try {
			if (safeEqual(connectionApiKey(c), apiKey)) {
				return true;
			}
		} catch (err) {
			console.error(`[connections] failed to decrypt key ${c.id}:`, err);
		}
	}
	return false;
}

export function connectionAvailable(c: Connection): boolean {
	if (!c.isActive) {
		return false;
	}
	return !(c.rateLimitedUntil && c.rateLimitedUntil.getTime() > Date.now());
}

export function getAvailableConnection(
	providerId: string,
	connectionId: string
): Connection | null {
	const c = db
		.select()
		.from(connections)
		.where(and(eq(connections.id, connectionId), eq(connections.providerId, providerId)))
		.get();
	if (!c || !connectionAvailable(c)) {
		return null;
	}
	return c;
}

export function hasAvailableConnection(providerId: string): boolean {
	return listConnections(providerId).some(connectionAvailable);
}

export function pickConnection(providerId: string, preferredId?: string | null): Connection | null {
	if (preferredId) {
		const pinned = getAvailableConnection(providerId, preferredId);
		if (!pinned) {
			return null;
		}
		db.update(connections)
			.set({ lastUsedAt: new Date() })
			.where(eq(connections.id, pinned.id))
			.run();
		return pinned;
	}
	const usable = listConnections(providerId).filter(connectionAvailable);
	if (usable.length === 0) {
		return null;
	}
	usable.sort((a, b) => (a.lastUsedAt?.getTime() ?? 0) - (b.lastUsedAt?.getTime() ?? 0));
	const chosen = usable[0];
	db.update(connections).set({ lastUsedAt: new Date() }).where(eq(connections.id, chosen.id)).run();
	return chosen;
}

export async function addConnection(
	providerId: string,
	slug: string,
	apiKey: string
): Promise<{ ok: true; connection: Connection } | { ok: false; error: string }> {
	const key = apiKey.trim();
	if (!key) {
		return { ok: false, error: 'API key is required.' };
	}

	if (hasMatchingKey(providerId, key)) {
		return { ok: false, error: 'That key is already added.' };
	}

	const validation = await validateKey(slug, key);
	if (!validation.ok) {
		return { ok: false, error: validation.error };
	}

	const enc = encryptSecret(key);
	const connection = db
		.insert(connections)
		.values({
			providerId,
			keyCiphertext: enc.ciphertext,
			keyIv: enc.iv,
			keyAuthTag: enc.authTag,
			keyLast4: last4(key)
		})
		.returning()
		.get();
	return { ok: true, connection };
}

export function removeConnection(id: string, providerId?: string): boolean {
	const row = db.select().from(connections).where(eq(connections.id, id)).get();
	if (!row) {
		return false;
	}
	if (providerId && row.providerId !== providerId) {
		return false;
	}
	db.transaction((tx) => {
		tx.update(comboTargets)
			.set({ connectionId: null })
			.where(eq(comboTargets.connectionId, id))
			.run();
		tx.delete(connections).where(eq(connections.id, id)).run();
	});
	return true;
}

export function setConnectionActive(id: string, isActive: boolean): boolean {
	const res = db
		.update(connections)
		.set(
			isActive ? { isActive: true, authFailures: 0, rateLimitedUntil: null } : { isActive: false }
		)
		.where(eq(connections.id, id))
		.run();
	return res.changes > 0;
}

function isAuthFailureStatus(status: number | null, errorBody?: string | null): boolean {
	if (status === HTTP_STATUS.UNAUTHORIZED) {
		return true;
	}
	if (status === HTTP_STATUS.FORBIDDEN && errorBody) {
		return AUTH_403_PATTERN.test(errorBody);
	}
	return false;
}

export function recordConnectionOutcome(
	connectionId: string,
	status: number | null,
	retryAfterMs?: number | null,
	errorBody?: string | null
): void {
	if (status === HTTP_STATUS.TOO_MANY_REQUESTS) {
		const cooldownMs =
			retryAfterMs != null && retryAfterMs > 0
				? Math.min(retryAfterMs, MAX_RATE_LIMIT_COOLDOWN_MS)
				: RATE_LIMIT_COOLDOWN_MS;
		db.update(connections)
			.set({ rateLimitedUntil: new Date(Date.now() + cooldownMs) })
			.where(eq(connections.id, connectionId))
			.run();
		return;
	}

	if (status !== null && status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES) {
		db.update(connections)
			.set({ authFailures: 0, rateLimitedUntil: null })
			.where(and(eq(connections.id, connectionId), eq(connections.isActive, true)))
			.run();
		return;
	}

	if (isAuthFailureStatus(status, errorBody)) {
		const c = db.select().from(connections).where(eq(connections.id, connectionId)).get();
		if (!c) {
			return;
		}
		const authFailures = c.authFailures + 1;
		const disabled = authFailures >= AUTH_FAILURE_LIMIT && c.isActive;
		db.update(connections)
			.set({ authFailures, isActive: disabled ? false : c.isActive })
			.where(eq(connections.id, connectionId))
			.run();
	}
}
