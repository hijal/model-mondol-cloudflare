import { describe, expect, it } from 'vitest';
import { crossSiteFormPost } from './csrf';

const req = (init: { method?: string; ct?: string | null; origin?: string | null }) =>
	new Request('http://gw/x', {
		method: init.method ?? 'POST',
		headers: {
			...(init.ct === null
				? {}
				: { 'content-type': init.ct ?? 'application/x-www-form-urlencoded' }),
			...(init.origin === null ? {} : { origin: init.origin ?? 'http://evil.test' })
		}
	});

describe('crossSiteFormPost', () => {
	it('flags an unsafe form post from another origin', () => {
		expect(crossSiteFormPost(req({ ct: 'multipart/form-data; boundary=x' }), 'http://gw')).toBe(
			true
		);
		expect(crossSiteFormPost(req({ ct: 'text/plain' }), 'http://gw')).toBe(true);
	});

	it('allows a same-origin form post', () => {
		expect(crossSiteFormPost(req({ origin: 'http://gw' }), 'http://gw')).toBe(false);
	});

	it('flags a form post with no origin header (matches SvelteKit)', () => {
		expect(crossSiteFormPost(req({ origin: null }), 'http://gw')).toBe(true);
	});

	it('flags cross-origin posts with json or empty content types', () => {
		expect(crossSiteFormPost(req({ ct: 'application/json' }), 'http://gw')).toBe(true);
		expect(crossSiteFormPost(req({ ct: null }), 'http://gw')).toBe(true);
		expect(crossSiteFormPost(req({ ct: null, origin: null }), 'http://gw')).toBe(true);
	});

	it('allows same-origin json, non-browser json without origin, and safe methods', () => {
		expect(
			crossSiteFormPost(req({ ct: 'application/json', origin: 'http://gw' }), 'http://gw')
		).toBe(false);
		expect(crossSiteFormPost(req({ ct: 'application/json', origin: null }), 'http://gw')).toBe(
			false
		);
		expect(crossSiteFormPost(req({ method: 'GET' }), 'http://gw')).toBe(false);
	});
});
