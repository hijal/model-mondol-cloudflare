import { beforeEach, describe, expect, it } from 'vitest';
import { getTestSqlite } from '../db/client';
import {
	createVirtualKey,
	deleteVirtualKey,
	expiryFromUnixSeconds,
	listVirtualKeys,
	resolveVirtualKey,
	setVirtualKeyAcl,
	setVirtualKeyDisabled,
	setVirtualKeyExpiry,
	setVirtualKeyLimits
} from './virtual-keys';

beforeEach(() => {
	getTestSqlite().exec('DELETE FROM virtual_keys');
});

const DAY = 86_400_000;

describe('virtual key expiry', () => {
	it('createVirtualKey stores an expiry and resolveVirtualKey honours a future one', () => {
		const { plaintext, key } = createVirtualKey({
			name: 'temp',
			expiresAt: new Date(Date.now() + DAY)
		});
		expect(key.expiresAt).toBeInstanceOf(Date);
		const ctx = resolveVirtualKey(`Bearer ${plaintext}`);
		expect(ctx?.name).toBe('temp');
	});

	it('rejects a key whose expiry is in the past', () => {
		const { plaintext } = createVirtualKey({
			name: 'stale',
			expiresAt: new Date(Date.now() - 1000)
		});
		expect(resolveVirtualKey(`Bearer ${plaintext}`)).toBeNull();
	});

	it('a key with no expiry always resolves', () => {
		const { plaintext } = createVirtualKey({ name: 'forever' });
		expect(resolveVirtualKey(`Bearer ${plaintext}`)?.name).toBe('forever');
	});

	it('setVirtualKeyExpiry updates and clears the expiry', () => {
		const { plaintext, key } = createVirtualKey({ name: 'k' });

		setVirtualKeyExpiry(key.id, new Date(Date.now() - 1000));
		expect(resolveVirtualKey(`Bearer ${plaintext}`)).toBeNull();

		setVirtualKeyExpiry(key.id, null);
		expect(resolveVirtualKey(`Bearer ${plaintext}`)?.name).toBe('k');
		expect(listVirtualKeys().find((r) => r.id === key.id)?.expiresAt).toBeNull();
	});

	it('expiryFromUnixSeconds converts a positive unix timestamp and rejects the rest', () => {
		expect(expiryFromUnixSeconds(1_800_000_000)?.getTime()).toBe(1_800_000_000 * 1000);
		expect(expiryFromUnixSeconds(null)).toBeNull();
		expect(expiryFromUnixSeconds(0)).toBeNull();
		expect(expiryFromUnixSeconds('nope')).toBeNull();
	});
});

describe('mutators reject an unknown key id', () => {
	it('setVirtualKeyDisabled / deleteVirtualKey / setVirtualKeyLimits / setVirtualKeyAcl return false', () => {
		const limits = {
			monthlyTokens: 10,
			monthlyUsd: null,
			dailyTokens: null,
			dailyUsd: null,
			rpm: null,
			tpm: null,
			budgetMode: 'enforce' as const
		};
		expect(setVirtualKeyDisabled('nope', true)).toBe(false);
		expect(deleteVirtualKey('nope')).toBe(false);
		expect(setVirtualKeyLimits('nope', limits)).toBe(false);
		expect(setVirtualKeyAcl('nope', { providers: [], models: [], combos: [] })).toBe(false);
	});

	it('the same mutators return true for a real key', () => {
		const { key } = createVirtualKey({ name: 'real' });
		const limits = {
			monthlyTokens: 10,
			monthlyUsd: null,
			dailyTokens: null,
			dailyUsd: null,
			rpm: null,
			tpm: null,
			budgetMode: 'enforce' as const
		};
		expect(setVirtualKeyLimits(key.id, limits)).toBe(true);
		expect(setVirtualKeyAcl(key.id, { providers: ['groq'], models: [], combos: [] })).toBe(true);
		expect(setVirtualKeyDisabled(key.id, true)).toBe(true);
		expect(deleteVirtualKey(key.id)).toBe(true);
	});
});
