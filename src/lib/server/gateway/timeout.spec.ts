import { afterEach, describe, expect, it, vi } from 'vitest';
import { abortWithTimeout, isTimeout } from './timeout';

afterEach(() => vi.useRealTimers());

describe('abortWithTimeout', () => {
	it('passes the client signal straight through when ms <= 0', () => {
		const ctrl = new AbortController();
		const r = abortWithTimeout(ctrl.signal, 0);
		expect(r.signal).toBe(ctrl.signal);
		expect(() => r.done()).not.toThrow();
	});

	it('aborts with a TimeoutError after ms elapse', () => {
		vi.useFakeTimers();
		const r = abortWithTimeout(undefined, 5000);
		expect(r.signal?.aborted).toBe(false);
		vi.advanceTimersByTime(5000);
		expect(r.signal?.aborted).toBe(true);
		expect(isTimeout(r.signal?.reason)).toBe(true);
	});

	it('done() disarms the timer', () => {
		vi.useFakeTimers();
		const r = abortWithTimeout(undefined, 5000);
		r.done();
		vi.advanceTimersByTime(10000);
		expect(r.signal?.aborted).toBe(false);
	});

	it('follows an already-aborted client signal immediately', () => {
		const ctrl = new AbortController();
		ctrl.abort(new Error('client gone'));
		const r = abortWithTimeout(ctrl.signal, 5000);
		expect(r.signal?.aborted).toBe(true);
		expect(isTimeout(r.signal?.reason)).toBe(false);
	});

	it('follows a client abort that happens later', () => {
		vi.useFakeTimers();
		const ctrl = new AbortController();
		const r = abortWithTimeout(ctrl.signal, 5000);
		ctrl.abort(new Error('client gone'));
		expect(r.signal?.aborted).toBe(true);
		expect(isTimeout(r.signal?.reason)).toBe(false);
	});
});

describe('isTimeout', () => {
	it('recognises a TimeoutError DOMException and nothing else', () => {
		expect(isTimeout(new DOMException('x', 'TimeoutError'))).toBe(true);
		expect(isTimeout(new Error('nope'))).toBe(false);
		expect(isTimeout('string')).toBe(false);
		expect(isTimeout(null)).toBe(false);
	});
});
