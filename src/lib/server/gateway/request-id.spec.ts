import { describe, expect, it } from 'vitest';
import { requestIdOf, withRequestId } from './request-id';

const req = (headers: Record<string, string> = {}) =>
	new Request('http://gw/v1/chat/completions', { method: 'POST', headers });

describe('requestIdOf', () => {
	it('generates a req_ id when the client sends none', () => {
		const id = requestIdOf(req());
		expect(id).toMatch(/^req_[\w-]{20}$/);
	});

	it('echoes a client x-request-id, sanitised and length-capped', () => {
		expect(requestIdOf(req({ 'x-request-id': 'trace-abc.123:xyz' }))).toBe('trace-abc.123:xyz');
		expect(requestIdOf(req({ 'x-request-id': 'a b<c>!d' }))).toBe('abcd');
		expect(requestIdOf(req({ 'x-request-id': 'x'.repeat(200) }))).toHaveLength(128);
	});

	it('falls back to x-correlation-id, then generates when both are empty', () => {
		expect(requestIdOf(req({ 'x-correlation-id': 'corr-1' }))).toBe('corr-1');
		expect(requestIdOf(req({ 'x-request-id': '   ' }))).toMatch(/^req_/);
	});
});

describe('withRequestId', () => {
	it('sets x-request-id on a mutable response and leaves an existing one alone', () => {
		const a = new Response('ok');
		expect(withRequestId(a, 'req_1').headers.get('x-request-id')).toBe('req_1');

		const b = new Response('ok', { headers: { 'x-request-id': 'client-supplied' } });
		expect(withRequestId(b, 'req_2').headers.get('x-request-id')).toBe('client-supplied');
	});
});
