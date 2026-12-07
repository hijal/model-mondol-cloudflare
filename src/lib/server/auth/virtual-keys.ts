import { createHash, randomBytes } from 'node:crypto';
import { last4 } from '$lib/server/crypto';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { virtualKeys, type VirtualKey } from '$lib/server/db/schema';

export const KEY_PREFIX = 'gw-sk-';

export interface KeyLimits {
	rpm: number | null;
	tpm: number | null;
}

export interface KeyAcl {
	providers: string[] | null;
	models: string[] | null;
	combos: string[] | null;
}

export interface VirtualKeyContext {
	id: string | null;
	name: string;
	allowedProviders: string[] | null;
	allowedModels: string[] | null;
	allowedCombos: string[] | null;
	internal: boolean;
	limits: KeyLimits;
}

const NO_LIMITS: KeyLimits = {
	rpm: null,
	tpm: null
};

export const INTERNAL_CONTEXT: VirtualKeyContext = {
	id: null,
	name: 'Dashboard playground',
	allowedProviders: null,
	allowedModels: null,
	allowedCombos: null,
	internal: true,
	limits: NO_LIMITS
};

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface CreateKeyOpts {
	name: string;
	allowedProviders?: string[] | null;
	allowedModels?: string[] | null;
	allowedCombos?: string[] | null;
	limits?: Partial<KeyLimits>;
	expiresAt?: Date | null;
}

export function createVirtualKey(opts: CreateKeyOpts): { plaintext: string; key: VirtualKey } {
	const plaintext = KEY_PREFIX + randomBytes(24).toString('base64url');
	const key = db
		.insert(virtualKeys)
		.values({
			name: opts.name,
			keyHash: sha256(plaintext),
			keyLast4: last4(plaintext),
			allowedProviders: opts.allowedProviders ?? null,
			allowedModels: opts.allowedModels ?? null,
			allowedCombos: opts.allowedCombos ?? null,
			rpmLimit: opts.limits?.rpm ?? null,
			tpmLimit: opts.limits?.tpm ?? null,
			expiresAt: opts.expiresAt ?? null
		})
		.returning()
		.get();
	return { plaintext, key };
}

export function expiryFromUnixSeconds(v: unknown): Date | null {
	const n = Number(v);
	return Number.isFinite(n) && n > 0 ? new Date(Math.floor(n) * 1000) : null;
}

export function setVirtualKeyExpiry(id: string, expiresAt: Date | null): void {
	db.update(virtualKeys).set({ expiresAt }).where(eq(virtualKeys.id, id)).run();
}

export function setVirtualKeyLimits(id: string, limits: KeyLimits): boolean {
	const res = db
		.update(virtualKeys)
		.set({
			rpmLimit: limits.rpm,
			tpmLimit: limits.tpm
		})
		.where(eq(virtualKeys.id, id))
		.run();
	return res.changes > 0;
}

export function setVirtualKeyAcl(id: string, acl: KeyAcl): boolean {
	const res = db
		.update(virtualKeys)
		.set({
			allowedProviders: acl.providers?.length ? acl.providers : null,
			allowedModels: acl.models?.length ? acl.models : null,
			allowedCombos: acl.combos?.length ? acl.combos : null
		})
		.where(eq(virtualKeys.id, id))
		.run();
	return res.changes > 0;
}

export function resolveVirtualKey(bearer: string | null | undefined): VirtualKeyContext | null {
	if (!bearer) {
		return null;
	}
	const token = bearer.replace(/^Bearer\s+/i, '').trim();
	if (!token.startsWith(KEY_PREFIX)) {
		return null;
	}

	const row = db
		.select()
		.from(virtualKeys)
		.where(eq(virtualKeys.keyHash, sha256(token)))
		.get();
	if (!row || row.disabled) {
		return null;
	}
	if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
		return null;
	}

	db.update(virtualKeys).set({ lastUsedAt: new Date() }).where(eq(virtualKeys.id, row.id)).run();

	return {
		id: row.id,
		name: row.name,
		allowedProviders: row.allowedProviders ?? null,
		allowedModels: row.allowedModels ?? null,
		allowedCombos: row.allowedCombos ?? null,
		internal: false,
		limits: {
			rpm: row.rpmLimit,
			tpm: row.tpmLimit
		}
	};
}

export function listVirtualKeys(): VirtualKey[] {
	return db.select().from(virtualKeys).orderBy(virtualKeys.createdAt).all();
}

export function setVirtualKeyDisabled(id: string, disabled: boolean): boolean {
	const row = db
		.select({ name: virtualKeys.name })
		.from(virtualKeys)
		.where(eq(virtualKeys.id, id))
		.get();
	if (!row) {
		return false;
	}
	db.update(virtualKeys).set({ disabled }).where(eq(virtualKeys.id, id)).run();
	return true;
}

export function deleteVirtualKey(id: string): boolean {
	const row = db
		.select({ name: virtualKeys.name })
		.from(virtualKeys)
		.where(eq(virtualKeys.id, id))
		.get();
	if (!row) {
		return false;
	}
	db.delete(virtualKeys).where(eq(virtualKeys.id, id)).run();
	return true;
}
