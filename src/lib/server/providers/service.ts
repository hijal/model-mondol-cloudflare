import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import {
	comboTargets,
	connections,
	providerCatalog,
	providers,
	requestLogs,
	type ImportScope,
	type Provider
} from '$lib/server/db/schema';
import { encryptSecret, last4 } from '$lib/server/crypto';
import { hasMatchingKey } from './connections';
import { getProviderDef, isProviderSlug } from './registry';
import { validateEndpoint, validateKey } from './upstream';

export interface ConnectResult {
	ok: boolean;
	error?: string;
	provider?: Provider;
}

export async function connectProvider(slug: string, apiKey: string): Promise<ConnectResult> {
	const def = getProviderDef(slug);
	if (!def) {
		return { ok: false, error: `Unknown provider "${slug}"` };
	}

	const key = apiKey.trim();
	if (!key) {
		return { ok: false, error: 'API key is required.' };
	}

	const validation = await validateKey(slug, key);
	if (!validation.ok) {
		return { ok: false, error: validation.error };
	}

	const now = new Date();
	const values = {
		slug,
		name: def.name,
		baseUrl: def.baseUrl,
		status: 'valid' as const,
		lastValidatedAt: now,
		updatedAt: now
	};

	const provider = db
		.insert(providers)
		.values(values)
		.onConflictDoUpdate({ target: providers.slug, set: values })
		.returning()
		.get();

	const enc = encryptSecret(key);
	if (!hasMatchingKey(provider.id, key)) {
		db.insert(connections)
			.values({
				providerId: provider.id,
				keyCiphertext: enc.ciphertext,
				keyIv: enc.iv,
				keyAuthTag: enc.authTag,
				keyLast4: last4(key)
			})
			.run();
	}

	return { ok: true, provider };
}

const RESERVED_SLUGS = new Set(['combo', 'auto', 'pool']);
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export interface CustomProviderInput {
	name: string;
	slug: string;
	baseUrl: string;
	keysUrl?: string;
	apiKey: string;
}

function isBlockedMetadataHost(hostname: string): boolean {
	const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
	return (
		h === '169.254.169.254' ||
		h === 'metadata.google.internal' ||
		h === 'metadata.goog' ||
		h.startsWith('169.254.') ||
		h.startsWith('fe80:')
	);
}

export function normaliseBaseUrl(raw: string): string | null {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		return null;
	}
	if (url.username || url.password) {
		return null;
	}
	if (isBlockedMetadataHost(url.hostname)) {
		return null;
	}
	url.search = '';
	url.hash = '';
	return url
		.toString()
		.replace(/\/+$/, '')
		.replace(/\/(chat\/completions|models)$/, '');
}

function normaliseKeysUrl(raw: string | undefined): string | null | false {
	const trimmed = raw?.trim();
	if (!trimmed) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		return false;
	}
	if (url.username || url.password) {
		return false;
	}
	return url.toString();
}

export async function addCustomProvider(input: CustomProviderInput): Promise<ConnectResult> {
	const name = input.name.trim();
	const slug = input.slug.trim().toLowerCase();
	if (!name) {
		return { ok: false, error: 'Name is required.' };
	}
	if (!SLUG_RE.test(slug)) {
		return {
			ok: false,
			error: 'Slug must be lowercase letters, digits, "-" or "_" (max 40), e.g. "my-vllm".'
		};
	}
	if (RESERVED_SLUGS.has(slug)) {
		return { ok: false, error: `"${slug}" is reserved.` };
	}
	if (getProviderDef(slug)) {
		return { ok: false, error: `A provider "${slug}" already exists.` };
	}

	const baseUrl = normaliseBaseUrl(input.baseUrl);
	if (!baseUrl) {
		return { ok: false, error: 'Base URL must be a valid http(s) URL.' };
	}

	const keysUrl = normaliseKeysUrl(input.keysUrl);
	if (keysUrl === false) {
		return { ok: false, error: 'Keys URL must be a valid http(s) URL.' };
	}

	const key = input.apiKey.trim();
	if (!key) {
		return { ok: false, error: 'API key is required.' };
	}

	const validation = await validateEndpoint({ baseUrl, apiKey: key }, name);
	if (!validation.ok) {
		return { ok: false, error: validation.error };
	}

	const now = new Date();
	const enc = encryptSecret(key);

	try {
		const provider = db.transaction((tx) => {
			if (
				tx
					.select({ slug: providerCatalog.slug })
					.from(providerCatalog)
					.where(eq(providerCatalog.slug, slug))
					.get()
			) {
				throw new Error(`A provider "${slug}" already exists.`);
			}
			tx.insert(providerCatalog).values({ slug, name, baseUrl, docUrl: keysUrl }).run();
			const created = tx
				.insert(providers)
				.values({
					slug,
					name,
					baseUrl,
					status: 'valid',
					lastValidatedAt: now,
					updatedAt: now
				})
				.returning()
				.get();
			tx.insert(connections)
				.values({
					providerId: created.id,
					keyCiphertext: enc.ciphertext,
					keyIv: enc.iv,
					keyAuthTag: enc.authTag,
					keyLast4: last4(key)
				})
				.run();
			return created;
		});
		return { ok: true, provider };
	} catch (err) {
		return { ok: false, error: (err as Error).message };
	}
}

export function listProviders(): Provider[] {
	return db.select().from(providers).orderBy(providers.slug).all();
}

export function getProvider(slug: string): Provider | null {
	return db.select().from(providers).where(eq(providers.slug, slug)).get() ?? null;
}

export function getProviderById(id: string): Provider | null {
	return db.select().from(providers).where(eq(providers.id, id)).get() ?? null;
}

export function disconnectProvider(slug: string): boolean {
	const provider = db.select().from(providers).where(eq(providers.slug, slug)).get();
	if (!provider) {
		return false;
	}
	const conns = db
		.select({ id: connections.id })
		.from(connections)
		.where(eq(connections.providerId, provider.id))
		.all();
	db.transaction((tx) => {
		for (const c of conns) {
			tx.update(requestLogs)
				.set({ connectionId: null })
				.where(eq(requestLogs.connectionId, c.id))
				.run();
			tx.update(comboTargets)
				.set({ connectionId: null })
				.where(eq(comboTargets.connectionId, c.id))
				.run();
		}
		tx.delete(providers).where(eq(providers.id, provider.id)).run();
		if (!isProviderSlug(slug)) {
			tx.delete(providerCatalog).where(eq(providerCatalog.slug, slug)).run();
		}
	});
	return true;
}

export function setProviderImportScope(id: string, importScope: ImportScope): void {
	db.update(providers)
		.set({ importScope, updatedAt: new Date() })
		.where(eq(providers.id, id))
		.run();
}

export function markProviderStatus(id: string, status: 'valid' | 'invalid'): void {
	db.update(providers)
		.set({ status, lastValidatedAt: new Date() })
		.where(eq(providers.id, id))
		.run();
}

const COMPAT_KEYS = ['developerRole', 'maxTokensField', 'toolChoice', 'streamOptions'] as const;

export function setProviderCompat(id: string, raw: Record<string, unknown>): void {
	const override: Record<string, unknown> = {};
	for (const k of COMPAT_KEYS) {
		const v = raw[k];
		if (k === 'streamOptions') {
			if (v === 'on' || v === 'off') {
				override[k] = v === 'on';
			}
		} else if (typeof v === 'string' && v && v !== 'default') {
			override[k] = v;
		}
	}
	db.update(providers)
		.set({ compat: Object.keys(override).length ? override : null, updatedAt: new Date() })
		.where(eq(providers.id, id))
		.run();
}
