import { describe, expect, it } from 'vitest';
import { corsHeadersFor } from './cors';

describe('corsHeadersFor', () => {
	it('returns nothing when no origins are configured', () => {
		expect(corsHeadersFor('http://x.test', [])).toEqual({});
	});

	it('echoes an allowed origin and sets the standard headers', () => {
		const h = corsHeadersFor('https://app.test', ['https://app.test', 'http://localhost:5173']);
		expect(h['Access-Control-Allow-Origin']).toBe('https://app.test');
		expect(h['Access-Control-Allow-Methods']).toContain('OPTIONS');
		expect(h['Access-Control-Expose-Headers']).toContain('X-Gateway-Cost');
		expect(h['Vary']).toBe('Origin');
	});

	it('normalises a trailing slash on the request origin', () => {
		expect(
			corsHeadersFor('https://app.test/', ['https://app.test'])['Access-Control-Allow-Origin']
		).toBe('https://app.test');
	});

	it('returns * for a wildcard config regardless of origin', () => {
		expect(corsHeadersFor(null, ['*'])['Access-Control-Allow-Origin']).toBe('*');
		expect(corsHeadersFor('http://anything.test', ['*'])['Access-Control-Allow-Origin']).toBe('*');
	});

	it('returns nothing for an origin not in the list', () => {
		expect(corsHeadersFor('http://evil.test', ['https://app.test'])).toEqual({});
	});
});
