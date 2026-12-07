import { ADMIN_PASSWORD } from '$lib/server/env';
import { deleteSetting, getSetting, setSetting, SETTING_KEYS } from '$lib/server/settings';
import { hashPassword, verifyPassword } from './password';
import { safeEqual } from '$lib/server/crypto';

export function checkAdminPassword(password: string): boolean {
	if (ADMIN_PASSWORD !== null) {
		return safeEqual(password, ADMIN_PASSWORD);
	}
	const hash = getSetting(SETTING_KEYS.adminPasswordHash);
	if (!hash) {
		return false;
	}
	return verifyPassword(password, hash);
}

export function passwordIsManaged(): boolean {
	return ADMIN_PASSWORD === null;
}

export function setAdminPassword(password: string): void {
	setSetting(SETTING_KEYS.adminPasswordHash, hashPassword(password));
}

export function clearAdminPassword(): void {
	deleteSetting(SETTING_KEYS.adminPasswordHash);
}
