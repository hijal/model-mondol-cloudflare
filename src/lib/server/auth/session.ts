import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq, lt } from 'drizzle-orm';
import { db } from '$lib/server/db/client';
import { sessions } from '$lib/server/db/schema';
import { ADMIN_PASSWORD, IS_HTTPS_ORIGIN } from '$lib/server/env';
import { getSetting, SETTING_KEYS } from '$lib/server/settings';

export const SESSION_COOKIE = 'gw_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function authEnabled(): boolean {
	return ADMIN_PASSWORD !== null || getSetting(SETTING_KEYS.adminPasswordHash) !== null;
}

function cookieOpts(expires: Date, isHttps?: boolean) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: isHttps ?? IS_HTTPS_ORIGIN,
		expires
	};
}

export function createSession(cookies: Cookies, isHttps?: boolean): void {
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
	db.insert(sessions)
		.values({ id: sha256(token), expiresAt })
		.run();
	cookies.set(SESSION_COOKIE, token, cookieOpts(expiresAt, isHttps));
}

export function validateSession(cookies: Cookies, isHttps?: boolean): { id: string } | null {
	const token = cookies.get(SESSION_COOKIE);
	if (!token) {
		return null;
	}

	const hash = sha256(token);
	const row = db.select().from(sessions).where(eq(sessions.id, hash)).get();
	if (!row) {
		return null;
	}

	if (row.expiresAt.getTime() < Date.now()) {
		db.delete(sessions).where(eq(sessions.id, hash)).run();
		cookies.delete(SESSION_COOKIE, { path: '/' });
		return null;
	}

	if (row.expiresAt.getTime() - Date.now() < REFRESH_THRESHOLD_MS) {
		const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
		db.update(sessions).set({ expiresAt }).where(eq(sessions.id, hash)).run();
		cookies.set(SESSION_COOKIE, token, cookieOpts(expiresAt, isHttps));
	}

	return { id: 'admin' };
}

export function destroySession(cookies: Cookies): void {
	const token = cookies.get(SESSION_COOKIE);
	if (token) {
		db.delete(sessions)
			.where(eq(sessions.id, sha256(token)))
			.run();
	}
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function clearAllSessions(cookies?: Cookies): void {
	db.delete(sessions).run();
	if (cookies) {
		cookies.delete(SESSION_COOKIE, { path: '/' });
	}
}

export function safeNextPath(raw: string): string {
	if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
		return '/';
	}
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) {
			return '/';
		}
	}
	try {
		const resolved = new URL(raw, 'http://gateway.local');
		if (resolved.origin !== 'http://gateway.local') {
			return '/';
		}
		return resolved.pathname + resolved.search + resolved.hash;
	} catch {
		return '/';
	}
}

export function pruneExpiredSessions(): void {
	db.delete(sessions).where(lt(sessions.expiresAt, new Date())).run();
}
