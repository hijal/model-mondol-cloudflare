import { describe, expect, it } from 'vitest';
import { formatCost, formatTokens, HEALTH_META, relativeTime, statusToHealth } from './health';

describe('statusToHealth', () => {
	it('maps status codes to health', () => {
		expect(statusToHealth(200)).toBe('alive');
		expect(statusToHealth(201)).toBe('alive');
		expect(statusToHealth(429)).toBe('rate_limited');
		expect(statusToHealth(500)).toBe('dead');
		expect(statusToHealth(401)).toBe('dead');
		expect(statusToHealth(null)).toBe('dead');
	});
});

describe('formatCost', () => {
	it('handles null / zero / small / large', () => {
		expect(formatCost(null)).toBe('—');
		expect(formatCost(0)).toBe('free');
		expect(formatCost(0.15)).toBe('$0.150');
		expect(formatCost(2.5)).toBe('$2.50');
	});
});

describe('formatTokens', () => {
	it('abbreviates thousands', () => {
		expect(formatTokens(null)).toBe('—');
		expect(formatTokens(512)).toBe('512');
		expect(formatTokens(12_500)).toBe('13k');
	});
});

describe('relativeTime', () => {
	it('reports recent times', () => {
		expect(relativeTime(null)).toBe('never');
		expect(relativeTime(Date.now())).toBe('just now');
		expect(relativeTime(Date.now() - 3 * 60_000)).toBe('3m ago');
	});
});

describe('HEALTH_META', () => {
	it('covers every health state with a badge class', () => {
		for (const state of ['alive', 'rate_limited', 'dead', 'untested'] as const) {
			expect(HEALTH_META[state].badge).toMatch(/^badge-/);
		}
	});
});
