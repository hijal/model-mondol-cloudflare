import { HTTP_STATUS } from './http-status';

export type ModelHealth = 'untested' | 'alive' | 'rate_limited' | 'dead';

export const HEALTH_META: Record<
	ModelHealth,
	{ label: string; badge: string; dot: string; emoji: string }
> = {
	alive: { label: 'Alive', badge: 'badge-success', dot: 'bg-success', emoji: '🟢' },
	rate_limited: { label: 'Rate limited', badge: 'badge-warning', dot: 'bg-warning', emoji: '🟡' },
	dead: { label: 'Dead', badge: 'badge-error', dot: 'bg-error', emoji: '🔴' },
	untested: { label: 'Untested', badge: 'badge-ghost', dot: 'bg-base-300', emoji: '⚪' }
};

export function statusToHealth(status: number | null): ModelHealth {
	if (status === null) {
		return 'dead';
	}
	if (status >= HTTP_STATUS.OK && status < HTTP_STATUS.MULTIPLE_CHOICES) {
		return 'alive';
	}
	if (status === HTTP_STATUS.TOO_MANY_REQUESTS) {
		return 'rate_limited';
	}
	return 'dead';
}

export function formatCost(perMillion: number | null | undefined): string {
	if (perMillion == null) {
		return '—';
	}
	if (perMillion === 0) {
		return 'free';
	}
	if (perMillion < 1) {
		return `$${perMillion.toFixed(3)}`;
	}
	return `$${perMillion.toFixed(2)}`;
}

export function formatTokens(n: number | null | undefined): string {
	if (n == null) {
		return '—';
	}
	if (n >= 1_000_000) {
		const m = n / 1_000_000;
		return `${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
	}
	if (n >= 1000) {
		return `${Math.round(n / 1000)}k`;
	}
	return String(n);
}

export function formatCountdown(date: Date | string | number | null | undefined): string {
	if (date == null) {
		return '—';
	}
	const ms = new Date(date).getTime() - Date.now();
	if (Number.isNaN(ms)) {
		return '—';
	}
	if (ms <= 0) {
		return 'now';
	}
	const s = Math.round(ms / 1000);
	if (s < 60) {
		return `${s}s`;
	}
	const m = Math.round(s / 60);
	if (m < 60) {
		return `${m}m`;
	}
	const h = Math.floor(m / 60);
	const rem = m % 60;
	if (h < 24) {
		return rem ? `${h}h ${rem}m` : `${h}h`;
	}
	return `${Math.round(h / 24)}d`;
}

export function relativeTime(date: Date | string | number | null | undefined): string {
	if (date == null) {
		return 'never';
	}
	const then = new Date(date).getTime();
	const diff = Date.now() - then;
	const min = Math.round(diff / 60000);
	if (min < 1) {
		return 'just now';
	}
	if (min < 60) {
		return `${min}m ago`;
	}
	const hr = Math.round(min / 60);
	if (hr < 24) {
		return `${hr}h ago`;
	}
	return `${Math.round(hr / 24)}d ago`;
}
