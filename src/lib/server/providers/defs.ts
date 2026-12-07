import type { CompatProfile } from '../gateway/compat.ts';

export interface ProviderDef {
	slug: string;
	name: string;
	baseUrl: string;
	keysUrl: string;
	extraHeaders?: Record<string, string>;
	freeByDefault?: boolean;
	curated?: boolean;
	compat?: CompatProfile;
}

export const PROVIDERS = {
	cohere: {
		slug: 'cohere',
		name: 'Cohere',
		baseUrl: 'https://api.cohere.ai/compatibility/v1',
		keysUrl: 'https://dashboard.cohere.com/api-keys',
		freeByDefault: true
	},
	agnes: {
		slug: 'agnes',
		name: 'Agnes AI',
		baseUrl: 'https://apihub.agnes-ai.com/v1',
		keysUrl: 'https://apihub.agnes-ai.com',
		freeByDefault: true
	},
	openrouter: {
		slug: 'openrouter',
		name: 'OpenRouter',
		baseUrl: 'https://openrouter.ai/api/v1',
		keysUrl: 'https://openrouter.ai/keys',
		extraHeaders: {
			'HTTP-Referer': 'https://github.com/self-hosted/model-mondol',
			'X-Title': 'model-mondol gateway'
		},
		compat: {
			passthroughFields: ['models', 'provider', 'plugins', 'route', 'transforms', 'usage']
		}
	}
} as const satisfies Record<string, ProviderDef>;

export type ProviderSlug = keyof typeof PROVIDERS;

export const PROVIDER_SLUGS = Object.keys(PROVIDERS) as ProviderSlug[];

export function isProviderSlug(v: string): v is ProviderSlug {
	return v in PROVIDERS;
}
