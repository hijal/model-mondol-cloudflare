import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { checkAdminPassword } from '$lib/server/auth/admin';
import { authEnabled, createSession, destroySession, safeNextPath } from '$lib/server/auth/session';
import { HTTP_STATUS } from '$lib/http-status';

const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures: number[] = [];

function tooManyLoginAttempts(): boolean {
	const cutoff = Date.now() - LOGIN_WINDOW_MS;
	while (loginFailures.length > 0 && loginFailures[0] < cutoff) {
		loginFailures.shift();
	}
	return loginFailures.length >= LOGIN_MAX_FAILURES;
}

export const load: PageServerLoad = ({ locals }) => {
	if (!authEnabled()) {
		throw redirect(HTTP_STATUS.SEE_OTHER, '/');
	}
	if (locals.user) {
		throw redirect(HTTP_STATUS.SEE_OTHER, '/');
	}
	return {};
};

export const actions: Actions = {
	login: async ({ request, cookies, url }) => {
		if (tooManyLoginAttempts()) {
			return fail(HTTP_STATUS.TOO_MANY_REQUESTS, {
				error: 'Too many failed login attempts. Try again in a minute.'
			});
		}
		const form = await request.formData();
		const password = String(form.get('password') ?? '');

		if (!checkAdminPassword(password)) {
			loginFailures.push(Date.now());
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Incorrect password.' });
		}
		loginFailures.length = 0;
		createSession(cookies, url.protocol === 'https:');

		const next = String(form.get('next') ?? '') || url.searchParams.get('next') || '';
		throw redirect(HTTP_STATUS.SEE_OTHER, safeNextPath(next));
	},

	logout: async ({ cookies }) => {
		destroySession(cookies);
		throw redirect(HTTP_STATUS.SEE_OTHER, '/login');
	}
};
