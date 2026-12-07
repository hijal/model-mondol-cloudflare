import { describe, expect, it } from 'vitest';
import { classifyStatus } from './failover';

describe('classifyStatus', () => {
	it('treats 429, 5xx and other unrecognised failures as transient (try the next target)', () => {
		for (const s of [402, 408, 409, 418, 429, 500, 501, 502, 503, 504]) {
			expect(classifyStatus(s)).toBe('transient');
		}
	});

	it('fails fast on a request the whole chain would reject the same way', () => {
		for (const s of [400, 401, 403, 404, 422]) {
			expect(classifyStatus(s)).toBe('permanent');
		}
	});
});
