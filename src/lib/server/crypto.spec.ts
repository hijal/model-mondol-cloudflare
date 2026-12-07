import { beforeAll, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, safeEqual } from './crypto';
import { hashPassword, verifyPassword } from './auth/password';
import { safeNextPath } from './auth/session';

// A fixed 32-byte key so encryption is deterministic in tests.
beforeAll(() => {
	process.env.GATEWAY_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
});

describe('crypto', () => {
	it('round-trips a secret', () => {
		const secret = 'sk-super-secret-provider-key-1234567890';
		const enc = encryptSecret(secret);

		expect(enc.ciphertext).not.toContain(secret);
		expect(decryptSecret(enc)).toBe(secret);
	});

	it('produces a fresh IV per call', () => {
		const a = encryptSecret('hello');
		const b = encryptSecret('hello');
		expect(a.iv).not.toBe(b.iv);
		expect(a.ciphertext).not.toBe(b.ciphertext);
	});

	it('rejects a tampered ciphertext', () => {
		const enc = encryptSecret('hello');
		const flipped = Buffer.from(enc.ciphertext, 'base64');
		flipped[0] ^= 0xff;
		expect(() => decryptSecret({ ...enc, ciphertext: flipped.toString('base64') })).toThrow();
	});

	it('safeEqual is value-correct', () => {
		expect(safeEqual('abc', 'abc')).toBe(true);
		expect(safeEqual('abc', 'abd')).toBe(false);
		expect(safeEqual('abc', 'abcd')).toBe(false);
	});

	it('verifyPassword rejects empty or malformed hashes', () => {
		const valid = hashPassword('correct-horse');
		expect(verifyPassword('correct-horse', valid)).toBe(true);
		expect(verifyPassword('wrong', valid)).toBe(false);
		expect(verifyPassword('anything', 'scrypt$16384$8$1$c2FsdDEyMzQ1Njc4$')).toBe(false);
		expect(verifyPassword('anything', 'scrypt$0$8$1$c2FsdDEyMzQ1Njc4$AAAA')).toBe(false);
		expect(verifyPassword('anything', 'scrypt$abc$8$1$c2FsdDEyMzQ1Njc4$AAAA')).toBe(false);
	});

	it('safeNextPath blocks open redirects via backslash, protocol-relative, or control chars', () => {
		expect(safeNextPath('/models?provider=openrouter')).toBe('/models?provider=openrouter');
		expect(safeNextPath('/\\evil.com')).toBe('/');
		expect(safeNextPath('//evil.com')).toBe('/');
		expect(safeNextPath('/\t//evil.com')).toBe('/');
		expect(safeNextPath('https://evil.com')).toBe('/');
	});
});
