import { beforeEach, describe, expect, it } from 'vitest';
import { getTestSqlite } from './db/client';
import {
	DEFAULT_LOG_RETENTION_DAYS,
	deleteSetting,
	getSetting,
	logRetentionDays,
	setSetting,
	SETTING_KEYS
} from './settings';

beforeEach(() => {
	getTestSqlite().exec('DELETE FROM settings');
});

describe('settings store', () => {
	it('sets, overwrites and deletes values', () => {
		expect(getSetting('foo')).toBeNull();
		setSetting('foo', 'bar');
		expect(getSetting('foo')).toBe('bar');
		setSetting('foo', 'baz');
		expect(getSetting('foo')).toBe('baz');
		deleteSetting('foo');
		expect(getSetting('foo')).toBeNull();
	});

	it('validates logRetentionDays with fallback', () => {
		expect(logRetentionDays()).toBe(DEFAULT_LOG_RETENTION_DAYS);
		setSetting(SETTING_KEYS.logRetentionDays, '14');
		expect(logRetentionDays()).toBe(14);
		setSetting(SETTING_KEYS.logRetentionDays, '0');
		expect(logRetentionDays()).toBe(0);
		setSetting(SETTING_KEYS.logRetentionDays, '-1');
		expect(logRetentionDays()).toBe(DEFAULT_LOG_RETENTION_DAYS);
	});
});
