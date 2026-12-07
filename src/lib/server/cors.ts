const ALLOW_HEADERS =
	'Authorization, Content-Type, x-api-key, anthropic-version, anthropic-beta, X-Request-Id, X-Correlation-Id, X-Session-Id, X-Request-Purpose, X-Deepseek-Harness-Session-Id, X-Deepseek-Harness-Compact, X-Deepseek-Harness-Title';
const EXPOSE_HEADERS =
	'X-Gateway-Decision, X-Gateway-Cost, X-Gateway-Cache, X-Gateway-Cache-Score, X-Gateway-Estimate, X-Gateway-Error-Source, X-Request-Id, Retry-After';

export function corsHeadersFor(origin: string | null, allowed: string[]): Record<string, string> {
	if (allowed.length === 0) {
		return {};
	}
	const normalised = origin?.replace(/\/$/, '') ?? null;
	const allow = allowed.includes('*')
		? '*'
		: normalised && allowed.includes(normalised)
			? normalised
			: null;
	if (!allow) {
		return {};
	}
	return {
		'Access-Control-Allow-Origin': allow,
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Allow-Headers': ALLOW_HEADERS,
		'Access-Control-Expose-Headers': EXPOSE_HEADERS,
		'Access-Control-Max-Age': '600',
		Vary: 'Origin'
	};
}
