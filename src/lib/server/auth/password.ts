import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const N = 16384;
const r = 8;
const p = 1;
const KEYLEN = 64;

export function hashPassword(password: string): string {
	const salt = randomBytes(16);
	const hash = scryptSync(password, salt, KEYLEN, { N, r, p });
	return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') {
		return false;
	}
	const [, n, rr, pp, saltB64, hashB64] = parts;
	const cost = Number(n);
	const blockSize = Number(rr);
	const parallel = Number(pp);
	if (
		!Number.isInteger(cost) ||
		cost < 2 ||
		cost > 1_048_576 ||
		(cost & (cost - 1)) !== 0 ||
		!Number.isInteger(blockSize) ||
		blockSize < 1 ||
		blockSize > 64 ||
		!Number.isInteger(parallel) ||
		parallel < 1 ||
		parallel > 16
	) {
		return false;
	}
	const salt = Buffer.from(saltB64, 'base64');
	const expected = Buffer.from(hashB64, 'base64');
	if (salt.length < 8 || expected.length < 16) {
		return false;
	}
	try {
		const actual = scryptSync(password, salt, expected.length, {
			N: cost,
			r: blockSize,
			p: parallel
		});
		return actual.length === expected.length && timingSafeEqual(actual, expected);
	} catch {
		return false;
	}
}
