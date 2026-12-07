import { redirect, type Handle } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { handleAlarm, initServer } from '$lib/server/init';
import { authEnabled, validateSession } from '$lib/server/auth/session';
import { resolveVirtualKey } from '$lib/server/auth/virtual-keys';
import { crossSiteFormPost } from '$lib/server/csrf';
import { corsHeadersFor } from '$lib/server/cors';
import { CORS_ORIGINS } from '$lib/server/env';
import { HTTP_STATUS } from '$lib/http-status';

globalThis.__gatewayAlarm = handleAlarm;

const PUBLIC_PATHS = ['/login', '/healthz'];

function authError(pathname: string): Response {
	const message =
		'Missing or invalid API key. Pass a gateway key as "Authorization: Bearer gw-sk-..." or "x-api-key: gw-sk-...".';
	const body = pathname.startsWith('/v1/messages')
		? { type: 'error', error: { type: 'authentication_error', message } }
		: { error: { message, type: 'authentication_error', code: null } };
	return new Response(JSON.stringify(body), {
		status: HTTP_STATUS.UNAUTHORIZED,
		headers: { 'Content-Type': 'application/json', 'X-Gateway-Error-Source': 'gateway' }
	});
}

export const handle: Handle = async ({ event, resolve }) => {
	if (dev) {
		const { bindDevStorage } = await import('$lib/server/db/dev-storage');
		bindDevStorage();
	}
	await initServer();
	const { pathname } = event.url;

	if (pathname.startsWith('/v1/')) {
		const cors = corsHeadersFor(event.request.headers.get('origin'), CORS_ORIGINS);
		const withCors = (res: Response) => {
			for (const [k, v] of Object.entries(cors)) {
				res.headers.set(k, v);
			}
			return res;
		};

		if (event.request.method === 'OPTIONS') {
			return new Response(null, { status: HTTP_STATUS.NO_CONTENT, headers: cors });
		}

		const xApiKey = event.request.headers.get('x-api-key')?.trim();
		const authHeader =
			event.request.headers.get('authorization') ?? (xApiKey ? `Bearer ${xApiKey}` : null);
		const ctx = resolveVirtualKey(authHeader);
		if (!ctx) {
			return withCors(authError(pathname));
		}
		event.locals.virtualKey = ctx;
		event.locals.user = null;
		return withCors(await resolve(event));
	}

	if (crossSiteFormPost(event.request, event.url.origin)) {
		return new Response('Cross-site form submissions are forbidden.', {
			status: HTTP_STATUS.FORBIDDEN
		});
	}

	const isHttps = event.url.protocol === 'https:';
	event.locals.virtualKey = null;
	event.locals.user = authEnabled() ? validateSession(event.cookies, isHttps) : { id: 'admin' };

	const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
	if (!event.locals.user && !isPublic) {
		if (pathname === '/chat/api') {
			return new Response(
				JSON.stringify({
					error: { message: 'Session expired. Please sign in again.', type: 'authentication_error' }
				}),
				{ status: HTTP_STATUS.UNAUTHORIZED, headers: { 'Content-Type': 'application/json' } }
			);
		}
		throw redirect(HTTP_STATUS.SEE_OTHER, `/login?next=${encodeURIComponent(pathname)}`);
	}
	if (event.locals.user && pathname === '/login' && event.request.method === 'GET') {
		throw redirect(HTTP_STATUS.SEE_OTHER, '/');
	}

	return resolve(event);
};
