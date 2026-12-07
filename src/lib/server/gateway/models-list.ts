import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import type { ModelCapabilities } from '$lib/server/db/schema';
import { listModels } from '$lib/server/models/service';
import { listCombos } from '$lib/server/combos/service';
import { listAliases } from '$lib/server/models/aliases';

export interface ModelListEntry {
	id: string;
	object: 'model' | 'embedding' | 'moderation';
	created: number;
	owned_by: string;
	[key: string]: unknown;
}

export type CapabilityFilter = keyof ModelCapabilities;

const CAPABILITY_ALIASES: Record<string, CapabilityFilter> = {
	vision: 'vision',
	tools: 'toolCall',
	tool_call: 'toolCall',
	toolcall: 'toolCall',
	reasoning: 'reasoning',
	json: 'jsonMode',
	json_mode: 'jsonMode',
	jsonmode: 'jsonMode',
	attachment: 'attachment'
};

export function parseCapabilities(raw: string | null): CapabilityFilter[] {
	if (!raw) {
		return [];
	}
	return [
		...new Set(
			raw
				.split(',')
				.map((s) => CAPABILITY_ALIASES[s.trim().toLowerCase()])
				.filter((c): c is CapabilityFilter => !!c)
		)
	];
}

export interface ModelListFilter {
	object?: 'model' | 'embedding' | 'moderation';
	free?: boolean;
	provider?: string;
	capabilities?: CapabilityFilter[];
}

function filterActive(f?: ModelListFilter): boolean {
	return !!(f && (f.object || f.free || f.provider || f.capabilities?.length));
}

export function listModelEntries(
	key: VirtualKeyContext,
	filter?: ModelListFilter
): ModelListEntry[] {
	const allowed = key.allowedProviders;
	const caps = filter?.capabilities ?? [];

	const models: ModelListEntry[] = listModels()
		.filter((m) => !allowed || allowed.includes(m.providerSlug))
		.filter((m) => !key.allowedModels || key.allowedModels.includes(m.ref))
		.filter((m) => !filter?.provider || m.providerSlug === filter.provider)
		.filter((m) => !filter?.free || m.isFree)
		.filter((m) => caps.every((c) => m.capabilities?.[c] === true))
		.map((m) => {
			const object: 'model' | 'embedding' | 'moderation' = /moderation/i.test(m.modelId)
				? 'moderation'
				: m.modalities?.output?.some((o) => /embed/i.test(o)) || /embed/i.test(m.modelId)
					? 'embedding'
					: 'model';
			return {
				id: m.ref,
				object,
				created: Math.floor((m.createdAt?.getTime() ?? Date.now()) / 1000),
				owned_by: m.providerSlug,
				context_length: m.contextLength ?? null,
				max_output_tokens: m.maxOutput ?? null,
				is_free: m.isFree,
				capabilities: m.capabilities ?? null,
				health: m.health
			};
		})
		.filter((e) => !filter?.object || e.object === filter.object);

	if (filterActive(filter)) {
		return models;
	}

	const allowedCombosList = listCombos()
		.filter((c) => !allowed || c.targets.every((t) => allowed.includes(t.providerSlug)))
		.filter((c) => !key.allowedModels || c.targets.every((t) => key.allowedModels!.includes(t.ref)))
		.filter((c) => !key.allowedCombos || key.allowedCombos.includes(c.name));

	const allowedComboNames = new Set(allowedCombosList.map((c) => c.name));

	const combos: ModelListEntry[] = allowedCombosList.map((c) => ({
		id: `combo/${c.name}`,
		object: 'model' as const,
		created: Math.floor(c.createdAt.getTime() / 1000),
		owned_by: 'gateway',
		strategy: c.strategy,
		targets: c.targets.map((t) => t.ref)
	}));

	const aliasRows: ModelListEntry[] = listAliases()
		.filter((a) => {
			if (a.target.startsWith('combo/')) {
				return allowedComboNames.has(a.target.slice('combo/'.length));
			}
			const slash = a.target.indexOf('/');
			if (slash === -1) {
				return !allowed && !key.allowedModels && !key.allowedCombos;
			}
			const slug = a.target.slice(0, slash);
			if (allowed && !allowed.includes(slug)) {
				return false;
			}
			if (key.allowedModels && !key.allowedModels.includes(a.target)) {
				return false;
			}
			return true;
		})
		.map((a) => ({
			id: a.alias,
			object: 'model' as const,
			created: Math.floor(a.createdAt.getTime() / 1000),
			owned_by: 'gateway',
			alias_of: a.target
		}));

	return [...aliasRows, ...combos, ...models];
}

export function findModelEntry(key: VirtualKeyContext, id: string): ModelListEntry | null {
	return listModelEntries(key).find((e) => e.id === id) ?? null;
}
