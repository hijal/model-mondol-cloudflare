import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { providerCatalog, providers } from '$lib/server/db/schema';
import {
	PROVIDERS,
	PROVIDER_SLUGS,
	isProviderSlug,
	type ProviderDef,
	type ProviderSlug
} from './defs';

export { PROVIDERS, PROVIDER_SLUGS, isProviderSlug };
export type { ProviderDef, ProviderSlug };

export function getProviderDef(slug: string): ProviderDef | null {
	if (isProviderSlug(slug)) {
		return { ...PROVIDERS[slug], curated: true };
	}

	const row = db.select().from(providerCatalog).where(eq(providerCatalog.slug, slug)).get();
	if (row) {
		return { slug: row.slug, name: row.name, baseUrl: row.baseUrl, keysUrl: row.docUrl ?? '' };
	}

	const connected = db.select().from(providers).where(eq(providers.slug, slug)).get();
	if (connected) {
		return { slug: connected.slug, name: connected.name, baseUrl: connected.baseUrl, keysUrl: '' };
	}
	return null;
}

export function listConnectableProviders(): ProviderDef[] {
	const presets = PROVIDER_SLUGS.map((slug) => ({ ...PROVIDERS[slug], curated: true }));
	const presetSlugs = new Set<string>(PROVIDER_SLUGS);
	const custom = db
		.select()
		.from(providerCatalog)
		.all()
		.filter((r) => !presetSlugs.has(r.slug))
		.map((r) => ({ slug: r.slug, name: r.name, baseUrl: r.baseUrl, keysUrl: r.docUrl ?? '' }))
		.sort((a, b) => a.name.localeCompare(b.name));
	return [...presets, ...custom];
}
