import { beforeEach, describe, expect, it } from 'vitest';
import type { ResolvedTarget } from '$lib/server/gateway/resolve';
import type { Provider } from '$lib/server/db/schema';
import { isRoutingStrategy, orderTargets, resetRoundRobin } from './strategy';

const target = (slug: string): ResolvedTarget => ({
	provider: { id: slug, slug } as Provider,
	modelId: 'm',
	ref: `${slug}/m`
});

const refs = (list: ResolvedTarget[]) => list.map((t) => t.ref);

beforeEach(() => {
	resetRoundRobin();
});

describe('orderTargets', () => {
	it('leaves priority untouched', () => {
		const list = [target('a'), target('b'), target('c')];
		expect(refs(orderTargets('priority', list, 'c1'))).toEqual(['a/m', 'b/m', 'c/m']);
		expect(refs(orderTargets('priority', list, 'c1'))).toEqual(['a/m', 'b/m', 'c/m']);
	});

	it('round-robin rotates the lead on each call, per combo', () => {
		const list = [target('a'), target('b'), target('c')];
		expect(refs(orderTargets('round-robin', list, 'c1'))[0]).toBe('a/m');
		expect(refs(orderTargets('round-robin', list, 'c1'))).toEqual(['b/m', 'c/m', 'a/m']);
		expect(refs(orderTargets('round-robin', list, 'c1'))[0]).toBe('c/m');
		expect(refs(orderTargets('round-robin', list, 'c2'))[0]).toBe('a/m');
	});

	it('a single target is returned as-is', () => {
		expect(refs(orderTargets('round-robin', [target('a')], 'c1'))).toEqual(['a/m']);
	});
});

describe('isRoutingStrategy', () => {
	it('accepts only priority and round-robin', () => {
		expect(isRoutingStrategy('priority')).toBe(true);
		expect(isRoutingStrategy('round-robin')).toBe(true);
		expect(isRoutingStrategy('weighted')).toBe(false);
		expect(isRoutingStrategy('lkgp')).toBe(false);
	});
});
