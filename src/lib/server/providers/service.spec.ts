import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { providers } from '../db/schema';
import { getProviderDef, listConnectableProviders } from './registry';
import { addCustomProvider, disconnectProvider, getProvider, normaliseBaseUrl } from './service';

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['connections', 'providers', 'provider_catalog']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

describe('disconnectProvider rejects an unknown slug', () => {
	it('returns false for a slug that is not connected, true for one that is', () => {
		db.insert(providers)
			.values({ slug: 'groq', name: 'Groq', baseUrl: 'https://x', status: 'valid' })
			.run();

		expect(disconnectProvider('mistral')).toBe(false);
		expect(disconnectProvider('groq')).toBe(true);
		expect(disconnectProvider('groq')).toBe(false);
	});
});

describe('normaliseBaseUrl', () => {
	it('strips trailing slashes, query and a pasted endpoint path', () => {
		expect(normaliseBaseUrl('https://api.x.com/v1/')).toBe('https://api.x.com/v1');
		expect(normaliseBaseUrl('https://api.x.com/v1/chat/completions')).toBe('https://api.x.com/v1');
		expect(normaliseBaseUrl('https://api.x.com/v1/models?a=1')).toBe('https://api.x.com/v1');
		expect(normaliseBaseUrl('ftp://api.x.com')).toBeNull();
		expect(normaliseBaseUrl('https://user:pass@api.x.com/v1')).toBeNull();
		expect(normaliseBaseUrl('http://169.254.169.254/latest')).toBeNull();
		expect(normaliseBaseUrl('not a url')).toBeNull();
	});
});

describe('addCustomProvider', () => {
	afterEach(() => vi.unstubAllGlobals());

	const input = {
		name: 'My vLLM',
		slug: 'my-vllm',
		baseUrl: 'https://llm.example.test/v1/',
		apiKey: 'sk-test-1234'
	};

	it('validates, stores and connects a new provider', async () => {
		const fetchMock = vi.fn(async () => new Response('{"data":[]}', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);

		const res = await addCustomProvider(input);
		expect(res.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledWith('https://llm.example.test/v1/models', expect.anything());
		expect(getProvider('my-vllm')?.baseUrl).toBe('https://llm.example.test/v1');
		expect(getProviderDef('my-vllm')?.name).toBe('My vLLM');
		expect(listConnectableProviders().some((p) => p.slug === 'my-vllm')).toBe(true);
	});

	it('leaves nothing behind when the key is rejected', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 401 }))
		);

		const res = await addCustomProvider(input);
		expect(res.ok).toBe(false);
		expect(getProvider('my-vllm')).toBeNull();
		expect(getProviderDef('my-vllm')).toBeNull();
	});

	it('rejects bad, reserved and taken slugs without calling the provider', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);

		expect((await addCustomProvider({ ...input, slug: 'Bad Slug' })).ok).toBe(false);
		expect((await addCustomProvider({ ...input, slug: 'combo' })).ok).toBe(false);
		expect((await addCustomProvider({ ...input, slug: 'openrouter' })).ok).toBe(false);
		expect((await addCustomProvider({ ...input, baseUrl: 'nope' })).ok).toBe(false);
		expect((await addCustomProvider({ ...input, keysUrl: 'javascript:alert(1)' })).ok).toBe(false);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('disconnecting a custom provider removes its definition too', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{"data":[]}', { status: 200 }))
		);

		await addCustomProvider(input);
		expect(disconnectProvider('my-vllm')).toBe(true);
		expect(getProviderDef('my-vllm')).toBeNull();
		expect(getProviderDef('openrouter')).not.toBeNull();
	});
});
