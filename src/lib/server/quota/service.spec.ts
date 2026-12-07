import { beforeEach, describe, expect, it } from 'vitest';
import type { VirtualKeyContext, KeyLimits } from '../auth/virtual-keys';
import { checkRate, recordRequest, recordTokens, resetRateWindows } from './service';

function key(limits: Partial<KeyLimits>): VirtualKeyContext {
	return {
		id: 'k1',
		name: 'k',
		allowedProviders: null,
		allowedModels: null,
		allowedCombos: null,
		internal: false,
		limits: {
			rpm: null,
			tpm: null,
			...limits
		}
	};
}

beforeEach(() => {
	resetRateWindows();
});

describe('checkRate', () => {
	it('enforces requests per minute with a Retry-After', () => {
		const k = key({ rpm: 2 });
		recordRequest('k1');
		recordRequest('k1');
		const r = checkRate(k);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.block.code).toBe('rpm');
			expect(r.block.retryAfterSeconds).toBeGreaterThan(0);
		}
	});

	it('enforces tokens per minute from completed requests', () => {
		const k = key({ tpm: 100 });
		recordRequest('k1');
		recordTokens('k1', 120);
		const r = checkRate(k);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.block.code).toBe('tpm');
		}
	});

	it('an internal key is never limited', () => {
		recordRequest('k1');
		recordRequest('k1');
		expect(checkRate({ ...key({ rpm: 1 }), internal: true }).ok).toBe(true);
	});

	it('records tokens independently of rpm entries so late completions are not dropped', () => {
		const k = key({ rpm: 2, tpm: 100 });
		recordTokens('k1', 150);
		const r = checkRate(k);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.block.code).toBe('tpm');
		}
		expect(checkRate(key({ rpm: 2 })).ok).toBe(true);
	});
});
