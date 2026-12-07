import type { ComboStrategy } from '$lib/server/db/schema';
import type { ResolvedTarget } from '$lib/server/gateway/resolve';

export const ROUTING_STRATEGIES: { value: ComboStrategy; label: string; hint: string }[] = [
	{ value: 'priority', label: 'Priority', hint: 'Always try targets in listed order.' },
	{ value: 'round-robin', label: 'Round-robin', hint: 'Rotate which target leads on each call.' }
];

export function isRoutingStrategy(value: string): value is ComboStrategy {
	return ROUTING_STRATEGIES.some((s) => s.value === value);
}

const roundRobinCursor = new Map<string, number>();

export function resetRoundRobin(): void {
	roundRobinCursor.clear();
}

function rotate<T>(list: T[], by: number): T[] {
	if (list.length < 2) {
		return list;
	}
	const n = ((by % list.length) + list.length) % list.length;
	return [...list.slice(n), ...list.slice(0, n)];
}

export function orderTargets(
	strategy: ComboStrategy,
	targets: ResolvedTarget[],
	comboId: string
): ResolvedTarget[] {
	if (targets.length < 2 || strategy !== 'round-robin') {
		return targets;
	}
	const cursor = roundRobinCursor.get(comboId) ?? 0;
	roundRobinCursor.set(comboId, cursor + 1);
	return rotate(targets, cursor);
}
