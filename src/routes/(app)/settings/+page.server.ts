import { fail } from '@sveltejs/kit';
import { validateCron } from '$lib/server/cron';
import type { Actions, PageServerLoad } from './$types';
import { env } from '$env/dynamic/private';
import { ADMIN_PASSWORD, SYNC_CRON } from '$lib/server/env';
import {
	getSetting,
	setSetting,
	SETTING_KEYS,
	DEFAULT_LOG_RETENTION_DAYS,
	logRetentionDays
} from '$lib/server/settings';
import {
	checkAdminPassword,
	clearAdminPassword,
	passwordIsManaged,
	setAdminPassword
} from '$lib/server/auth/admin';
import { authEnabled, clearAllSessions, createSession } from '$lib/server/auth/session';
import { restartScheduler } from '$lib/server/scheduler';
import { runSync } from '$lib/server/sync';
import { deleteAlias, listAliases, setAlias } from '$lib/server/models/aliases';
import { importDatabase } from '$lib/server/db/backup';
import { HTTP_STATUS } from '$lib/http-status';

export const load: PageServerLoad = () => {
	return {
		authEnabled: authEnabled(),
		passwordManaged: passwordIsManaged(),
		envPassword: ADMIN_PASSWORD !== null,
		bodyFieldPolicy: getSetting(SETTING_KEYS.bodyFieldPolicy) === 'pass' ? 'pass' : 'strip',
		syncCron: getSetting(SETTING_KEYS.syncCron) ?? SYNC_CRON,
		syncCronDefault: SYNC_CRON,
		logRetentionDays: logRetentionDays(),
		logRetentionDefault: DEFAULT_LOG_RETENTION_DAYS,
		aliases: listAliases().map((a) => ({ alias: a.alias, target: a.target })),
		encryptionKeySource: env.GATEWAY_ENCRYPTION_KEY ? 'environment variable' : 'auto-generated key'
	};
};

export const actions: Actions = {
	setPassword: async ({ request, cookies, url }) => {
		if (!passwordIsManaged()) {
			return fail(HTTP_STATUS.BAD_REQUEST, {
				error: 'Password is pinned by ADMIN_PASSWORD env var.'
			});
		}
		const form = await request.formData();
		const password = String(form.get('password') ?? '');
		if (password.length < 8) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Use at least 8 characters.' });
		}

		if (authEnabled() && !checkAdminPassword(String(form.get('currentPassword') ?? ''))) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Current password is incorrect.' });
		}

		setAdminPassword(password);
		clearAllSessions();
		createSession(cookies, url.protocol === 'https:');
		return { passwordSet: true };
	},

	disableAuth: async ({ request, cookies }) => {
		if (!passwordIsManaged()) {
			return fail(HTTP_STATUS.BAD_REQUEST, {
				error: 'Cannot disable while ADMIN_PASSWORD is set.'
			});
		}
		const form = await request.formData();
		if (!checkAdminPassword(String(form.get('currentPassword') ?? ''))) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Current password is incorrect.' });
		}
		clearAdminPassword();
		clearAllSessions(cookies);
		return { authDisabled: true };
	},

	setBodyFieldPolicy: async ({ request }) => {
		const value = String((await request.formData()).get('policy') ?? '');
		if (value !== 'strip' && value !== 'pass') {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Policy must be "strip" or "pass".' });
		}
		setSetting(SETTING_KEYS.bodyFieldPolicy, value);
		return { bodyFieldPolicySet: value };
	},

	setSyncCron: async ({ request }) => {
		const form = await request.formData();
		const expr = String(form.get('cron') ?? '').trim();
		if (!validateCron(expr)) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: `"${expr}" is not a valid cron expression.` });
		}
		setSetting(SETTING_KEYS.syncCron, expr);
		await restartScheduler();
		return { cronSet: true };
	},

	setLogRetention: async ({ request }) => {
		const raw = String((await request.formData()).get('days') ?? '').trim();
		if (!raw) {
			return fail(HTTP_STATUS.BAD_REQUEST, {
				error: 'Enter a whole number of days (0 = keep forever).'
			});
		}
		const days = Number(raw);
		if (!Number.isInteger(days) || days < 0) {
			return fail(HTTP_STATUS.BAD_REQUEST, {
				error: 'Enter a whole number of days (0 = keep forever).'
			});
		}
		setSetting(SETTING_KEYS.logRetentionDays, String(days));
		return { logRetentionSet: days };
	},

	setAlias: async ({ request }) => {
		const form = await request.formData();
		const result = setAlias(String(form.get('alias') ?? ''), String(form.get('target') ?? ''));
		if (!result.ok) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: result.error });
		}
		return { aliasSet: true };
	},

	deleteAlias: async ({ request }) => {
		deleteAlias(String((await request.formData()).get('alias') ?? ''));
		return { aliasDeleted: true };
	},

	importDb: async ({ request }) => {
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'Choose a .json backup file.' });
		}
		if (file.size > 512 * 1024 * 1024) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: 'That file is too large.' });
		}
		const result = importDatabase(Buffer.from(await file.arrayBuffer()));
		if (!result.ok) {
			return fail(HTTP_STATUS.BAD_REQUEST, { error: result.error });
		}
		await restartScheduler();
		return { imported: result.tables ?? 0 };
	},

	syncNow: async () => {
		const report = await runSync();
		return {
			models: report.providers.reduce((a, p) => a + p.discovered, 0)
		};
	}
};
