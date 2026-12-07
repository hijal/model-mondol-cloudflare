import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { modelAliases, type ModelAlias } from '$lib/server/db/schema';

const ALIAS_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export function listAliases(): ModelAlias[] {
	return db.select().from(modelAliases).orderBy(asc(modelAliases.alias)).all();
}

export function resolveAlias(name: unknown): string | null {
	if (typeof name !== 'string' || name.includes('/')) {
		return null;
	}
	const row = db.select().from(modelAliases).where(eq(modelAliases.alias, name)).get();
	return row?.target ?? null;
}

export function expandAlias(model: unknown): unknown {
	return resolveAlias(model) ?? model;
}

export function setAlias(
	alias: string,
	target: string
): { ok: true } | { ok: false; error: string } {
	const a = alias.trim();
	const t = target.trim();
	if (!ALIAS_RE.test(a)) {
		return { ok: false, error: 'Alias must be letters, digits, dot, dash or underscore (1-64).' };
	}
	if (a.includes('/')) {
		return { ok: false, error: 'An alias cannot contain "/".' };
	}
	if (!/^[^/\s]+\/[^\s]+$/.test(t)) {
		return { ok: false, error: 'Target must be "<provider>/<model>" or "combo/<name>".' };
	}
	if (t === a) {
		return { ok: false, error: 'An alias cannot point at itself.' };
	}
	db.insert(modelAliases)
		.values({ alias: a, target: t })
		.onConflictDoUpdate({ target: modelAliases.alias, set: { target: t } })
		.run();
	return { ok: true };
}

export function deleteAlias(alias: string): void {
	db.delete(modelAliases).where(eq(modelAliases.alias, alias)).run();
}
